import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendSecurityMail } from "./security-mail";

// 人ごとの 6 桁の失敗の上限（docs/architecture.md の 4.86。supabase/migrations/20261213100000_mfa_hardening.sql）。
// 6 桁は DB の中で先に確かめて数え（mfa_attempt。1 つのトランザクションで終わる）、合っていたときだけ、その回の通行券を置く。
// そのあと Auth の verify で aal2 にし（Auth の hook が、通行券の無い aal2 を出さない）、どう終わっても通行券を片付ける（mfa_pass_end）。
// 続けて 5 回で 15 分、日本の 1 日で 20 回で翌日の 0 時まで止める。止めたら本人にメールで知らせる

export type MfaAttempt =
  | { status: "ok"; factorId: string; passId: number }
  | { status: "wrong"; lockedUntil: Date | null }
  // 一度通った 6 桁と同じ（数えない。合った 6 桁でしか起きない）
  | { status: "reused" }
  | { status: "locked"; until: Date }
  | { status: "unavailable" }
  | { status: "error" };

// 6 桁を確かめる（factorIds の認証アプリのどれかと合えばよい）。調べられないときは error（確かめずに断る）
export async function attemptMfa(user: { id: string; email?: string | null }, sessionId: string, factorIds: readonly string[], code: string): Promise<MfaAttempt> {
  const { data, error } = await createAdminClient().rpc("mfa_attempt", { p_user_id: user.id, p_session_id: sessionId, p_factor_ids: [...factorIds], p_code: code });
  const row = data?.[0];
  if (error || !row) {
    console.error("[mfa-attempts] 6 桁を確かめられませんでした", error?.code ?? "no row");
    return { status: "error" };
  }
  switch (row.status) {
    case "ok":
      return row.factor_id && row.pass_id != null ? { status: "ok", factorId: row.factor_id, passId: Number(row.pass_id) } : { status: "error" };
    case "locked":
      return row.locked_until ? { status: "locked", until: new Date(row.locked_until) } : { status: "error" };
    case "reused":
      return { status: "reused" };
    case "unavailable":
      console.error("[mfa-attempts] 認証アプリの鍵の形が変わっていて、6 桁を確かめられません");
      return { status: "unavailable" };
    case "wrong": {
      if (!row.newly_locked || !row.locked_until) return { status: "wrong", lockedUntil: null };
      const until = new Date(row.locked_until);
      await sendSecurityMail(user.email, { kind: "mfa_locked", until, reason: row.reason === "daily" ? "daily" : "streak" });
      return { status: "wrong", lockedUntil: until };
    }
    default:
      return { status: "error" };
  }
}

// Auth の verify のあとに、どう終わっても呼ぶ。yabumi の verify が通らなかったのに通行券が使われていたら（同じ session から別に 6 桁が送られた）、
// DB がその session を消して止め、true を返す
export async function endMfaPass(passId: number, ok: boolean): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("mfa_pass_end", { p_pass_id: passId, p_ok: ok });
  if (error) {
    console.error("[mfa-attempts] 通行券を片付けられませんでした", error.code ?? error.message);
    return false;
  }
  return data === true;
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
