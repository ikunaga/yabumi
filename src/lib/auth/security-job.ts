import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { notifyOperatorWithin } from "@/lib/notify/operator";
import { sendSecurityMail } from "./security-mail";

// 5 分ごとのジョブ（docs/architecture.md の 4.86）:
// 1. Auth の hook・通行券の確かめが止めた人（yabumi の画面を通さずに 6 桁が当たった）に、メールで知らせる。送れた分だけ待ちを消す
// 2. その session（悪い session）を消して、ログアウトさせる
// 3. yabumi が登録を始めていない、確認済みの認証アプリ（Auth の API を直接呼んで登録したもの）を外す
// 4. 認証アプリの鍵の形を見張る。平文の base32 でない鍵があれば（Supabase が暗号化したなど）、6 桁のログインが止まるので運営者にメールする
// 1 つが失敗しても残りは続け、失敗した処理の名前を errors に入れる（route は 500 を返す）
export type SecurityJobResult = { mailed: number; failed: number; sessions: number; factors: number; unreadable: number; errors: string[] };

type Deps = { send?: typeof sendSecurityMail; notifyOperator?: typeof notifyOperatorWithin };

function codeOf(e: unknown): string {
  if (e && typeof e === "object" && "code" in e && typeof e.code === "string") return e.code;
  return e instanceof Error ? e.message : "unknown";
}

export async function runSecurityJob(admin: SupabaseClient<Database>, deps: Deps = {}): Promise<SecurityJobResult> {
  const result: SecurityJobResult = { mailed: 0, failed: 0, sessions: 0, factors: 0, unreadable: 0, errors: [] };
  const step = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (e) {
      console.error(`[security-job] ${name} に失敗しました`, codeOf(e));
      result.errors.push(name);
    }
  };

  await step("mails", async () => {
    const { data: pending, error } = await admin.rpc("mfa_lock_mails_pending");
    if (error) throw error;
    for (const row of pending ?? []) {
      const { data } = await admin.auth.admin.getUserById(row.user_id);
      const sent = await (deps.send ?? sendSecurityMail)(data.user?.email, { kind: "mfa_locked", until: new Date(row.locked_until ?? Date.now()), reason: "direct" });
      if (sent !== "sent") {
        result.failed += 1;
        continue;
      }
      const { error: doneError } = await admin.rpc("mfa_lock_mail_sent", { p_user_id: row.user_id, p_locked_until: row.locked_until as string });
      if (doneError) throw doneError;
      result.mailed += 1;
    }
  });

  await step("sessions", async () => {
    const { data, error } = await admin.rpc("mfa_poisoned_sessions_sweep");
    if (error) throw error;
    result.sessions = data ?? 0;
  });

  await step("factors", async () => {
    const { data: foreign, error } = await admin.rpc("mfa_foreign_factors");
    if (error) throw error;
    let failed = 0;
    for (const f of foreign ?? []) {
      const { error: deleteError } = await admin.auth.admin.mfa.deleteFactor({ id: f.factor_id, userId: f.user_id });
      if (deleteError) failed += 1;
      else result.factors += 1;
    }
    if (failed) throw new Error(`deleteFactor failed ${failed}`);
  });

  await step("secrets", async () => {
    const { data, error } = await admin.rpc("mfa_unreadable_secrets");
    if (error) throw error;
    result.unreadable = data ?? 0;
    if (!result.unreadable) return;
    // 鍵そのもの・利用者は書かない。1 日に 1 回
    await (deps.notifyOperator ?? notifyOperatorWithin)(admin, "mfa-secret-format", "1 day", {
      subject: "2 段階認証の 6 桁を確認できません",
      text: [
        `認証アプリのキーのうち ${result.unreadable} 件が、平文の base32 の形ではありません。`,
        "Supabase がキーを暗号化したか、形を変えたおそれがあります。",
        "その人たちは、6 桁でログインできません。",
        "戻し方は docs/architecture.md の 4.86 にあります。",
      ].join("\n"),
    });
  });

  return result;
}
