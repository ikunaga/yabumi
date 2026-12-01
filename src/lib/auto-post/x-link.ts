import type { SupabaseClient } from "@supabase/supabase-js";
import { displayLength, type SnsKey } from "@/lib/sns";
import type { Database } from "@/lib/supabase/database.types";

// 自動投稿の「X にはリンクを付けます」（auto_plans.x_link = always）で、X の本文の最後の行に付けるリンク（2026-11-30 オーナーの決定）。
// 行き先は、短縮リンクの画面の「プロフィールに置くリンク」の X の行と同じ。なければプロジェクトの行き先の 1 つ目。
// 本文には行き先の URL を書き、短縮リンクは投稿ごとに作って、送るときに置き換える（engine.ts の placeDraft → ensurePostLinks。投稿ごとのクリックを数える）

type Db = SupabaseClient<Database>;

export type XLinkTarget = { url: string; label: string; source: "profile" | "destination" };

// 本文の最後に付ける形（改行 1 つ + URL）
export const xLinkSuffix = (url: string) => `\n${url}`;
// リンクの分の字数（X の数え方。改行 0.5 + URL 11.5 = 12 字。URL の長さによらない）
export const X_LINK_RESERVE = displayLength("x", `あ${xLinkSuffix("https://example.com")}`) - displayLength("x", "あ");

// SNS ごとの本文の最後に付ける文（X だけ。リンクを付けない設定・行き先がないときは空）
export function linkSuffixes(sns: readonly SnsKey[], target: XLinkTarget | null): Partial<Record<SnsKey, string>> {
  return target && sns.includes("x") ? { x: xLinkSuffix(target.url) } : {};
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

// db はサーバーの権限（admin。ownerId で絞る）か、利用者の権限（RLS で本人の行だけ）
export async function resolveXLinkTarget(db: Db, projectId: string, ownerId?: string): Promise<XLinkTarget | null> {
  let profile = db.from("short_links").select("destination_url, label").eq("project_id", projectId).eq("kind", "profile").eq("sns", "x").is("disabled_at", null);
  let dests = db.from("project_destinations").select("label, url").eq("project_id", projectId);
  if (ownerId) {
    profile = profile.eq("owner_id", ownerId);
    dests = dests.eq("owner_id", ownerId);
  }
  const [p, d] = await Promise.all([profile.order("created_at", { ascending: false }).limit(1), dests.order("position")]);
  if (p.error) throw p.error;
  if (d.error) throw d.error;
  const link = p.data?.[0];
  if (link) {
    // 名前は、同じ URL の行き先の名前 → リンクの名前 → URL のドメイン
    const same = d.data?.find((x) => x.url === link.destination_url);
    return { url: link.destination_url, label: same?.label.trim() || link.label.trim() || hostOf(link.destination_url), source: "profile" };
  }
  const first = d.data?.[0];
  return first ? { url: first.url, label: first.label.trim() || hostOf(first.url), source: "destination" } : null;
}
