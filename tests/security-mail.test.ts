// 大事な変更のメールの文・Mailpit に送る条件・端末の名前（docs/architecture.md の 4.86）
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => { throw new Error("使わない"); } }));

const { securityMail, sendSecurityMail } = await import("@/lib/auth/security-mail");
const { formatJaDateTime } = await import("@/lib/auth/format-time");
const { mfaLockedMessage } = await import("@/lib/auth/mfa-lock");
const { deviceLabel, deviceHash } = await import("@/lib/auth/devices");
const { mailpitUrl, sendUserMail } = await import("@/lib/notify/user-mail");

const AT = new Date("2026-12-13T06:04:00Z"); // 日本時間 15:04

describe("日本の時刻", () => {
  it("「12月13日 15:04」の形", () => {
    expect(formatJaDateTime(AT)).toBe("12月13日 15:04");
    expect(formatJaDateTime(new Date("2026-12-31T15:00:00Z"))).toBe("1月1日 00:00");
  });
  it("止めているときの文に、解除の時刻が入る", () => {
    expect(mfaLockedMessage(AT)).toContain("12月13日 15:04 まで入れられません");
  });
});

describe("メールの文", () => {
  const kinds = [
    { kind: "mfa_on" },
    { kind: "mfa_added" },
    { kind: "mfa_removed" },
    { kind: "mfa_off" },
    { kind: "password_changed" },
    { kind: "mfa_locked", until: AT, reason: "streak" },
    { kind: "mfa_locked", until: AT, reason: "direct" },
    { kind: "new_device", device: "Mac の Chrome" },
  ] as const;
  it.each(kinds)("$kind: 件名は【yabumi】、本文に日時・心当たりが無いとき・問い合わせ先", (event) => {
    const { subject, text } = securityMail(event, AT);
    expect(subject).toMatch(/^【yabumi】/);
    expect(text).toContain("日時: 日本時間 12月13日 15:04");
    expect(text).toContain("contact@yuxport.com");
    expect(text).toMatch(/心当たりが無いとき|ご自分でないなら|すぐにパスワードを変えてください/);
  });
  it("止めたときは、解除の時刻と、画面を通さない試しかどうかを書く", () => {
    expect(securityMail({ kind: "mfa_locked", until: AT, reason: "direct" }, AT).text).toContain("ほかの人が、あなたのパスワードでログインしようとした");
    expect(securityMail({ kind: "mfa_locked", until: AT, reason: "streak" }, AT).text).toContain("間違いが続きました");
    expect(securityMail({ kind: "mfa_locked", until: AT, reason: "daily" }, AT).text).toContain("12月13日 15:04 まで");
  });
  it("新しい端末は、端末の名前を書く", () => {
    expect(securityMail({ kind: "new_device", device: "iPhone の Safari" }, AT).text).toContain("端末: iPhone の Safari");
  });
  it("宛先が無ければ送らない。送れなくてもエラーにしない", async () => {
    const send = vi.fn(async () => "failed" as const);
    expect(await sendSecurityMail(null, { kind: "mfa_on" }, { send })).toBe("skipped");
    expect(await sendSecurityMail("a@example.com", { kind: "mfa_on" }, { send })).toBe("failed");
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("Mailpit に送る条件（本番では決して送らない）", () => {
  it("RESEND_API_KEY が無く、production でなく、MAILPIT_URL があるときだけ", () => {
    expect(mailpitUrl({ NODE_ENV: "development", MAILPIT_URL: "http://127.0.0.1:55324/" })).toBe("http://127.0.0.1:55324");
    expect(mailpitUrl({ NODE_ENV: "test", MAILPIT_URL: "http://x" })).toBe("http://x");
    expect(mailpitUrl({ NODE_ENV: "production", MAILPIT_URL: "http://x" })).toBeNull();
    expect(mailpitUrl({ NODE_ENV: "development", MAILPIT_URL: "http://x", RESEND_API_KEY: "re_x" })).toBeNull();
    expect(mailpitUrl({ NODE_ENV: "development" })).toBeNull();
  });
  it("production では、MAILPIT_URL があっても Mailpit に送らない", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MAILPIT_URL", "http://127.0.0.1:55324");
    vi.stubEnv("RESEND_API_KEY", "");
    const fetcher = vi.fn();
    expect(await sendUserMail({ to: "a@example.com", subject: "s", text: "t" }, { fetch: fetcher as unknown as typeof fetch })).toBe("skipped");
    expect(fetcher).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
  it("開発では Mailpit の送信の API に送る", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("MAILPIT_URL", "http://127.0.0.1:55324");
    vi.stubEnv("RESEND_API_KEY", "");
    const fetcher = vi.fn(async () => new Response("{}", { status: 200 }));
    expect(await sendUserMail({ to: "a@example.com", subject: "件名", text: "本文" }, { fetch: fetcher as unknown as typeof fetch })).toBe("sent");
    const [target, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(target).toBe("http://127.0.0.1:55324/api/v1/send");
    expect(JSON.parse(String(init.body))).toMatchObject({ To: [{ Email: "a@example.com" }], Subject: "件名", Text: "本文" });
    vi.unstubAllEnvs();
  });
});

describe("端末の名前と印", () => {
  it.each([
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "Mac の Chrome"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1", "iPhone の Safari"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0", "Windows の Edge"],
    ["Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36", "Android の Chrome"],
    ["", "不明な端末"],
  ])("%s → %s", (ua, label) => {
    expect(deviceLabel(ua)).toBe(label);
  });
  it("印はハッシュ（16 進 64 文字）にして置く。利用者の ID を混ぜる（同じブラウザの別のアカウントと結び付かない）", () => {
    expect(deviceHash("user-a", "abc")).toMatch(/^[0-9a-f]{64}$/);
    expect(deviceHash("user-a", "abc")).toBe(deviceHash("user-a", "abc"));
    expect(deviceHash("user-a", "abc")).not.toBe(deviceHash("user-b", "abc"));
  });
});
