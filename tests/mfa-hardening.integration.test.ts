// 2 段階認証の補強（docs/architecture.md の 4.86。supabase/migrations/20261213100000_mfa_hardening.sql）。
// ローカルの Supabase に本物の利用者と session を作り、Auth の hook（private.mfa_token_hook）・失敗の数え方・5 分ごとのジョブを確かめる
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { aalOf, registerFactor, sessionIdOf, verifyLikeYabumi } from "./helpers/mfa";
import { adminClient, anonClient, clientOf, deleteUser, signUpNewUser, type TestClient } from "./helpers/supabase";
import { totpCode } from "./helpers/totp";

vi.mock("server-only", () => ({}));
process.env.SUPABASE_SECRET_KEY ??= process.env.SUPABASE_TEST_SECRET_KEY;
const { runSecurityJob } = await import("@/lib/auth/security-job");

const admin = adminClient();
const users: string[] = [];

// hook の倒し方は、関数を supabase_auth_admin で直接呼んで確かめる（ローカルの DB のコンテナに psql で入る）
function callHook(event: object): { claims?: { aal?: string }; error?: { http_code: number; message: string } } {
  // Auth と同じロール（supabase_auth_admin）で呼ぶ。ローカルの DB の既定のパスワード（postgres）
  const sql = `select private.mfa_token_hook('${JSON.stringify(event).replace(/'/g, "''")}'::jsonb);`;
  const out = execFileSync("docker", ["exec", "-e", "PGPASSWORD=postgres", "supabase_db_yabumi", "psql", "-h", "127.0.0.1", "-U", "supabase_auth_admin", "-d", "postgres", "-At", "-c", sql]).toString().trim();
  return JSON.parse(out);
}

async function newUser(): Promise<{ userId: string; client: TestClient; email: string }> {
  const { userId } = await signUpNewUser();
  users.push(userId);
  const client = clientOf(userId);
  const email = (await client.auth.getUser()).data.user!.email!;
  return { userId, client, email };
}

// 2 段階認証を yabumi と同じ手順で有効にした人
async function mfaUser() {
  const u = await newUser();
  const { data: f, error } = await u.client.auth.mfa.enroll({ factorType: "totp", friendlyName: "テスト" });
  if (error) throw error;
  await registerFactor(u.userId, f.id);
  const { error: verifyError } = await verifyLikeYabumi(u.client, u.userId, f.id, totpCode(f.totp.secret));
  if (verifyError) throw verifyError;
  return { ...u, factorId: f.id, secret: f.totp.secret };
}

// パスワードのあとの状態（aal1）の session を、もう 1 つ作る
async function aal1Client(email: string): Promise<TestClient> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  const c = anonClient();
  const { error: verifyError } = await c.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: "magiclink" });
  if (verifyError) throw verifyError;
  return c;
}

async function guardOf(userId: string) {
  const { data } = await admin.from("mfa_guard").select("*").eq("user_id", userId).maybeSingle();
  return data;
}

async function accessToken(c: TestClient): Promise<string> {
  return (await c.auth.getSession()).data.session!.access_token;
}

afterAll(async () => {
  for (const id of users) await deleteUser(id);
});

