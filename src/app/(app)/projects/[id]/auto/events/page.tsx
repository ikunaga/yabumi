import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { notFound } from "next/navigation";
import { AutoBackButton } from "@/components/auto-post/auto-back-button";
import { readAutoBack } from "@/lib/auto-post/back";
import { EventsEditor } from "@/components/auto-post/events-editor";
import { PageHeader } from "@/components/ui/page-header";
import { listProjectEvents } from "@/lib/auto-post/queries";
import { getProject } from "@/lib/projects/queries";
import { toYmd } from "@/lib/time";

export const metadata: Metadata = { title: "お知らせ・季節の予定" };

// お知らせ・季節の予定（自動の投稿の「お知らせ・季節」の材料。docs/design/auto-post.md の 2.1）
export default async function AutoEventsPage(props: PageProps<"/projects/[id]/auto/events">) {
  const [{ id }, { back }] = await Promise.all([props.params, props.searchParams]);
  const project = await getProject(id);
  if (!project) notFound();
  const events = await listProjectEvents(project.id);

  return (
    <div className="flex flex-col gap-5 max-sm:gap-4">
      {/* 自動投稿のウィザードの「お知らせを入れる →」から来たとき（?back=）は、ウィザードに戻る。ふだんは自動投稿の一覧に戻る */}
      {readAutoBack(project.id, back) ? (
        <AutoBackButton projectId={project.id} back={back} />
      ) : (
        <ButtonLink variant="secondary" size="sm" href={`/projects/${project.id}/auto`} className="self-start">
          ← 自動投稿
        </ButtonLink>
      )}
      <PageHeader
        title="お知らせ・季節の予定"
        sub={events.length > 0 ? `${events.length} 件` : undefined}
        help={<>「お知らせ・季節」の自動投稿は、送る日に近い予定を、前日と当日の 2 回まで知らせます。予定がない日は、季節のあいさつを送ります。あいさつを飛ばすこともできます。</>}
      />
      <EventsEditor projectId={project.id} initial={events} today={toYmd(new Date())} />
    </div>
  );
}
