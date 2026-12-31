// 成果を受け取る API（docs/design/outcome-api.md。20261206120000_outcome_api）の結合テスト:
// 受け口（POST /api/outcomes/v1/events）・キーの作成と取り消し・RLS と grant・上限・手で記録した成果との関係・目標の数え方。
// 利用者はこのファイルで作り、最後に消す（キー・合計・冪等キー・回数は、プロジェクトの削除で一緒に消える）
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
let current: TestClient;
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current }));
vi.mock("@/lib/supabase/admin", async () => ({
  createAdminClient: (await import("./helpers/supabase")).adminClient,
}));
vi.mock("@/lib/notify/operator", () => ({
  notifyOperatorOnce: vi.fn(async () => "logged"),
}));
import { POST, GET, OPTIONS } from "@/app/api/outcomes/v1/events/route";
import { saveOutcome } from "@/lib/metrics/actions";
import {
  deleteApiOutcomes,
  issueOutcomeKey,
  revokeOutcomeKey,
} from "@/lib/outcomes/actions";
import { loadOutcomeData } from "@/lib/outcomes/merge";
import { holdLockDuringFile } from "./helpers/lock";
import {
  adminClient,
  anonClient,
  deleteUser,
  signUpNewUser,
  type TestClient,
} from "./helpers/supabase";

const admin = adminClient();
// 全体の 1 日の数（outcome_api_global_daily）を、このファイルのあいだ押さえ、最後に撮る前の値へ戻す（共有のローカル DB に跡を残さない）
holdLockDuringFile("outcome-api-global");
let globalBefore: { day: string; events: number; calls: number } | null = null;
let alice: TestClient;
let bob: TestClient;
let aliceId: string;
let bobId: string;
let projectId: string;
let bobProjectId: string;
let key: string;
let code: string;

