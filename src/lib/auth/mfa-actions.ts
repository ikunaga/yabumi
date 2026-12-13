"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { beginMfaAttempt, endMfaAttempt, registerKnownFactor } from "./mfa-attempts";
import { mfaLockedMessage } from "./mfa-lock";
import { sendSecurityMail } from "./security-mail";
import { MAX_TOTP_FACTORS, nextFactorName, normalizeTotpCode, verifiedTotpFactors, type VerifiedFactor } from "./mfa";
import { safeNextPath } from "./redirect";
import { requireUser } from "./user";

// 2 段階認証（4.84）の操作。有効にする・認証アプリを追加する（QR を出す → 6 桁で確かめる）・なくしたスマホの登録を削除する・止める（6 桁で本人か確かめる）・ログインのときの 6 桁。
// 認証アプリは 1 人 2 つまで（なくしたときの予備）。6 桁は、どちらの認証アプリのものでもよい

// clockHint: 6 桁が違うときだけ true（スマホの時計のずれの案内を出す）。locked: 間違いが続いて止めている（欄とボタンを押せなくする）
export type MfaFormState = { error?: string; clockHint?: boolean; locked?: boolean };

const SESSION_GONE = "ログインが切れました。もう一度ログインしてください。";

function mfaLockedState(until: Date): MfaFormState {
  return { error: mfaLockedMessage(until), locked: true };
}

const WRONG_CODE = new Set(["mfa_verification_failed", "mfa_verification_rejected"]);

// 6 桁を確かめられなかったときの、画面に返す形
function codeFailure(code: string | undefined): MfaFormState {
  return { error: mfaError(code), clockHint: WRONG_CODE.has(code ?? "") };
}

export type EnrollStart = { ok: true; factorId: string; qr: string; secret: string } | { ok: false; error: string };

const CODE_FORMAT = "認証アプリに出ている 6 桁の数字を入れてください。";

// Supabase の MFA のエラーを、利用者向けの日本語にする
function mfaError(code: string | undefined): string {
  switch (code) {
    case "mfa_verification_failed":
    case "mfa_verification_rejected":
      return "6 桁の数字が違います。認証アプリのいまの数字を入れてください。";
    case "mfa_challenge_expired":
      return "時間がたちすぎました。認証アプリのいまの数字を入れてください。";
    // Supabase の確認の回数の上限は 5 分ごとの数（supabase/config.toml の [auth.rate_limit] token_verifications）
    case "over_request_rate_limit":
      return "試した回数が多すぎます。5 分ほど待ってから、もう一度入れてください。";
    case "too_many_enrolled_mfa_factors":
      return "認証アプリを登録できる数をこえました。問い合わせ先にご連絡ください。";
    case "mfa_totp_enroll_not_enabled":
    case "mfa_totp_verify_not_enabled":
      return "いまは 2 段階認証を使えません。時間をおいてもう一度お試しください。";
    default:
      return "確認できませんでした。時間をおいてもう一度お試しください。";
  }
}

// 本人の利用者の情報（Auth のサーバーに問い合わせる）。認証アプリの一覧も入っている
async function currentUserFactors(opts: { beforeMfa?: boolean } = {}) {
  const supabase = await createClient(opts);
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return { supabase, user: data.user, verified: verifiedTotpFactors(data.user.factors) };
}

type Current = NonNullable<Awaited<ReturnType<typeof currentUserFactors>>>;

