import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { scheduleText } from "@/components/auto-post/format";
import { PlanControls } from "@/components/auto-post/plan-controls";
import { PlanSample } from "@/components/auto-post/plan-sample";
import { PlanStatusMark } from "@/components/auto-post/status-mark";
import { ReviewFlow } from "@/components/auto-post/review-why";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader, EmptyState } from "@/components/ui/card";
import { Badge } from "@/components/ui/chip";
import { DisclosureBox } from "@/components/ui/disclosure";
import { SuccessBanner } from "@/components/ui/feedback";
import { SnsTag } from "@/components/ui/marks";
import { Metric } from "@/components/ui/metric";
import { resolveXLinkTarget } from "@/lib/auto-post/x-link";
import { autoEditHref } from "@/lib/auto-post/back";
import { createClient } from "@/lib/supabase/server";
import { X_LINK_NO_TARGET_PLAN, autoImageLabel, errorRunText, EXPIRED_TARGET_LABEL, kindSummary, RUN_REASON_TEXT, RUN_STATUS_LABELS, TARGET_MODE_LABELS } from "@/lib/auto-post/labels";
import { quotaLimitedDetail } from "@/lib/auto-post/entry";
import { getAutoPlan, getAutoPostHold, listAutoRuns, listUpcomingAutoRuns } from "@/lib/auto-post/queries";
import type { AutoImage, AutoRun } from "@/lib/auto-post/types";
import { formatsBackHref } from "@/lib/post-formats/back";
import { SNS, type SnsKey } from "@/lib/sns";
import { loadRunResults, loadSeriesFormatImage, type RunTargetResult } from "@/lib/auto-post/ui-queries";
import { getProject } from "@/lib/projects/queries";
import { formatShort, formatTime, toYmd } from "@/lib/time";
import { dayWithWeekday } from "@/lib/posts/send-mode";
import { isUuid } from "@/lib/uuid";

export const metadata: Metadata = { title: "自動投稿" };

const DAY_MS = 86_400_000;

