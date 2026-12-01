// 自動投稿の「X にはリンクを付けます」（2026-11-30 オーナーの決定。src/lib/auto-post/x-link.ts・engine.ts の draftRun / placeDraft）:
// リンク先は X のプロフィールのリンク → プロジェクトのリンク先の 1 つ目。本文の最後の行に付け、投稿ごとの短縮リンクを作って送るときに置き換える。
// リンクの分（12 字）は、はじめから字数の枠に入れる（AI の文・シリーズの変数）。付けない設定のときは、X の本文に URL を入れない。
// 偽の AI で通し、本物の AI・本物の SNS は呼ばない。回の取り出しはテストの利用者だけに絞り、最後にテストの行が 0 件になることを確かめる
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import type { CallCheck } from "@/lib/ai/ai-check";
import { setAiBudgetTestScope } from "@/lib/ai/budget";
import type { CallFormatRound } from "@/lib/ai/format-round-ai";
import type { AutoPostGenerator } from "@/lib/auto-post/ai";
import { makeDueRuns, X_NO_URL_NOTE, type EngineDeps } from "@/lib/auto-post/engine";
import { X_LINK_RESERVE } from "@/lib/auto-post/x-link";
import { X_LINK_SERIES_TOO_LONG, X_LINK_TOO_LONG } from "@/lib/auto-post/labels";
import { shortLinkBase } from "@/lib/links/rules";
import { addFormat } from "@/lib/post-formats/store";
import { saveConnectedAccount } from "@/lib/sns/accounts";
import type { SnsAdapter } from "@/lib/sns/adapters/types";
import { publishDueTargets } from "@/lib/sns/publisher";
import { adminClient, deleteUser, signUpNewUser, type TestClient } from "./helpers/supabase";

const admin = adminClient();
const key = randomBytes(32);
let alice: TestClient;
let aliceId: string;
let threadsAccount: string;
let xAccount: string;
const HOUR = 3_600_000;
const scopeOpts = () => ({ ownerIds: [aliceId] });
const usage = { inputTokens: 100, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 50 };

const PROFILE_URL = "https://pan.example.com/x-profile";
const SHOP_URL = "https://pan.example.com/shop";

// 偽の AI: 呼ぶたびに少しずつ違う文。text を差し替えられる
let n = 0;
let makeText: (sns: string, input: Parameters<AutoPostGenerator>[0]) => string = () => `今日のパンの話 ${++n} ${"いろはにほへとちりぬるを".slice(n % 5)}`;
const generator = vi.fn<AutoPostGenerator>(async (input) => ({ ok: true as const, texts: Object.fromEntries(input.sns.map((s) => [s, makeText(s, input)])), pillar: "お店の日々", concern: "none" }));
const callCheck: CallCheck = vi.fn(async () => ({ output: { summary: "よい", findings: [] }, stopReason: "end_turn", model: "claude-opus-5-5", usage }));
const push = vi.fn(async () => ({ sent: 1, removed: 0, failed: 0 }));
const deps = (over: Partial<EngineDeps> = {}): EngineDeps => ({ generator, callCheck, push, ...over });

const projects: string[] = [];
async function project(opts: { profile?: boolean; destination?: boolean } = {}) {
  const { data, error } = await alice.from("projects").insert({ name: "パン屋" }).select("id").single();
  if (error) throw error;
  projects.push(data.id);
  await admin.from("project_social_accounts").insert([
    { project_id: data.id, social_account_id: threadsAccount, owner_id: aliceId },
    { project_id: data.id, social_account_id: xAccount, owner_id: aliceId },
  ]);
  if (opts.destination) await alice.from("project_destinations").insert([
    { project_id: data.id, kind: "shop", label: "お店のページ", url: SHOP_URL, position: 0 },
    { project_id: data.id, kind: "booking", label: "予約", url: "https://pan.example.com/booking", position: 1 },
  ]);
  if (opts.profile)
    await admin.from("short_links").insert({ owner_id: aliceId, project_id: data.id, code: randomBytes(5).toString("hex"), destination_url: PROFILE_URL, sns: "x", kind: "profile", label: "X のプロフィール" });
  return data.id as string;
}

