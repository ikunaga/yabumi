import "server-only";
import { signedUrls } from "@/lib/media/store";
import { PREVIEW_URL_SECONDS } from "@/lib/media/rules";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatShortYear } from "@/lib/time";
import type { DraftView } from "@/components/posts/draft-row";
import { draftHeadline } from "./drafts";
import type { DraftRow } from "./queries";

// 下書きの一覧と、投稿をつくるの「下書きから続ける」の行（src/components/posts/draft-row.tsx）に渡す形にする。
// 日時の文字はサーバーで作る（年をまたぐときは年を付ける）。小さな画像の URL は、本人の行（RLS で読んだ DraftRow）の保存場所だけを、期限つきで作る
export async function toDraftViews(drafts: DraftRow[], now: Date = new Date()): Promise<DraftView[]> {
  const paths = drafts.flatMap((d) => (d.thumbPath ? [d.thumbPath] : []));
  const urls = paths.length
    ? await signedUrls(createAdminClient(), paths, PREVIEW_URL_SECONDS).catch((e) => {
        console.error("[drafts] 小さな画像", e instanceof Error ? e.message : e);
        return new Map<string, string>();
      })
    : new Map<string, string>();
  return drafts.map((d) => {
    const head = draftHeadline({ body: d.body, overrides: d.overrides, titles: d.titles, images: d.images });
    return {
      id: d.id,
      text: head.text,
      empty: head.empty,
      sns: d.sns,
      sendOn: d.plannedAt ? formatShortYear(d.plannedAt, now) : null,
      overdue: d.plannedAt !== null && new Date(d.plannedAt).getTime() < now.getTime(),
      updatedOn: formatShortYear(d.updatedAt, now),
      thumbUrl: (d.thumbPath && urls.get(d.thumbPath)) || null,
    };
  });
}
