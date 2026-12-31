import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { aiConfigured } from "@/lib/ai/anthropic";
import { PostComposer } from "@/components/posts/post-composer";
import { readDefaultHashtags } from "@/lib/projects/default-hashtags";
import { PostNumbersBand } from "@/components/posts/post-numbers-band";
import { loadPostNumbers } from "@/lib/posts/numbers";
import { loadTimeTrends } from "@/lib/metrics/time-trends";
import { timeHintOf } from "@/lib/metrics/time-hint";
import { connectedAccountNames, connectedAccounts, listDrafts } from "@/lib/posts/queries";
import type { RecentDraft } from "@/components/posts/compose/compose-recent-drafts";
import { projectLinkBase } from "@/lib/links/domains";
import { getProject } from "@/lib/projects/queries";
import { loadProfileLinkInfo } from "@/lib/posts/profile-link-info";
import { SNS_KEYS, type SnsKey } from "@/lib/sns";
import { canPublish } from "@/lib/sns/adapters";
import { getPlanHints } from "@/lib/plan/queries";
import { snsNeedingImageReconnect } from "@/lib/media/queries";
import { countSelfWrittenPosts, hasVoiceMemo } from "@/lib/plan/voice";
import { countUnsentDrafts, draftHeadline } from "@/lib/posts/drafts";
import { createClient } from "@/lib/supabase/server";
import { isSnsKey } from "@/lib/sns";
import { formatShortYear, isYmd } from "@/lib/time";

export const metadata: Metadata = { title: "投稿をつくる" };

// 新しい投稿。カレンダーで日付を押して来たときは ?date=YYYY-MM-DD がつく。
// ロードマップのタスクから来たときは ?item=<id>: SNS（決めていれば）・予定日（あれば）・タスクの題と説明（手がかり）を入れて開き、保存した投稿をタスクに結びつける（4.23）
export default async function ComposePage(props: PageProps<"/projects/[id]/compose">) {
  const [{ id }, searchParams] = await Promise.all([props.params, props.searchParams]);
  const project = await getProject(id);
  if (!project) notFound();
  const [accounts, planHints, numbers] = await Promise.all([connectedAccounts(project.id), getPlanHints(project.id), loadPostNumbers(project.id)]);
  const timeHint = timeHintOf(await loadTimeTrends(project.id));
  const profileLink = await loadProfileLinkInfo(await createClient(), project);
  // 「最初は自分で書く」のすすめに使う（docs/design/voice-from-posts.md の 3.4）
  const db = await createClient();
  const [selfWrittenPosts, voiceMemo, accountNames, linkBase, draftsCount, recentDrafts] = await Promise.all([
    countSelfWrittenPosts(db, project.id),
    hasVoiceMemo(db, project.id),
    connectedAccountNames(project.id),
    projectLinkBase(db, project.id),
    // 下書きの数と、直した日の新しい 3 本（① の「下書きから続ける」。2026-11-13 PMO2 の確かめ: Compose を押すと、いつも新しい空の投稿になった。
    // 2026-12-31 オーナーの指示で、カレンダーの下にあった「日付のない下書き」をここに移した）
    countUnsentDrafts(db, project.id),
    loadRecentDrafts(project.id, db),
  ]);
  const item = typeof searchParams.item === "string" && /^[0-9a-f-]{36}$/.test(searchParams.item) ? await loadItem(project.id, searchParams.item) : null;
  const date = isYmd(searchParams.date) ? searchParams.date : (item?.planned_on ?? null);
  const needImageReconnect = await snsNeedingImageReconnect(accounts);
  // 送り先の最初の印は、つないで送れる SNS だけに付ける（つないでいなければ印なし。作成画面で「先に SNS をつなぐ」を出す）
  const connected = (Object.keys(accounts) as SnsKey[]).filter(canPublish);

  return (
    <PostComposer
      defaultHashtags={readDefaultHashtags(project.default_hashtags)}
      projectId={project.id}
      projectName={project.name}
      postId={null}
      draftsCount={draftsCount}
      recentDrafts={recentDrafts}
      connected={connected}
      planHints={planHints}
      needImageReconnect={needImageReconnect}
      aiCheckEnabled={aiConfigured()}
      numbers={numbers && <PostNumbersBand projectId={project.id} numbers={numbers} />}
      timeHint={timeHint}
      profileLink={profileLink}
      selfWrittenPosts={selfWrittenPosts}
      hasVoiceMemo={voiceMemo}
      accountNames={accountNames}
      linkBase={linkBase}
      initial={{
        body: "",
        targets: (item?.sns && isSnsKey(item.sns) ? [item.sns] : SNS_KEYS.filter((s) => connected.includes(s))).map((sns) => ({ sns, bodyOverride: null })),
        plannedAt: date ? `${date}T12:00` : "",
        roadmapItem: item ? { id: item.id, title: item.title, detail: item.detail } : null,
      }}
    />
  );
}

// タスク（RLS で本人のものだけ。同じプロジェクトのものだけ）
async function loadItem(projectId: string, itemId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("roadmap_items").select("id, title, detail, sns, planned_on").eq("id", itemId).eq("project_id", projectId).maybeSingle();
  return data;
}

// ① に出す下書き（まだどこにも送っていないもの。直した日の新しい順に 3 本）。読めなくても投稿はつくれるようにする
const RECENT_DRAFTS = 3;
async function loadRecentDrafts(projectId: string, db: Awaited<ReturnType<typeof createClient>>): Promise<RecentDraft[]> {
  try {
    const drafts = await listDrafts(projectId, db);
    return drafts.slice(0, RECENT_DRAFTS).map((d) => {
      const head = draftHeadline({ body: d.body, overrides: d.overrides, titles: d.titles, images: d.images });
      return { id: d.id, text: head.text, empty: head.empty, sns: d.sns, sendOn: d.plannedAt ? formatShortYear(d.plannedAt) : null, updatedOn: formatShortYear(d.updatedAt) };
    });
  } catch (e) {
    console.error("[compose] 下書き", e instanceof Error ? e.message : e);
    return [];
  }
}
