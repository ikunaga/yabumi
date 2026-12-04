import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AutoBackButton } from "@/components/auto-post/auto-back-button";
import { NotesBoard } from "@/components/notes/notes-board";
import { SuccessBanner } from "@/components/ui/feedback";
import { PageHeader } from "@/components/ui/page-header";
import { aiConfigured } from "@/lib/ai/anthropic";
import { IMAGE_SKIPPED_MESSAGE } from "@/lib/notes/draft";
import { listNotes } from "@/lib/notes/queries";
import { getProject } from "@/lib/projects/queries";

export const metadata: Metadata = { title: "ネタ帳" };

// ネタ帳（要求 F17。docs/architecture.md の 4.26）。思いついたことや経験をメモに残し、投稿の材料にする
export default async function NotesPage(props: PageProps<"/projects/[id]/notes">) {
  const [{ id }, { done, back }] = await Promise.all([props.params, props.searchParams]);
  const [project, notes] = await Promise.all([getProject(id), listNotes(id)]);
  if (!project) notFound();

  return (
    <div className="flex flex-col gap-5 max-sm:gap-4">
      {/* 自動投稿のウィザードの「メモを書く →」から来たとき（?back=）は、ウィザードに戻るボタン */}
      <AutoBackButton projectId={project.id} back={back} />
      <PageHeader
        title="ネタ帳"
        sub={`メモ ${notes.length} 件`}
      />
      {done === "saved" && <SuccessBanner>ネタ帳に残しました</SuccessBanner>}
      {done === "saved_no_image" && <SuccessBanner>{IMAGE_SKIPPED_MESSAGE}</SuccessBanner>}
      <NotesBoard projectId={project.id} projectName={project.name} notes={notes} aiEnabled={aiConfigured()} />
    </div>
  );
}