const jst = (d = new Date()) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(d);
const today = jst();
const ev = (over: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  type: "signup",
  occurred_at: new Date().toISOString(),
  ...over,
});
const post = (
  body: unknown,
  auth = `Bearer ${key}`,
  type = "application/json",
) =>
  POST(
    new Request("http://localhost/api/outcomes/v1/events", {
      method: "POST",
      headers: { authorization: auth, "content-type": type },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
const daily = async (pid = projectId) =>
  (
    await admin
      .from("outcome_events_daily")
      .select("day, event_type, source, campaign, count")
      .eq("project_id", pid)
  ).data ?? [];
const sum = async (type: string, pid = projectId) =>
  (await daily(pid))
    .filter((r) => r.event_type === type)
    .reduce((n, r) => n + r.count, 0);
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const issue = async (as: TestClient, pid: string, label = "") => {
  current = as;
  return issueOutcomeKey(pid, {}, form({ label }));
};

beforeAll(async () => {
  globalBefore = (
    await admin
      .from("outcome_api_global_daily")
      .select("day, events, calls")
      .eq("day", today)
      .maybeSingle()
  ).data;
  ({ client: alice, userId: aliceId } = await signUpNewUser());
  ({ client: bob, userId: bobId } = await signUpNewUser());
  projectId = (
    await alice
      .from("projects")
      .insert({ name: "家計簿アプリ", product_type: "web_service" })
      .select("id")
      .single()
  ).data!.id;
  bobProjectId = (
    await bob
      .from("projects")
      .insert({ name: "パン屋", product_type: "shop" })
      .select("id")
      .single()
  ).data!.id;
  const r = await issue(alice, projectId, "本番のサーバー");
  key = r.key!;
  code = `T${randomUUID().replace(/-/g, "").slice(0, 9)}`;
  const { error } = await admin
    .from("short_links")
    .insert({
      owner_id: aliceId,
      project_id: projectId,
      code,
      destination_url: "https://example.com/",
      kind: "custom",
      sns: "instagram",
    });
  if (error) throw error;
});

afterAll(async () => {
  if (globalBefore)
    await admin
      .from("outcome_api_global_daily")
      .update(globalBefore)
      .eq("day", today);
  else await admin.from("outcome_api_global_daily").delete().eq("day", today);
  await deleteUser(aliceId);
  await deleteUser(bobId);
  for (const pid of [projectId, bobProjectId]) {
    expect(
      (
        await admin
          .from("outcome_api_keys")
          .select("id", { count: "exact", head: true })
          .eq("project_id", pid)
      ).count,
    ).toBe(0);
    expect(
      (
        await admin
          .from("outcome_events_daily")
          .select("day", { count: "exact", head: true })
          .eq("project_id", pid)
      ).count,
    ).toBe(0);
    expect(
      (
        await admin
          .from("outcome_event_receipts")
          .select("id_hash", { count: "exact", head: true })
          .eq("project_id", pid)
      ).count,
    ).toBe(0);
  }
});

describe("キーを作る", () => {
  it("全文は 1 回だけ返し、DB にはハッシュと先頭 12 字だけを置く", async () => {
    expect(key).toMatch(/^ybm_live_/);
    const { data } = await admin
      .from("outcome_api_keys")
      .select("key_hash, prefix, label, owner_id")
      .eq("project_id", projectId)
      .single();
    expect(data).toMatchObject({
      prefix: key.slice(0, 12),
      label: "本番のサーバー",
      owner_id: aliceId,
    });
    expect(data!.key_hash).toBe(
      `\\x${createHash("sha256").update(key).digest("hex")}`,
    );
    expect(JSON.stringify(data)).not.toContain(key.slice(12));
  });

  it("使えるキーは 2 つまで。他人のプロジェクトには作れない", async () => {
    const second = await issue(alice, projectId, "予備");
    expect(second.key).toBeDefined();
    expect(await issue(alice, projectId)).toEqual({
      error: expect.stringContaining("2 つまで"),
    });
    expect(await issue(alice, bobProjectId)).toEqual({
      error: "プロジェクトが見つかりません。",
    });
    // 2 つ目は取り消して、あとのテストのために 1 つにしておく
    const { data: k2 } = await admin
      .from("outcome_api_keys")
      .select("id")
      .eq("prefix", second.key!.slice(0, 12))
      .single();
    current = alice;
    await revokeOutcomeKey(projectId, k2!.id);
    expect(
      (
        await admin
          .from("outcome_api_keys")
          .select("revoked_at")
          .eq("id", k2!.id)
          .single()
      ).data!.revoked_at,
    ).not.toBeNull();
  });
});

describe("RLS と grant", () => {
  it("本人は自分のキーを読めるが、key_hash は読めない。他人と anon は読めない", async () => {
    expect(
      (
        await alice
          .from("outcome_api_keys")
          .select("id, prefix")
          .eq("project_id", projectId)
      ).data!.length,
    ).toBeGreaterThan(0);
    expect(
      (
        await alice
          .from("outcome_api_keys")
          .select("key_hash")
          .eq("project_id", projectId)
      ).error,
    ).not.toBeNull();
    expect(
      (
        await bob
          .from("outcome_api_keys")
          .select("id")
          .eq("project_id", projectId)
      ).data,
    ).toEqual([]);
    expect(
      (await anonClient().from("outcome_api_keys").select("id")).data ?? [],
    ).toEqual([]);
  });

  it("キー・合計は、本人も直接は書けない（関数だけが書く）", async () => {
    const { error: e1 } = await alice
      .from("outcome_api_keys")
      .insert({
        project_id: projectId,
        owner_id: aliceId,
        key_hash: `\\x${"00".repeat(32)}`,
        prefix: "ybm_live_abc",
      });
    expect(e1).not.toBeNull();
    const { error: e2 } = await alice
      .from("outcome_events_daily")
      .insert({
        project_id: projectId,
        owner_id: aliceId,
        day: today,
        event_type: "signup",
        count: 100,
      });
    expect(e2).not.toBeNull();
    const { error: e3 } = await alice
      .from("outcome_api_keys")
      .update({ revoked_at: null })
      .eq("project_id", projectId)
      .select("id");
    expect(e3).not.toBeNull();
  });

  it("冪等キー・回数・全体の数は、利用者には見えない", async () => {
    expect(
      (await alice.from("outcome_api_owner_daily" as never).select("*")).error,
    ).not.toBeNull();
    for (const t of [
      "outcome_event_receipts",
      "outcome_api_usage",
      "outcome_api_global_daily",
    ] as const) {
      const { data, error } = await alice.from(t).select("*").limit(1);
      expect(error ?? data?.length === 0, t).toBeTruthy();
      if (!error) expect(data).toEqual([]);
    }
  });

  it("受け取る・作る関数は、利用者からは呼べない", async () => {
    expect(
      (
        await alice.rpc("record_outcome_events", {
          p_key_hash: `\\x${"00".repeat(32)}`,
          p_events: [],
        })
      ).error,
    ).not.toBeNull();
    expect(
      (
        await alice.rpc("issue_outcome_api_key", {
          p_owner_id: aliceId,
          p_project_id: projectId,
          p_key_hash: `\\x${"11".repeat(32)}`,
          p_prefix: "ybm_live_abc",
          p_label: "",
        })
      ).error,
    ).not.toBeNull();
    expect(
      (
        await anonClient().rpc("record_outcome_events", {
          p_key_hash: `\\x${"00".repeat(32)}`,
          p_events: [],
        })
      ).error,
    ).not.toBeNull();
    // 古いものを消す関数は、ジョブ（pg_cron）からだけ
    expect((await admin.rpc("prune_outcome_api")).error).not.toBeNull();
  });

  it("他人のキーは取り消せない。届いた数の集計は本人のプロジェクトだけ", async () => {
    const { data: k } = await admin
      .from("outcome_api_keys")
      .select("id")
      .eq("project_id", projectId)
      .is("revoked_at", null)
      .single();
    expect(
      (await bob.rpc("revoke_outcome_api_key", { p_key_id: k!.id })).data,
    ).toBe(false);
    expect(
      (
        await admin
          .from("outcome_api_keys")
          .select("revoked_at")
          .eq("id", k!.id)
          .single()
      ).data!.revoked_at,
    ).toBeNull();
    expect(
      (await bob.rpc("outcome_api_usage_summary", { p_project_id: projectId }))
        .data,
    ).toBeNull();
  });
});

describe("受け口", () => {
  it("受けた件数と二重の件数だけを返す。同じ id は 1 回しか数えない", async () => {
    const id = randomUUID();
    const r1 = await post({ events: [ev({ id, count: 2 })] });
    expect(r1.status).toBe(200);
    expect(await r1.json()).toEqual({ accepted: 1, duplicate: 0 });
    const r2 = await post({
      events: [ev({ id, count: 2 }), ev({ type: "subscribe" })],
    });
    expect(await r2.json()).toEqual({ accepted: 1, duplicate: 1 });
    expect(await sum("signup")).toBe(2);
    expect(await sum("subscribe")).toBe(1);
    expect(r1.headers.get("access-control-allow-origin")).toBeNull();
    const { data } = await admin
      .from("outcome_api_keys")
      .select("last_used_at")
      .eq("project_id", projectId)
      .is("revoked_at", null)
      .single();
    expect(data!.last_used_at).not.toBeNull();
  });

  it("日は日本時間で区切る。SNS の名前はそのまま、短縮リンクのコードはそのプロジェクトのものだけ残す", async () => {
    await post({
      events: [
        ev({
          occurred_at: `${today}T00:30:00+09:00`,
          utm_source: "instagram",
          utm_campaign: code,
        }),
        ev({ utm_source: "x", utm_campaign: "ZZZZ9999" }),
      ],
    });
    const rows = await daily();
    expect(rows).toContainEqual({
      day: today,
      event_type: "signup",
      source: "instagram",
      campaign: code,
      count: 1,
    });
    expect(rows).toContainEqual({
      day: today,
      event_type: "signup",
      source: "x",
      campaign: "",
      count: 1,
    });
  });

  it("キーがない・形が違う・取り消し済みは、どれも同じ 401（DB に何も書かない）", async () => {
    const before = await sum("signup");
    const { data: revoked } = await admin
      .from("outcome_api_keys")
      .select("prefix")
      .eq("project_id", projectId)
      .not("revoked_at", "is", null)
      .limit(1);
    expect(revoked?.length).toBe(1);
    const bodies = await Promise.all(
      [
        post({ events: [ev()] }, ""),
        post({ events: [ev()] }, "Bearer nope"),
        post({ events: [ev()] }, `Bearer ybm_live_${"A".repeat(43)}`),
      ].map(async (p) => {
        const r = await p;
        return [r.status, await r.json()];
      }),
    );
    expect(bodies).toEqual([
      [401, { error: "unauthorized" }],
      [401, { error: "unauthorized" }],
      [401, { error: "unauthorized" }],
    ]);
    expect(await sum("signup")).toBe(before);
  });

  it("知らない項目・@・範囲の外の日時・形の違う本文は 400 で、何も数えず、断った数に入る", async () => {
    const before = await sum("signup");
    const cases = [
      { events: [ev({ email: "a@example.com" })] },
      { events: [ev({ user_id: "u-123" })] },
      {
        events: [
          ev({ occurred_at: new Date(Date.now() + 10 * 60_000).toISOString() }),
        ],
      },
      {
        events: [
          ev({
            occurred_at: new Date(Date.now() - 9 * 86_400_000).toISOString(),
          }),
        ],
      },
      { events: [ev({ type: "purchase" })] },
      "{not json",
    ];
    for (const c of cases)
      expect((await post(c)).status, JSON.stringify(c)).toBe(400);
    expect(
      await (await post({ events: [ev({ user_id: "u" })] })).json(),
    ).toMatchObject({ error: "invalid_event", index: 0, field: "user_id" });
    expect(await sum("signup")).toBe(before);
    const s = (
      await alice.rpc("outcome_api_usage_summary", { p_project_id: projectId })
    ).data as { today: { rejected: Record<string, number> } };
    expect(s.today.rejected.invalid).toBeGreaterThanOrEqual(cases.length);
  });

  it("JSON 以外は 415、16 KB をこえる本文は 413、POST 以外は 405（許可のヘッダーなし）", async () => {
    expect(
      (await post({ events: [ev()] }, `Bearer ${key}`, "text/plain")).status,
    ).toBe(415);
    expect(
      (
        await post(
          JSON.stringify({ events: [ev({ pad: "x".repeat(17_000) })] }),
        )
      ).status,
    ).toBe(413);
    const g = await GET();
    expect(g.status).toBe(405);
    const o = await OPTIONS();
    expect(o.status).toBe(405);
    expect(o.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("上限", () => {
  it("キーごとに 1 分 60 回。こえると 429 と Retry-After。断った分は全体の数に入れない", async () => {
    const { key: k } = await issue(alice, projectId, "上限のテスト");
    expect(k).toBeDefined();
    const auth = `Bearer ${k}`;
    // 分の切り替わりをまたがないよう、分の始まりに近いときは待つ
    const sec = new Date().getUTCSeconds();
    if (sec > 40) await new Promise((r) => setTimeout(r, (61 - sec) * 1000));
    const { data: g0 } = await admin
      .from("outcome_api_global_daily")
      .select("calls")
      .eq("day", today)
      .maybeSingle();
    let okCalls = 0;
    for (let i = 0; i < 60; i++) {
      const r = await post({ events: [ev({ type: "subscribe" })] }, auth);
      if (r.status === 200) okCalls++;
    }
    const over = await post({ events: [ev({ type: "subscribe" })] }, auth);
    expect(over.status).toBe(429);
    expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0);
    const { data: g1 } = await admin
      .from("outcome_api_global_daily")
      .select("calls")
      .eq("day", today)
      .maybeSingle();
    // ほかのテストが同じ日に受けた分は増えうるので、少なくとも 61 回目は数えていないことを見る
    expect(okCalls).toBe(60);
    expect((g1?.calls ?? 0) - (g0?.calls ?? 0)).toBeGreaterThanOrEqual(60);
    const { data: kk } = await admin
      .from("outcome_api_keys")
      .select("id")
      .eq("prefix", k!.slice(0, 12))
      .single();
    current = alice;
    await revokeOutcomeKey(projectId, kk!.id);
  }, 120_000);

  it("1 日の上限は利用者ごと。キーを使えなくして作り直しても、数は 0 に戻らない", async () => {
    const owner = () =>
      admin
        .from("outcome_api_owner_daily")
        .select("calls, events, keys_issued")
        .eq("owner_id", aliceId)
        .eq("day", today)
        .single();
    const { data: o0 } = await owner();
    // 今日の回数を上限まで進める（alice はこのファイルで作った利用者）
    await admin
      .from("outcome_api_owner_daily")
      .update({ calls: 2000 })
      .eq("owner_id", aliceId)
      .eq("day", today);
    try {
      const { key: k } = await issue(alice, projectId, "作り直し");
      const r1 = await post({ events: [ev()] }, `Bearer ${k}`);
      expect(r1.status).toBe(429);
      const { data: kk } = await admin
        .from("outcome_api_keys")
        .select("id")
        .eq("prefix", k!.slice(0, 12))
        .single();
      current = alice;
      await revokeOutcomeKey(projectId, kk!.id);
      const { key: k2 } = await issue(alice, projectId, "作り直し 2");
      expect((await post({ events: [ev()] }, `Bearer ${k2}`)).status).toBe(429);
      const { data: kk2 } = await admin
        .from("outcome_api_keys")
        .select("id")
        .eq("prefix", k2!.slice(0, 12))
        .single();
      current = alice;
      await revokeOutcomeKey(projectId, kk2!.id);
    } finally {
      const { data: o1 } = await owner();
      await admin
        .from("outcome_api_owner_daily")
        .update({ calls: o0!.calls + (o1!.calls - 2000) })
        .eq("owner_id", aliceId)
        .eq("day", today);
    }
  });

  it("キーを作れるのは、利用者ごとに 1 日 5 つまで（使えなくしたキーも数える）", async () => {
    const { data: o0 } = await admin
      .from("outcome_api_owner_daily")
      .select("keys_issued")
      .eq("owner_id", aliceId)
      .eq("day", today)
      .single();
    expect(o0!.keys_issued).toBeGreaterThanOrEqual(4);
    await admin
      .from("outcome_api_owner_daily")
      .update({ keys_issued: 5 })
      .eq("owner_id", aliceId)
      .eq("day", today);
    try {
      expect(await issue(alice, projectId)).toEqual({
        error: expect.stringContaining("1 日 5 つまで"),
      });
    } finally {
      await admin
        .from("outcome_api_owner_daily")
        .update({ keys_issued: o0!.keys_issued })
        .eq("owner_id", aliceId)
        .eq("day", today);
    }
  });

  it("全体の上限に届くと 503 で、何も数えない（全体の数を一時的に変える。ロックはファイルのあいだ持っている）", async () => {
    const { data: before } = await admin
      .from("outcome_api_global_daily")
      .select("events, calls")
      .eq("day", today)
      .maybeSingle();
    try {
      await admin
        .from("outcome_api_global_daily")
        .upsert({ day: today, events: 100_000, calls: before?.calls ?? 0 });
      const n = await sum("subscribe");
      const r = await post({ events: [ev({ type: "subscribe" })] });
      expect(r.status).toBe(503);
      expect(await sum("subscribe")).toBe(n);
    } finally {
      // 元に戻す（このファイルのほかは全体の数を触らない。ロックの間は、このテストの呼び出しだけ）
      if (before)
        await admin
          .from("outcome_api_global_daily")
          .update(before)
          .eq("day", today);
      else
        await admin.from("outcome_api_global_daily").delete().eq("day", today);
    }
  });
});

describe("手で記録した成果との関係（種類ごとにどちらか一方）", () => {
  it("API で signup が届いた種類は手では記録できず、合計は API の分だけ。subscribe は合計に入れない", async () => {
    current = alice;
    // 先に手で入れた予約は数え続ける
    expect(
      await saveOutcome(
        projectId,
        {},
        form({ day: today, action: "booking", count: "2" }),
      ),
    ).toEqual({ ok: true });
    expect(
      await saveOutcome(
        projectId,
        {},
        form({ day: today, action: "signup", count: "9" }),
      ),
    ).toEqual({ error: expect.stringContaining("自動で届く設定になっています") });
    const d = await loadOutcomeData(alice, projectId, today);
    expect(d.autoTypes).toEqual(["signup", "subscribe"]);
    const apiSignups = await sum("signup");
    expect(d.combined.reduce((n, r) => n + r.value, 0)).toBe(apiSignups + 2);
    const g = await alice.rpc("goal_metric_total", {
      p_project_id: projectId,
      p_metric: "outcomes",
      p_action: "signup",
      p_sns: null as never,
      p_from: today,
      p_to: today,
    });
    expect(Number(g.data![0].value)).toBe(apiSignups);
  });

  it("API の分を種類ごとに削除すると、手で記録に戻る（目標の数も手で入れた分になる）", async () => {
    // 手で入れていた signup の行（API が届く前のもの）を作っておく
    await admin
      .from("project_outcomes_daily")
      .insert({
        project_id: projectId,
        owner_id: aliceId,
        day: today,
        action: "signup",
        count: 5,
      });
    // 他人は消せない（RLS で 0 行になる）
    current = bob;
    expect(await deleteApiOutcomes(projectId, "signup")).toEqual({ ok: true });
    expect(await sum("signup")).toBeGreaterThan(0);
    current = alice;
    expect(await deleteApiOutcomes(projectId, "signup")).toEqual({ ok: true });
    expect(await sum("signup")).toBe(0);
    const d = await loadOutcomeData(alice, projectId, today);
    expect(d.autoTypes).toEqual(["subscribe"]);
    expect(d.combined.reduce((n, r) => n + r.value, 0)).toBe(5 + 2);
    expect(
      await saveOutcome(
        projectId,
        {},
        form({ day: today, action: "signup", count: "6" }),
      ),
    ).toEqual({ ok: true });
    const g = await alice.rpc("goal_metric_total", {
      p_project_id: projectId,
      p_metric: "outcomes",
      p_action: "signup",
      p_sns: null as never,
      p_from: today,
      p_to: today,
    });
    expect(Number(g.data![0].value)).toBe(6);
    expect(await deleteApiOutcomes(projectId, "purchase")).toEqual({
      error: "入力の形式が正しくありません。",
    });
  });

  it("goal_metric_total のほかの数（posts・link_clicks）は、成果の変更に左右されない", async () => {
    const before = await Promise.all(
      ["posts", "link_clicks"].map((m) =>
        alice.rpc("goal_metric_total", {
          p_project_id: projectId,
          p_metric: m,
          p_action: null as never,
          p_sns: null as never,
          p_from: today,
          p_to: today,
        }),
      ),
    );
    await post({ events: [ev()] });
    const after = await Promise.all(
      ["posts", "link_clicks"].map((m) =>
        alice.rpc("goal_metric_total", {
          p_project_id: projectId,
          p_metric: m,
          p_action: null as never,
          p_sns: null as never,
          p_from: today,
          p_to: today,
        }),
      ),
    );
    expect(after.map((r) => r.data)).toEqual(before.map((r) => r.data));
    expect(before.every((r) => !r.error)).toBe(true);
  });
});
