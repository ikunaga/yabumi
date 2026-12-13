import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendSecurityMail } from "./security-mail";

// 人ごとの 6 桁の失敗の上限（docs/architecture.md の 4.86。supabase/migrations/20261213100000_mfa_hardening.sql）。
// 6 桁を確かめる直前に、この回を先に失敗として数えて通行券を置き（Auth の hook が、通行券の無い aal2 を出さない）、
// 確かめたあとに結果を渡す（通ったとき・6 桁と関係なく終わったときは数を戻す）。同時にいくつ送っても上限をこえない。
// 続けて 5 回で 15 分、日本の 1 日で 20 回で翌日の 0 時まで止める。止めたら本人にメールで知らせる

export type AttemptBegin = { status: "ok" } | { status: "locked"; until: Date } | { status: "error" };

// 止めていれば解除の時刻。調べられないときは error（確かめずに断る）
export async function beginMfaAttempt(userId: string, sessionId: string): Promise<AttemptBegin> {
  const { data, error } = await createAdminClient().rpc("mfa_attempt_begin", { p_user_id: userId, p_session_id: sessionId });
  if (error) {
    console.error("[mfa-attempts] 通行券を置けませんでした", error.code ?? error.message);
    return { status: "error" };
  }
  return data ? { status: "locked", until: new Date(data) } : { status: "ok" };
}

// ok: 通った・fail: 6 桁が違った・void: 6 桁と関係なく終わった（エラー・ログイン切れ・例外）
export type AttemptResult = "ok" | "fail" | "void";

// 結果を渡し、通行券を消す。この回で止めたら、解除の時刻を返し、本人にメールを送る
export async function endMfaAttempt(userId: string, result: AttemptResult, email: string | null | undefined): Promise<{ until: Date } | null> {
  const { data, error } = await createAdminClient().rpc("mfa_attempt_end", { p_user_id: userId, p_result: result });
  if (error) {
    console.error("[mfa-attempts] 結果を数えられませんでした", error.code ?? error.message);
    return null;
  }
  const row = data?.[0];
  if (!row?.newly_locked || !row.locked_until) return null;
  const until = new Date(row.locked_until);
  await sendSecurityMail(email, { kind: "mfa_locked", until, reason: row.reason === "daily" ? "daily" : "streak" });
  return { until };
}

// いま止めているなら、解除の時刻（/login/mfa を開いたときに出す）
export async function currentMfaLock(userId: string): Promise<Date | null> {
  const { data } = await createAdminClient().from("mfa_guard").select("locked_until").eq("user_id", userId).maybeSingle();
  const until = data?.locked_until ? new Date(data.locked_until) : null;
  return until && until.getTime() > Date.now() ? until : null;
}

// yabumi が登録を始めた認証アプリとして記録する（記録に無い確認済みのものは、ジョブが外す）
export async function registerKnownFactor(userId: string, factorId: string): Promise<boolean> {
  const { error } = await createAdminClient().from("mfa_known_factors").insert({ user_id: userId, factor_id: factorId });
  if (error) console.error("[mfa-attempts] 認証アプリを記録できませんでした", error.code ?? error.message);
  return !error;
}