// 6 桁を 1 回確かめる（4.86）。止めていれば確かめない。直前に通行券を置き（Auth の hook が、通行券の無い aal2 を出さない）、
// あとで結果を数える。2 つのアプリで試しても、利用者が 1 回入れたなら 1 回と数える。回数の上限などのエラーは数えない
async function guardedAttempt<T extends object>(current: Current, verify: () => Promise<T | { failure: MfaFormState }>): Promise<T | { failure: MfaFormState }> {
  const { data } = await current.supabase.auth.getClaims();
  const sessionId = typeof data?.claims?.session_id === "string" ? data.claims.session_id : null;
  if (!sessionId) return { failure: { error: SESSION_GONE } };
  const begin = await beginMfaAttempt(current.user.id, sessionId);
  if (begin.status === "error") return { failure: { error: mfaError(undefined) } };
  if (begin.status === "locked") return { failure: mfaLockedState(begin.until) };
  // どう終わっても通行券を消す（例外のときは数えた 1 回を戻してから投げ直す）
  let result: T | { failure: MfaFormState };
  try {
    result = await verify();
  } catch (e) {
    // 途中で 6 桁を比べたかもしれないので、数えたまま（fail）にする
    await endMfaAttempt(current.user.id, "fail", current.user.email);
    throw e;
  }
  const outcome = !("failure" in result) ? "ok" : result.failure.clockHint ? "fail" : "void";
  const locked = await endMfaAttempt(current.user.id, outcome, current.user.email);
  if (locked) return { failure: mfaLockedState(locked.until) };
  return result;
}

// 6 桁を、登録してある認証アプリのどれかで確かめる（どちらのアプリの数字でもよい）。通ったアプリを返す
async function verifyWithAny(supabase: Awaited<ReturnType<typeof createClient>>, factors: readonly VerifiedFactor[], code: string): Promise<{ factor: VerifiedFactor } | { failure: MfaFormState }> {
  let lastCode: string | undefined;
  let wrongCode: string | undefined;
  for (const factor of factors) {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (!error) return { factor };
    lastCode = error.code;
    if (WRONG_CODE.has(error.code ?? "")) wrongCode = error.code;
    // 回数の上限などは、ほかのアプリで試しても同じ
    if (!WRONG_CODE.has(error.code ?? "")) break;
  }
  // どれかのアプリで 6 桁を比べて違ったなら、ほかがエラーでも「違った」（数えた 1 回を戻さない）
  return { failure: codeFailure(wrongCode ?? lastCode) };
}

