import type { SupabaseClient } from "@supabase/supabase-js";
import { isAppProject, isDestinationKind } from "@/lib/projects/product-types";
import { profileLinkLine, sameUrl, type ProfileLinkDestination } from "@/lib/posts/profile-link";
import type { Database } from "@/lib/supabase/database.types";

// 自動投稿の Instagram の本文の最後に入れる「▶︎ 〇〇はプロフィールのリンクから」（2026-12-05 オーナーの決定 B）。
// Instagram の本文の URL は押せないので、投稿をつくるの ④ リンク設定と同じ決まりで、リンク先があれば毎回入れる（設定のスイッチはない）。
// 言い方を決めるリンク先は、X のリンク（x-link.ts）と同じ順: 短縮リンクの画面の「プロフィールに置くリンク」の Instagram の行 → なければリンク先の 1 つ目。
// 作る前に決める（AI の字数の枠から一言の分を引くため。AI が書いた URL では変えない）。リンク先がなければ、URL を外すだけにする（engine.ts）

type Db = SupabaseClient<Database>;

// line: 入れる一言。hasProfileLink: Instagram のプロフィール用の短縮リンクがあるか（ないときは、設定の画面で「つくる」のボタンを出す）
export type IgLinkTarget = { line: string; source: "profile" | "destination"; hasProfileLink: boolean };

// 本文の最後に付く分（字数を先に引くための形。実際は withProfileLink で入れる。最後の行がハッシュタグだけなら、その前に入る）
export const igLinkSuffix = (line: string) => `\n\n${line}`;

// 言い方を決める（データベースを読んだあとの決まりだけ。テストしやすいように分ける）
export function igLinkTarget(args: { productType: string | null; destinations: ProfileLinkDestination[]; profileUrl: string | null }): IgLinkTarget | null {
  const { productType, destinations, profileUrl } = args;
  const url = profileUrl ?? destinations[0]?.url ?? null;
  if (!url) return null;
  // プロフィールのリンクの行き先が登録したリンク先になければ、種類がわからないので、宣伝するものの種類の言い方にする
  const known = destinations.some((d) => sameUrl(d.url, url)) ? destinations : [];
  return { line: profileLinkLine({ productType, destinations: known, url }), source: profileUrl ? "profile" : "destination", hasProfileLink: !!profileUrl };
}

// db はサーバーの権限（admin。ownerId で絞る）か、利用者の権限（RLS で本人の行だけ）
export async function resolveIgLinkTarget(db: Db, projectId: string, ownerId?: string): Promise<IgLinkTarget | null> {
  let project = db.from("projects").select("product_type, app_store_url, play_store_url").eq("id", projectId);
  let profile = db.from("short_links").select("destination_url").eq("project_id", projectId).eq("kind", "profile").eq("sns", "instagram").is("disabled_at", null);
  let dests = db.from("project_destinations").select("kind, url").eq("project_id", projectId);
  if (ownerId) {
    project = project.eq("owner_id", ownerId);
    profile = profile.eq("owner_id", ownerId);
    dests = dests.eq("owner_id", ownerId);
  }
  const [pr, p, d] = await Promise.all([project.maybeSingle(), profile.order("created_at", { ascending: false }).limit(1), dests.order("position").order("created_at")]);
  if (pr.error) throw pr.error;
  if (p.error) throw p.error;
  if (d.error) throw d.error;
  if (!pr.data) return null;
  // 投稿をつくるの loadProfileLinkInfo と同じ並び（アプリはストアの URL が先）
  const destinations: ProfileLinkDestination[] = [];
  if (isAppProject(pr.data)) {
    if (pr.data.app_store_url) destinations.push({ kind: "store", url: pr.data.app_store_url });
    if (pr.data.play_store_url) destinations.push({ kind: "store", url: pr.data.play_store_url });
  }
  for (const row of d.data ?? []) {
    if (isDestinationKind(row.kind) && !destinations.some((x) => x.url === row.url)) destinations.push({ kind: row.kind, url: row.url });
  }
  return igLinkTarget({ productType: pr.data.product_type, destinations, profileUrl: p.data?.[0]?.destination_url ?? null });
}
