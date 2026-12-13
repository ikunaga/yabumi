import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendSecurityMail } from "./security-mail";

// 新しい端末からのログインを知らせる（docs/architecture.md の 4.86）。
// ブラウザに長く持つ印（ランダムな番号）を cookie に置き、DB にはそのハッシュと大まかな端末の名前だけを残す（IP アドレス・位置・User-Agent そのものは残さない）。
// 印の無いブラウザ・知らない印のブラウザからパスワードが通ったら、本人にメールを送る。初めての端末（記録が 1 つも無い人）には送らない

export const DEVICE_COOKIE = "yabumi_device";
const DEVICE_MAX_AGE = 400 * 24 * 60 * 60; // ブラウザが持てる最長（400 日）

export function deviceHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// User-Agent から、大まかな端末の名前（例:「Mac の Chrome」）。分からないところは「不明な端末」
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "Linux" : null;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\/|FxiOS/.test(ua) ? "Firefox" : /Chrome\/|CriOS/.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : null;
  if (os && browser) return `${os} の ${browser}`;
  return os ?? browser ?? "不明な端末";
}

// パスワードが通ったあとに呼ぶ。新しい端末なら記録し、前から使っている端末があればメールを送る
export async function noteLogin(user: { id: string; email?: string | null }, userAgent: string | null, deps: { send?: typeof sendSecurityMail } = {}): Promise<"known" | "first" | "new"> {
  const jar = await cookies();
  let token = jar.get(DEVICE_COOKIE)?.value;
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) token = randomBytes(32).toString("base64url");
  jar.set(DEVICE_COOKIE, token, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: DEVICE_MAX_AGE });
  const hash = deviceHash(token);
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
  if (!count) return "first";
  await (deps.send ?? sendSecurityMail)(user.email, { kind: "new_device", device: label });
  return "new";
}