// 有効にする・追加する 1: 認証アプリに読ませる QR コードとキーを作る。
// 途中で閉じた前回の分（確認の済んでいないもの）は、先に片付ける
export async function startMfaEnroll(): Promise<EnrollStart> {
  await requireUser();
  const current = await currentUserFactors();
  if (!current) return { ok: false, error: "ログインが切れました。もう一度ログインしてください。" };
  const { supabase, user, verified } = current;
  if (verified.length >= MAX_TOTP_FACTORS) return { ok: false, error: `認証アプリは ${MAX_TOTP_FACTORS} つまで登録できます。` };
  for (const f of user.factors ?? []) {
    if (f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const names = (user.factors ?? []).filter((f) => f.status === "verified");
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: nextFactorName(names), issuer: "yabumi" });
  if (error || !data) {
    console.error("[mfa] 登録を始められませんでした", error?.code ?? error?.message);
    return { ok: false, error: mfaError(error?.code) };
  }
  // yabumi から登録したものとして記録する（記録に無い確認済みの認証アプリは、ジョブが外す。4.86）
  if (!(await registerKnownFactor(user.id, data.id))) {
    await supabase.auth.mfa.unenroll({ factorId: data.id });
    return { ok: false, error: mfaError(undefined) };
  }
  return { ok: true, factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

// 有効にする 2: 6 桁で確かめる。確かめられたら、いまの session も 6 桁を入れた状態（aal2）になる
export async function confirmMfaEnroll(_prev: MfaFormState, formData: FormData): Promise<MfaFormState> {
  await requireUser();
  const code = normalizeTotpCode(formData.get("code"));
  if (!code) return { error: CODE_FORMAT };
  const current = await currentUserFactors();
  if (!current) return { error: SESSION_GONE };
  const factorId = String(formData.get("factorId") ?? "");
  // 自分の、まだ確認の済んでいない認証アプリだけ
  const factor = (current.user.factors ?? []).find((f) => f.id === factorId && f.status !== "verified");
  if (!factor) return { error: "QR コードの期限が切れました。「キャンセル」を押して、「QR コードを出す」からやり直してください。" };
  const result = await guardedAttempt<{ ok: true }>(current, async () => {
    const { error } = await current.supabase.auth.mfa.challengeAndVerify({ factorId, code });
    return error ? { failure: codeFailure(error.code) } : { ok: true as const };
  });
  if ("failure" in result) return result.failure;
  const adding = current.verified.length > 0;
  await sendSecurityMail(current.user.email, { kind: adding ? "mfa_added" : "mfa_on" });
  redirect(adding ? "/settings?done=mfa_added#mfa" : "/settings?done=mfa_on#mfa");
}

// 有効にするのをやめる: 確認の済んでいない分を消す
export async function cancelMfaEnroll(factorId: string): Promise<void> {
  await requireUser();
  const current = await currentUserFactors();
  const factor = current?.user.factors?.find((f) => f.id === factorId && f.status !== "verified");
  if (current && factor) await current.supabase.auth.mfa.unenroll({ factorId });
  redirect("/settings#mfa");
}

// 止める: 6 桁で本人か確かめてから、登録してある認証アプリをすべて外す
export async function disableMfa(_prev: MfaFormState, formData: FormData): Promise<MfaFormState> {
  await requireUser();
  const code = normalizeTotpCode(formData.get("code"));
  if (!code) return { error: CODE_FORMAT };
  const current = await currentUserFactors();
  if (!current) return { error: "ログインが切れました。もう一度ログインしてください。" };
  if (current.verified.length === 0) redirect("/settings#mfa");
  const verified = await guardedAttempt(current, () => verifyWithAny(current.supabase, current.verified, code));
  if ("failure" in verified) return verified.failure;
  for (const f of current.verified) {
    const { error: unenrollError } = await current.supabase.auth.mfa.unenroll({ factorId: f.id });
    if (unenrollError) {
      console.error("[mfa] 止められませんでした", unenrollError.code ?? unenrollError.message);
      return { error: "止められませんでした。時間をおいてもう一度お試しください。" };
    }
  }
  await sendSecurityMail(current.user.email, { kind: "mfa_off" });
  redirect("/settings?done=mfa_off#mfa");
}

// なくしたスマホの登録を削除する（2 つ登録しているときだけ）。手元に残すスマホの 6 桁を入れてもらい、数字が合ったほうを残して、
// もう一方を削除する（どちらが「1」「2」かを利用者に見分けさせない。2026-12-12 の文の確認の指摘）
export async function removeLostMfaFactor(_prev: MfaFormState, formData: FormData): Promise<MfaFormState> {
  await requireUser();
  const code = normalizeTotpCode(formData.get("code"));
  if (!code) return { error: CODE_FORMAT };
  const current = await currentUserFactors();
  if (!current) return { error: "ログインが切れました。もう一度ログインしてください。" };
  // 1 つだけなら、ここでは消さない（止めるときは「2 段階認証を止める」）
  if (current.verified.length < 2) redirect("/settings#mfa");
  const verified = await guardedAttempt(current, () => verifyWithAny(current.supabase, current.verified, code));
  if ("failure" in verified) return verified.failure;
  for (const f of current.verified) {
    if (f.id === verified.factor.id) continue;
    const { error } = await current.supabase.auth.mfa.unenroll({ factorId: f.id });
    if (error) {
      console.error("[mfa] 削除できませんでした", error.code ?? error.message);
      return { error: "削除できませんでした。時間をおいてもう一度お試しください。" };
    }
  }
  await sendSecurityMail(current.user.email, { kind: "mfa_removed" });
  redirect("/settings?done=mfa_removed#mfa");
}

// ログインのとき: パスワードのあとに 6 桁を入れる（requireUser は使わない。ここは 6 桁の前の人が来るところ）
export async function verifyMfaLogin(_prev: MfaFormState, formData: FormData): Promise<MfaFormState> {
  const code = normalizeTotpCode(formData.get("code"));
  if (!code) return { error: CODE_FORMAT };
  // 6 桁の前の人が来るところなので、createClient の 2 段階認証の確かめは通す
  const current = await currentUserFactors({ beforeMfa: true });
  if (!current) redirect("/login");
  const next = safeNextPath(formData.get("next"));
  if (current.verified.length === 0) redirect(next);
  const verified = await guardedAttempt(current, () => verifyWithAny(current.supabase, current.verified, code));
  if ("failure" in verified) return verified.failure;
  redirect(next);
}
