// Google Play の取り込みと、App Store のストアのページの閲覧数（docs/architecture.md の 4.22、段取り ⑤）。
// HTTP は偽物（URL で振り分ける）で、本物の Google・Apple は呼ばない。取り込みは必ずテストの利用者に絞る
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanupOrphanServiceAccounts, importAppStoreViews, removePlay, runPlayAndViewsImports, startAppStoreViews, startPlayConnection, verifyPlay } from "@/lib/stores/play-store";
import { saveCredential } from "@/lib/stores/store";
import { holdLockDuringFile } from "./helpers/lock";
import { anonClient, adminClient, deleteUser, signUpNewUser, type TestClient } from "./helpers/supabase";

const admin = adminClient();
const keys = { current: randomBytes(32), old: [] as Buffer[] };
const managerKey = {
  client_email: "manager@yabumi-123.iam.gserviceaccount.com",
  private_key: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  project_id: "yabumi-123",
};
const ascKey = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const asc = { issuerId: "57246542-96fe-1a63-e053-0824d011072a", keyId: "2X9R4HXF34", privateKey: ascKey, vendorNumber: "85123456" };
const NOW = new Date();
const ym = `${NOW.getUTCFullYear()}${String(NOW.getUTCMonth() + 1).padStart(2, "0")}`;
const recent = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString().slice(0, 10);
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(NOW);

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let saEmail = "";
// Standard の回（流入元）。i-std-empty は行が 1 つもない回（その日は DL も更新もない）
const STD_INSTANCES = [{ id: "i-std", processingDate: recent(2) }, { id: "i-std-empty", processingDate: recent(5) }];
let stdInstances = STD_INSTANCES;
const failOld = new Set<number>();

