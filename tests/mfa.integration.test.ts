// 2 段階認証（4.84）の結合テスト。ローカルの Supabase（[auth.mfa.totp] を有効にしたもの）に、本物の利用者と session を作って確かめる。
// - aal1 のままでは、アプリの画面・処理（proxy と requireUser）と運営者の処理が断られる
// - 6 桁を入れて aal2 になれば通る
// - 2 段階認証の無い人は、今までどおり使える
// 運営者の一覧（OPERATOR_ADMIN_EMAILS）は、このファイルの中だけで差し替え、終わりに必ず戻す
import { execFileSync } from "node:child_process";
import { createServerClient } from "@supabase/ssr";
import type { Session } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { adminClient, anonClient, clientOf, deleteUser, signUpNewUser, url } from "./helpers/supabase";
import { testEnv } from "./helpers/env";
import { registerFactor, verifyLikeYabumi } from "./helpers/mfa";
import { totpCode, wrongTotpCode } from "./helpers/totp";
import { MAILPIT_URL, deleteMailsTo, mailText, mailsTo } from "./helpers/mailpit";

// src/lib/supabase/env.ts は読み込んだときに環境変数を読むので、先に入れる
const publishableKey = testEnv("SUPABASE_TEST_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
process.env.NEXT_PUBLIC_SUPABASE_URL = url;
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = publishableKey;
// proxy の印の署名の鍵（src/lib/auth/mfa-pass.ts）
process.env.SUPABASE_SECRET_KEY = testEnv("SUPABASE_TEST_SECRET_KEY", "SUPABASE_SECRET_KEY");
// 大事な変更のメールは、ローカルの Mailpit に送って本文を確かめる（src/lib/notify/user-mail.ts。RESEND_API_KEY が無く production でないときだけ）
process.env.MAILPIT_URL = MAILPIT_URL;
delete process.env.RESEND_API_KEY;

// サーバーの cookie とヘッダー（next/headers）を、テストの中の入れ物に置きかえる
type Jar = Map<string, string>;
let currentJar: Jar = new Map();
let currentHeaders = new Headers();
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...currentJar].map(([name, value]) => ({ name, value })),
    get: (name: string) => (currentJar.has(name) ? { name, value: currentJar.get(name)! } : undefined),
    set: (name: string, value: string, options?: { maxAge?: number }) => {
      if (!value || options?.maxAge === 0) currentJar.delete(name);
      else currentJar.set(name, value);
    },
    delete: (name: string) => currentJar.delete(name),
  }),
  headers: async () => currentHeaders,
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

const { updateSession } = await import("@/lib/supabase/proxy");
const { requireUser } = await import("@/lib/auth/user");
const { MFA_PASSED_HEADER, MFA_PENDING, mfaPassToken } = await import("@/lib/auth/mfa-pass");
const { createClient: createServerSupabase } = await import("@/lib/supabase/server");
const { verifyMfaLogin, disableMfa, startMfaEnroll, confirmMfaEnroll, cancelMfaEnroll, removeLostMfaFactor } = await import("@/lib/auth/mfa-actions");
const { operatorAccess, currentOperatorEmail } = await import("@/lib/waitlist/operator-server");
const { noteLogin, DEVICE_COOKIE } = await import("@/lib/auth/devices");

// session を、@supabase/ssr と同じ形の cookie にする
async function jarOf(session: Session): Promise<Jar> {
  const jar: Jar = new Map();
  const ssr = createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => {
        for (const { name, value } of list) {
          if (value) jar.set(name, value);
          else jar.delete(name);
        }
      },
    },
  });
  const { error } = await ssr.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
  if (error) throw error;
  return jar;
}

function cookieHeader(jar: Jar): string {
  return [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
}

function sessionIdOf(session: Session): string {
  const payload = JSON.parse(Buffer.from(session.access_token.split(".")[1], "base64url").toString("utf8")) as { session_id: string; aal: string };
  return payload.session_id;
}

function aalOf(session: Session): string {
  return (JSON.parse(Buffer.from(session.access_token.split(".")[1], "base64url").toString("utf8")) as { aal: string }).aal;
}

// 同じ利用者で、もう 1 つ session を作る（パスワードのあとの状態 = aal1）
async function newAal1Session(email: string): Promise<Session> {
  const { data, error } = await adminClient().auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  const c = anonClient();
  const { data: verified, error: verifyError } = await c.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: "magiclink" });
  if (verifyError || !verified.session) throw verifyError ?? new Error("session がありません");
  return verified.session;
}

