import { RESEND_API_URL } from "./operator";

// 利用者あてのメール（伴走の声かけ。docs/architecture.md の 4.27）。送るのは Resend の API（運営者への知らせと同じ）。
// RESEND_API_KEY がない環境（ローカルなど）では送らず、ログに件名だけ残す（本文やメールアドレスは残さない）
const DEFAULT_FROM = "yabumi <noreply@yabumi.app>";

export type UserMail = { to: string; subject: string; text: string; headers?: Record<string, string> };
export type UserMailDeps = { fetch?: typeof fetch; apiKey?: string | null; from?: string };
export type UserMailResult = "sent" | "skipped" | "failed";

// ローカルで本文を確かめるため、Mailpit（ローカルの Supabase のメールの受け箱）に送る先（2026-12-13 PM の了承）。
// RESEND_API_KEY が無く、NODE_ENV が production でなく、MAILPIT_URL があるときだけ。本番では決して Mailpit に送らない
export function mailpitUrl(env: { NODE_ENV?: string; MAILPIT_URL?: string; RESEND_API_KEY?: string } = process.env): string | null {
  if (env.RESEND_API_KEY || env.NODE_ENV === "production" || !env.MAILPIT_URL) return null;
  return env.MAILPIT_URL.replace(/\/$/, "");
}

async function sendToMailpit(base: string, mail: UserMail, from: string, fetcher: typeof fetch): Promise<UserMailResult> {
  const address = from.match(/<([^>]+)>/)?.[1] ?? from;
  try {
    const res = await fetcher(`${base}/api/v1/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ From: { Email: address, Name: "yabumi" }, To: [{ Email: mail.to }], Subject: mail.subject, Text: mail.text, ...(mail.headers ? { Headers: mail.headers } : {}) }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

export async function sendUserMail(mail: UserMail, deps: UserMailDeps = {}): Promise<UserMailResult> {
  const apiKey = deps.apiKey === undefined ? process.env.RESEND_API_KEY : deps.apiKey;
  const mailpit = deps.apiKey === undefined ? mailpitUrl() : null;
  if (!apiKey && mailpit) return sendToMailpit(mailpit, mail, deps.from ?? process.env.NOTIFY_EMAIL_FROM ?? process.env.OPERATOR_EMAIL_FROM ?? DEFAULT_FROM, deps.fetch ?? fetch);
  if (!apiKey) {
    console.warn("[user-mail] RESEND_API_KEY がないので送りません:", mail.subject);
    return "skipped";
  }
  try {
    const res = await (deps.fetch ?? fetch)(RESEND_API_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: deps.from ?? process.env.NOTIFY_EMAIL_FROM ?? process.env.OPERATOR_EMAIL_FROM ?? DEFAULT_FROM,
        to: [mail.to],
        subject: mail.subject,
        text: mail.text,
        ...(mail.headers ? { headers: mail.headers } : {}),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error("[user-mail] メールを送れませんでした", res.status, await res.text().catch(() => ""));
      return "failed";
    }
    return "sent";
  } catch (e) {
    console.error("[user-mail] メールを送れませんでした", e instanceof Error ? e.message : e);
    return "failed";
  }
}