// 回し方の画面（docs/design/auto-post.md の 1.6・1.7）。上に数字 3 つ、下に回の一覧、横（スマホは上）に操作
export default async function AutoPlanPage(props: PageProps<"/projects/[id]/auto/[planId]">) {
  const [{ id, planId }, { saved, from: savedFrom, skipped, post: skippedPost }] = await Promise.all([props.params, props.searchParams]);
  const [project, plan] = await Promise.all([getProject(id), getAutoPlan(planId)]);
  if (!project || !plan || plan.projectId !== project.id) notFound();
  const now = new Date();
  const [runs, upcoming, hold, seriesFormat, xLinkTarget] = await Promise.all([
    listAutoRuns(plan.id, 50),
    listUpcomingAutoRuns(project.id, now, new Date(now.getTime() + 90 * DAY_MS), { withLimited: true }),
    getAutoPostHold(),
    plan.kind === "series" && plan.materials.format_id ? loadSeriesFormatImage(project.id, plan.materials.format_id) : Promise.resolve(null),
    // X に付けるリンクの行き先（本人の行だけ。RLS）
    plan.xLink === "always" && plan.targets.x ? createClient().then((db) => resolveXLinkTarget(db, project.id)) : Promise.resolve(null),
  ]);
  const results = await loadRunResults(runs.flatMap((r) => (r.postId ? [r.postId] : [])));
  // 止まっている・止めている回し方の、まだ来ていない取り消した回（一覧には並べず、1 行にまとめる）
  const pausedFuture = plan.status === "active" ? [] : runs.filter((r) => r.status === "canceled" && r.reason === "plan_paused" && new Date(r.dueAt) > now && !r.postId);
  const shownRuns = runs.filter((r) => !pausedFuture.includes(r));
  // AI を使える量を使い切っている間は、「運用中」「次は」を出さない（概要の帯と同じ。entry.ts）
  const limited = plan.status === "active" ? quotaLimitedDetail(upcoming, now) : null;
  const next = limited ? null : (upcoming.find((u) => u.planId === plan.id && u.status !== "skipped") ?? null);

  const past = runs.filter((r) => new Date(r.dueAt) <= now || ["held", "skipped", "canceled"].includes(r.status));
  const sentRuns = past.filter((r) => r.postId && (results.get(r.postId) ?? []).some((t) => t.status === "published"));
  // 下書きのままの回（確認して送った回は送信済みに数え、ここには入れない。2026-11-25）
  const heldCount = runs.filter((r) => r.status === "held" && !(r.postId && (results.get(r.postId) ?? []).some((t) => t.status === "published"))).length;
  // 1 本の平均: 見られた数が入った投稿だけで割る（前は数字がまだない投稿まで数に入れていた。2026-11-28）
  const postViews = sentRuns
    .map((r) => (results.get(r.postId!) ?? []).map((t) => t.views).filter((v): v is number => v !== null))
    .filter((v) => v.length)
    .map((v) => v.reduce((a, b) => a + b, 0));
  const avgViews = postViews.length ? Math.round(postViews.reduce((a, b) => a + b, 0) / postViews.length) : null;
  const sns = Object.keys(plan.targets) as SnsKey[];
  const base = `/projects/${project.id}`;
  const reviewSns = sns.filter((s) => plan.targets[s] === "review");

  return (
    <div className="flex flex-col gap-5 max-sm:gap-4">
      <div className="flex flex-col gap-3">
        <ButtonLink variant="secondary" size="sm" href={`${base}/auto`} className="self-start">
          ← 自動投稿
        </ButtonLink>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="flex flex-wrap items-center gap-x-3 text-[28px] leading-tight font-bold max-sm:text-[24px]">
              {plan.name}
              <PlanStatusMark plan={plan} held={hold !== null} limited={limited !== null} />
            </h1>
            {/* 止めている・止まったことは、上の状態の印で伝えているので、ここには出さない（2026-11-25） */}
            {plan.status === "active" && (
              <p className="num text-[15px] text-faint">{hold ? "新しい投稿はつくられません" : limited ? limited : next ? `次は ${formatShort(next.dueAt)}` : "次の投稿はまだありません"}</p>
            )}
          </div>
          <PlanControls projectId={project.id} planId={plan.id} status={plan.status} nextLabel={next && !hold ? formatShort(next.dueAt) : null} held={hold !== null} formatChanged={plan.stopReason === "format_changed"} />
        </div>
      </div>
      {typeof skipped === "string" && !Number.isNaN(Date.parse(skipped)) && (
        // 予約済みの投稿の詳細で「この日の投稿を飛ばす」を押したあと（2026-11-21 PM の指摘）
        <SuccessBanner>
          {dayWithWeekday(toYmd(new Date(skipped)))}
          {formatTime(skipped)} の投稿を飛ばしました。{next && !hold ? `次の投稿は ${formatShort(next.dueAt)} です。` : ""}
          {typeof skippedPost === "string" && isUuid(skippedPost) && (
            <>
              {" "}
              <ButtonLink variant="secondary" size="sm" href={`/projects/${project.id}/posts/${skippedPost}`}>
                飛ばした投稿を見る →
              </ButtonLink>
            </>
          )}
        </SuccessBanner>
      )}
      {saved === "1" && (
        // いつの投稿から新しい設定になるか（保存のポップアップと同じ。もう作った投稿は前の設定のまま送る。2026-11-21 オーナー）
        <SuccessBanner>
          {typeof savedFrom === "string" && !Number.isNaN(Date.parse(savedFrom)) ? `保存しました。${formatShort(savedFrom)} の投稿から、新しい設定になります。` : "保存しました。次の投稿から、新しい設定になります。"}
        </SuccessBanner>
      )}

      <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-3 max-sm:gap-2">
        <Metric label="送信済み" value={sentRuns.length} unit="本" className="max-sm:px-3" />
        <Metric label={
            <>
              <span className="max-sm:hidden">下書きのまま</span>
              <span className="sm:hidden">下書き</span>
            </>
          } value={heldCount} unit="本" className="max-sm:px-3" />
        <Metric
          label={
            <>
              <span className="max-sm:hidden">見られた数の平均</span>
              <span className="sm:hidden">見られた数</span>
            </>
          }
          value={avgViews ?? "—"}
          note={avgViews === null ? "まだありません" : <span className="sm:hidden">1 本の平均</span>}
          className="max-sm:px-3"
        />
      </div>

      <Card className="overflow-hidden">
        <CardHeader title="これからの投稿と送信済みの投稿" />
        {/* 止まっている・止めている間の、まだ来ていない回（取り消した回）は 1 行にまとめる（前は 13 行の「送るのをやめた・止めました」が並んだ。2026-11-25） */}
        {pausedFuture.length > 0 && (
          <p className="border-t border-border px-6 py-3.5 text-[14px] text-muted max-sm:px-4">
            {plan.status === "stopped" && plan.stopReason ? "自動投稿は止まっています。止まっている間、" : "自動投稿を止めているので、"}このあとの <span className="num">{pausedFuture.length}</span> 本はつくられません。「再開する」を押すと、そのあとの投稿から、またつくられます。
          </p>
        )}
        {shownRuns.length === 0 && pausedFuture.length === 0 ? (
          <EmptyState description={next ? `1 回目の投稿は ${formatShort(next.dueAt)} です。送る 24 時間前に作ります。` : "まだ投稿はありません。"} />
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {shownRuns.map((r) => (
              <RunRow key={r.id} run={r} results={r.postId ? (results.get(r.postId) ?? []) : []} projectId={project.id} />
            ))}
          </ul>
        )}
      </Card>

      <Card className="px-6 py-5 max-sm:px-4 max-sm:py-4">
        <dl className="grid grid-cols-[6rem_1fr] gap-x-4 gap-y-2 text-[15px] max-sm:grid-cols-[5rem_1fr]">
          <dt className="text-muted">何を</dt>
          <dd>{kindSummary(plan.kind, seriesFormat?.name)}</dd>
          <dt className="text-muted">どこに</dt>
          <dd className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {sns.map((s) => (
              <span key={s} className="inline-flex items-center gap-1">
                <SnsTag sns={s} />
                <span className="text-sm text-muted">{TARGET_MODE_LABELS[plan.targets[s]!]}</span>
              </span>
            ))}
            {plan.targets.x && (
              <span className="block w-full text-sm text-muted">
                {plan.xLink !== "always" ? "X にはリンクを付けません" : xLinkTarget ? `X にはリンクを付けます。リンク先は「${xLinkTarget.label}」です。` : X_LINK_NO_TARGET_PLAN}
              </span>
            )}
            {reviewSns.length > 0 && <ReviewFlow sns={reviewSns} />}
          </dd>
          <dt className="text-muted">いつ送るか</dt>
          <dd className="num">
            {scheduleText(plan.schedule)} に送ります。投稿の文は、送る {plan.leadHours} 時間前にできあがります
          </dd>
          <dt className="text-muted">画像</dt>
          <dd>
            <PlanImage projectId={project.id} planId={plan.id} image={plan.image} format={seriesFormat} />
          </dd>
          {plan.instructions.length > 0 && (
            <>
              <dt className="text-muted">書き方</dt>
              <dd>{plan.instructions.join("・")}</dd>
            </>
          )}
        </dl>
      </Card>

      {/* 見本を見ながら書き方を直す（運営者が止めている間・運営者が止めた回し方では出さない。作るのも DB が断る） */}
      {!hold && plan.stopReason !== "operator" && <PlanSample plan={plan} />}
    </div>
  );
}

