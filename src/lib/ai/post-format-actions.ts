"use server";

import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { aiConfigured, callFormatFromPosts, callFormatRound, callPostFormat } from "./anthropic";
import { runFormatFromPosts, type FromPostsFit, type FromPostsProposal } from "./format-from-posts";
import { runFormatRound, type RoundProposal } from "./format-round-ai";
import { runPostFormatDraft, type FormatProposal } from "./post-format-ai";

// 投稿のフォーマットを AI とつくる（docs/design/post-formats.md の 3）。案は保存しない（利用者が選んで直して「保存する」）
export async function draftPostFormats(projectId: string, ask: { kind?: unknown; must?: unknown; refine?: unknown }): Promise<{ error?: string; proposals?: FormatProposal[] }> {
  if (!z.uuid().safeParse(projectId).success || !ask || typeof ask !== "object") return { error: "入力の形式が正しくありません。" };
  if (!aiConfigured()) return { error: "AI は、まだ使えません。" };
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return { error: "ログインし直してください。" };
  try {
    const r = await runPostFormatDraft(supabase, createAdminClient(), { callPostFormat }, { userId, projectId, kind: ask.kind, must: ask.must, refine: ask.refine });
    return r.ok ? { proposals: r.proposals } : { error: r.message };
  } catch (e) {
    console.error("[draftPostFormats]", e instanceof Error ? e.message : e);
    return { error: "うまくいきませんでした。時間をおいてもう一度お試しください。" };
  }
}

// シリーズの次の回の案（docs/design/format-series.md の 3）。案は保存しない（選んで「本文に入れる」と、シリーズの記録に残る）
export async function draftFormatRound(projectId: string, formatId: string, wish: unknown, fixed?: unknown): Promise<{ error?: string; proposals?: RoundProposal[]; left?: number; dropped?: number; empty?: boolean }> {
  if (!z.uuid().safeParse(projectId).success || !z.uuid().safeParse(formatId).success) return { error: "入力の形式が正しくありません。" };
  if (!aiConfigured()) return { error: "AI は、まだ使えません。" };
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return { error: "ログインし直してください。" };
  try {
    const r = await runFormatRound(supabase, createAdminClient(), { callFormatRound }, { userId, projectId, formatId, wish, fixed });
    return r.ok ? { proposals: r.proposals, left: r.left, dropped: r.dropped } : { error: r.message, left: r.left, empty: r.empty };
  } catch (e) {
    console.error("[draftFormatRound]", e instanceof Error ? e.message : e);
    return { error: "うまくいきませんでした。時間をおいてもう一度お試しください。" };
  }
}

// 伸びた投稿からフォーマットの案（docs/design/winning-posts.md の 4.1）。案は保存しない（選んで直して「保存する」）。
// 送る投稿は、サーバーで判定し直した伸びた投稿のうち、選んだ id のものだけ
// source: "sent" は「新しいフォーマット」の「過去の投稿から」。判定はせず、本人のそのプロジェクトの送信済みの投稿だけを送る（倍率は送らない）
export async function draftFormatsFromPosts(
  projectId: string,
  postIds: unknown,
  source: unknown = "winners",
): Promise<{ error?: string; fit?: FromPostsFit; fitReason?: string; proposals?: FromPostsProposal[] }> {
  const from = z.enum(["winners", "sent"]).safeParse(source);
  if (!z.uuid().safeParse(projectId).success || !from.success) return { error: "入力の形式が正しくありません。" };
  if (!aiConfigured()) return { error: "AI は、まだ使えません。" };
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return { error: "ログインし直してください。" };
  try {
    const r = await runFormatFromPosts(supabase, createAdminClient(), { callFormatFromPosts }, { userId, projectId, postIds, source: from.data });
    return r.ok ? { fit: r.fit, fitReason: r.fitReason, proposals: r.proposals } : { error: r.message };
  } catch (e) {
    console.error("[draftFormatsFromPosts]", e instanceof Error ? e.message : e);
    return { error: "うまくいきませんでした。時間をおいてもう一度お試しください。" };
  }
}
