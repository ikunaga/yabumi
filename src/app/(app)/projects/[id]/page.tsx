import type { Metadata } from "next";
import { cookies } from "next/headers";
import { RowChevron, rowLinkClass } from "@/components/ui/row-link";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { ConsultClosedBanner } from "@/components/ai/consult-closed-banner";
import { notFound } from "next/navigation";
import { ChartEmpty, DailyBars } from "@/components/overview/daily-chart";
import { TodayTermBand } from "@/components/learning/today-term-band";
import { ConceptHintBand } from "@/components/plan/concept-hint-band";
import { GithubLine } from "@/components/overview/now-band";
import { HomeNow } from "@/components/overview/home-now";
import { HomeProgress, HomeUpcoming, SnsMenu } from "@/components/overview/home-sections";
import { loadNewCommentSummary, snsNeedingCommentsReconnect } from "@/lib/sns/comments/queries";
import { SNS_KEYS, type SnsKey } from "@/lib/sns";
import { OverviewCards } from "@/components/overview/overview-cards";
import { bandRange, overviewAutoBand } from "@/lib/auto-post/entry";
import { countAutoReviewItems, getAutoPostHold, listAutoPlans, listUpcomingAutoRuns } from "@/lib/auto-post/queries";
import { Panel, SnsClicks } from "@/components/overview/overview-panels";
import { displayStatus } from "@/components/posts/post-chip";
import { Columns } from "@/components/ui/columns";
import { SnsMark } from "@/components/ui/marks";
import { Delta } from "@/components/ui/metric";
import { SuccessBanner } from "@/components/ui/feedback";
import { aiConfigured } from "@/lib/ai/anthropic";
import { loadCoachView } from "@/lib/coach/load";
import { loadGoals } from "@/lib/goals/load";
import { loadGoalReview } from "@/lib/goals/review";
import { goalRisk } from "@/lib/goals/risk";
import { cycleMergedIntoGoal, kpiCardKeys, metricLabel } from "@/lib/goals/view";
import { DEFAULT_BEHIND_WEEKDAY } from "@/lib/coach/pace";
import { githubConfigured } from "@/lib/github/config";
import { chosenKpis, clickLabel } from "@/lib/metrics/kpis";
import type { WeekValue } from "@/lib/metrics/queries";
import { compareLabel, NOT_ARRIVED, notComparedNote, periodLabel } from "@/lib/metrics/store-period";
import { isAppProject, isDevProject } from "@/lib/projects/product-types";
import { loadOverviewNumbers } from "@/lib/overview/load";
import { CHART_DAYS, CHART_DAYS_MOBILE, chartWindow, compareDays, latestAside, pctChange, shortDay, type Daily } from "@/lib/overview/numbers";
import { loadTodayTerm } from "@/lib/learning/today";
import { CONCEPT_HINT_COOKIE, parseConceptHintCookie } from "@/lib/plan/concept-hint";
import { getAccountPlan } from "@/lib/plan/queries";
import { isSectionDone } from "@/lib/plan/schema";
import { listDueManualPosts, listOverduePosts, listPostsNeedingAttention, listUpcomingPosts } from "@/lib/posts/queries";
import { currentStepIndex, nowBandKind, STEPS } from "@/lib/projects/next-step";
import { getProject } from "@/lib/projects/queries";
import { loadStepStates } from "@/lib/projects/step-state";
import { overdueItems } from "@/lib/roadmap/load";
import { isPostDismissed, isTodoDismissed, loadAttentionDismissals } from "@/lib/attention/dismissals";
import { loadRoadmap, thisWeekTodos, weekTodoCounts } from "@/lib/roadmap/queries";
import { itemProgress } from "@/lib/roadmap/schema";
import { listProjectSnsAccounts } from "@/lib/sns/queries";
import { createClient } from "@/lib/supabase/server";
import { toYmd } from "@/lib/time";
import { isUuid } from "@/lib/uuid";
import { AddToHomeBand } from "@/components/pwa/add-to-home";
import { vapidPublicKey } from "@/lib/push/send";

