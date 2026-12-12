// proxy が 2 段階認証（4.84）を確かめ終えたことを、後ろの画面と処理に渡す印。
// request のヘッダー（MFA_PASSED_HEADER）に入れる。ブラウザが同じ名前のヘッダーを送っても使えないように、
// 「ok.<session の番号>.<サーバーだけが知る鍵での署名>」にする（proxy を通らない URL で送られても、署名を作れない）。
// 鍵は SUPABASE_SECRET_KEY から作る（新しい環境変数は足さない。proxy とサーバーの両方にある）。Web Crypto だけを使う
export const MFA_PASSED_HEADER = "x-yabumi-mfa-passed";
// 2 段階認証が要るのに、まだ 6 桁を入れていない（Server Action だけで付ける。6 桁の画面とログアウトの処理は通す）
export const MFA_PENDING = "verify";

const encoder = new TextEncoder();
let keyPromise: Promise<CryptoKey> | null = null;

function signingKey(): Promise<CryptoKey> {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("環境変数 SUPABASE_SECRET_KEY が設定されていません。");
  keyPromise ??= crypto.subtle.importKey("raw", encoder.encode(`yabumi-mfa-pass:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return keyPromise;
}

async function sign(sessionId: string): Promise<string> {
  const mac = await crypto.subtle.sign("HMAC", await signingKey(), encoder.encode(`ok:${sessionId}`));
  return Buffer.from(mac).toString("base64url");
}

export async function mfaPassToken(sessionId: string): Promise<string> {
  return `ok.${sessionId}.${await sign(sessionId)}`;
}

// 同じ session を、proxy が確かめ終えた印か
export async function isMfaPassToken(value: string | null | undefined, sessionId: unknown): Promise<boolean> {
  if (!value || typeof sessionId !== "string" || !sessionId) return false;
  const [kind, sid, mac] = value.split(".");
  if (kind !== "ok" || sid !== sessionId || !mac) return false;
  const expected = await sign(sessionId);
  if (expected.length !== mac.length) return false;
  let diff = 0;
  for (let i = 0; i < mac.length; i++) diff |= mac.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
