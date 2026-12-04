import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { firstLine } from "@/lib/metrics/post-meta";
import { isSnsKey, type SnsKey } from "@/lib/sns";
import type { Database } from "@/lib/supabase/database.types";

// 「新しいフォーマット」の「過去の投稿から」で選ぶ、自分の送信済みの投稿（2026-12-04 オーナーの依頼。docs/design/post-formats.md の 11）。
// 利用者の権限のクライアントで読む（RLS で本人のものだけ）。そのうえで owner_id と project_id も条件に書く。
// 伸びた投稿の判定はしない。数字は読まないので、X の投稿も入れる（本文は利用者が yabumi で書いて保存したもので、X から読んだものではない。
// X の数字を使わない決まり（src/lib/metrics/winners.ts の EXCLUDED_SNS）は、数字を使うときの決まり）。
// 取り消した投稿（sns_removed_at）と引用の投稿は外す（伸びた投稿の判定と同じ）

type Db = SupabaseClient<Database>;

export const SENT_POSTS_PAGE = 30;
// 1 回に読む送り先の行の上限（投稿ごとにまとめてから並べる）。これをこえる古い投稿は一覧に出さない
const MAX_TARGET_ROWS = 1000;

export type SentPost = {
  postId: string;
  title: string; // 本文の 1 行目
  body: string; // 投稿の本文（SNS ごとに書き分けた本文は使わない。本文が空なら、書き分けた本文のどれか）
  sns: SnsKey[];
  sentAt: string; // いちばん新しく送った日時
};

type Row = { post_id: string; sns: string; published_at: string | null; body_override: string | null; posts: { body: string } };

async function sentTargets(db: Db, ownerId: string, projectId: string, postIds?: string[]): Promise<Row[]> {
  let q = db
    .from("post_targets")
    .select("post_id, sns, published_at, body_override, posts!inner(project_id, owner_id, body)")
    .eq("posts.project_id", projectId)
    .eq("posts.owner_id", ownerId)
    .eq("status", "published")
    .is("sns_removed_at", null)
    .is("quote_post_id", null)
    .not("published_at", "is", null)
    .order("published_at", { ascending: false })
    .limit(MAX_TARGET_ROWS);
  if (postIds) q = q.in("post_id", postIds);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Row[];
}

function group(rows: Row[]): SentPost[] {
  const byPost = new Map<string, SentPost>();
  for (const r of rows) {
    if (!isSnsKey(r.sns) || !r.published_at) continue;
    const p = byPost.get(r.post_id);
    if (p) {
      if (!p.sns.includes(r.sns)) p.sns.push(r.sns);
      if (!p.body.trim() && r.body_override?.trim()) p.body = r.body_override;
      continue;
    }
    const body = r.posts.body.trim() ? r.posts.body : (r.body_override ?? "");
    byPost.set(r.post_id, { postId: r.post_id, title: "", body, sns: [r.sns], sentAt: r.published_at });
  }
  // 行は新しい順に読んでいるので、Map の順がそのまま「いちばん新しく送った日」の新しい順になる
  return [...byPost.values()].filter((p) => p.body.trim()).map((p) => ({ ...p, title: firstLine(p.body) }));
}

// 新しい順に offset から SENT_POSTS_PAGE 本。more はまだ先があるか
export async function listSentPosts(db: Db, ownerId: string, projectId: string, offset = 0): Promise<{ posts: SentPost[]; more: boolean }> {
  const all = group(await sentTargets(db, ownerId, projectId));
  const start = Math.max(0, Math.floor(offset));
  return { posts: all.slice(start, start + SENT_POSTS_PAGE), more: all.length > start + SENT_POSTS_PAGE };
}

// 選んだ id のうち、本人のそのプロジェクトの送信済みの投稿だけを返す（AI に送る前にサーバーで確かめる。本文も DB から読む）
export async function loadSentPosts(db: Db, ownerId: string, projectId: string, postIds: string[]): Promise<SentPost[]> {
  if (!postIds.length) return [];
  return group(await sentTargets(db, ownerId, projectId, postIds));
}