async function proxy(path: string, jar: Jar, init: { method?: string; headers?: Record<string, string> } = {}) {
  const req = new NextRequest(`http://localhost:3100${path}`, { method: init.method ?? "GET", headers: { cookie: cookieHeader(jar), ...init.headers } });
  return updateSession(req);
}

function passedHeader(res: Response): string | null {
  return res.headers.get(`x-middleware-request-${MFA_PASSED_HEADER}`);
}

// 6 桁の窓（30 秒）が変わるのを待つ（同じ 6 桁を 2 回使わないため）
async function nextWindow(): Promise<void> {
  const left = 30_000 - (Date.now() % 30_000);
  await new Promise((r) => setTimeout(r, left + 200));
}

const users: string[] = [];
let plain: { userId: string; email: string; session: Session };
let mfa: { userId: string; email: string; secret: string; factorId: string; aal2: Session; aal1: Session };

beforeAll(async () => {
  // 2 段階認証の無い人
  const a = await signUpNewUser();
  users.push(a.userId);
  const aSession = (await a.client.auth.getSession()).data.session!;
  plain = { userId: a.userId, email: aSession.user.email!, session: aSession };

  // 2 段階認証を有効にした人
  const b = await signUpNewUser();
  users.push(b.userId);
  const client = clientOf(b.userId);
  const { data: enrolled, error: enrollError } = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "テスト" });
  if (enrollError) throw enrollError;
  await registerFactor(b.userId, enrolled.id);
  const { error: verifyError } = await verifyLikeYabumi(client, b.userId, enrolled.id, totpCode(enrolled.totp.secret));
  if (verifyError) throw verifyError;
  const aal2 = (await client.auth.getSession()).data.session!;
  const email = aal2.user.email!;
  mfa = { userId: b.userId, email, secret: enrolled.totp.secret, factorId: enrolled.id, aal2, aal1: await newAal1Session(email) };
}, 60_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  for (const id of users) {
    // Mailpit は共有なので、このテストの利用者あての分だけ消す
    const email = (await adminClient().auth.admin.getUserById(id)).data.user?.email;
    if (email) await deleteMailsTo(email);
    await deleteUser(id);
  }
});

describe("準備", () => {
  it("2 段階認証の人の session は、6 桁を入れたものが aal2、パスワードのあとだけのものが aal1", () => {
    expect(aalOf(mfa.aal2)).toBe("aal2");
    expect(aalOf(mfa.aal1)).toBe("aal1");
    expect(aalOf(plain.session)).toBe("aal1");
  });
});