export async function generateMetadata(props: PageProps<"/projects/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const project = isUuid(id) ? await getProject(id) : null;
  return { title: project?.name ?? "プロジェクト" };
}

const STORE_NAME = { app_store: "App Store", google_play: "Google Play" } as const;

// ホーム（2026-12-30 オーナーの依頼で 4 つの区分に組み直した見本）。上から: 見出しの行（右に「SNS 8 つ」と期間）→ ① いますること（要確認とタスクを急ぐ順に 1 行ずつ）
// → ② 今週の投稿と目標の 1 行 → ③ 数字（カード 4 枚と、左に日ごとの棒グラフ・右に SNS ごとのクリック）→ ④ これから（自動投稿と次の予約）→ 今日の用語などのおすすめ。
// 数字は直近 30 日と前の 30 日の比べ（docs/architecture.md の 4.31）
export default async function ProjectPage(props: PageProps<"/projects/[id]">) {
  const { id } = await props.params;
  const { done, items, reviewed, goal, attention: attentionParam } = await props.searchParams;
  const supabase = await createClient();
  // 待ち時間を縮めるため、id だけで読めるもの（プロジェクト・アカウント設計・お知らせの設定）は並べて読む
  const [project, plan, { data: prefs }, goals] = await Promise.all([
    getProject(id),
    getAccountPlan(id),
    supabase.from("notification_prefs").select("behind_weekday").maybeSingle(),
    loadGoals(supabase, id),
  ]);
  if (!project) notFound();
  // 数字のカード: いまの目標の KPI（なければアカウント設計の数字・目的からのおすすめ）
  const kpis = kpiCardKeys(goals.active?.kpis ?? [], project.product_type, chosenKpis(plan?.plan.first_month.kpis, plan?.plan.goal.goalType, project.product_type));
  // 要確認の帯で閉じた項目（4.71）。予約を過ぎた投稿・手で投稿する番・予定日を過ぎたタスクから除く（送れなかった投稿は読むときに除く）
  const dismissalsP = loadAttentionDismissals(supabase, project.id);
  const [numbers, upcoming, snsAccounts, attention, overdue, manualDue, { data: repoLink }, { data: manualChannels }, roadmap, stepStates, coach, goalReview, dismissals] = await Promise.all([
    loadOverviewNumbers(project.id, kpis, toYmd(new Date(project.created_at)), project.product_type),
    listUpcomingPosts(project.id, 8),
    listProjectSnsAccounts(project.id),
    listPostsNeedingAttention(project.id),
    dismissalsP.then((d) => listOverduePosts(project.id, { hide: (p) => isPostDismissed(d, "overdue", p) })),
    dismissalsP.then((d) => listDueManualPosts(project.id, { hide: (p) => isPostDismissed(d, "manual", p) })),
    supabase.from("project_github_repos").select("full_name").eq("project_id", project.id).maybeSingle(),
    supabase.from("project_manual_channels").select("sns").eq("project_id", project.id),
    loadRoadmap(project.id),
    // いまのタスクの判定（一覧と同じ値。src/lib/projects/step-state.ts）
    loadStepStates([project]),
    // 伴走（4.27）: いまの目標の SNS ごとの週の本数とペース、1 か月の区切り（中間の目標）
    loadCoachView(supabase, project.id, { goals, behindWeekday: prefs?.behind_weekday ?? DEFAULT_BEHIND_WEEKDAY }),
    // 目標の振り返り（KGI の期限が来た・届いた）
    loadGoalReview(supabase, goals),
    dismissalsP,
  ]);
  // SNS のコメント（4.70）: 新しいコメントの数と、コメントの権限なしでつないだ SNS（使える状態のアカウントだけ）
  const activeAccounts = Object.fromEntries(snsAccounts.filter((a) => a.status === "active").map((a) => [a.sns, a.id])) as Partial<Record<SnsKey, string>>;
  const [newComments, commentsReconnect, autoBand] = await Promise.all([loadNewCommentSummary(project.id), snsNeedingCommentsReconnect(activeAccounts), loadAutoBand(project.id)]);
  const stepState = stepStates[project.id];
  const stepIndex = currentStepIndex(stepState);
  // 今週のまだのタスク（数字で達成したものは済みと同じに数える。帯の先頭・件数・残りの一覧はどれもこれから）
  // 数えるのは今の目標のタスク（目標のないタスクを含む）。ロードマップと同じ（roadmap/load.ts の scopeToGoal）
  const goalId = goals.active?.goal.id ?? null;
  const todos = thisWeekTodos(roadmap, goalId);
  const weekCounts = weekTodoCounts(roadmap, goalId);
  const now = new Date();
  const scheduled = upcoming.filter((p) => displayStatus(p) === "scheduled").slice(0, 3);
  // 今日の用語（4.47）: その人の状況に合う語を、まだ読んでいない語から。読めなくても概要は出す
  const todayTerm = await loadTodayTerm(
    supabase,
    {
      planIncomplete: !stepState.planDone,
      usedShortLink: numbers.hasLinks,
      hasRoadmap: Boolean(goals.active?.goal.metric) || roadmap.items.length > 0,
      connectedInstagram: snsAccounts.some((a) => a.sns === "instagram"),
    },
    roadmap.today,
  ).catch((e) => {
    console.error("[overview] 今日の用語", e instanceof Error ? e.message : e);
    return null;
  });
  const base = `/projects/${project.id}`;
  const conceptHintClosed = parseConceptHintCookie((await cookies()).get(CONCEPT_HINT_COOKIE)?.value).includes(project.id);

  // アプリのときだけストアの入口、アプリと Web のサービスのときだけ GitHub の案内を出す（決定 D34）
  const isApp = isAppProject(project);
  const clicks = clickLabel(project.product_type);
  const chartName = numbers.chart?.kind === "downloads" ? "ダウンロード" : clicks;
  // グラフの数の単位（ダウンロードは「件」、クリックは「回」。分析の画面の日ごとの数と同じ）
  const chartUnit = numbers.chart?.kind === "downloads" ? "件" : "回";
  // 遅れて届くダウンロードは、届いている日で終わる期間の棒にする（大きな数字・カードと同じ期間。chartWindow）
  const arrived = numbers.chart?.arrived;
  const win14 = numbers.chart ? chartWindow(numbers.chart.rows, numbers.today, CHART_DAYS, arrived) : null;
  const win7 = numbers.chart ? chartWindow(numbers.chart.rows, numbers.today, CHART_DAYS_MOBILE, arrived) : null;
  const total14 = win14?.rows.reduce((n, r) => n + r.value, 0) ?? 0;

  const emptyChart = (
    <>
      <p>
        {numbers.hasLinks ? "まだクリックがありません。" : isApp ? "ストアをつなぐか、短縮リンクを付けて投稿すると、日ごとの数がここに並びます。" : "短縮リンクを付けて投稿すると、リンク先に来た人の数がここに並びます。"}
      </p>
      <span className="flex flex-wrap justify-center gap-2">
        {isApp && (
          <ButtonLink variant="secondary" size="sm" href={`${base}/stores`}>
            ストアをつなぐ
          </ButtonLink>
        )}
        <ButtonLink variant="secondary" size="sm" href={`${base}/links`}>
          短縮リンクを付けて投稿する
        </ButtonLink>
      </span>
    </>
  );

  // 届かない見込みの目標（帯の下の 1 行。src/lib/goals/risk.ts）。前の作りの投稿の本数の KGI は数えない
  const activeGoal = goals.active?.goal ?? null;
  const risk = activeGoal ? goalRisk(activeGoal, goals.active?.progress ?? null) : null;
  const atRisk = risk && activeGoal?.metric ? { risk, metric: activeGoal.metric } : null;

  const kind = nowBandKind({ stepIndex, cycleEnded: Boolean(coach?.cycle?.ended), goalReview: Boolean(goalReview), cycleMerged: cycleMergedIntoGoal(activeGoal, coach?.cycle?.ended ? coach.cycle.endsOn : null) });
  const progress = goals.active?.progress ?? null;
  const goalLine =
    activeGoal?.metric && activeGoal.target !== null && progress?.available
      ? { label: metricLabel({ metric: activeGoal.metric, action: activeGoal.action, sns: activeGoal.sns }, project.product_type), metric: activeGoal.metric, value: progress.value, target: activeGoal.target, endsOn: activeGoal.endsOn }
      : null;
  const activeSns = new Set(snsAccounts.filter((a) => a.status === "active").map((a) => a.sns));
  const brokenSns = SNS_KEYS.filter((k) => snsAccounts.some((a) => a.sns === k && a.status !== "active") && !activeSns.has(k));

  return (
    <div className="flex flex-col gap-4 max-sm:gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="min-w-0 truncate text-2xl font-bold max-sm:sr-only">{project.name}</h1>
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
          <SnsMenu projectId={project.id} accounts={snsAccounts} manualChannels={manualChannels ?? []} />
          <span className="rounded-full border border-border bg-surface px-3 py-1 max-sm:hidden">直近 30 日</span>
          {numbers.stores.length > 0 && (
            <span className="rounded-full border border-border bg-surface px-3 py-1 max-sm:hidden">{numbers.stores.map((s) => STORE_NAME[s]).join(" + ")}</span>
          )}
        </div>
      </div>

      <ConsultClosedBanner projectId={project.id} done={done} items={items} reviewed={reviewed} goal={goal} />
      {done === "description" && <SuccessBanner>紹介文を保存しました。アカウントの方針を AI と相談するときにも使います。</SuccessBanner>}

      {/* スマホで、ホーム画面の yabumi から開いていないときだけ、1 回だけ出す（閉じたらこの端末では出さない） */}
      <AddToHomeBand pushReady={vapidPublicKey() !== null} />

      {/* ① いますること（要確認とタスク。急ぐ順。src/lib/overview/now-order.ts）。カレンダーの「送れなかった投稿」から来たとき（?attention=open）もここ */}
      <HomeNow
        projectId={project.id}
        aiEnabled={aiConfigured()}
        openFailed={attentionParam === "open"}
        auto={autoBand}
        failed={attention}
        overdue={overdue}
        manualDue={manualDue}
        overdueTodos={overdueItems(roadmap.items, roadmap.today, roadmap.daily).filter((i) => !isTodoDismissed(dismissals, i))}
        brokenSns={brokenSns}
        commentsReconnect={commentsReconnect}
        newComments={newComments.total}
        task={{
          stepIndex,
          coach,
          todos,
          progress: Object.fromEntries(todos.map((t) => [t.id, itemProgress(t, roadmap.daily)])),
          doneCount: weekCounts.finished,
          carriedCount: weekCounts.carried,
          goalReview,
          cycleMerged: cycleMergedIntoGoal(activeGoal, coach?.cycle?.ended ? coach.cycle.endsOn : null),
        }}
      />

      {/* ② 今週の投稿と目標の 1 行（最初のステップの間は出さない。目標の振り返りの間は、届かない見込みを出さない） */}
      {kind !== "step" && (coach || (stepState.planDone && stepIndex >= STEPS.length) || goalLine) && (
        <HomeProgress projectId={project.id} coach={coach} goal={goalLine} risk={kind !== "goal_review" ? atRisk : null} aiEnabled={aiConfigured()} />
      )}

      {/* ③ 数字。スマホ（見本 D の右）: 大きな数字 1 つと 7 日の棒、その下にカード（2 つずつ 2 段） */}
      <div className="sm:hidden">
        <MobileHero name={chartName} unit={chartUnit} win={win7} arrived={arrived} hero={numbers.hero7} today={numbers.today} source={numbers.chart?.rows ?? null} empty={emptyChart} />
      </div>

      <OverviewCards cards={numbers.cards} draftsHref={`${base}/drafts`} />

      {/* 2 列（xl から。左に日ごとの棒、右に SNS ごとのクリック）。docs/design/new_design/README.md の「中身の幅と 2 列」 */}
      <Columns
        main={
          <Panel
            className="max-sm:hidden"
            title={numbers.chart ? `${chartName}の推移` : "毎日のクリック数"}
            aside={win14 ? `${win14.until ? "" : `直近 ${CHART_DAYS} 日 / `}合計 ${total14.toLocaleString("ja-JP")} ${chartUnit} / ${latestAside(win14.rows, arrived, chartUnit)}` : undefined}
          >
            {win14 ? (
              <DailyBars rows={win14.rows} note={win14.note} label={`${chartName}の日ごとの数・${periodLabel(CHART_DAYS, win14.until)}`} />
            ) : (
              <ChartEmpty>{numbers.chart ? NOT_ARRIVED : emptyChart}</ChartEmpty>
            )}
          </Panel>
        }
        side={
          <>
            <Panel
              title={`SNS ごとの${clicks}`}
              aside={numbers.clicksBySns.length ? numbers.clicksBySns.reduce((n, c) => n + c.last30d, 0).toLocaleString("ja-JP") : undefined}
            >
              {numbers.clicksBySns.length ? (
                <SnsClicks rows={numbers.clicksBySns} />
              ) : (
                <div className="flex flex-col items-start gap-2">
                  <p className="text-sm text-muted">
                    {numbers.hasLinks ? "直近 30 日のクリックはまだありません。" : "SNS ごとに別の短縮リンクを付けると、どの SNS から来たかがわかります。"}
                  </p>
                  <ButtonLink variant="secondary" size="sm" href={`${base}/links`}>
                    短縮リンクをつくる
                  </ButtonLink>
                </div>
              )}
            </Panel>

            {numbers.topPost && (
              <Panel title="いちばんクリックされた投稿" aside="30 日" className="sm:hidden">
                <Link href={`${base}/posts/${numbers.topPost.postId}`} className={`flex min-w-0 items-center gap-1 font-bold text-fg ${rowLinkClass}`}>
                  <span className="truncate">{numbers.topPost.title}</span>
                  <RowChevron />
                </Link>
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-muted">
                  {numbers.topPost.sentAt && <span className="num">{shortDay(toYmd(new Date(numbers.topPost.sentAt)))}</span>}
                  {numbers.topPost.sns.map((s) => (
                    <SnsMark key={s} sns={s} />
                  ))}
                  <span className="num ml-auto">{numbers.topPost.clicks.toLocaleString("ja-JP")} クリック</span>
                </p>
              </Panel>
            )}

            {/* ④ これから: 自動投稿の状態と次の予約（PC は右の列。スマホは数字の下） */}
            <HomeUpcoming projectId={project.id} auto={autoBand} scheduled={scheduled} now={now} />
          </>
        }
      />

      {/* おすすめ（急がないもの）: コンセプト（4.50）・GitHub をつなぐ（任意）・今日の用語（4.47） */}
      {stepIndex >= STEPS.length && plan && !isSectionDone("concept", plan.plan.concept) && !conceptHintClosed && <ConceptHintBand projectId={project.id} />}
      {isDevProject(project) && !repoLink && !project.github_prompt_dismissed_at && <GithubLine projectId={project.id} configured={githubConfigured()} />}
      {todayTerm && <TodayTermBand projectId={project.id} term={todayTerm} />}
    </div>
  );
}

