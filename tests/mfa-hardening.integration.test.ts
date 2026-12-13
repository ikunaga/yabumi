// 2 段階認証の補強（docs/architecture.md の 4.86。supabase/migrations/20261213100000_mfa_hardening.sql）。
// ローカルの Supabase に本物の利用者と session を作り、DB の中の 6 桁の確かめ（mfa_attempt）・通行券・Auth の hook（private.mfa_token_hook）・
// 5 分ごとのジョブを確かめる
import { execFileSync, spawn } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { aalOf, forgetCounter, registerFactor, sessionIdOf, verifyLikeYabumi } from "./helpers/mfa";
import { adminClient, anonClient, clientOf, deleteUser, signUpNewUser, type TestClient } from "./helpers/supabase";
import { totpCode, wrongTotpCode } from "./helpers/totp";

vi.mock("server-only", () => ({}));
process.env.SUPABASE_SECRET_KEY ??= process.env.SUPABASE_TEST_SECRET_KEY;
const { runSecurityJob } = await import("@/lib/auth/security-job");

const admin = adminClient();
const users: string[] = [];
const quietJob = { send: async () => "sent" as const, notifyOperator: async () => "skipped" as const };

// ローカルの DB のコンテナに psql で入る。role で、Auth（supabase_auth_admin）・マイグレーションのロール（postgres）として呼ぶ
function psql(sql: string, role: "supabase_auth_admin" | "postgres" = "postgres"): string {
  return execFileSync("docker", ["exec", "-e", "PGPASSWORD=postgres", "supabase_db_yabumi", "psql", "-h", "127.0.0.1", "-U", role, "-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql], { stdio: ["ignore", "pipe", "pipe"] })
    .toString()
    .trim();
}

function callHook(event: object): { claims?: { aal?: string }; error?: { http_code: number; message: string } } {
  return JSON.parse(psql(`select private.mfa_token_hook('${JSON.stringify(event).replace(/'/g, "''")}'::jsonb);`, "supabase_auth_admin"));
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

async function passesOf(userId: string) {
  const { data } = await admin.from("mfa_passes").select("*").eq("user_id", userId);
  return data ?? [];
}

async function accessToken(c: TestClient): Promise<string> {
  return (await c.auth.getSession()).data.session!.access_token;
}

async function attempt(userId: string, sessionId: string, factorIds: string[], code: string) {
  const { data, error } = await admin.rpc("mfa_attempt", { p_user_id: userId, p_session_id: sessionId, p_factor_ids: factorIds, p_code: code });
  if (error) throw error;
  return data![0];
}

async function unlock(userId: string) {
  await admin.from("mfa_guard").update({ locked_until: null, lock_reason: null, lock_mail_pending: false, fail_streak: 0 }).eq("user_id", userId);
  await admin.from("mfa_poisoned_sessions").delete().eq("user_id", userId);
}

afterAll(async () => {
  for (const id of users) await deleteUser(id);
});

describe("TOTP の計算（Supabase の Auth と同じ: SHA-1・6 桁・30 秒）", () => {
  // RFC 6238 の付録 B（SHA-1 の鍵 "12345678901234567890"）。8 桁の下 6 桁
  const RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
    [20000000000, "353130"],
  ])("RFC 6238 のテストベクトル: %i 秒 → %s", (seconds, code) => {
    expect(psql(`select private.mfa_totp('${RFC_SECRET}', ${Math.floor(seconds / 30)});`)).toBe(code);
  });
  it("テスト用の計算（Node）と同じ数字になる", () => {
    const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    const at = Date.now();
    expect(psql(`select private.mfa_totp('${secret}', ${Math.floor(at / 1000 / 30)});`)).toBe(totpCode(secret, at));
  });
  it("base32 でない鍵は null（例外にしない）", () => {
    expect(psql(`select coalesce(private.mfa_totp('{"key_id":"x"}', 1), 'null');`)).toBe("null");
    expect(psql(`select coalesce(private.mfa_totp('abc', 1), 'null');`)).toBe("null");
  });
  it("計算の関数は、service_role・authenticated・anon からは呼べない", () => {
    for (const role of ["service_role", "authenticated", "anon"]) {
      expect(() => psql(`set role ${role}; select private.mfa_totp('${RFC_SECRET}', 1);`)).toThrow();
    }
  });
});

describe("6 桁は DB の中で先に確かめ、合ったときだけ通行券を置く", () => {
  let u: Awaited<ReturnType<typeof mfaUser>>;
  beforeAll(async () => {
    u = await mfaUser();
  }, 60_000);

  it("yabumi の手順なら aal2 になり、通行券は片付く", async () => {
    expect(aalOf(await accessToken(u.client))).toBe("aal2");
    expect(await passesOf(u.userId)).toHaveLength(0);
  });

  it("違う 6 桁では通行券を置かない（Auth に届かない）", async () => {
    const r = await attempt(u.userId, sessionIdOf(await accessToken(u.client)), [u.factorId], wrongTotpCode(u.secret));
    expect(r.status).toBe("wrong");
    expect(await passesOf(u.userId)).toHaveLength(0);
    await unlock(u.userId);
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
    await forgetCounter(u.factorId);
    const r = await attempt(u.userId, sessionIdOf(await accessToken(u.client)), [u.factorId], totpCode(u.secret));
    expect(r.status).toBe("ok");
    const { data, error } = await attacker.auth.mfa.challengeAndVerify({ factorId: u.factorId, code: totpCode(u.secret, Date.now() + 30_000) });
    expect(error).toBeNull();
    expect(aalOf(data!.access_token)).toBe("aal1");
    expect((await admin.rpc("mfa_pass_end", { p_pass_id: r.pass_id!, p_ok: false })).data).toBe(false);
    await unlock(u.userId);
  });

  it("同じ session の 2 つのタブ: B が A の通行券を使っても、両方 aal2 になり、止めない", async () => {
    const sid = sessionIdOf(await accessToken(u.client));
    await forgetCounter(u.factorId);
    // 2 つのタブで、続いた 30 秒の 6 桁をそれぞれ入れた
    const a = await attempt(u.userId, sid, [u.factorId], totpCode(u.secret, Date.now(), 0));
    const b = await attempt(u.userId, sid, [u.factorId], totpCode(u.secret, Date.now(), 1));
    expect([a.status, b.status]).toEqual(["ok", "ok"]);
    // B の verify が先に動き、いちばん古い A の通行券を使う
    const vb = await u.client.auth.mfa.challengeAndVerify({ factorId: u.factorId, code: totpCode(u.secret) });
    expect(aalOf(vb.data!.access_token)).toBe("aal2");
    expect((await admin.rpc("mfa_pass_end", { p_pass_id: b.pass_id!, p_ok: true })).data).toBe(false);
    // A の verify は、片付け済みで通った B の通行券を使う
    const va = await u.client.auth.mfa.challengeAndVerify({ factorId: u.factorId, code: totpCode(u.secret) });
    expect(aalOf(va.data!.access_token)).toBe("aal2");
    expect((await admin.rpc("mfa_pass_end", { p_pass_id: a.pass_id!, p_ok: true })).data).toBe(false);
    expect((await guardOf(u.userId))?.locked_until).toBeNull();
    expect(await passesOf(u.userId)).toHaveLength(0);
  });

  it("同じ session の 2 つのタブ: B が A の通行券を使い、A の verify が失敗しても、本人を止めない", async () => {
    const sid = sessionIdOf(await accessToken(u.client));
    await forgetCounter(u.factorId);
    const a = await attempt(u.userId, sid, [u.factorId], totpCode(u.secret, Date.now(), 0));
    const b = await attempt(u.userId, sid, [u.factorId], totpCode(u.secret, Date.now(), 1));
    const vb = await u.client.auth.mfa.challengeAndVerify({ factorId: u.factorId, code: totpCode(u.secret) });
    expect(vb.error).toBeNull();
    expect((await admin.rpc("mfa_pass_end", { p_pass_id: b.pass_id!, p_ok: true })).data).toBe(false);
    // A の Auth の verify は失敗した（使われた通行券は 1、通った回も 1 なので、ほかから使われてはいない）
    expect((await admin.rpc("mfa_pass_end", { p_pass_id: a.pass_id!, p_ok: false })).data).toBe(false);
    expect((await guardOf(u.userId))?.locked_until).toBeNull();
    expect((await u.client.from("projects").select("id")).status).toBe(200);
    expect(await passesOf(u.userId)).toHaveLength(0);
  });

  it("一度通った 6 桁（同じカウンタ・前のカウンタ）は reused で断り、数えない。違う 6 桁はこれまでどおり数える", async () => {
    const sid = sessionIdOf(await accessToken(u.client));
    await forgetCounter(u.factorId);
    await admin.from("mfa_guard").update({ fail_streak: 0, fail_day_count: 0 }).eq("user_id", u.userId);
    const code = totpCode(u.secret);
    const first = await attempt(u.userId, sid, [u.factorId], code);
    expect(first.status).toBe("ok");
    await admin.rpc("mfa_pass_end", { p_pass_id: first.pass_id!, p_ok: true });
    expect((await attempt(u.userId, sid, [u.factorId], code)).status).toBe("reused");
    expect((await attempt(u.userId, sid, [u.factorId], totpCode(u.secret, Date.now(), -1))).status).toBe("reused");
    expect(await guardOf(u.userId)).toMatchObject({ fail_streak: 0, fail_day_count: 0 });
    // reused は合った 6 桁（前に通ったカウンタの数字）でしか起きない。ほかの数字は wrong として数える
    expect((await attempt(u.userId, sid, [u.factorId], wrongTotpCode(u.secret))).status).toBe("wrong");
    expect((await guardOf(u.userId))?.fail_streak).toBe(1);
    await unlock(u.userId);
    await admin.from("mfa_guard").update({ fail_streak: 0, fail_day_count: 0 }).eq("user_id", u.userId);
  });

  it("Auth の verify が通らなかった 6 桁は、使ったものにしない（同じ 6 桁で入れ直せる）", async () => {
    const sid = sessionIdOf(await accessToken(u.client));
    await forgetCounter(u.factorId);
    const code = totpCode(u.secret);
    const first = await attempt(u.userId, sid, [u.factorId], code);
    expect(first.status).toBe("ok");
    await admin.rpc("mfa_pass_end", { p_pass_id: first.pass_id!, p_ok: false });
    const again = await attempt(u.userId, sid, [u.factorId], code);
    expect(again.status).toBe("ok");
    await admin.rpc("mfa_pass_end", { p_pass_id: again.pass_id!, p_ok: false });
  });

  it("片付けが落ちて期限の切れた回は、失敗として扱い、その session の突き合わせを止めない", async () => {
    const v = await mfaUser();
    await forgetCounter(v.factorId);
    const sid = sessionIdOf(await accessToken(v.client));
    // A: 通行券を置いたが、片付けが落ちた（ended_at が無いまま期限切れ）。その間に、同じ session から外で使われた
    const a = await attempt(v.userId, sid, [v.factorId], totpCode(v.secret));
    await v.client.auth.mfa.challengeAndVerify({ factorId: v.factorId, code: totpCode(v.secret) });
    await admin.from("mfa_passes").update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq("id", a.pass_id!);
    // B: 次の回は、A を待たずに判断する（使われた 1 > 通った 0）
    const b = await attempt(v.userId, sid, [v.factorId], totpCode(v.secret));
    expect(b.status).toBe("ok");
    expect((await admin.rpc("mfa_pass_end", { p_pass_id: b.pass_id!, p_ok: false })).data).toBe(true);
    expect(await passesOf(v.userId)).toHaveLength(0);
    expect(await guardOf(v.userId)).toMatchObject({ lock_reason: "direct" });
  }, 60_000);

  it("片付けが遅れて期限を過ぎた回の 6 桁も、ほかの回の突き合わせで使ったものにする", async () => {
    const v = await mfaUser();
    await forgetCounter(v.factorId);
    const sid = sessionIdOf(await accessToken(v.client));
    const a = await attempt(v.userId, sid, [v.factorId], totpCode(v.secret, Date.now(), 0));
    await v.client.auth.mfa.challengeAndVerify({ factorId: v.factorId, code: totpCode(v.secret) });
    const { data: pa } = await admin.from("mfa_passes").select("counter").eq("id", a.pass_id!).single();
    await admin.from("mfa_passes").update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq("id", a.pass_id!);
    const b = await attempt(v.userId, sid, [v.factorId], totpCode(v.secret, Date.now(), 1));
    expect(b.status).toBe("ok");
    await admin.rpc("mfa_pass_end", { p_pass_id: b.pass_id!, p_ok: false });
    // A の行はもう無い。A の片付けがあとから来ても何もしないが、A の 6 桁は使ったものになっている
    expect((await admin.rpc("mfa_pass_end", { p_pass_id: a.pass_id!, p_ok: true })).data).toBe(false);
    const { data: k } = await admin.from("mfa_known_factors").select("last_counter").eq("factor_id", v.factorId).single();
    expect(k?.last_counter).toBe(pa!.counter);
  }, 60_000);

  it("Auth の API で直接登録した認証アプリの 6 桁は、yabumi からも通さない", async () => {
    const { data: f, error } = await u.client.auth.mfa.enroll({ factorType: "totp", friendlyName: "直接" });
    if (error) throw error;
    const r = await attempt(u.userId, sessionIdOf(await accessToken(u.client)), [f.id], totpCode(f.totp.secret));
    expect(r.status).toBe("wrong");
    expect(await passesOf(u.userId)).toHaveLength(0);
    await u.client.auth.mfa.unenroll({ factorId: f.id });
    await unlock(u.userId);
    await admin.from("mfa_guard").update({ fail_streak: 0, fail_day_count: 0 }).eq("user_id", u.userId);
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
    expect((await attempt(u.userId, sessionIdOf(data!.access_token), [u.factorId], totpCode(u.secret))).status).toBe("locked");
    // 更新しても aal1。DB は 401
    const refreshed = await attacker.auth.refreshSession();
    expect(aalOf(refreshed.data.session!.access_token)).toBe("aal1");
    expect((await attacker.from("projects").select("id")).status).toBe(401);
    // ジョブ: メールを 1 通（本人あて）・悪い session を消す
    const send = vi.fn(async () => "sent" as const);
    const result = await runSecurityJob(admin, { ...quietJob, send });
    expect(send).toHaveBeenCalledWith(u.email, expect.objectContaining({ kind: "mfa_locked", reason: "direct" }));
    expect(result.sessions).toBeGreaterThanOrEqual(1);
    expect(result.errors).toEqual([]);
    expect((await attacker.auth.refreshSession()).error).not.toBeNull();
    expect((await guardOf(u.userId))?.lock_mail_pending).toBe(false);
    // 本人の aal2 の session は、そのまま使える
    expect((await u.client.from("projects").select("id")).status).toBe(200);
    await unlock(u.userId);
  }, 60_000);
});

describe("二重の守り: yabumi の verify が通らなかったのに、その回の通行券が使われていた", () => {
  it("その session をその場で消し、DB はその aal2 を断り、15 分止めてメールを待ちにする", async () => {
    const v = await mfaUser();
    await forgetCounter(v.factorId);
    const r = await attempt(v.userId, sessionIdOf(await accessToken(v.client)), [v.factorId], totpCode(v.secret));
    expect(r.status).toBe("ok");
    // 同じ session から、yabumi の手順の外で 6 桁が送られ、通行券が使われた
    const { data, error } = await v.client.auth.mfa.challengeAndVerify({ factorId: v.factorId, code: totpCode(v.secret) });
    expect(error).toBeNull();
    expect(aalOf(data!.access_token)).toBe("aal2");
    expect((await passesOf(v.userId))[0]?.consumed_at).not.toBeNull();
    // yabumi の verify は通らなかった
    expect((await admin.rpc("mfa_pass_end", { p_pass_id: r.pass_id!, p_ok: false })).data).toBe(true);
    expect((await v.client.from("projects").select("id")).status).toBe(401);
    expect((await v.client.auth.refreshSession()).error).not.toBeNull();
    expect(await guardOf(v.userId)).toMatchObject({ lock_reason: "direct", lock_mail_pending: true });
  }, 60_000);

  it("session をその場で消せなくても（ロックの待ちなど）、止める記録とメールの待ちは残し、ジョブがあとで消す", async () => {
    const v = await mfaUser();
    await forgetCounter(v.factorId);
    const sid = sessionIdOf(await accessToken(v.client));
    const r = await attempt(v.userId, sid, [v.factorId], totpCode(v.secret));
    await v.client.auth.mfa.challengeAndVerify({ factorId: v.factorId, code: totpCode(v.secret) });
    // ほかの接続が、その session の行を 6 秒押さえる（mfa_pass_end は 3 秒で待つのをやめる）
    const holder = spawn("docker", ["exec", "supabase_db_yabumi", "psql", "-U", "postgres", "-At", "-c", `begin; select 1 from auth.sessions where id = '${sid}' for update; select pg_sleep(6); commit;`], { stdio: "ignore" });
    const held = new Promise((resolve) => holder.on("exit", resolve));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect((await admin.rpc("mfa_pass_end", { p_pass_id: r.pass_id!, p_ok: false })).data).toBe(true);
    expect(await guardOf(v.userId)).toMatchObject({ lock_reason: "direct", lock_mail_pending: true });
    const { data: poisoned } = await admin.from("mfa_poisoned_sessions").select("session_id").eq("session_id", sid);
    expect(poisoned).toHaveLength(1);
    expect(psql(`select count(*) from auth.sessions where id = '${sid}';`)).toBe("1");
    await held;
    await runSecurityJob(admin, quietJob);
    expect(psql(`select count(*) from auth.sessions where id = '${sid}';`)).toBe("0");
  }, 60_000);
});

describe("hook の倒し方（関数を直接呼ぶ）", () => {
  it("パスワード・更新の aal1 は、調べるのに失敗してもそのまま出す", () => {
    const claims = { aal: "aal1", session_id: "not-a-uuid", sub: "x" };
    expect(callHook({ authentication_method: "password", user_id: "not-a-uuid", claims })).toEqual({ claims });
    expect(callHook({ authentication_method: "token_refresh", user_id: "not-a-uuid", claims })).toEqual({ claims });
  });
  it("更新の aal2 は、調べるのに失敗したら aal1 に下げて出す", () => {
    const claims = { aal: "aal2", session_id: "not-a-uuid", sub: "x" };
    expect(callHook({ authentication_method: "token_refresh", user_id: "not-a-uuid", claims })).toEqual({ claims: { ...claims, aal: "aal1" } });
  });
  it("6 桁（totp）は、調べるのに失敗したら出さない（403）", () => {
    const res = callHook({ authentication_method: "totp", user_id: "not-a-uuid", claims: { aal: "aal2", session_id: "not-a-uuid" } });
    expect(res.claims).toBeUndefined();
    expect(res.error).toEqual({ http_code: 403, message: "mfa_check_failed" });
  });
});

describe("6 桁の失敗の数え方（mfa_attempt）", () => {
  it("続けて 5 回間違えると 15 分止める。合うと数え直す", async () => {
    const u = await mfaUser();
    const sid = sessionIdOf(await accessToken(u.client));
    for (let i = 1; i <= 4; i++) expect(await attempt(u.userId, sid, [u.factorId], wrongTotpCode(u.secret))).toMatchObject({ status: "wrong", newly_locked: false });
    await forgetCounter(u.factorId);
    const ok = await attempt(u.userId, sid, [u.factorId], totpCode(u.secret));
    expect(ok.status).toBe("ok");
    await admin.rpc("mfa_pass_end", { p_pass_id: ok.pass_id!, p_ok: false });
    expect(await guardOf(u.userId)).toMatchObject({ fail_streak: 0, fail_day_count: 4 });
    let last;
    for (let i = 1; i <= 5; i++) last = await attempt(u.userId, sid, [u.factorId], wrongTotpCode(u.secret));
    expect(last).toMatchObject({ status: "wrong", newly_locked: true, reason: "streak" });
    const minutes = (new Date(last!.locked_until!).getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThanOrEqual(15);
    expect(await attempt(u.userId, sid, [u.factorId], totpCode(u.secret))).toMatchObject({ status: "locked", locked_until: last!.locked_until });
  }, 60_000);

  it("日本の 1 日で 20 回間違えると、翌日の 0 時（日本時間）まで止める", async () => {
    const { userId } = await newUser();
    const sid = crypto.randomUUID();
    let last;
    for (let i = 1; i <= 20; i++) {
      last = await attempt(userId, sid, [], "000000");
      // 続けての 5 回の止める時間を飛ばして、1 日の数だけを見る
      if (i % 5 === 0 && i < 20) await admin.from("mfa_guard").update({ locked_until: null }).eq("user_id", userId);
    }
    expect(last).toMatchObject({ status: "wrong", newly_locked: true, reason: "daily" });
    const until = new Date(last!.locked_until!);
    const jst = new Date(until.getTime() + 9 * 3600_000);
    expect([jst.getUTCHours(), jst.getUTCMinutes(), jst.getUTCSeconds()]).toEqual([0, 0, 0]);
    expect(until.getTime()).toBeGreaterThan(Date.now());
    expect(until.getTime() - Date.now()).toBeLessThanOrEqual(24 * 3600_000);
  });

  it("同時にいくつ送っても、確かめるのは止めるまでの 5 回だけ", async () => {
    const { userId } = await newUser();
    const sid = crypto.randomUUID();
    const rows = await Promise.all(Array.from({ length: 12 }, () => attempt(userId, sid, [], "000000")));
    expect(rows.filter((r) => r.status === "wrong")).toHaveLength(5);
    expect(rows.filter((r) => r.newly_locked)).toHaveLength(1);
    expect(rows.filter((r) => r.status === "locked")).toHaveLength(7);
  });

  it("6 桁が合った回（通行券を置いた数）は 1 日 30 回まで。こえたら翌日まで止める", async () => {
    const u = await mfaUser();
    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    await admin.from("mfa_guard").update({ count_day: today, pass_day_count: 30 }).eq("user_id", u.userId);
    await forgetCounter(u.factorId);
    const r = await attempt(u.userId, sessionIdOf(await accessToken(u.client)), [u.factorId], totpCode(u.secret));
    expect(r).toMatchObject({ status: "locked", reason: "daily" });
    expect(await passesOf(u.userId)).toHaveLength(0);
  }, 60_000);

  it("鍵の形が変わっていたら（暗号化など）確かめずに断り、数えない。ジョブが運営者に知らせる", async () => {
    const u = await mfaUser();
    psql(`update auth.mfa_factors set secret = '{"key_id":"test","data":"x"}' where id = '${u.factorId}';`);
    try {
      const r = await attempt(u.userId, sessionIdOf(await accessToken(u.client)), [u.factorId], "123456");
      expect(r.status).toBe("unavailable");
      expect(await guardOf(u.userId)).toMatchObject({ fail_streak: 0, fail_day_count: 0 });
      const notifyOperator = vi.fn(async () => "sent" as const);
      const result = await runSecurityJob(admin, { ...quietJob, notifyOperator });
      expect(result.unreadable).toBeGreaterThanOrEqual(1);
      expect(notifyOperator).toHaveBeenCalledWith(admin, "mfa-secret-format", "1 day", expect.objectContaining({ subject: expect.any(String) }));
      // 運営者へのメールに、鍵の中身を入れない
      expect(JSON.stringify(notifyOperator.mock.calls.map((call) => (call as unknown[])[3]))).not.toContain("key_id");
    } finally {
      psql(`update auth.mfa_factors set secret = '${u.secret}' where id = '${u.factorId}';`);
    }
  }, 60_000);

  it("認証アプリが 2 つで片方の鍵だけ形が違うときは、読める鍵で比べて違えば数える", async () => {
    const u = await mfaUser();
    const { data: f2, error } = await u.client.auth.mfa.enroll({ factorType: "totp", friendlyName: "予備" });
    if (error) throw error;
    await registerFactor(u.userId, f2.id);
    psql(`update auth.mfa_factors set secret = '{"key_id":"test","data":"x"}' where id = '${f2.id}';`);
    const r = await attempt(u.userId, sessionIdOf(await accessToken(u.client)), [u.factorId, f2.id], wrongTotpCode(u.secret));
    expect(r.status).toBe("wrong");
    expect((await guardOf(u.userId))?.fail_streak).toBe(1);
  }, 60_000);

  it("引数がおかしいとき（6 桁でない）はエラー", async () => {
    const { userId } = await newUser();
    expect((await admin.rpc("mfa_attempt", { p_user_id: userId, p_session_id: crypto.randomUUID(), p_factor_ids: [], p_code: "12345" })).error).not.toBeNull();
  });
});

describe("5 分ごとのジョブ", () => {
  it("メールを送れなかった分は待ちに残し、次に送れたら消す", async () => {
    const { userId } = await newUser();
    const until = new Date(Date.now() + 15 * 60_000).toISOString();
    await admin.from("mfa_guard").upsert({ user_id: userId, locked_until: until, lock_reason: "direct", lock_mail_pending: true });
    const failed = await runSecurityJob(admin, { ...quietJob, send: async () => "failed" as const });
    expect(failed.failed).toBeGreaterThanOrEqual(1);
    expect((await guardOf(userId))?.lock_mail_pending).toBe(true);
    await runSecurityJob(admin, quietJob);
    expect((await guardOf(userId))?.lock_mail_pending).toBe(false);
  });

  it("1 つの処理が失敗しても、残りは続け、失敗を返す", async () => {
    const broken = new Proxy(admin, {
      get(target, prop, receiver) {
        if (prop === "rpc") {
          return (name: string, ...rest: unknown[]) =>
            name === "mfa_lock_mails_pending"
              ? Promise.resolve({ data: null, error: { code: "XX000", message: "boom" } })
              : (target.rpc as (...a: unknown[]) => unknown).call(target, name, ...rest);
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    const result = await runSecurityJob(broken, quietJob);
    expect(result.errors).toEqual(["mails"]);
    expect(typeof result.sessions).toBe("number");
  });
});

describe("yabumi を通さずに登録した認証アプリ", () => {
  it("確認まで済んでも aal1 のまま。ジョブが外す", async () => {
    const u = await newUser();
    const { data: f } = await u.client.auth.mfa.enroll({ factorType: "totp", friendlyName: "直接" });
    const { data, error } = await u.client.auth.mfa.challengeAndVerify({ factorId: f!.id, code: totpCode(f!.totp.secret) });
    expect(error).toBeNull();
    expect(aalOf(data!.access_token)).toBe("aal1");
    const result = await runSecurityJob(admin, quietJob);
    expect(result.factors).toBeGreaterThanOrEqual(1);
    const { data: factors } = await admin.auth.admin.mfa.listFactors({ userId: u.userId });
    expect(factors?.factors ?? []).toHaveLength(0);
  }, 60_000);

  it("認証アプリを消すと、記録（最後に合ったカウンタ）も一緒に消える", async () => {
    const u = await mfaUser();
    const { data: before } = await admin.from("mfa_known_factors").select("last_counter").eq("factor_id", u.factorId);
    expect(before?.[0]?.last_counter).not.toBeNull();
    const { error } = await admin.auth.admin.mfa.deleteFactor({ id: u.factorId, userId: u.userId });
    expect(error).toBeNull();
    const { data: after } = await admin.from("mfa_known_factors").select("factor_id").eq("factor_id", u.factorId);
    expect(after).toEqual([]);
  }, 60_000);

  it("yabumi から登録した認証アプリは外さない", async () => {
    const u = await mfaUser();
    await runSecurityJob(admin, quietJob);
    const { data: factors } = await admin.auth.admin.mfa.listFactors({ userId: u.userId });
    expect(factors?.factors.map((f) => f.id)).toEqual([u.factorId]);
  }, 60_000);
});

describe("新しいテーブルは、利用者から読めない・書けない", () => {
  it.each(["mfa_guard", "mfa_passes", "known_devices", "mfa_poisoned_sessions", "mfa_known_factors"] as const)("%s", async (table) => {
    const u = await newUser();
    await attempt(u.userId, crypto.randomUUID(), [], "000000");
    const read = await u.client.from(table).select("*");
    expect(read.error).not.toBeNull();
    expect(read.data).toBeNull();
    const write = await u.client.from(table).insert({ user_id: u.userId } as never);
    expect(write.error).not.toBeNull();
    expect((await anonClient().from(table).select("*")).data).toBeNull();
  });
  it("確かめる関数・ジョブの関数は、利用者から呼べない", async () => {
    const u = await newUser();
    const calls = [
      u.client.rpc("mfa_attempt", { p_user_id: u.userId, p_session_id: crypto.randomUUID(), p_factor_ids: [], p_code: "000000" }),
      u.client.rpc("mfa_pass_end", { p_pass_id: 1, p_ok: true }),
      u.client.rpc("mfa_lock_mails_pending"),
      u.client.rpc("mfa_lock_mail_sent", { p_user_id: u.userId, p_locked_until: new Date().toISOString() }),
      u.client.rpc("mfa_unreadable_secrets"),
      u.client.rpc("mfa_poisoned_sessions_sweep"),
      u.client.rpc("mfa_foreign_factors"),
    ];
    for (const res of await Promise.all(calls)) expect(res.error).not.toBeNull();
  });
  it("付け忘れが無い（mfa_required・RLS）", async () => {
    expect((await admin.rpc("mfa_guard_gaps")).data).toEqual([]);
  });
});
