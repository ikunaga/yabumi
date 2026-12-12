import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { mfaState } from "./mfa";
import { isMfaPassToken, MFA_PASSED_HEADER, MFA_PENDING } from "./mfa-pass";

// いまの request の session が、2 段階認証（4.84）の上で先へ進めるか。
// proxy が署名した印があれば問い合わせ直さない。6 桁の前の印（MFA_PENDING）なら進めない。
// 印が無い（proxy を通らなかった）ときは、ここで Auth に問い合わせる
export async function mfaStatusForRequest(supabase: SupabaseClient, claims: { session_id?: unknown; aal?: unknown }): Promise<"ok" | "verify" | "error"> {
  const passed = (await headers()).get(MFA_PASSED_HEADER);
  if (await isMfaPassToken(passed, claims.session_id)) return "ok";
  if (passed === MFA_PENDING) return "verify";
  return (await mfaState(supabase, claims.aal)).status;
}