// Google・Apple の偽物
const fakeFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  if (url === "https://oauth2.googleapis.com/token") return json({ access_token: "mgr" });
  if (url.endsWith("/serviceAccounts") && init?.method === "POST") {
    saEmail = `${JSON.parse(String(init.body)).accountId}@yabumi-123.iam.gserviceaccount.com`;
    return json({ email: saEmail });
  }
  if (url.includes("/serviceAccounts/") && init?.method === "DELETE") return json({});
  if (url.includes("/serviceAccounts?")) {
    return json({ accounts: [{ email: saEmail }, { email: "yabumi-orphan00000000@yabumi-123.iam.gserviceaccount.com" }, { email: managerKey.client_email }, { email: "other@yabumi-123.iam.gserviceaccount.com" }] });
  }
  if (url.includes(":generateAccessToken")) return json({ accessToken: "reader" });
  if (url.includes("/b/pubsite_prod_rev_bad/")) return json({}, 403);
  if (url.includes("/o?")) return json({ items: [{ name: `stats/installs/installs_com.ex.app_${ym}_overview.csv` }] });
  if (url.includes(encodeURIComponent(`stats/installs/installs_com.ex.app_${ym}_overview.csv`))) {
    return new Response(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`Date,Daily User Installs\n${recent(3)},6\n${recent(10)},2\n`, "utf16le")]));
  }
  if (url.includes(encodeURIComponent(`stats/store_performance/store_performance_com.ex.app_${ym}_country.csv`))) {
    return new Response(`Date,Country/region,Store listing visitors\n${recent(3)},JP,50\n${recent(3)},US,20\n`);
  }
  // 流入元（Google の資料の列。数字の段 3）: yabumi のリンク（x・threads）、Google が「Other」にまとめた分、ほかの UTM、UTM なし（検索）
  if (url.includes(encodeURIComponent(`stats/store_performance/store_performance_com.ex.app_${ym}_traffic_source.csv`))) {
    return new Response(
      [
        "Date,Package name,Traffic source,Search term,UTM source,UTM campaign,Store listing acquisitions,Store listing visitors,Store listing conversion rate",
        `${recent(3)},com.ex.app,Third-party referrals,,x,abc123,4,40,10%`,
        `${recent(3)},com.ex.app,Third-party referrals,,threads,Other,2,10,20%`,
        `${recent(3)},com.ex.app,Third-party referrals,,Other,Other,3,9,33%`,
        `${recent(3)},com.ex.app,Third-party referrals,,newsletter,spring,5,20,25%`,
        `${recent(3)},com.ex.app,Google Play search,yomilog,,,7,50,14%`,
      ].join("\n"),
    );
  }
  if (url.includes("storage.googleapis.com")) return new Response("", { status: 404 });
  // App Store
  if (url.includes("/analyticsReportRequests?") || url.includes("/analyticsReportRequests?filter")) return json({ data: [] });
  if (url.includes("/apps/123456789/analyticsReportRequests")) return json({ data: [] });
  if (url.endsWith("/v1/analyticsReportRequests") && init?.method === "POST") return json({ data: { id: "req-1" } }, 201);
  // App Store Downloads の Detailed（数字の段 5。Apple の資料の列）: yabumi の ct（<SNS>-<コード>）、ほかの ct、はじめてでないもの
  if (url.includes("/analyticsReportRequests/req-1/reports") && url.includes("APP_STORE_COMMERCE")) {
    return json({ data: [{ id: "r-dl-std", attributes: { name: "App Downloads Standard" } }, { id: "r-dl", attributes: { name: "App Downloads Detailed" } }] });
  }
  // Detailed の回。i-dl-empty は、Apple が 5 人未満の値をすべて省いて行が残らなかった回
  if (url.includes("/analyticsReports/r-dl/instances")) return json({ data: [{ id: "i-dl", attributes: { processingDate: recent(2) } }, { id: "i-dl-empty", attributes: { processingDate: recent(5) } }] });
  if (url.includes("/analyticsReports/r-dl-std/instances")) return json({ data: stdInstances.map((i) => ({ id: i.id, attributes: { processingDate: i.processingDate } })) });
  if (url.includes("/analyticsReportInstances/i-dl-empty/segments") || url.includes("/analyticsReportInstances/i-std-empty/segments")) return json({ data: [] });
  if (url.includes("/analyticsReportInstances/i-std/segments")) return json({ data: [{ id: "s-std", attributes: { url: "https://apple.example/std.gz" } }] });
  // App Store Downloads の Standard（Campaign と Source Info の列は無い。5 人未満も省かない）
  if (url === "https://apple.example/std.gz") {
    const tsv = [
      "Date\tApp Name\tApp Apple Identifier\tDownload Type\tSource Type\tPage Type\tTerritory\tCounts",
      `${recent(3)}\tよみログ\t123456789\tFirst-time Download\tWeb referrer\tProduct page\tJP\t8`,
      `${recent(3)}\tよみログ\t123456789\tFirst-time Download\tApp Store search\tProduct page\tJP\t40`,
      `${recent(3)}\tよみログ\t123456789\tRedownload\tWeb referrer\tProduct page\tJP\t9`,
      `${recent(4)}\tよみログ\t123456789\tAuto-update\tUnavailable\tNo Page\tJP\t3`,
    ].join("\n");
    return new Response(gzipSync(Buffer.from(tsv)));
  }
  // さかのぼりで読む Standard の古い回（i-old-<n> は recent(n + 1) の日の分）。failOld の回は Apple がエラーを返す
  const old = /\/analyticsReportInstances\/i-old-(\d+)\/segments/.exec(url);
  if (old) return failOld.has(Number(old[1])) ? json({ errors: [{ status: "429" }] }, 429) : json({ data: [{ id: `s-old-${old[1]}`, attributes: { url: `https://apple.example/old-${old[1]}.gz` } }] });
  const oldTsv = /^https:\/\/apple\.example\/old-(\d+)\.gz$/.exec(url);
  if (oldTsv) {
    const day = recent(Number(oldTsv[1]) + 1);
    return new Response(gzipSync(Buffer.from(`Date\tDownload Type\tSource Type\tCampaign\tCounts\n${day}\tFirst-time Download\tApp Store search\t\t5\n`)));
  }
  if (url.includes("/analyticsReportInstances/i-dl/segments")) return json({ data: [{ id: "s-dl", attributes: { url: "https://apple.example/dl.gz" } }] });
  if (url === "https://apple.example/dl.gz") {
    const tsv = [
      "Date\tApp Name\tApp Apple Identifier\tDownload Type\tSource Type\tCampaign\tTerritory\tCounts",
      `${recent(3)}\tよみログ\t123456789\tFirst-time Download\tWeb referrer\tx-abc123\tJP\t6`,
      `${recent(3)}\tよみログ\t123456789\tFirst-time Download\tWeb referrer\tx-abc123\tUS\t2`,
      `${recent(3)}\tよみログ\t123456789\tRedownload\tWeb referrer\tx-abc123\tJP\t9`,
      `${recent(3)}\tよみログ\t123456789\tFirst-time Download\tWeb referrer\tspring-sale\tJP\t7`,
      `${recent(3)}\tよみログ\t123456789\tFirst-time Download\tApp Store search\t\tJP\t40`,
    ].join("\n");
    return new Response(gzipSync(Buffer.from(tsv)));
  }
  if (url.includes("/analyticsReportRequests/req-1/reports")) return json({ data: [{ id: "r-std", attributes: { name: "App Store Discovery and Engagement Standard" } }] });
  if (url.includes("/analyticsReports/r-std/instances")) return json({ data: [{ id: "i1", attributes: { processingDate: recent(2) } }] });
  if (url.includes("/analyticsReportInstances/i1/segments")) return json({ data: [{ id: "s1", attributes: { url: "https://apple.example/seg.gz" } }] });
  if (url === "https://apple.example/seg.gz") return new Response(gzipSync(Buffer.from(`Date\tEvent\tCounts\n${recent(3)}\tPage view\t25\n${recent(3)}\tImpression\t300\n`)));
  return json({ error: `unexpected ${url}` }, 500);
}) as unknown as typeof fetch;