describe("proxy（画面・Server Actions・API の入口）", () => {
  it("2 段階認証の無い人は、今までどおり通る", async () => {
    const jar = await jarOf(plain.session);
    for (const path of ["/projects", "/settings", "/api/help/ask"]) {
      const res = await proxy(path, jar);
      expect(res.headers.get("location"), path).toBeNull();
      expect(passedHeader(res), path).toBe(await mfaPassToken(sessionIdOf(plain.session)));
    }
  });

  it("2 段階認証の人が aal1 のままだと、6 桁の画面へ送る（画面・Server Actions・API・運営）", async () => {
    const jar = await jarOf(mfa.aal1);
    for (const [path, method, headers] of [
      ["/projects?x=1", "GET", {}],
      ["/projects/abc/compose", "POST", { "next-action": "deadbeef" }],
      ["/api/help/ask", "POST", {}],
      ["/admin", "GET", {}],
      ["/reset-password", "GET", {}],
    ] as const) {
      const res = await proxy(path, jar, { method, headers });
      const location = res.headers.get("location") ?? "";
      expect(location, path).toContain("/login/mfa?next=");
      expect(passedHeader(res), path).toBeNull();
    }
    const res = await proxy("/projects?x=1", jar);
    expect(new URL(res.headers.get("location")!).searchParams.get("next")).toBe("/projects?x=1");
  });

  it("ブラウザから「確かめ済み」のヘッダーを送っても、aal1 なら通さない", async () => {
    const jar = await jarOf(mfa.aal1);
    const res = await proxy("/projects", jar, { headers: { [MFA_PASSED_HEADER]: sessionIdOf(mfa.aal1) } });
    expect(res.headers.get("location")).toContain("/login/mfa");
  });

  it("ログインの前でも開けるパスに送った Server Action は止めず、6 桁の前の印を付ける（createClient が断る）", async () => {
    const jar = await jarOf(mfa.aal1);
    for (const path of ["/terms", "/login/mfa"]) {
      const res = await proxy(path, jar, { method: "POST", headers: { "next-action": "deadbeef", [MFA_PASSED_HEADER]: "forged" } });
      expect(res.headers.get("location"), path).toBeNull();
      expect(passedHeader(res), path).toBe(MFA_PENDING);
    }
    // 2 段階認証の無い人は、署名した印
    const plainRes = await proxy("/terms", await jarOf(plain.session), { method: "POST", headers: { "next-action": "deadbeef" } });
    expect(passedHeader(plainRes)).toBe(await mfaPassToken(sessionIdOf(plain.session)));
  });

  it("6 桁の画面とログインの前の画面は、aal1 でも開ける", async () => {
    const jar = await jarOf(mfa.aal1);
    for (const path of ["/login/mfa", "/terms", "/privacy"]) {
      const res = await proxy(path, jar);
      expect(res.headers.get("location"), path).toBeNull();
    }
  });

  it("aal2 なら通る", async () => {
    const jar = await jarOf(mfa.aal2);
    const res = await proxy("/projects", jar);
    expect(res.headers.get("location")).toBeNull();
    expect(passedHeader(res)).toBe(await mfaPassToken(sessionIdOf(mfa.aal2)));
  });
});

describe("requireUser（画面とアプリの処理）", () => {
  it("2 段階認証の無い人は通る", async () => {
    currentJar = await jarOf(plain.session);
    currentHeaders = new Headers();
    expect((await requireUser()).id).toBe(plain.userId);
  });
  it("aal1 なら 6 桁の画面へ送る。署名の無い・違う・ほかの session の「確認済み」の印では通さない", async () => {
    currentJar = await jarOf(mfa.aal1);
    const sid = sessionIdOf(mfa.aal1);
    for (const forged of [null, sid, `ok.${sid}.AAAA`, `ok.${sid}.${(await mfaPassToken(sid)).split(".")[2].slice(0, -2)}xx`, await mfaPassToken(sessionIdOf(mfa.aal2)), MFA_PENDING]) {
      currentHeaders = new Headers(forged ? { [MFA_PASSED_HEADER]: forged } : {});
      await expect(requireUser(), String(forged)).rejects.toThrow("REDIRECT:/login/mfa");
    }
  });
  it("aal2 なら通る", async () => {
    currentJar = await jarOf(mfa.aal2);
    currentHeaders = new Headers();
    expect((await requireUser()).id).toBe(mfa.userId);
  });
});

describe("運営者の処理（2 段階認証が必須）", () => {
  it("2 段階認証の無い運営者・aal1 の運営者は断り、aal2 の運営者だけ通す", async () => {
    vi.stubEnv("OPERATOR_ADMIN_EMAILS", `${plain.email},${mfa.email}`);
    currentHeaders = new Headers();
    currentJar = await jarOf(plain.session);
    expect(await operatorAccess()).toEqual({ status: "needs_mfa" });
    expect(await currentOperatorEmail()).toBeNull();
    currentJar = await jarOf(mfa.aal1);
    expect(await operatorAccess()).toEqual({ status: "needs_mfa" });
    expect(await currentOperatorEmail()).toBeNull();
    currentJar = await jarOf(mfa.aal2);
    expect(await currentOperatorEmail()).toBe(mfa.email);
    vi.unstubAllEnvs();
    expect(await currentOperatorEmail()).toBeNull();
  });
});