async function plan(projectId: string, over: Record<string, unknown> = {}) {
  const { data, error } = await alice.rpc("save_auto_plan", {
    p_plan_id: null as unknown as string,
    p_project_id: projectId,
    p_name: "ネタ帳から",
    p_kind: "notes",
    p_materials: { note_order: "old_first" },
    p_targets: { threads: "auto", x: "review" },
    p_x_link: "always",
    p_schedule: { weekdays: [1, 2, 3, 4, 5, 6, 7], time: "09:00", every_weeks: 1, start: "2026-11-01" },
    p_instructions: [],
    p_lead_hours: 24,
    p_consent: true,
    ...over,
  });
  if (error) throw error;
  await admin.from("auto_plans").update({ first_review: false }).eq("id", data);
  return data as string;
}

let day = 0;
async function dueRun(planId: string, projectId: string) {
  const { data, error } = await admin
    .from("auto_runs")
    .insert({ plan_id: planId, owner_id: aliceId, project_id: projectId, due_at: new Date(Date.now() + (20 + 24 * day++) * HOUR).toISOString(), generate_at: new Date(Date.now() - 60_000).toISOString() })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}
const note = (projectId: string, body: string) => alice.from("idea_notes").insert({ project_id: projectId, body });
const runOf = async (id: string) => (await admin.from("auto_runs").select("status, reason, reason_detail, post_id, material_ref").eq("id", id).single()).data!;
async function textsOf(postId: string) {
  const { data: post } = await admin.from("posts").select("body").eq("id", postId).single();
  const { data } = await admin.from("post_targets").select("id, sns, body_override").eq("post_id", postId);
  return Object.fromEntries(data!.map((t) => [t.sns, { id: t.id, text: t.body_override ?? post!.body }]));
}

beforeAll(async () => {
  ({ client: alice, userId: aliceId } = await signUpNewUser());
  await admin.from("legal_consents").insert({ user_id: aliceId, version: "2026-11-16", via: "signup" });
  threadsAccount = await saveConnectedAccount(admin, { ownerId: aliceId, sns: "threads", externalId: `th-${randomUUID()}`, displayName: "A", handle: "a", accessToken: "t", expiresAt: new Date("2099-01-01"), scopes: [] }, key);
  xAccount = await saveConnectedAccount(admin, { ownerId: aliceId, sns: "x", externalId: `x-${randomUUID()}`, displayName: "A", handle: "a", accessToken: "t", expiresAt: new Date("2099-01-01"), scopes: [] }, key);
  setAiBudgetTestScope({ scopeSelf: true, asOf: new Date("2100-01-01T00:00:00Z") });
});

afterEach(async () => {
  generator.mockClear();
  makeText = () => `今日のパンの話 ${++n} ${"いろはにほへとちりぬるを".slice(n % 5)}`;
  await admin.from("projects").delete().in("id", projects.splice(0));
});

afterAll(async () => {
  setAiBudgetTestScope(null);
  await admin.from("ai_usage").delete().eq("owner_id", aliceId);
  await deleteUser(aliceId);
  for (const table of ["auto_plans", "auto_runs", "short_links", "post_formats", "posts", "ai_usage"] as const) {
    const { count } = await admin.from(table).select("*", { count: "exact", head: true }).eq("owner_id", aliceId);
    expect(count).toBe(0);
  }
});