const deps = { managerKey, fetch: fakeFetch, keys, now: () => NOW };

let alice: TestClient;
let bob: TestClient;
let aliceId: string;
let bobId: string;
let projectId: string;

// 全員の上限（直近 30 日に 80）を一時的に埋めるテストがあるので、同じマシンで全員の数を見るテスト（ほかのセッションの分も）は 1 つずつ流す
holdLockDuringFile("play-global");

beforeAll(async () => {
  ({ client: alice, userId: aliceId } = await signUpNewUser());
  ({ client: bob, userId: bobId } = await signUpNewUser());
  projectId = (
    await alice
      .from("projects")
      .insert({ name: "Play", app_store_url: "https://apps.apple.com/jp/app/id123456789", play_store_url: "https://play.google.com/store/apps/details?id=com.ex.app" })
      .select("id")
      .single()
  ).data!.id;
});

afterAll(async () => {
  await deleteUser(aliceId);
  await deleteUser(bobId);
});

describe("Google Play", () => {
  it("専用のアカウントを 1 つ作り（2 回押しても同じ）、利用者も anon も読めない", async () => {
    const a = await startPlayConnection(admin, aliceId, projectId, deps);
    const b = await startPlayConnection(admin, aliceId, projectId, deps);
    expect(a).toMatch(/^yabumi-[a-z0-9]{14}@yabumi-123\.iam\.gserviceaccount\.com$/);
    expect(b).toBe(a);
    expect((await alice.from("play_connections").select("*").limit(1)).error?.code).toBe("42501");
    expect((await anonClient().from("play_connections").select("*").limit(1)).error?.code).toBe("42501");
    expect((await alice.from("app_store_report_requests").select("*").limit(1)).error?.code).toBe("42501");
  });

  it("招待されていないバケットは、理由を出して保存しない", async () => {
    await expect(verifyPlay(admin, aliceId, projectId, "pubsite_prod_rev_bad", "com.ex.app", deps)).rejects.toMatchObject({ userMessage: expect.stringMatching(/招待/) });
    const { data } = await admin.from("play_connections").select("bucket, status").eq("project_id", projectId).single();
    expect(data).toEqual({ bucket: null, status: "pending" });
  });

  it("読めたら保存してすぐ取り込む: 日ごとのインストールとストアのページの訪問者（国を合計）", async () => {
    expect(await verifyPlay(admin, aliceId, projectId, "pubsite_prod_rev_0123", "com.ex.app", deps)).toMatch(/読めました/);
    const { data } = await alice.from("store_daily").select("day, values").eq("project_id", projectId).eq("source", "google_play").order("day");
    expect(data).toEqual([
      // 流入元のレポートを読めた月の日には、獲得が 0 でも空の内訳を置く（recent(10) が前の月なら、その月のレポートは無い）
      { day: recent(10), values: { downloads: 2, uninstalls: 0, page_views: 0, store_acquisitions: 0, ...(recent(10).slice(0, 7) === recent(3).slice(0, 7) ? { traffic: {} } : {}) } },
      // 流入元は、yabumi のリンクの分だけ（検索語やほかの UTM は預からない）。Google が「Other」にまとめた分は other。
      // 流入元ごとの内訳（traffic）は、検索とほかのリンクも含めた獲得の数（検索語は預からない）
      { day: recent(3), values: { downloads: 6, uninstalls: 0, page_views: 70, store_acquisitions: 0, utm: { by_source: { x: 4, threads: 2 }, by_campaign: { abc123: 4 }, other: 3 }, traffic: { search: 7, link: 14 } } },
    ]);
    expect((await bob.from("store_daily").select("day").eq("project_id", projectId)).data).toEqual([]);
  });

  it("毎日のジョブ（利用者に絞る）で読み直しても数字は同じ（上書き）", async () => {
    const outcomes = await runPlayAndViewsImports(admin, { ...deps, ownerId: aliceId });
    expect(outcomes.find((o) => o.projectId === projectId)).toMatchObject({ result: "imported", days: 2 });
    const { count } = await admin.from("store_daily").select("day", { count: "exact", head: true }).eq("project_id", projectId).eq("source", "google_play");
    expect(count).toBe(2);
  });
});