// スマホの大きな数字（見本 D の右の「きょうの DL」）。その日だけだと 0 が多いので、直近 7 日の合計と、その前の 7 日との比べ。
// ダウンロードは数日遅れて届くので、届いている日で終わる 7 日（hero。「10/30 までの 7 日・その前の 7 日比」）。どこからも届いていなければ数を出さない
// グラフも同じ期間（win。届いていない日があれば「10/24〜10/30」の 7 本と「11/3 までの 4 日はまだ届いていません」）
function MobileHero({ name, unit, win, arrived, hero, source, today, empty }: { name: string; unit: string; win: ReturnType<typeof chartWindow>; arrived?: string | null; hero?: WeekValue; source: Daily[] | null; today: string; empty: React.ReactNode }) {
  if (source && (!win || hero?.notArrived)) {
    return (
      <Panel title={name}>
        <p className="num text-[40px] leading-none font-bold">—</p>
        <p className="mt-2 text-sm text-faint">{NOT_ARRIVED}</p>
      </Panel>
    );
  }
  if (!win || !source) {
    return (
      <Panel title={name === "ダウンロード" ? "毎日のダウンロード数" : "毎日のクリック数"}>
        <ChartEmpty height="h-36">{empty}</ChartEmpty>
      </Panel>
    );
  }
  const { now, before } = compareDays(source, today, CHART_DAYS_MOBILE);
  const v: WeekValue = hero ?? { thisWeek: now, lastWeek: before };
  const delta = v.noPrev || v.notArrived ? null : pctChange(v.thisWeek, v.lastWeek);
  const prefix = v.until ? `${periodLabel(CHART_DAYS_MOBILE, v.until)}・` : "";
  return (
    <Panel title={name} aside={`${win.until ? "" : `直近 ${CHART_DAYS_MOBILE} 日 / `}${latestAside(win.rows, arrived, unit)}`}>
      <p className="num text-[40px] leading-none font-bold">{v.notArrived ? "—" : v.thisWeek.toLocaleString("ja-JP")}</p>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-1.5 text-sm text-faint">
        {v.notArrived ? (
          NOT_ARRIVED
        ) : v.noPrev ? (
          `${v.until ? periodLabel(CHART_DAYS_MOBILE, v.until) : `直近 ${CHART_DAYS_MOBILE} 日`}・${notComparedNote(CHART_DAYS_MOBILE, v.comparableFrom, today)}`
        ) : delta !== null ? (
          <>
            <Delta value={delta} unit="%" /> {prefix}
            {v.until ? compareLabel(CHART_DAYS_MOBILE, v.until) : "前の 7 日比"}
          </>
        ) : (
          `${prefix}${v.until ? "その" : ""}前の 7 日は 0`
        )}
      </p>
      <div className="mt-3">
        <DailyBars rows={win.rows} note={win.note} height="h-28" label={`${name}の日ごとの数・${periodLabel(CHART_DAYS_MOBILE, win.until)}`} />
      </div>
    </Panel>
  );
}

// 自動の投稿の帯（docs/design/auto-post.md の 1.2）。回し方がなければ、次の回と確かめ待ちは読まない。読めなくても概要は出す
async function loadAutoBand(projectId: string) {
  try {
    const plans = await listAutoPlans(projectId);
    if (plans.length === 0) return null;
    const now = new Date();
    const { from, until } = bandRange(now);
    const [upcoming, review, hold] = await Promise.all([listUpcomingAutoRuns(projectId, from, until, { withLimited: true }), countAutoReviewItems(projectId), getAutoPostHold()]);
    const band = overviewAutoBand(plans, upcoming, review, now);
    return band && { ...band, held: hold !== null, planNames: Object.fromEntries(plans.map((p) => [p.id, p.name])) };
  } catch (e) {
    console.error("[overview] 自動投稿", e instanceof Error ? e.message : e);
    return null;
  }
}
