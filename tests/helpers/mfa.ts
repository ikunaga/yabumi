// テスト用: yabumi のサーバーと同じ手順で 6 桁を確かめる（docs/architecture.md の 4.86）。
// Auth の hook は、通行券の無い 6 桁では aal2 を出さない（aal1 に下げる）ので、直前に通行券を置き、あとで結果を数える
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
  const begin = await admin.rpc("mfa_attempt_begin", { p_user_id: userId, p_session_id: sessionIdOf(data.session.access_token) });
  if (begin.error) throw begin.error;
  const result = await client.auth.mfa.challengeAndVerify({ factorId, code });
  const end = await admin.rpc("mfa_attempt_end", { p_user_id: userId, p_result: result.error ? "fail" : "ok" });
  if (end.error) throw end.error;
  return result;
}