describe("宣伝するものをアプリ以外に変えたとき（決定 D34）", () => {
  it("Google Play の取り込みを毎日のジョブで読まない（つないだ記録は残る）。アプリに戻せばまた読む", async () => {
    expect((await alice.from("projects").update({ product_type: "online_shop" }).eq("id", projectId)).error).toBeNull();
    const skipped = await runPlayAndViewsImports(admin, { ...deps, ownerId: aliceId });
    expect(skipped.find((o) => o.projectId === projectId)).toBeUndefined();
    expect((await admin.from("play_connections").select("project_id").eq("project_id", projectId)).data).toHaveLength(1);
    expect((await alice.from("projects").update({ product_type: "app" }).eq("id", projectId)).error).toBeNull();
    const again = await runPlayAndViewsImports(admin, { ...deps, ownerId: aliceId });
    expect(again.find((o) => o.projectId === projectId)).toMatchObject({ result: "imported" });
  });
});

describe("App Store のストアのページの閲覧数", () => {
  it("Admin のキーで依頼を作り（キーは保存しない）、預かっている Sales and Reports のキーで日ごとに読む", async () => {
    await saveCredential(admin, { ownerId: aliceId, projectId, provider: "app_store_connect", secret: asc, hint: "" }, { keys });
    await startAppStoreViews(admin, aliceId, projectId, { ...asc, keyId: "ADMINKEY01" }, deps);
    const { data: row } = await admin.from("app_store_report_requests").select("*").eq("project_id", projectId).single();
    expect(row).toMatchObject({ request_id: "req-1", app_apple_id: "123456789" });
    expect(JSON.stringify(row)).not.toContain("ADMINKEY01");
    const o = await importAppStoreViews(admin, row!, deps);
    expect(o).toMatchObject({ result: "imported", days: 1 });
    const { data } = await alice.from("store_daily").select("day, values").eq("project_id", projectId).eq("source", "app_store_views");
    expect(data).toEqual([{ day: recent(3), values: { page_views: 25, impressions: 300 } }]);
    // 同じ依頼で、Apple が数えた yabumi のキャンペーンごとのはじめてのダウンロード（ほかの ct・再ダウンロード・検索は数えない）を別の行に
    const { data: campaigns } = await alice.from("store_daily").select("day, values").eq("project_id", projectId).eq("source", "app_store_campaigns").order("day");
    // 流入元ごとのはじめてのダウンロード（by_source_type）は Standard から読み、同じ行に足す（キャンペーンの数を消さない）。
    // 行の無い回は、回の前の日を空にする（読み終えて 0 件）。更新だけの日は、流入元が 0 件
    expect(campaigns).toEqual([
      { day: recent(6), values: { by_source: {}, by_campaign: {}, by_source_type: {} } },
      { day: recent(4), values: { by_source_type: {} } },
      { day: recent(3), values: { by_source: { x: 8 }, by_campaign: { abc123: 8 }, by_source_type: { link: 8, search: 40 } } },
    ]);
    // 回の一覧は、読みたい日だけを頼む
    const listUrl = vi.mocked(fakeFetch).mock.calls.map(([u]) => String(u)).find((u) => u.includes("/analyticsReports/r-dl-std/instances"));
    expect(listUrl).toContain(`filter[processingDate]=${recent(60)},`);
    expect(listUrl).toContain(recent(2));
    // 読み直しても、キャンペーンと流入元が互いを消さない
    await importAppStoreViews(admin, (await admin.from("app_store_report_requests").select("*").eq("project_id", projectId).single()).data!, deps);
    expect((await alice.from("store_daily").select("day, values").eq("project_id", projectId).eq("source", "app_store_campaigns").order("day")).data).toEqual(campaigns);
    expect((await bob.from("store_daily").select("day").eq("project_id", projectId).eq("source", "app_store_campaigns")).data).toEqual([]);
  });

  it("流入元のさかのぼり: 14 日より前の回を 1 回に 5 つまで新しい順に読み、どこまで読んだかを残す。Apple がエラーなら次に続ける", async () => {
    const olds = [20, 21, 22, 23, 24, 25, 26, 70].map((n) => ({ id: `i-old-${n}`, processingDate: recent(n) }));
    stdInstances = [...STD_INSTANCES, ...olds];
    const oldDays = async () =>
      ((await alice.from("store_daily").select("day, values").eq("project_id", projectId).eq("source", "app_store_campaigns").lt("day", recent(14)).order("day", { ascending: false })).data ?? []).map((r) => r.day);
    const backfilled = async () => (await admin.from("app_store_report_requests").select("standard_backfilled_before").eq("project_id", projectId).single()).data!.standard_backfilled_before;
    const load = async () => (await admin.from("app_store_report_requests").select("*").eq("project_id", projectId).single()).data!;
    try {
      // 1 回目: 新しい順に 5 つ（20〜24 日前の回 → 21〜25 日前の分）。60 日より前の回は読まない
      failOld.add(26);
      await importAppStoreViews(admin, await load(), deps);
      expect(await oldDays()).toEqual([20, 21, 22, 23, 24].map((n) => recent(n + 1)));
      expect(await backfilled()).toBe(recent(24));
      // 2 回目: 26 日前の回で Apple がエラー → その日のさかのぼりはやめる（取り込みは失敗にしない）
      expect((await importAppStoreViews(admin, await load(), deps)).result).not.toBe("failed");
      expect((await load()).status).toBe("ok");
      expect(await backfilled()).toBe(recent(25));
      // 3 回目: エラーが直れば続きから読み、読み終えたら何も読まない
      failOld.clear();
      await importAppStoreViews(admin, await load(), deps);
      expect(await backfilled()).toBe(recent(26));
      expect(await oldDays()).toHaveLength(7);
      const { data } = await alice.from("store_daily").select("values").eq("project_id", projectId).eq("source", "app_store_campaigns").eq("day", recent(27)).single();
      expect(data!.values).toEqual({ by_source_type: { search: 5 } });
      const calls = vi.mocked(fakeFetch).mock.calls.length;
      await importAppStoreViews(admin, await load(), deps);
      expect(vi.mocked(fakeFetch).mock.calls.slice(calls).some(([u]) => String(u).includes("i-old-"))).toBe(false);
    } finally {
      stdInstances = STD_INSTANCES;
      failOld.clear();
      await admin.from("store_daily").delete().eq("project_id", projectId).eq("source", "app_store_campaigns").lt("day", recent(14));
    }
  });

  it("週ごとの合計: ダウンロードは App Store と Google Play、ページの閲覧は両方の合計", async () => {
    const { data } = await alice.rpc("store_weekly_totals", { p_project_id: projectId, p_today: today() });
    expect(data![0]).toMatchObject({ downloads_this_week: 6, page_views_this_week: 95 });
  });
});

