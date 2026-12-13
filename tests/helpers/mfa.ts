// テスト用: yabumi のサーバーと同じ手順で 6 桁を確かめる（docs/architecture.md の 4.86）。
// 6 桁を DB の中で先に確かめ（mfa_attempt。合えば通行券を置く）、Auth の verify で aal2 にし、通行券を片付ける（mfa_pass_end）
import type { TestClient } from "./supabase";
import { adminClient } from "./supabase";

export function sessionIdOf(accessToken: string): string {
  return JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString()).session_id;
}

export function aalOf(accessToken: string): string {
  return JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString()).aal;
}

// yabumi から登録したものとして記録する（記録に無い確認済みの認証アプリは、ジョブが外す）
export async function registerFactor(userId: string, factorId: string) {
  const { error } = await adminClient().from("mfa_known_factors").insert({ user_id: userId, factor_id: factorId });
  if (error) throw error;
}

export async function verifyLikeYabumi(client: TestClient, userId: string, factorId: string, code: string) {
  const { data } = await client.auth.getSession();
  if (!data.session) throw new Error("session がありません");
  const admin = adminClient();
  const attempt = await admin.rpc("mfa_attempt", { p_user_id: userId, p_session_id: sessionIdOf(data.session.access_token), p_factor_ids: [factorId], p_code: code });
  if (attempt.error) throw attempt.error;
  const row = attempt.data?.[0];
  if (row?.status !== "ok" || row.pass_id == null) throw new Error(`6 桁が通りませんでした: ${row?.status}`);
  const result = await client.auth.mfa.challengeAndVerify({ factorId, code });
  const end = await admin.rpc("mfa_pass_end", { p_pass_id: row.pass_id, p_ok: !result.error });
  if (end.error) throw end.error;
  return result;
}

// テスト用: 最後に合ったカウンタを忘れさせる（同じ 30 秒の間に、同じ 6 桁で続けて確かめるテストのため。本番では使い回させない）
export async function forgetCounter(factorId: string) {
  const { error } = await adminClient().from("mfa_known_factors").update({ last_counter: null }).eq("factor_id", factorId);
  if (error) throw error;
}