describe("ログインのときの 6 桁（verifyMfaLogin）", () => {
  it("違う 6 桁は断り、正しい 6 桁で aal2 になって先へ進む", async () => {
    currentHeaders = new Headers();
    currentJar = await jarOf(await newAal1Session(mfa.email));
    const wrong = new FormData();
    wrong.set("code", wrongTotpCode(mfa.secret));
    wrong.set("next", "/projects/x");
    expect((await verifyMfaLogin({}, wrong)).error).toContain("6 桁の数字が違います");
    expect((await verifyMfaLogin({}, new FormData())).error).toContain("6 桁");

    await nextWindow();
    const right = new FormData();
    right.set("code", totpCode(mfa.secret));
    right.set("next", "https://evil.example/");
    // 外のサイトへは戻さない
    await expect(verifyMfaLogin({}, right)).rejects.toThrow("REDIRECT:/projects");
    // cookie の session が aal2 になり、requireUser を通る
    expect((await requireUser()).id).toBe(mfa.userId);
    const res = await proxy("/projects", currentJar);
    expect(res.headers.get("location")).toBeNull();
  }, 60_000);
});

describe("6 桁の失敗の上限（4.86）", () => {
  it("続けて 5 回間違えると 15 分止め、正しい 6 桁も受け付けない。本人にメールが届く。間違えたときは時計の案内を出す", async () => {
    const c = await signUpNewUser();
    users.push(c.userId);
    const client = clientOf(c.userId);
    const email = (await client.auth.getUser()).data.user!.email!;
    const { data: f } = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "テスト" });
    await registerFactor(c.userId, f!.id);
    await verifyLikeYabumi(client, c.userId, f!.id, totpCode(f!.totp.secret));
    currentHeaders = new Headers();
    currentJar = await jarOf(await newAal1Session(email));
    const wrong = new FormData();
    wrong.set("code", wrongTotpCode(f!.totp.secret));
    for (let i = 1; i <= 4; i++) {
      const state = await verifyMfaLogin({}, wrong);
      expect(state.error).toContain("6 桁の数字が違います");
      expect(state.clockHint).toBe(true);
      expect(state.locked).toBeFalsy();
    }
    const fifth = await verifyMfaLogin({}, wrong);
    expect(fifth.locked).toBe(true);
    expect(fifth.error).toMatch(/6 桁の間違いが続いたので、\d+月\d+日 \d\d:\d\d まで入れられません。/);
    const right = new FormData();
    right.set("code", totpCode(f!.totp.secret));
    const refused = await verifyMfaLogin({}, right);
    expect(refused.locked).toBe(true);
    // メール（Mailpit）
    const mails = await mailsTo(email);
    expect(mails.map((m) => m.Subject)).toContain("【yabumi】しばらく 6 桁を入れられません");
    const text = await mailText(mails.find((m) => m.Subject === "【yabumi】しばらく 6 桁を入れられません")!.ID);
    expect(text).toContain("2 段階認証の 6 桁の間違いが続きました。");
    expect(text).toContain("contact@yuxport.com");
    await deleteMailsTo(email);
  }, 90_000);

  it("認証アプリの鍵の形が変わっていたら（暗号化など）、確かめられないと出し、数えない", async () => {
    const c = await signUpNewUser();
    users.push(c.userId);
    const client = clientOf(c.userId);
    const email = (await client.auth.getUser()).data.user!.email!;
    const { data: f } = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "テスト" });
    await registerFactor(c.userId, f!.id);
    await verifyLikeYabumi(client, c.userId, f!.id, totpCode(f!.totp.secret));
    currentHeaders = new Headers();
    currentJar = await jarOf(await newAal1Session(email));
    const setSecret = (v: string) =>
      execFileSync("docker", ["exec", "supabase_db_yabumi", "psql", "-U", "postgres", "-At", "-v", "ON_ERROR_STOP=1", "-c", `update auth.mfa_factors set secret = '${v}' where id = '${f!.id}';`], { stdio: "ignore" });
    setSecret('{"key_id":"test","data":"x"}');
    try {
      const form = new FormData();
      form.set("code", totpCode(f!.totp.secret));
      const state = await verifyMfaLogin({}, form);
      expect(state.error).toBe("yabumi の側の不具合で、いまは 6 桁を確認できません。入れた 6 桁は、間違えた回数に数えません。時間をおいてから、認証アプリのいまの 6 桁を入れてください。");
      expect(state.locked).toBeFalsy();
      const { data: g } = await adminClient().from("mfa_guard").select("fail_streak").eq("user_id", c.userId).maybeSingle();
      expect(g?.fail_streak ?? 0).toBe(0);
    } finally {
      setSecret(f!.totp.secret);
    }
  }, 90_000);
});