// 「画像」の行。シリーズは、フォーマットの画像の設定に合わせて出し分ける（ウィザードの「画像」の欄と同じ。2026-11-20 オーナーの指摘）
function PlanImage({ projectId, planId, image, format }: { projectId: string; planId: string; image: AutoImage | null; format: Awaited<ReturnType<typeof loadSeriesFormatImage>> }) {
  if (!format) return <>{autoImageLabel(image)}</>;
  const formatsHref = formatsBackHref(projectId, { kind: "plan", planId });
  if (!format.hasImage)
    return (
      <span className="flex flex-col gap-0.5">
        <span>{autoImageLabel(image)}</span>
        <span className="text-sm text-muted">フォーマットでは、画像を決めていません。</span>
        <ButtonLink variant="secondary" size="sm" href={formatsHref} className="mt-1 self-start">
          フォーマットで画像を決める →
        </ButtonLink>
      </span>
    );
  // 前に保存した設定が、いまのフォーマットと合わない（フォーマットにあとから画像・見出しを足した）ときは、いま保存されているとおりに出し、編集を促す
  const matched = image?.source === "format" && (image.headline === "format") === format.hasHeadline;
  if (!matched)
    return (
      <span className="flex flex-col gap-0.5">
        <span>{autoImageLabel(image)}</span>
        <span className="text-sm text-muted">
          いまの画像の設定は、フォーマット「{format.name}」と違います。この設定を編集して保存すると、フォーマットのとおりにつくります。
        </span>
        <ButtonLink variant="secondary" size="sm" href={autoEditHref(projectId, planId)} className="mt-1 self-start">
          設定を編集する →
        </ButtonLink>
      </span>
    );
  return (
    <span className="flex flex-col gap-0.5">
      <span>画像{format.hasHeadline ? "と、画像に重ねる文字" : ""}は、フォーマット「{format.name}」で決めたとおりにつくります。</span>
      {format.imageSpec && <span className="num text-sm text-muted">{format.imageSpec}</span>}
      <ButtonLink variant="secondary" size="sm" href={formatsHref} className="mt-1 self-start">
        フォーマットを編集 →
      </ButtonLink>
    </span>
  );
}