describe("X にリンクを付ける（always）", () => {
  it("X のプロフィールのリンクと同じリンク先を、X の本文の最後の行に付ける。リンクの分を引いて書かせ、送るときは投稿ごとの短縮リンクに置き換える", async () => {
    const p = await project({ profile: true, destination: true });
    await note(p, "週末だけのあんバターを始めました");
    const run = await dueRun(await plan(p), p);
    expect(await makeDueRuns(admin, deps(), new Date(), scopeOpts())).toEqual({ scheduled: 1 });
    // X だけ、リンクの分の 12 字を引いた字数で書かせる
    const input = generator.mock.calls[0][0];
    expect(X_LINK_RESERVE).toBe(12);
    expect(input.maxLength).toMatchObject({ x: 140 - 12, threads: 500 });

    const r = await runOf(run);
    expect(r.material_ref).toMatchObject({ x_link: "profile" });
    const t = await textsOf(r.post_id!);
    expect(t.x.text.endsWith(`\n${PROFILE_URL}`)).toBe(true);
    expect(t.threads.text).not.toContain("https://");
    // 投稿ごとの短縮リンク（X の配信先だけ）
    const links = (await admin.from("short_links").select("kind, sns, destination_url, post_target_id").eq("project_id", p).eq("kind", "post")).data!;
    expect(links).toEqual([{ kind: "post", sns: "x", destination_url: PROFILE_URL, post_target_id: t.x.id }]);

    // 承認したことにして送る: X には短縮リンクに置き換えた文が出る
    const { data: fp } = await admin.rpc("post_target_approval_fingerprint", { p_target_id: t.x.id });
    await admin.from("post_target_approvals").insert({ post_target_id: t.x.id, owner_id: aliceId, fingerprint: fp! });
    await admin.from("post_targets").update({ status: "pending" }).eq("id", t.x.id);
    await admin.from("posts").update({ planned_at: new Date(Date.now() - 60_000).toISOString(), status: "scheduled" }).eq("id", r.post_id!);
    const sent: string[] = [];
    const xAdapter: SnsAdapter = { sns: "x", publishText: vi.fn(async (_a, text: string) => (sent.push(text), { externalPostId: "x1", url: null })), deletePost: vi.fn() };
    const thAdapter: SnsAdapter = { sns: "threads", publishText: vi.fn(async () => ({ externalPostId: "t1", url: null })), deletePost: vi.fn() };
    const out = await publishDueTargets(admin, { adapters: { x: xAdapter, threads: thAdapter }, key, loadImages: async () => [] }, { postId: r.post_id! });
    expect(out.map((o) => [o.sns, o.result])).toContainEqual(["x", "published"]);
    expect(sent[0]).not.toContain(PROFILE_URL);
    expect(sent[0]).toMatch(new RegExp(`\\n${shortLinkBase().replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}/[A-Za-z0-9]{6,12}$`));
  });

  it("X のプロフィールのリンクがなければ、プロジェクトのリンク先の 1 つ目を付ける", async () => {
    const p = await project({ destination: true });
    await note(p, "食パンの焼き上がりは 11 時です");
    const run = await dueRun(await plan(p), p);
    await makeDueRuns(admin, deps(), new Date(), scopeOpts());
    const r = await runOf(run);
    expect(r.material_ref).toMatchObject({ x_link: "destination" });
    expect((await textsOf(r.post_id!)).x.text.endsWith(`\n${SHOP_URL}`)).toBe(true);
  });

  it("リンク先がなくなっていたら、付けずに作り、回に残す（字数も引かない）", async () => {
    const p = await project();
    await note(p, "リンク先のないお店");
    const run = await dueRun(await plan(p), p);
    await makeDueRuns(admin, deps(), new Date(), scopeOpts());
    expect(generator.mock.calls[0][0].maxLength).toMatchObject({ x: 140 });
    const r = await runOf(run);
    expect(r.material_ref).toMatchObject({ x_link: "none" });
    expect((await textsOf(r.post_id!)).x.text).not.toContain("https://");
    expect((await admin.from("short_links").select("id").eq("project_id", p).eq("kind", "post")).data).toHaveLength(0);
  });

  it("AI が書いた URL は X の本文から外し、付けるリンクは 1 つだけ", async () => {
    const p = await project({ destination: true });
    const run = await dueRun(await plan(p, { p_kind: "product", p_materials: {} }), p);
    makeText = () => `お店のページはこちら ${SHOP_URL} ${++n}`;
    await makeDueRuns(admin, deps(), new Date(), scopeOpts());
    expect(generator.mock.calls[0][0].material).toContain(X_NO_URL_NOTE);
    const t = await textsOf((await runOf(run)).post_id!);
    expect(t.x.text.split(SHOP_URL)).toHaveLength(2);
    expect(t.x.text.endsWith(`\n${SHOP_URL}`)).toBe(true);
    // Threads は、いままでどおり AI が書いた URL のまま
    expect(t.threads.text).toContain(SHOP_URL);
  });

  it("縮めてもリンクを付けると入らない文は、下書きに回して知らせる", async () => {
    const p = await project({ destination: true });
    await note(p, "長い話");
    const run = await dueRun(await plan(p, { p_targets: { x: "review" } }), p);
    makeText = () => `${"長い文です。".repeat(23)}${++n}`;
    await makeDueRuns(admin, deps(), new Date(), scopeOpts());
    const r = await runOf(run);
    expect(r.status).toBe("held");
    expect(r.reason).toBe("too_long");
    expect(r.reason_detail).toBe(X_LINK_TOO_LONG);
  });
});