describe("つなげる数の上限", () => {
  it("1 人 3 つのプロジェクトまで。外して作り直すのも 30 日に 5 回まで", async () => {
    const { userId } = await signUpNewUser();
    // 偽物の HTTP が覚えている「最後に作ったアカウント」を、後のテストのために戻す
    const keep = saEmail;
    try {
      const projects: string[] = [];
      for (let i = 0; i < 4; i++) projects.push((await admin.from("projects").insert({ name: `上限${i}`, owner_id: userId }).select("id").single()).data!.id);
      for (const p of projects.slice(0, 3)) await startPlayConnection(admin, userId, p, deps);
      await expect(startPlayConnection(admin, userId, projects[3], deps)).rejects.toMatchObject({ userMessage: expect.stringMatching(/3 つ/) });
      // 外して作り直す: 作った回数が 30 日に 5 回で止まる（ここまでで 3 回）
      await removePlay(admin, userId, projects[0], deps);
      await startPlayConnection(admin, userId, projects[0], deps);
      await removePlay(admin, userId, projects[0], deps);
      await startPlayConnection(admin, userId, projects[0], deps);
      await removePlay(admin, userId, projects[0], deps);
      await expect(startPlayConnection(admin, userId, projects[0], deps)).rejects.toMatchObject({ userMessage: expect.stringMatching(/30 日に 5 回/) });
      // 退会して作り直しても、作った回数は 30 日残る（数え直しにならない）
      const { count } = await admin.from("play_account_creations").select("id", { count: "exact", head: true }).eq("owner_id", userId);
      // deleteUser は作成の記録も消すので、ここでは利用者だけを消す
      await admin.auth.admin.deleteUser(userId);
      expect((await admin.from("play_account_creations").select("id", { count: "exact", head: true }).eq("owner_id", userId)).count).toBe(count);
      await admin.from("play_account_creations").delete().eq("owner_id", userId);
    } finally {
      saEmail = keep;
      await deleteUser(userId).catch(() => undefined);
    }
  });

  it("全員を合わせて、直近 30 日に作れるのは 80 まで（登録し直して上限を何人分も使えないように）", async () => {
    const { userId } = await signUpNewUser();
    // 数えるだけの記録なので、ほかの利用者の ID（存在しなくてよい）で 80 まで埋めて、終わったら消す
    const filler = crypto.randomUUID();
    try {
      const { data: pid } = await admin.from("projects").insert({ name: "全員の上限", owner_id: userId }).select("id").single();
      const { count } = await admin.from("play_account_creations").select("id", { count: "exact", head: true }).gt("created_at", new Date(Date.now() - 30 * 86400_000).toISOString());
      const rest = Math.max(0, 80 - (count ?? 0));
      if (rest) await admin.from("play_account_creations").insert(Array.from({ length: rest }, () => ({ owner_id: filler })));
      await expect(startPlayConnection(admin, userId, pid!.id, deps)).rejects.toMatchObject({ userMessage: expect.stringMatching(/新しくつなげません/) });
      expect((await admin.from("play_connections").select("project_id").eq("owner_id", userId)).data).toEqual([]);
    } finally {
      await admin.from("play_account_creations").delete().eq("owner_id", filler);
      await deleteUser(userId).catch(() => undefined);
    }
  });
});