describe("一度通った 6 桁（4.86）", () => {
  it("ログインの直後に、止めるで同じ 6 桁を入れると、数えずに「さっき使いました」と出す", async () => {
    const c = await signUpNewUser();
    users.push(c.userId);
    const client = clientOf(c.userId);
    const email = (await client.auth.getUser()).data.user!.email!;
    const { data: f } = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "テスト" });
    await registerFactor(c.userId, f!.id);
    await nextWindow();
    // 有効にするのはテストの準備（このあとログインの 6 桁で使うカウンタより前）
    await verifyLikeYabumi(client, c.userId, f!.id, totpCode(f!.totp.secret, Date.now(), -1));
    currentHeaders = new Headers();
    currentJar = await jarOf(await newAal1Session(email));
    const code = totpCode(f!.totp.secret);
    const login = new FormData();
    login.set("code", code);
    login.set("next", "/projects");
    await expect(verifyMfaLogin({}, login)).rejects.toThrow("REDIRECT:/projects");
    const off = new FormData();
    off.set("code", code);
    const state = await disableMfa({}, off);
    expect(state.error).toBe("一度使った 6 桁の数字は、もう使えません。間違えた回数には入りません。認証アプリの数字は 30 秒ほどで変わります。変わったら、新しい数字を入れてください。");
    expect(state.clockHint).toBeFalsy();
    expect(state.locked).toBeFalsy();
    const { data: g } = await adminClient().from("mfa_guard").select("fail_streak").eq("user_id", c.userId).maybeSingle();
    expect(g?.fail_streak ?? 0).toBe(0);
  }, 90_000);
});