describe("X にリンクを付けない（never）", () => {
  it("商品の紹介でも、X の本文に URL を入れない（AI に伝え、残ったら外す）。短縮リンクも作らない", async () => {
    const p = await project({ destination: true });
    const run = await dueRun(await plan(p, { p_kind: "product", p_materials: {}, p_x_link: "never" }), p);
    makeText = () => `お店のページはこちら ${SHOP_URL} ${++n}`;
    await makeDueRuns(admin, deps(), new Date(), scopeOpts());
    expect(generator.mock.calls[0][0].material).toContain(X_NO_URL_NOTE);
    expect(generator.mock.calls[0][0].maxLength).toMatchObject({ x: 140 });
    const r = await runOf(run);
    expect(r.material_ref).not.toHaveProperty("x_link");
    const t = await textsOf(r.post_id!);
    expect(t.x.text).not.toContain("https://");
    expect(t.x.text).toMatch(/^お店のページはこちら \d+$/);
    expect(t.threads.text).toContain(SHOP_URL);
    expect((await admin.from("short_links").select("id").eq("project_id", p).eq("kind", "post")).data).toHaveLength(0);
  });
});

describe("シリーズ（フォーマットの固定の文は変えず、変数をリンクの分を引いた字数に収める）", () => {
  // 固定の文 だけで 約 100 字。リンク 12 字を足すと、変数に使えるのは 28 字ほど
  const BODY = `${"あ".repeat(100)}\n{キーワード}`;
  const SERIES = { vars: [{ name: "キーワード", mode: "ai", instruction: "短い言葉", unique: true }] };
  const reply = (text: string) => ({ output: { proposals: [{ values: [{ name: "キーワード", text }], checks: [] }] }, stopReason: "end_turn", model: "claude-opus-5-5", usage });
  const seriesPlan = async (p: string, name: string) => {
    const formatId = await addFormat(alice, p, { name, body: BODY, series: SERIES });
    return plan(p, { p_name: name, p_kind: "series", p_materials: { format_id: formatId }, p_targets: { x: "review" } });
  };

  it("AI に字数を伝え、こえた案は作り直させる。収まった案で作り、最後の行にリンクを付ける", async () => {
    const p = await project({ destination: true });
    const run = await dueRun(await seriesPlan(p, "長いクイズ 1"), p);
    const call = vi.fn<CallFormatRound>().mockResolvedValueOnce(reply("い".repeat(40))).mockResolvedValueOnce(reply("みじかいことば"));
    await makeDueRuns(admin, deps({ callFormatRound: call }), new Date(), scopeOpts());
    expect(call).toHaveBeenCalledTimes(2);
    const first = JSON.stringify(call.mock.calls[0][0].messages);
    expect(first).toContain("# 字数");
    expect(first).toContain("最後の行に付くリンク");
    expect(JSON.stringify(call.mock.calls[1][0].messages)).toMatch(/字数の上限を \d+ 字こえます/);
    const r = await runOf(run);
    expect(r.status).toBe("scheduled");
    const x = (await textsOf(r.post_id!)).x.text;
    expect(x).toBe(`${"あ".repeat(100)}\nみじかいことば\n${SHOP_URL}`);
  });

  it("作り直しても収まらなければ、いちばん短い案で下書きに回して知らせる（フォーマットの文は縮めない）", async () => {
    const p = await project({ destination: true });
    const run = await dueRun(await seriesPlan(p, "長いクイズ 2"), p);
    const call = vi.fn<CallFormatRound>().mockResolvedValueOnce(reply("い".repeat(45))).mockResolvedValueOnce(reply("う".repeat(35))).mockResolvedValueOnce(reply("え".repeat(50)));
    await makeDueRuns(admin, deps({ callFormatRound: call }), new Date(), scopeOpts());
    expect(call).toHaveBeenCalledTimes(3);
    const r = await runOf(run);
    expect(r.status).toBe("held");
    expect(r.reason).toBe("too_long");
    expect(r.reason_detail).toBe(X_LINK_SERIES_TOO_LONG);
    expect(r.material_ref).toMatchObject({ over_by: expect.any(Number) });
    expect((await textsOf(r.post_id!)).x.text).toBe(`${"あ".repeat(100)}\n${"う".repeat(35)}\n${SHOP_URL}`);
  });
});