describe("Auth の hook（6 桁で aal2 に上がるトークン）", () => {
  let u: Awaited<ReturnType<typeof mfaUser>>;
  beforeAll(async () => {
    u = await mfaUser();
  }, 60_000);

  it("yabumi の通行券があれば aal2 になり、通行券は使い切る", async () => {
    expect(aalOf(await accessToken(u.client))).toBe("aal2");
    expect((await guardOf(u.userId))?.pass_session_id).toBeNull();
  });

  it("パスワードのログインと更新は、そのまま出す", async () => {
    const c = await aal1Client(u.email);
    expect(aalOf(await accessToken(c))).toBe("aal1");
    const refreshed = await u.client.auth.refreshSession();
    expect(refreshed.error).toBeNull();
    expect(aalOf(refreshed.data.session!.access_token)).toBe("aal2");
  });

  it("ほかの session の通行券では aal2 にならない", async () => {
    const attacker = await aal1Client(u.email);
    // 本人の session に通行券を置いても、攻撃者の session では使えない
    await admin.rpc("mfa_attempt_begin", { p_user_id: u.userId, p_session_id: sessionIdOf(await accessToken(u.client)) });
    const { data, error } = await attacker.auth.mfa.challengeAndVerify({ factorId: u.factorId, code: totpCode(u.secret, Date.now() + 30_000) });
    expect(error).toBeNull();
    expect(aalOf(data!.access_token)).toBe("aal1");
    await admin.from("mfa_guard").update({ locked_until: null, lock_mail_pending: false, pass_session_id: null }).eq("user_id", u.userId);
    await admin.from("mfa_poisoned_sessions").delete().eq("user_id", u.userId);
  });

  it("Auth の API を直接呼んで当てても aal1 のまま。15 分止め、メールを待ちにし、その session は更新しても aal1・DB は 401・ジョブがログアウトさせる", async () => {
    const attacker = await aal1Client(u.email);
    const before = Date.now();
    const { data, error } = await attacker.auth.mfa.challengeAndVerify({ factorId: u.factorId, code: totpCode(u.secret, Date.now() - 30_000) });
    expect(error).toBeNull();
    expect(aalOf(data!.access_token)).toBe("aal1");
    const g = await guardOf(u.userId);
    expect(g?.lock_reason).toBe("direct");
    expect(g?.lock_mail_pending).toBe(true);
    expect(new Date(g!.locked_until!).getTime()).toBeGreaterThan(before + 14 * 60_000);
    // 止めている間は、yabumi の画面からも確かめない
    const begin = await admin.rpc("mfa_attempt_begin", { p_user_id: u.userId, p_session_id: sessionIdOf(data!.access_token) });
    expect(begin.data).not.toBeNull();
    // 更新しても aal1。DB は 401
    const refreshed = await attacker.auth.refreshSession();
    expect(aalOf(refreshed.data.session!.access_token)).toBe("aal1");
    expect((await attacker.from("projects").select("id")).status).toBe(401);
    // ジョブ: メールを 1 通（本人あて）・悪い session を消す
    const send = vi.fn(async () => "sent" as const);
    const result = await runSecurityJob(admin, { send });
    expect(send).toHaveBeenCalledWith(u.email, expect.objectContaining({ kind: "mfa_locked", reason: "direct" }));
    expect(result.sessions).toBeGreaterThanOrEqual(1);
    expect((await attacker.auth.refreshSession()).error).not.toBeNull();
    expect((await guardOf(u.userId))?.lock_mail_pending).toBe(false);
    // 本人の aal2 の session は、そのまま使える
    expect((await u.client.from("projects").select("id")).status).toBe(200);
  }, 60_000);
});

describe("hook の倒し方（関数を直接呼ぶ）", () => {
  const claims = { aal: "aal2", session_id: "not-a-uuid", sub: "x" };
  it("パスワード・更新は、調べるのに失敗してもそのまま出す", () => {
    expect(callHook({ authentication_method: "password", user_id: "not-a-uuid", claims })).toEqual({ claims });
    expect(callHook({ authentication_method: "token_refresh", user_id: "not-a-uuid", claims })).toEqual({ claims });
  });
  it("6 桁（totp）は、調べるのに失敗したら出さない（403）", () => {
    const res = callHook({ authentication_method: "totp", user_id: "not-a-uuid", claims });
    expect(res.claims).toBeUndefined();
    expect(res.error).toEqual({ http_code: 403, message: "mfa_check_failed" });
  });
});