describe("片付け", () => {
  it("記録のない yabumi のアカウントだけを消す（記録のあるもの・管理用・ほかの名前は消さない）", async () => {
    vi.mocked(fakeFetch).mockClear();
    const removed = await cleanupOrphanServiceAccounts(admin, deps);
    expect(removed).toEqual(["yabumi-orphan00000000@yabumi-123.iam.gserviceaccount.com"]);
    const deletes = vi.mocked(fakeFetch).mock.calls.filter(([, i]) => i?.method === "DELETE").map(([u]) => decodeURIComponent(String(u)));
    expect(deletes).toHaveLength(1);
    expect(deletes[0]).toContain("yabumi-orphan00000000");
  });
});

describe("外す", () => {
  it("Google Play を外すと、yabumi の側のアカウントを消し（Google に頼む）、つなぎも消える。数字は残る", async () => {
    vi.mocked(fakeFetch).mockClear();
    await removePlay(admin, aliceId, projectId, deps);
    expect(vi.mocked(fakeFetch).mock.calls.some(([u, i]) => String(u).includes(encodeURIComponent(saEmail)) && i?.method === "DELETE")).toBe(true);
    expect((await admin.from("play_connections").select("project_id").eq("project_id", projectId)).data).toEqual([]);
    expect((await alice.from("store_daily").select("day").eq("project_id", projectId).eq("source", "google_play")).data).toHaveLength(2);
  });
});
