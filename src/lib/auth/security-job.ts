import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { sendSecurityMail } from "./security-mail";

// 5 分ごとのジョブ（docs/architecture.md の 4.86）:
// 1. Auth の hook が止めた人（yabumi の画面を通さずに 6 桁が当たった）に、メールで知らせる
// 2. その session（悪い session）を消して、ログアウトさせる
// 3. yabumi が登録を始めていない、確認済みの認証アプリ（Auth の API を直接呼んで登録したもの）を外す
export type SecurityJobResult = { mailed: number; failed: number; sessions: number; factors: number };

export async function runSecurityJob(admin: SupabaseClient<Database>, deps: { send?: typeof sendSecurityMail } = {}): Promise<SecurityJobResult> {
  const result: SecurityJobResult = { mailed: 0, failed: 0, sessions: 0, factors: 0 };
  const { data: pending, error } = await admin.rpc("mfa_lock_mails_claim");
  if (error) throw new Error(`mfa_lock_mails_claim: ${error.code ?? error.message}`);
  for (const row of pending ?? []) {
    const { data } = await admin.auth.admin.getUserById(row.user_id);
    const sent = await (deps.send ?? sendSecurityMail)(data.user?.email, { kind: "mfa_locked", until: new Date(row.locked_until ?? Date.now()), reason: "direct" });
    if (sent === "sent") result.mailed += 1;
    else result.failed += 1;
  }
  const { data: swept, error: sweepError } = await admin.rpc("mfa_poisoned_sessions_sweep");
  if (sweepError) throw new Error(`mfa_poisoned_sessions_sweep: ${sweepError.code ?? sweepError.message}`);
  result.sessions = swept ?? 0;
  const { data: foreign, error: foreignError } = await admin.rpc("mfa_foreign_factors");
  if (foreignError) throw new Error(`mfa_foreign_factors: ${foreignError.code ?? foreignError.message}`);
  for (const f of foreign ?? []) {
    const { error: deleteError } = await admin.auth.admin.mfa.deleteFactor({ id: f.factor_id, userId: f.user_id });
    if (deleteError) console.error("[security-job] 認証アプリを外せませんでした", deleteError.code ?? deleteError.message);
    else result.factors += 1;
  }
  return result;
}