describe("6 桁の失敗の数え方（mfa_attempt_begin / end）", () => {
  // 画面と同じく、確かめる前に begin、確かめたあとに end
  async function attempt(userId: string, sid: string, result: "ok" | "fail" | "void") {
    const begin = await admin.rpc("mfa_attempt_begin", { p_user_id: userId, p_session_id: sid });
    if (begin.error) throw begin.error;
    if (begin.data) return { refused: begin.data as string };
    const end = await admin.rpc("mfa_attempt_end", { p_user_id: userId, p_result: result });
    if (end.error) throw end.error;
    return end.data?.[0];
  }

  it("続けて 5 回間違えると 15 分止める。成功すると数え直す", async () => {
    const { userId } = await newUser();
    const sid = crypto.randomUUID();
    for (let i = 1; i <= 4; i++) expect(await attempt(userId, sid, "fail")).toMatchObject({ newly_locked: false });
    await attempt(userId, sid, "ok");
    expect(await guardOf(userId)).toMatchObject({ fail_streak: 0, fail_day_count: 4 });
    let last;
    for (let i = 1; i <= 5; i++) last = await attempt(userId, sid, "fail");
    expect(last).toMatchObject({ newly_locked: true, reason: "streak" });
    const until = (last as { locked_until: string }).locked_until;
    const minutes = (new Date(until).getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThanOrEqual(15);
    const begin = await admin.rpc("mfa_attempt_begin", { p_user_id: userId, p_session_id: sid });
    expect(begin.data).toBe(until);
    expect((await guardOf(userId))?.pass_session_id).toBeNull();
  });

  it("日本の 1 日で 20 回間違えると、翌日の 0 時（日本時間）まで止める", async () => {
    const { userId } = await newUser();
    const sid = crypto.randomUUID();
    let last;
    for (let i = 1; i <= 20; i++) {
      last = await attempt(userId, sid, "fail");
      // 続けての 5 回の止める時間を飛ばして、1 日の数だけを見る
      if (i % 5 === 0 && i < 20) await admin.from("mfa_guard").update({ locked_until: null }).eq("user_id", userId);
    }
    expect(last).toMatchObject({ newly_locked: true, reason: "daily" });
    const until = new Date((last as { locked_until: string }).locked_until);
    const jst = new Date(until.getTime() + 9 * 3600_000);
    expect([jst.getUTCHours(), jst.getUTCMinutes(), jst.getUTCSeconds()]).toEqual([0, 0, 0]);
    expect(until.getTime()).toBeGreaterThan(Date.now());
    expect(until.getTime() - Date.now()).toBeLessThanOrEqual(24 * 3600_000);
  });

  it("同時にいくつ送っても、確かめられるのは上限の 5 回まで（先に数える）", async () => {
    const { userId } = await newUser();
    const sid = crypto.randomUUID();
    const begins = await Promise.all(Array.from({ length: 12 }, () => admin.rpc("mfa_attempt_begin", { p_user_id: userId, p_session_id: sid })));
    expect(begins.every((b) => !b.error)).toBe(true);
    expect(begins.filter((b) => b.data === null)).toHaveLength(5);
    const ends = await Promise.all(Array.from({ length: 5 }, () => admin.rpc("mfa_attempt_end", { p_user_id: userId, p_result: "fail" })));
    expect(ends.filter((e) => e.data?.[0]?.newly_locked)).toHaveLength(1);
    const g = await guardOf(userId);
    expect(new Date(g!.locked_until!).getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
    expect(g?.pass_session_id).toBeNull();
  });

  it("6 桁と関係なく終わったとき（void）は、数を戻して通行券を消す", async () => {
    const { userId } = await newUser();
    const sid = crypto.randomUUID();
    await attempt(userId, sid, "fail");
    await admin.rpc("mfa_attempt_begin", { p_user_id: userId, p_session_id: sid });
    expect(await guardOf(userId)).toMatchObject({ fail_streak: 2, fail_day_count: 2, pass_session_id: sid });
    await admin.rpc("mfa_attempt_end", { p_user_id: userId, p_result: "void" });
    expect(await guardOf(userId)).toMatchObject({ fail_streak: 1, fail_day_count: 1, pass_session_id: null, pass_expires_at: null });
    expect((await admin.rpc("mfa_attempt_end", { p_user_id: userId, p_result: "maybe" })).error).not.toBeNull();
  });

  it("途中で終わった分（end が呼ばれず、通行券も切れた）で上限に達していたら、断り続けずにふつうに止める", async () => {
    const { userId } = await newUser();
    const sid = crypto.randomUUID();
    for (let i = 1; i <= 5; i++) await admin.rpc("mfa_attempt_begin", { p_user_id: userId, p_session_id: sid });
    // 確かめている途中: 通行券の切れる時刻まで断る（短い）
    const busy = await admin.rpc("mfa_attempt_begin", { p_user_id: userId, p_session_id: sid });
    expect(new Date(busy.data!).getTime() - Date.now()).toBeLessThanOrEqual(15_000);
    // 通行券が切れた: 15 分止める（続けての数は 0 に戻る）
    await admin.from("mfa_guard").update({ pass_expires_at: new Date(Date.now() - 1000).toISOString() }).eq("user_id", userId);
    const settled = await admin.rpc("mfa_attempt_begin", { p_user_id: userId, p_session_id: sid });
    expect(new Date(settled.data!).getTime() - Date.now()).toBeGreaterThan(14 * 60_000);
    expect(await guardOf(userId)).toMatchObject({ fail_streak: 0, lock_reason: "streak", pass_session_id: null });
    // 止める時間がすぎたら、また試せる
    await admin.from("mfa_guard").update({ locked_until: new Date(Date.now() - 1000).toISOString() }).eq("user_id", userId);
    expect((await admin.rpc("mfa_attempt_begin", { p_user_id: userId, p_session_id: sid })).data).toBeNull();
  });
});

describe("yabumi を通さずに登録した認証アプリ", () => {
  it("確認まで済んでも aal1 のまま。ジョブが外す", async () => {
    const u = await newUser();
    const { data: f } = await u.client.auth.mfa.enroll({ factorType: "totp", friendlyName: "直接" });
    const { data, error } = await u.client.auth.mfa.challengeAndVerify({ factorId: f!.id, code: totpCode(f!.totp.secret) });
    expect(error).toBeNull();
    expect(aalOf(data!.access_token)).toBe("aal1");
    const result = await runSecurityJob(admin, { send: async () => "sent" });
    expect(result.factors).toBeGreaterThanOrEqual(1);
    const { data: factors } = await admin.auth.admin.mfa.listFactors({ userId: u.userId });
    expect(factors?.factors ?? []).toHaveLength(0);
  }, 60_000);

  it("yabumi から登録した認証アプリは外さない", async () => {
    const u = await mfaUser();
    await runSecurityJob(admin, { send: async () => "sent" });
    const { data: factors } = await admin.auth.admin.mfa.listFactors({ userId: u.userId });
    expect(factors?.factors.map((f) => f.id)).toEqual([u.factorId]);
  }, 60_000);
});

describe("新しいテーブルは、利用者から読めない・書けない", () => {
  it.each(["mfa_guard", "known_devices", "mfa_poisoned_sessions", "mfa_known_factors"] as const)("%s", async (table) => {
    const u = await newUser();
    await admin.rpc("mfa_attempt_begin", { p_user_id: u.userId, p_session_id: crypto.randomUUID() });
    const read = await u.client.from(table).select("*");
    expect(read.error).not.toBeNull();
    expect(read.data).toBeNull();
    const write = await u.client.from(table).insert({ user_id: u.userId } as never);
    expect(write.error).not.toBeNull();
    expect((await anonClient().from(table).select("*")).data).toBeNull();
  });
  it("数える関数・ジョブの関数は、利用者から呼べない", async () => {
    const u = await newUser();
    expect((await u.client.rpc("mfa_attempt_begin", { p_user_id: u.userId, p_session_id: crypto.randomUUID() })).error).not.toBeNull();
    expect((await u.client.rpc("mfa_attempt_end", { p_user_id: u.userId, p_result: "ok" })).error).not.toBeNull();
    expect((await u.client.rpc("mfa_lock_mails_claim")).error).not.toBeNull();
    expect((await u.client.rpc("mfa_poisoned_sessions_sweep")).error).not.toBeNull();
    expect((await u.client.rpc("mfa_foreign_factors")).error).not.toBeNull();
  });
  it("付け忘れが無い（mfa_required・RLS）", async () => {
    expect((await admin.rpc("mfa_guard_gaps")).data).toEqual([]);
  });
});

