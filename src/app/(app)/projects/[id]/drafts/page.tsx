import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DraftRowLink } from "@/components/posts/draft-row";
import { ButtonLink } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { toDraftViews } from "@/lib/posts/draft-rows";
import { DRAFTS_LIMIT, listDrafts } from "@/lib/posts/queries";
import { getProject } from "@/lib/projects/queries";

export const metadata: Metadata = { title: "下書き" };

// 下書きの一覧（2026-11-13 PMO2 の確かめ: 保存した下書きへたどる入口が、カレンダーのいちばん下の「日付のない下書き」だけだった）。
// まだどこにも送っていない下書きを、日付のあるものもないものも、直した日の新しい順に並べる。予約した投稿はカレンダーにあるので入れない。
// 行を押すと、その下書き（投稿をつくる）を開く。入口は、概要とカレンダーの「下書き n 件」・投稿をつくるの「下書きから続ける」・More。
// 行の見た目は投稿をつくるの「下書きから続ける」と同じ（src/components/posts/draft-row.tsx。2026-12-31 オーナーの指摘「文字がうるさい」で、
// 題を 1 行・ふつうの太さにし、URL・送り先の名前・字数・画像の枚数を一覧から外した）
export default async function DraftsPage(props: PageProps<"/projects/[id]/drafts">) {
  const { id } = await props.params;
  const [project, drafts] = await Promise.all([getProject(id), listDrafts(id)]);
  if (!project) notFound();
  const base = `/projects/${project.id}`;
  const rows = await toDraftViews(drafts);

  return (
    <div className="flex flex-col gap-5 max-sm:gap-4">
      <PageHeader
        title="下書き"
        sub={drafts.length > 0 ? `${drafts.length} 本` : undefined}
        actions={<ButtonLink href={`${base}/compose`}>＋ 投稿をつくる</ButtonLink>}
      />
      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState
            hato="normal" title="下書きはありません"
            description="投稿をつくるで「下書きに保存する」を押すと、ここに並びます。"
            action={<ButtonLink href={`${base}/compose`}>投稿をつくる</ButtonLink>}
          />
        ) : (
          <ul className="px-6 py-1.5 max-sm:px-4">
            {rows.map((d) => (
              <li key={d.id} className="border-t border-line first:border-t-0">
                <DraftRowLink draft={d} href={`${base}/posts/${d.id}`} />
              </li>
            ))}
          </ul>
        )}
      </Card>
      {drafts.length >= DRAFTS_LIMIT && <p className="px-1 text-sm text-muted">新しいほうから {DRAFTS_LIMIT} 本を出しています。</p>}
    </div>
  );
}
