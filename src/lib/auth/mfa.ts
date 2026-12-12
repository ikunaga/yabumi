import type { SupabaseClient } from "@supabase/supabase-js";

// 2 段階認証（認証アプリの 6 桁。Supabase Auth の MFA の TOTP。docs/architecture.md の 4.84）。
// 認証アプリを有効にしている人は、パスワードのあとに 6 桁を入れて aal2 になるまで、アプリの画面と処理に入れない。
// 「認証アプリがあるか」は、cookie の中の利用者の情報（利用者が書き換えられる）ではなく、Auth のサーバーに問い合わせた利用者（getUser）で見る。
// proxy（src/lib/supabase/proxy.ts）と requireUser、運営者の確認から使うので、server-only にはしない

// 1 人が登録できる認証アプリの数（なくしたときの予備に、別のスマホやパソコンにも入れられる。2026-12-12 PM の依頼）
export const MAX_TOTP_FACTORS = 2;

// 新しい認証アプリの名前（Supabase は、同じ人の中で名前が重ならないことを求める）。「認証アプリ 1」「認証アプリ 2」の空いているもの
export function nextFactorName(existing: readonly { friendly_name?: string | null }[]): string {
  const used = new Set(existing.map((f) => f.friendly_name ?? ""));
  for (let n = 1; ; n++) if (!used.has(`認証アプリ ${n}`)) return `認証アプリ ${n}`;
}

// 6 桁を入れる画面
export const MFA_VERIFY_PATH = "/login/mfa";

export type VerifiedFactor = { id: string; friendlyName: string | null; createdAt: string };

type FactorLike = { id: string; status: string; factor_type: string; friendly_name?: string | null; created_at: string };

// 確認が済んだ認証アプリ（TOTP）だけを返す
export function verifiedTotpFactors(factors: readonly FactorLike[] | null | undefined): VerifiedFactor[] {
  return (factors ?? [])
    .filter((f) => f.status === "verified" && f.factor_type === "totp")
    .map((f) => ({ id: f.id, friendlyName: f.friendly_name ?? null, createdAt: f.created_at }));
}

export type MfaState =
  // 2 段階認証が無いか、いまの session で 6 桁を入れ終えている
  | { status: "ok"; aal2: boolean; factors: VerifiedFactor[] }
  // 認証アプリがあるのに、まだ 6 桁を入れていない（aal1）
  | { status: "verify"; factors: VerifiedFactor[] }
  // Auth のサーバーに問い合わせられなかった。通さない
  | { status: "error" };

// いまの session が先へ進めるか。aal は JWT の aal（getClaims の claims.aal）。
// aal2 ならそれ以上は問い合わせない（aal2 は 6 桁を入れたときにしか付かない）。aal1 のときだけ getUser で認証アプリの有無を見る
export async function mfaState(supabase: SupabaseClient, aal: unknown): Promise<MfaState> {
  if (aal === "aal2") return { status: "ok", aal2: true, factors: [] };
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return { status: "error" };
  const factors = verifiedTotpFactors(data.user.factors);
  if (factors.length > 0) return { status: "verify", factors };
  return { status: "ok", aal2: false, factors };
}

// 6 桁の入力を数字 6 つにそろえる（全角の数字・空白・ハイフンを許す）。形が違えば null
export function normalizeTotpCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[\s\-‐－ー]/g, "");
  return /^\d{6}$/.test(code) ? code : null;
}

// パスワードを変えるときに、メールの確認のコードが要るか（secure_password_change）。
// Supabase は、いまの session を作ってから 24 時間たっていると求める。session を作った時刻は、JWT の amr（ログインのしかたと時刻）の一番古いものとみなす。
// わからなければ要る側にする（要らないのに出しても、コードを入れれば変えられる）
export const REAUTH_AFTER_MS = 24 * 60 * 60 * 1000;
export function needsReauthForPassword(amr: unknown, now = Date.now()): boolean {
  if (!Array.isArray(amr)) return true;
  const times = amr.map((a) => (a && typeof a === "object" && "timestamp" in a ? Number((a as { timestamp: unknown }).timestamp) : NaN)).filter((t) => Number.isFinite(t) && t > 0);
  if (times.length === 0) return true;
  // 少し余裕を見て、23 時間 50 分をこえたら要る側にする
  return now - Math.min(...times) * 1000 > REAUTH_AFTER_MS - 10 * 60 * 1000;
}