const monthDay = (iso: string) => {
  const [, m, d] = toYmd(new Date(iso)).split("-");
  return `${Number(m)}/${Number(d)}`;
};

// 配信先ごとの見られた数。数字がないときは、なぜないかを文で出す（前は「—」で、送っていないように読めた。2026-11-28）
function MetricsText({ result }: { result: RunTargetResult }) {
  const m = result.metrics;
  if (m.state === "has") return <>見られた数 {result.views}</>;
  if (m.state === "off") return <>見られた数は出ません。{SNS[result.sns].label} のアプリで見てください</>;
  if (m.state === "waiting") return <>見られた数は {monthDay(m.firstRead)} の朝に出ます</>;
  return <>{SNS[result.sns].label} から見られた数を受け取れませんでした</>;
}

function RunRow({ run, results, projectId }: { run: AutoRun; results: RunTargetResult[]; projectId: string }) {
  const published = results.filter((t) => t.status === "published");
  const failed = results.some((t) => t.status === "failed");
  const expired = results.filter((t) => t.expired);
  const label = published.length ? "送信済み" : failed ? "送れなかった" : run.status === "canceled" && run.reason === "user_skipped" ? "飛ばした" : run.status === "skipped" && run.reason === "ai_limit" ? "つくれなかった" : RUN_STATUS_LABELS[run.status];
  const tone = published.length ? "success" : failed || run.status === "held" || run.status === "review" ? "signal" : "neutral";
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 py-3.5 max-sm:px-4">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="num text-[15px] font-bold">{formatShort(run.dueAt)}</span>
          <Badge tone={tone}>{label}</Badge>
        </p>
        <RunReason run={run} sent={published.length > 0} />
        <RunCautions run={run} sent={published.length > 0} />
        {expired.map((t) => (
          <p key={t.sns} className="flex flex-wrap items-center gap-x-1.5 text-[14px] text-muted">
            <SnsTag sns={t.sns} />
            {EXPIRED_TARGET_LABEL}
          </p>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {published.map((t) => (
          <span key={t.sns} className="num inline-flex items-center gap-1 text-sm text-muted">
            <SnsTag sns={t.sns} />
            <MetricsText result={t} />
          </span>
        ))}
        {run.postId && (
          <ButtonLink variant="secondary" size="sm" href={`/projects/${projectId}/posts/${run.postId}`}>
            見る
          </ButtonLink>
        )}
      </div>
    </li>
  );
}

// 送る前の確認で出たが、止めずに送った弱い指摘（2026-11-25）。印は朱、くわしくは畳む
function RunCautions({ run, sent }: { run: AutoRun; sent: boolean }) {
  const list = run.cautions ?? [];
  if (!list.length || run.status === "held") return null;
  return (
    <div className="flex flex-col gap-0.5 text-[14px] text-muted">
      <p>
        <span className="font-bold text-signal">注意</span> 送る前に AI が文を読み、気になる点が <span className="num">{list.length}</span> つありました。大きな問題ではないので、{sent ? "そのまま送りました。" : "予約どおり送ります。"}
      </p>
      <DisclosureBox label="気になる点を見る" size="sm">
        <ul className="flex flex-col gap-1">
          {list.map((c, i) => (
            <li key={i}>
              {/* 理由の文に抜き出しが入っていれば、2 回出さない */}
              {c.why.includes(c.quote) ? c.why : `「${c.quote}」: ${c.why}`}
            </li>
          ))}
        </ul>
      </DisclosureBox>
    </div>
  );
}

// 回の理由（reason の文と reason_detail）。確かめずに時刻を過ぎた最初の回は reason が user_skipped でも利用者が飛ばしたのではないので、reason_detail だけを出す。
// reason_detail が長いとき（AI の枠の上限の文など）は、reason の文だけを出して、くわしくは畳む
const DETAIL_INLINE_MAX = 40;
// sent: 送信済み。下書きに回した回を利用者が確認して送ったときは、止めた理由ではなく、そのことを出す（2026-11-25）
function RunReason({ run, sent = false }: { run: AutoRun; sent?: boolean }) {
  if (sent && run.status === "held") return <p className="text-[14px] text-muted">送る前の確認で注意が出たので、下書きに残りました。そのあと、確認して送りました。</p>;
  if (!run.reason) return null;
  const detail = run.reasonDetail?.trim() || null;
  if (run.reason === "user_skipped" && detail) return <p className="text-[14px] text-muted">{detail}</p>;
  // AI の枠で断られた回: 理由の文（いつまた使えるか）をそのまま出す（2026-12-27 本番: 畳んだ中にあって、開かないと見えなかった）
  if (run.reason === "ai_limit" && detail) return <p className="text-[14px] text-muted">{detail.replace(/[。.]+$/, "")}。</p>;
  // 作れなかった回: 理由の文（例外の種類など）は運営者が原因を追うためのものなので出さず、利用者向けの続きの文を出す（2026-11-24）
  if (run.reason === "error")
    return (
      <p className="text-[14px] text-muted">{errorRunText(detail)}</p>
    );
  if (detail && [...detail].length > DETAIL_INLINE_MAX)
    return (
      <div className="flex flex-col gap-0.5 text-[14px] text-muted">
        <p>{RUN_REASON_TEXT[run.reason]}</p>
        <DisclosureBox label="くわしい理由を表示" size="sm">{detail}</DisclosureBox>
      </div>
    );
  return (
    <p className="text-[14px] text-muted">
      {RUN_REASON_TEXT[run.reason]}
      {detail && `（${detail}）`}
    </p>
  );
}