describe("新しい端末からのログイン（4.86）", () => {
  it("登録してすぐの最初の端末はメールを送らずに覚える。同じ端末は送らない。印の無いブラウザから入ると送る", async () => {
    const c = await signUpNewUser();
    users.push(c.userId);
    const me = (await clientOf(c.userId).auth.getUser()).data.user!;
    const email = me.email!;
    const user = { id: c.userId, email, created_at: me.created_at };
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
    currentJar = new Map();
    expect(await noteLogin(user, mac)).toBe("first");
    const token = currentJar.get(DEVICE_COOKIE)!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await noteLogin(user, mac)).toBe("known");
    // DB には印そのものを置かない
    const { data: rows } = await adminClient().from("known_devices").select("device_hash, label").eq("user_id", c.userId);
    expect(rows).toHaveLength(1);
    expect(rows![0].device_hash).not.toContain(token);
    expect(rows![0].label).toBe("Mac の Chrome");
    currentJar = new Map();
    expect(await noteLogin(user, "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1")).toBe("new");
    const mails = await mailsTo(email);
    expect(mails.map((m) => m.Subject)).toEqual(["【yabumi】新しい端末からログインがありました"]);
    expect(await mailText(mails[0].ID)).toContain("端末: iPhone の Safari");
    await deleteMailsTo(email);
  });

  it("前からいる人（登録して 1 日より前）は、記録が無くても最初の端末で送る（仕組みを出したあとの最初のログインが攻撃した人でも知らせる）", async () => {
    const c = await signUpNewUser();
    users.push(c.userId);
    const email = (await clientOf(c.userId).auth.getUser()).data.user!.email!;
    const user = { id: c.userId, email, created_at: new Date(Date.now() - 2 * 24 * 3600_000).toISOString() };
    currentJar = new Map();
    expect(await noteLogin(user, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")).toBe("new");
    expect((await mailsTo(email)).map((m) => m.Subject)).toEqual(["【yabumi】新しい端末からログインがありました"]);
    await deleteMailsTo(email);
  });
});

describe("有効にする・止める（Server Actions）", () => {
  it("有効にする: QR を出して、6 桁で確かめると有効になる。キャンセルすると確認の済んでいない分を消す", async () => {
    const c = await signUpNewUser();
    users.push(c.userId);
    currentHeaders = new Headers();
    currentJar = await jarOf((await c.client.auth.getSession()).data.session!);

    // キャンセル
    const first = await startMfaEnroll();
    if (!first.ok) throw new Error(first.error);
    expect(first.qr).toMatch(/^data:image\/svg\+xml/);
    await expect(cancelMfaEnroll(first.factorId)).rejects.toThrow("REDIRECT:/settings#mfa");
    const { data: afterCancel } = await adminClient().auth.admin.mfa.listFactors({ userId: c.userId });
    expect(afterCancel?.factors ?? []).toHaveLength(0);

    // 有効にする（違う 6 桁は断る）
    const started = await startMfaEnroll();
    if (!started.ok) throw new Error(started.error);
    const wrong = new FormData();
    wrong.set("factorId", started.factorId);
    wrong.set("code", wrongTotpCode(started.secret));
    expect((await confirmMfaEnroll({}, wrong)).error).toContain("6 桁の数字が違います");
    // ほかの人の認証アプリの番号では確かめない
    const others = new FormData();
    others.set("factorId", mfa.factorId);
    others.set("code", "123456");
    expect((await confirmMfaEnroll({}, others)).error).toContain("QR コードの期限");
    const right = new FormData();
    right.set("factorId", started.factorId);
    right.set("code", totpCode(started.secret));
    await expect(confirmMfaEnroll({}, right)).rejects.toThrow("REDIRECT:/settings?done=mfa_on#mfa");
    const { data: factors } = await adminClient().auth.admin.mfa.listFactors({ userId: c.userId });
    expect(factors?.factors.filter((f) => f.status === "verified")).toHaveLength(1);
    // 有効にした session は aal2 のまま使える
    expect((await requireUser()).id).toBe(c.userId);

    // 2 つめ（予備）を追加する。名前は重ならない。3 つめは断る
    const second = await startMfaEnroll();
    if (!second.ok) throw new Error(second.error);
    const add = new FormData();
    add.set("factorId", second.factorId);
    add.set("code", totpCode(second.secret));
    await expect(confirmMfaEnroll({}, add)).rejects.toThrow("REDIRECT:/settings?done=mfa_added#mfa");
    const { data: two } = await adminClient().auth.admin.mfa.listFactors({ userId: c.userId });
    const verifiedTwo = (two?.factors ?? []).filter((f) => f.status === "verified");
    expect(verifiedTwo.map((f) => f.friendly_name).sort()).toEqual(["認証アプリ 1", "認証アプリ 2"]);
    expect(await startMfaEnroll()).toEqual({ ok: false, error: "認証アプリは 2 つまで登録できます。" });
    // ログインの 6 桁は、どちらのアプリの数字でも通る（1 つめで違えば 2 つめで確かめる）。
    // 2 つめの 6 桁は追加のときに使ったので、次の 30 秒を待つ（一度通った 6 桁は使い回せない）
    await nextWindow();
    const login = new FormData();
    login.set("code", totpCode(second.secret));
    login.set("next", "/projects");
    await expect(verifyMfaLogin({}, login)).rejects.toThrow("REDIRECT:/projects");

    // なくしたスマホの登録を削除する: 違う 6 桁は断る。手元に残すほう（2 つめ）の 6 桁で、合ったほうを残してもう一方を消す
    const removeWrong = new FormData();
    removeWrong.set("code", wrongTotpCode(second.secret));
    expect((await removeLostMfaFactor({}, removeWrong)).error).toContain("6 桁の数字が違います");
    await nextWindow();
    const remove = new FormData();
    remove.set("code", totpCode(second.secret));
    await expect(removeLostMfaFactor({}, remove)).rejects.toThrow("REDIRECT:/settings?done=mfa_removed#mfa");
    const { data: one } = await adminClient().auth.admin.mfa.listFactors({ userId: c.userId });
    expect((one?.factors ?? []).filter((f) => f.status === "verified").map((f) => f.id)).toEqual([second.factorId]);
    // 最後の 1 つは、ここでは消さない
    await nextWindow();
    const removeLast = new FormData();
    removeLast.set("code", totpCode(second.secret));
    await expect(removeLostMfaFactor({}, removeLast)).rejects.toThrow("REDIRECT:/settings#mfa");

    // 止める: 違う 6 桁は断り、正しい 6 桁で外れる
    const wrongOff = new FormData();
    wrongOff.set("code", wrongTotpCode(second.secret));
    expect((await disableMfa({}, wrongOff)).error).toContain("6 桁の数字が違います");
    await nextWindow();
    const off = new FormData();
    off.set("code", totpCode(second.secret));
    await expect(disableMfa({}, off)).rejects.toThrow("REDIRECT:/settings?done=mfa_off#mfa");
    const { data: afterOff } = await adminClient().auth.admin.mfa.listFactors({ userId: c.userId });
    expect(afterOff?.factors.filter((f) => f.status === "verified")).toHaveLength(0);
    // 大事な変更のメール（Mailpit）: 有効にした・追加した・削除した・止めた
    const email = (await adminClient().auth.admin.getUserById(c.userId)).data.user!.email!;
    const subjects = (await mailsTo(email)).map((m) => m.Subject).sort();
    expect(subjects).toEqual(["【yabumi】2 段階認証を有効にしました", "【yabumi】2 段階認証を止めました", "【yabumi】認証アプリの登録を削除しました", "【yabumi】認証アプリを追加しました"].sort());
    await deleteMailsTo(email);
  }, 180_000);

  it("aal1 の session からは止められない（6 桁の画面へ送る）", async () => {
    currentHeaders = new Headers();
    currentJar = await jarOf(await newAal1Session(mfa.email));
    const off = new FormData();
    off.set("code", totpCode(mfa.secret));
    await expect(disableMfa({}, off)).rejects.toThrow("REDIRECT:/login/mfa");
    const { data } = await adminClient().auth.admin.mfa.listFactors({ userId: mfa.userId });
    expect(data?.factors.filter((f) => f.status === "verified")).toHaveLength(1);
  });
});

describe("Server Action（createClient で止める。どの URL に送られても）", () => {
  const action = (extra: Record<string, string> = {}) => new Headers({ "next-action": "deadbeef", ...extra });
  // 前のテストで 6 桁を入れると、Supabase は同じ人の aal1 の session を切るので、新しく作る
  it("aal1 なら、印が無くても（proxy を通らない URL）・6 桁の前の印でも、6 桁の画面へ送る", async () => {
    currentJar = await jarOf(await newAal1Session(mfa.email));
    currentHeaders = action();
    await expect(createServerSupabase()).rejects.toThrow("REDIRECT:/login/mfa");
    currentHeaders = action({ [MFA_PASSED_HEADER]: MFA_PENDING });
    await expect(createServerSupabase()).rejects.toThrow("REDIRECT:/login/mfa");
    currentHeaders = action({ [MFA_PASSED_HEADER]: sessionIdOf(mfa.aal1) });
    await expect(createServerSupabase()).rejects.toThrow("REDIRECT:/login/mfa");
  });
  it("6 桁を入れる・ログアウトする処理（beforeMfa）と、Server Action でない表示は通す", async () => {
    currentJar = await jarOf(await newAal1Session(mfa.email));
    currentHeaders = action({ [MFA_PASSED_HEADER]: MFA_PENDING });
    await expect(createServerSupabase({ beforeMfa: true })).resolves.toBeTruthy();
    currentHeaders = new Headers();
    await expect(createServerSupabase()).resolves.toBeTruthy();
  });
  it("2 段階認証の無い人・aal2 の人の Server Action は通す", async () => {
    currentJar = await jarOf(plain.session);
    currentHeaders = action();
    await expect(createServerSupabase()).resolves.toBeTruthy();
    currentJar = await jarOf(mfa.aal2);
    currentHeaders = action({ [MFA_PASSED_HEADER]: await mfaPassToken(sessionIdOf(mfa.aal2)) });
    await expect(createServerSupabase()).resolves.toBeTruthy();
  });
});
