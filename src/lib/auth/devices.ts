import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendSecurityMail } from "./security-mail";

// 新しい端末からのログインを知らせる（docs/architecture.md の 4.86）。
// ブラウザに長く持つ印（ランダムな番号）を cookie に置き、DB にはそのハッシュと大まかな端末の名前だけを残す（IP アドレス・位置・User-Agent そのものは残さない）。
// 印の無いブラウザ・知らない印のブラウザからパスワードが通ったら、本人にメールを送る。
// 記録が 1 つも無い人は、登録して 1 日以内なら送らない（登録してすぐのログイン）。それより前からいる人には送る
// （この仕組みを出す前からいる人の、出したあとの最初のログインが、攻撃した人のものでも知らせるため。2026-12-13 の読み直しの指摘 L1）

export const DEVICE_COOKIE = "yabumi_device";
const DEVICE_MAX_AGE = 400 * 24 * 60 * 60; // ブラウザが持てる最長（400 日）

// 利用者の ID を混ぜる（同じブラウザで入った別のアカウントが、DB の中で結び付かないようにする。読み直しの指摘 L2）
export function deviceHash(userId: string, token: string): string {
  return createHash("sha256").update(`${userId}:${token}`).digest("hex");
}

const NEW_ACCOUNT_MS = 24 * 60 * 60 * 1000;

// User-Agent から、大まかな端末の名前（例:「Mac の Chrome」）。分からないところは「不明な端末」
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "Linux" : null;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\/|FxiOS/.test(ua) ? "Firefox" : /Chrome\/|CriOS/.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : null;
  if (os && browser) return `${os} の ${browser}`;
  return os ?? browser ?? "不明な端末";
}

// パスワードが通ったあとに呼ぶ。新しい端末なら記録し、前から使っている端末があればメールを送る
export async function noteLogin(user: { id: string; email?: string | null; created_at?: string }, userAgent: string | null, deps: { send?: typeof sendSecurityMail } = {}): Promise<"known" | "first" | "new"> {
  const jar = await cookies();
  let token = jar.get(DEVICE_COOKIE)?.value;
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) token = randomBytes(32).toString("base64url");
  jar.set(DEVICE_COOKIE, token, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: DEVICE_MAX_AGE });
  const hash = deviceHash(user.id, token);
  const admin = createAdminClient();
  const { data: known } = await admin.from("known_devices").select("id").eq("user_id", user.id).eq("device_hash", hash).maybeSingle();
  if (known) {
    await admin.from("known_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", known.id);
    return "known";
  }
  const { count } = await admin.from("known_devices").select("id", { count: "exact", head: true }).eq("user_id", user.id);
  const label = deviceLabel(userAgent);
  const { error } = await admin.from("known_devices").insert({ user_id: user.id, device_hash: hash, label });
  if (error) {
    console.error("[devices] 端末を記録できませんでした", error.code ?? error.message);
    return "known";
  }
  const createdAt = user.created_at ? new Date(user.created_at).getTime() : Number.NaN;
  if (!count && Number.isFinite(createdAt) && Date.now() - createdAt < NEW_ACCOUNT_MS) return "first";
  await (deps.send ?? sendSecurityMail)(user.email, { kind: "new_device", device: label });
  return "new";
}
