import { NextResponse } from "next/server";
import { z } from "zod";
import { aiConfigured, callHelpChat } from "@/lib/ai/anthropic";
import { fakeCallHelp, helpFakeMode } from "@/lib/help/fake";
import { runHelpChat, type HelpReply } from "@/lib/help/help-chat";
import { loadManual } from "@/lib/help/manual-files";
import { HELP_HISTORY_TURNS, HELP_MAX_ANSWER, HELP_MAX_QUESTION } from "@/lib/help/rules";
import { isSameOriginJson } from "@/lib/http/same-origin";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// 使い方のヘルプ（docs/design/help-chat.md）。質問と答えは保存しない。AI の利用量だけを ai_usage に記録する（用途 help_chat）。
// server action ではなく route handler にしたのは、どの画面からも呼べるようにし、マニュアルのファイルをこの関数にだけ入れるため（next.config.ts）

// 会話は画面が持つ。AI に渡すのは直近 HELP_HISTORY_TURNS 往復だけなので、それより長いものは受けない（少し余裕を見る）
const inputSchema = z.object({
  question: z.string().max(HELP_MAX_QUESTION * 2),
  pathname: z.string().max(300).regex(/^\//),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(HELP_MAX_ANSWER * 2) }))
    .max(HELP_HISTORY_TURNS * 2 + 2),
});

// 受け取る大きさの上限（上の形の最大より少し大きい）
const MAX_BODY_BYTES = 32 * 1024;

export type HelpAskResponse = { error?: string; reply?: HelpReply; limited?: boolean };

const reply = (body: HelpAskResponse, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  // ほかのサイトから呼ばせない（AI の費用と利用者の上限を使わせない）
  if (!isSameOriginJson(req)) return reply({ error: "この画面からは使えません。" }, 403);
  const tooLarge = () => reply({ error: "送った内容が大きすぎます。" }, 413);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return tooLarge();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return reply({ error: "ログインし直してください。" }, 401);
  const raw = await req.text().catch(() => "");
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return tooLarge();
  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }
  const t = inputSchema.safeParse(body);
  if (!t.success) return reply({ error: "入力の形式が正しくありません。" }, 400);
  const fake = helpFakeMode();
  if (!fake && !aiConfigured()) return reply({ error: "使い方の質問は、まだ使えません。" });
  try {
    const r = await runHelpChat(createAdminClient(), { callHelp: fake ? fakeCallHelp : callHelpChat, loadManual }, { userId, ...t.data });
    return reply(r.ok ? { reply: r.reply } : { error: r.message, ...(r.limited ? { limited: true } : {}) });
  } catch (e) {
    console.error("[help-ask]", e instanceof Error ? e.message : e);
    return reply({ error: "うまくいきませんでした。時間をおいてもう一度お試しください。" }, 500);
  }
}
