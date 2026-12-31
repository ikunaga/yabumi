import type { Metadata } from "next";
import Link from "next/link";
import { RowChevron, rowTitleLinkClass } from "@/components/ui/row-link";
import { ConsultClosedBanner } from "@/components/ai/consult-closed-banner";
import { LearningTip } from "@/components/learning/learning-tip";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ManualMetricForm } from "@/components/metrics/manual-metric-form";
import { ChartEmpty, DailyBars } from "@/components/overview/daily-chart";
import { Panel } from "@/components/overview/overview-panels";
import { ButtonLink, NotReadyButton } from "@/components/ui/button";
import { HelpTip } from "@/components/ui/help";
import { InlineLink } from "@/components/ui/inline-link";
import { DisclosureBox } from "@/components/ui/disclosure";
import { BarRow, Delta } from "@/components/ui/metric";
import { chipSolidClass } from "@/components/ui/chip";
import { Columns } from "@/components/ui/columns";
import { SNS_COLOR, SnsMark } from "@/components/ui/marks";
import { PageHeader } from "@/components/ui/page-header";
import { TabList } from "@/components/ui/tab-list";
import { tabClass } from "@/components/ui/tabs";
import { Term } from "@/components/ui/term";
import { aiConfigured } from "@/lib/ai/anthropic";
import { loadDailyNumbers } from "@/lib/metrics/daily";
import { hitText, type WinnerHit } from "@/lib/metrics/winners";
import { loadWinners } from "@/lib/metrics/winners-queries";
import { campaignTotal, sumPlayUtm, utmEnd, type PlayUtmTotals } from "@/lib/metrics/play-utm";
import { compareLabel, NOT_ARRIVED, notComparedNote, periodLabel } from "@/lib/metrics/store-period";
import { APP_STORE_NET, formatMoney, othersLine } from "@/lib/metrics/app-store-revenue";
import { confirmedUntil, MIN_DAYS, POST_EFFECT_DAYS, postEffect, type PostEffect } from "@/lib/metrics/post-effect";
import type { PostMeta } from "@/lib/metrics/post-meta";
import { chosenKpis, clickLabel, KPIS, KPI_KEYS, type KpiKey } from "@/lib/metrics/kpis";
import { loadGoals, type GoalsView } from "@/lib/goals/load";
import { isLegacyActionGoal } from "@/lib/goals/schema";
import { formatMetric, kpiCardKeys, md, milestoneName } from "@/lib/goals/view";
import { isAppProject, OUTCOME_ACTIONS } from "@/lib/projects/product-types";
import { OutcomesBox } from "@/components/metrics/outcomes-box";
import type { OutcomeApiType } from "@/lib/outcomes/api-rules";
import { FunnelChart } from "@/components/metrics/funnel-chart";
import { DownloadSourcesBox } from "@/components/metrics/download-sources-box";
import { sourcesEnd, sumDownloadSources, type SourceStore } from "@/lib/metrics/download-sources";
import { buildFunnel } from "@/lib/metrics/funnel";
import { loadActiveSubscriptions, loadPeriodReactions } from "@/lib/metrics/funnel-queries";
import { listManualTargets, loadMetricsOverview, METRICS_PERIODS, snsNeedingInsightsReconnect, xMetricsOverLimit, type ClicksBySns, type MetricsPeriod, type WeekValue } from "@/lib/metrics/queries";
import { CHART_DAYS, chartWindow, dailySeries, latestAside, pctChange, shortDay, type Daily } from "@/lib/overview/numbers";
import { connectedAccounts } from "@/lib/posts/queries";
import { getAccountPlan } from "@/lib/plan/queries";
import { getProject } from "@/lib/projects/queries";
import { projectSettingsHref } from "@/lib/projects/paths";
import { SNS, type SnsKey } from "@/lib/sns";
import { xMetricsUserMonthlyUsd } from "@/lib/sns/x/config";
import { createClient } from "@/lib/supabase/server";
import { addDays, toYmd } from "@/lib/time";

export const metadata: Metadata = { title: "分析" };

function formatCount(n: number) {
  return n.toLocaleString("ja-JP");
}

// 期間の比べの名前（「先週比」「前の 30 日比」）
function periodCompare(days: MetricsPeriod) {
  return days === 7 ? "先週比" : "前の 30 日比";
}

// カードが 4 枚に満たないときも、横幅いっぱいに並べる（Tailwind はクラス名をそのまま探すので書き並べる）
const COLS: Record<number, string> = { 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3" };

// 日ごとの棒グラフで選べる数字
const CHARTS = {
  // SNS ごとに数える（1 本の投稿を 2 つの SNS に出すと 2 本。概要と同じ名前）
  posts: { label: "SNS への投稿", unit: "本" },
  clicks: { label: "ストアへのクリック", unit: "回" },
  downloads: { label: "ダウンロード", unit: "件" },
  page_views: { label: "ストアのページの閲覧", unit: "回" },
  outcomes: { label: "成果", unit: "件" },
  // 成果を受け取る API で届いた、有料の会員になった数（成果の合計には入れない。docs/design/outcome-api.md の 5.2）
  subscribe: { label: "有料の会員", unit: "件" },
  // App Store の課金の件数（2026-12-06 PM の依頼。投稿ではないので「件」）
  iap: { label: "課金の件数", unit: "件" },
} as const;
type ChartKey = keyof typeof CHARTS;

// 課金の売上の「?」の説明（つないでいるほうに合わせる。2026-12-06 PM の依頼）
const REVENUE_MEANING = {
  revenuecat: "RevenueCat の数字です。7 日・30 日を選んでも、直近 28 日の額です。ストアの手数料を引く前の額です。",
  app_store: "App Store で売れた分から、Apple の手数料を引いた額です。買われた日で数えます。入金はあとからで、日も額もずれます。円以外で売れた分は、円にせず別の行に出します。",
} as const;

// 追いかける数字のカード（見本 A の数字のカード）。数字がまだ出せないものは、数字の代わりに出す方法（つなぐ）を出す
function KpiCard({ k, value, projectId, days, productType }: { k: KpiKey; value?: WeekValue; projectId: string; days: MetricsPeriod; productType: string }) {
  // 行き先へのクリックは、アプリなら「ストアへのクリック」（決定 D34）。投稿した回数は、概要と同じ「SNS への投稿」（SNS ごとに数える。2026-11-13 PMO2 の確かめ）
  const def =
    k === "link_clicks"
      ? { ...KPIS[k], label: clickLabel(productType) }
      : k === "posts"
        ? { ...KPIS[k], label: "SNS への投稿" }
        : k === "revenue" && value?.source
          ? { ...KPIS[k], meaning: REVENUE_MEANING[value.source] }
          : KPIS[k];
  const label = (
    <span className="inline-flex items-center gap-1.5">
      {def.term ? <Term k={def.term}>{def.label}</Term> : def.label}
      <HelpTip label={`${def.label}の説明`}>
        <p>{def.meaning}</p>
        {def.howToGet && <p className="mt-2 opacity-80">{def.howToGet}</p>}
      </HelpTip>
    </span>
  );
  const frame = (body: ReactNode) => (
    <div className="flex min-w-0 flex-col rounded-lg border border-border bg-surface px-5 py-4 max-sm:px-4 max-sm:py-3">
      {/* Metric と同じ見た目。ラベルの「?」が切れないように、ラベルは省略しない */}
      <div className="text-[14px] text-muted">{label}</div>
      {body}
    </div>
  );
  if (!value) {
    const href = def.connectTo === "sns" ? projectSettingsHref(projectId, "sns") : `/projects/${projectId}/stores`;
    return frame(
      def.availability === "later" ? (
        <p className="mt-3 text-sm text-faint">{def.howToGet}</p>
      ) : (
        <ButtonLink href={href} variant="secondary" size="sm" className="mt-3 self-start">
          {def.connectTo === "sns" ? "SNS をつなぐと出ます" : "ストアや課金をつなぐと出ます"}
        </ButtonLink>
      ),
    );
  }
  const shown = value.unit ? formatMoney(value.thisWeek, value.unit) : formatCount(value.thisWeek);
  const delta = value.noPrev ? null : pctChange(value.thisWeek, value.lastWeek);
  // 売上が RevenueCat のときは 28 日の数字だけなので、期間を切り替えても 28 日のまま。
  // App Store の受け取り額・ダウンロード・ストアのページの閲覧は、届いている日で終わる期間なら「10/30 までの 7 日・その前の 7 日比」
  const fixed28 = Boolean(value.unit) && value.source !== "app_store";
  const period = fixed28 ? "直近 28 日" : periodLabel(days, value.until);
  const before = fixed28 ? "1 週間前比" : compareLabel(days, value.until);
  const zeroBefore = value.until ? `その前の ${days} 日` : days === 7 && !fixed28 ? "先週" : "前";
  const note = value.noPrev ? `${period}・${notComparedNote(fixed28 ? 28 : days, value.comparableFrom, toYmd(new Date()))}` : delta !== null ? `${period}・${before}` : value.lastWeek === 0 && value.thisWeek > 0 ? `${period}・${zeroBefore}は 0` : period;
  const others = othersLine(value.others);
  const net = value.source === "app_store" ? APP_STORE_NET : null;
  if (value.notArrived) {
    return frame(
      <>
        <p className="num mt-1.5 text-metric font-bold max-sm:text-[28px]">—</p>
        <p className="mt-1.5 text-[14px] text-faint">{NOT_ARRIVED}</p>
      </>,
    );
  }
  return frame(
    <>
      <p className="num mt-1.5 text-metric font-bold max-sm:text-[28px]">{shown}</p>
      <p className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 text-[14px] text-faint">
        {delta !== null && <Delta value={delta} unit="%" />}
        <span>{note}</span>
      </p>
      {net && <p className="mt-0.5 text-[14px] text-faint">{net}</p>}
      {others && <p className="num mt-0.5 text-[14px] text-faint">{others}</p>}
    </>,
  );
}

// 分析（F07。docs/architecture.md の 4.22・4.31）。見本 A の作り: 見出し → 追いかける数字のカード → 日ごとの棒と SNS ごとのクリック →
// よく見られた投稿・クリックの多い投稿 → note・Substack の数字。説明は「?」と開く欄に畳む
// 上の 1 行: いまの目標（KGI）の文と進み具合、いまの中間の目標（数えた最後の日を添える。数えていなければ数を出さない）
function GoalLine({ goals, href }: { goals: GoalsView; href: string }) {
  const a = goals.active;
  const g = a?.goal;
  const link = (label: string) => (
    <ButtonLink variant="secondary" size="sm" href={href} className="ml-2">
      {label}
    </ButtonLink>
  );
  if (!a || !g?.metric || g.target === null) return <>3 か月の目標（KGI）は、まだ決めていません{link("ロードマップで決める")}</>;
  if (isLegacyActionGoal(g)) return <>目標: {g.statement}（投稿の本数。成果の目標に変えましょう）{link("ロードマップで変える")}</>;
  const metric = g.metric;
  const p = a.progress;
  const m = a.current;
  return (
    <>
      目標: {g.statement}
      {p?.available ? <span className="num ml-2">{formatMetric(metric, p.value)} / {formatMetric(metric, p.target)}{p.countedThrough && p.countedThrough < goals.today ? `（${md(p.countedThrough)} まで）` : ""}</span> : <span className="ml-2">数えていません</span>}
      {m && m.target !== null && (
        <span className="num ml-2">
          ・{milestoneName(m.seq)}の目標 {a.currentProgress?.available ? `${formatMetric(metric, a.currentProgress.value)} / ` : ""}
          {formatMetric(metric, m.target)}
        </span>
      )}
      {link("ロードマップで見る")}
    </>
  );
}

export default async function MetricsPage(props: PageProps<"/projects/[id]/metrics">) {
  const { id } = await props.params;
  const { chart, days: daysParam, done, items, reviewed } = await props.searchParams;
  // 期間（数字の段 2）。7 日（既定）か 30 日
  const days: MetricsPeriod = daysParam === "30" ? 30 : 7;
  const chartDays = days === 30 ? 30 : CHART_DAYS;
  const project = await getProject(id);
  if (!project) notFound();
  const supabase = await createClient();
  const today = toYmd(new Date());
  const [account, overview, manual, accounts, daily, goals, winners, reactions, activeSubscriptions] = await Promise.all([
    getAccountPlan(project.id),
    loadMetricsOverview(project.id, undefined, days),
    listManualTargets(project.id),
    connectedAccounts(project.id),
    loadDailyNumbers(supabase, project.id, today, POST_EFFECT_DAYS),
    loadGoals(supabase, project.id),
    // 伸びた投稿（docs/design/winning-posts.md の 3. の B。決まりで判定するだけで、AI は呼ばない）
    loadWinners(supabase, project.id),
    // ファネルの図の「興味を持つ」（期間に送った投稿の反応）と「続ける」（RevenueCat の続いている定期購入）。読むだけ
    loadPeriodReactions(supabase, project.id, today, days),
    loadActiveSubscriptions(supabase, project.id),
  ]);
  const grown = new Map(winners.winners.map((w) => [w.postId, w.best]));
  const [needReconnect, xOver] = await Promise.all([snsNeedingInsightsReconnect(accounts), xMetricsOverLimit(accounts, xMetricsUserMonthlyUsd())]);
  const plan = account?.plan ?? null;
  const base = `/projects/${project.id}`;
  // アプリのときだけ、ストア・RevenueCat・Google Play・App Store の数字と入口を出す（決定 D34）
  const isApp = isAppProject(project);
  // 成果を手で記録する箱: アプリでないとき、または目標が成果（買う・申し込み・予約・問い合わせ・来店）のとき、または記録があるとき
  // API で届いたことがあるときも出す（成果を受け取る API。docs/design/outcome-api.md）
  const showOutcomes = !isApp || (plan?.goal.goalType != null && (OUTCOME_ACTIONS as readonly string[]).includes(plan.goal.goalType)) || daily.outcomes.length > 0 || daily.outcomeAuto.length > 0;
  // API で届いた種類ごとの、選んだ期間の数（届いたことがない種類は null）
  const apiPeriod = (t: OutcomeApiType) => (daily.outcomeAuto.includes(t) ? daily.apiOutcomes[t].filter((r) => r.day > addDays(today, -days)).reduce((n, r) => n + r.value, 0) : null);

  // 数字のカード: いまの目標の KPI（なければアカウント設計の数字・目的からのおすすめ）
  const kpis = kpiCardKeys(goals.active?.kpis ?? [], project.product_type, chosenKpis(plan?.first_month.kpis, plan?.goal.goalType, project.product_type));
  // 閲覧数を自動で読める SNS を 1 つでもつないでいるか（よく見られた投稿の空のときの案内を変える）
  const hasAutoSns = (["threads", "instagram", "facebook", "x"] as const).some((s) => accounts[s]);
  const later = KPI_KEYS.filter((k) => KPIS[k].availability === "later" && !kpis.includes(k));

  // Google Play が数えた、yabumi の短縮リンクごとの DL（数字の段 3）。SNS ごとは選んだ期間、投稿ごとは 30 日（投稿の順位と同じ）
  // アプリのときだけ。種類をアプリから変えたプロジェクトは、取り込んだ記録を残したまま出さない（決定 D34。アプリに戻せばまた出る）
  const playConnected = isApp && (daily.stores.includes("google_play") || daily.playUtm.length > 0);
  const appleConnected = isApp && daily.stores.includes("app_store");
  const hasDownloads = isApp && Boolean(overview.kpiValues.downloads);
  // Google Play・Apple の SNS ごとの DL は数日遅れて届くので、届いているいちばん新しい日で終わる期間で数える（「10/30 までの 7 日」）
  const playEnd = utmEnd(daily.playUtm, today) ?? today;
  const playUtm = sumPlayUtm(daily.playUtm, addDays(playEnd, -(days - 1)), playEnd);
  const playUtm30 = sumPlayUtm(daily.playUtm, addDays(playEnd, -29), playEnd);
  const postIds = [...new Set([...overview.topPosts, ...overview.topViewed].map((p) => p.postId))];
  const postCodes = new Map<string, string[]>();
  if ((playConnected || appleConnected) && postIds.length) {
    const { data: links } = await supabase.from("short_links").select("code, post_targets!inner(post_id)").eq("project_id", project.id).eq("kind", "post").in("post_targets.post_id", postIds);
    for (const l of links ?? []) {
      const postId = (l.post_targets as unknown as { post_id: string }).post_id;
      postCodes.set(postId, [...(postCodes.get(postId) ?? []), l.code]);
    }
  }
  const playDlOf = (postId: string) => (playConnected ? campaignTotal(playUtm30.byCampaign, postCodes.get(postId) ?? []) : undefined);
  // Apple が数えた、キャンペーンリンク（ct）ごとのはじめてのダウンロード（数字の段 5）。5 人未満は Apple が省き、少しの乱数が入る
  const appleEnd = utmEnd(daily.appleCampaigns, today) ?? today;
  const apple = sumPlayUtm(daily.appleCampaigns, addDays(appleEnd, -(days - 1)), appleEnd);
  const apple30 = sumPlayUtm(daily.appleCampaigns, addDays(appleEnd, -29), appleEnd);
  const appleDlOf = (postId: string) => (appleConnected ? campaignTotal(apple30.byCampaign, postCodes.get(postId) ?? []) : undefined);
  // DL の流入元の内訳（2026-12-16 オーナーの依頼）。2 つのストアがそろった日で終わる期間で数える
  const sourcesShown = isApp && (playConnected || appleConnected);
  const srcEnd = sourcesEnd(daily.downloadSources, today, addDays(today, -14)) ?? today;
  const srcFrom = addDays(srcEnd, -(days - 1));
  const sources = sumDownloadSources(daily.downloadSources, srcFrom, srcEnd);
  const sourceStores = (["app_store", "google_play"] as const).filter((s) => daily.downloadSources.some((r) => r.store === s));
  const connectedStores: SourceStore[] = [...(appleConnected ? (["app_store"] as const) : []), ...(playConnected ? (["google_play"] as const) : [])];
  const sourcesYabumi = sumPlayUtm(daily.appleCampaigns, srcFrom, srcEnd).total + sumPlayUtm(daily.playUtm, srcFrom, srcEnd).total;
  const sourcesDownloads = daily.downloads.filter((r) => r.day >= srcFrom && r.day <= srcEnd).reduce((n, r) => n + r.value, 0);
  // 短縮リンクがある SNS（Apple の数がなければ「5 件未満」と出す行）
  const linkedSns = overview.clicksBySns.map((c) => c.sns);

  // 前の期間が、数え始める前（短縮リンクを作る前・ストアを取り込み始める前）にかかっていたら、比べない（数える前の日を 0 として比べない）
  const prevStart = addDays(today, -(2 * days - 1));
  const linksPrevKnown = Boolean(daily.linksSince && daily.linksSince <= prevStart);
  // ダウンロード・ストアのページの閲覧は、読み込み（loadStoreTotals）で届いている日で終わる期間にし、比べるかも決めてある
  const withPrevKnown = (k: KpiKey, v: WeekValue | undefined): WeekValue | undefined => {
    if (!v) return v;
    const known = k === "link_clicks" ? linksPrevKnown : true;
    return known ? v : { ...v, noPrev: true };
  };

  // 投稿した日と DL（またはクリック）の関係（数字の段 1）。ダウンロードがあればダウンロード、なければ短縮リンクがあればクリック
  const effectKind: "downloads" | "link_clicks" | null = hasDownloads ? "downloads" : overview.clicksBySns.length ? "link_clicks" : null;
  const effectTo = effectKind ? confirmedUntil(today, effectKind, daily.lastStoreDay) : null;
  // 始めたばかり（始まりが終わりより後）なら、0 日として「あと N 日」を出す。比べる始まりは、直近 60 日と、数え始めた日（ストアを取り込み始めた日・短縮リンクを作った日）の遅いほう。数える前の日を 0 として混ぜない
  const effectFrom = [addDays(today, -(POST_EFFECT_DAYS - 1)), (effectKind === "downloads" ? daily.storeSince : daily.linksSince) ?? today].sort().at(-1)!;
  const effect =
    effectKind && effectTo ? postEffect(daily.published, effectKind === "downloads" ? daily.downloads : daily.clicks, effectFrom, effectTo) : null;

  // 日ごとの棒: 数字があるものだけ選べる（ダウンロードとページの閲覧はストアから取り込んだことがあるときだけ）
  const series: Partial<Record<ChartKey, Daily[]>> = {
    posts: daily.published,
    clicks: daily.clicks,
    ...(daily.outcomes.length ? { outcomes: daily.outcomes } : {}),
    ...(daily.apiOutcomes.subscribe.length ? { subscribe: daily.apiOutcomes.subscribe } : {}),
    ...(hasDownloads ? { downloads: daily.downloads } : {}),
    ...(isApp && overview.kpiValues.store_page_views ? { page_views: daily.pageViews } : {}),
    // 課金の件数は App Store を取り込んでいるときだけ（Google Play の行には課金の数がない）
    ...(isApp && daily.stores.includes("app_store") ? { iap: daily.iap } : {}),
  };
  const chartKeys = Object.keys(series) as ChartKey[];
  const fallback: ChartKey = series.downloads ? "downloads" : "clicks";
  const current: ChartKey = typeof chart === "string" && chart in series ? (chart as ChartKey) : fallback;
  // 遅れて届く数字の、届いているいちばん新しい日（ほかの数字は undefined）
  const arrived = current === "downloads" ? daily.arrived.downloads : current === "page_views" ? daily.arrived.pageViews : current === "iap" ? daily.arrived.iap : undefined;
  // 棒も届いている日で終わる期間にそろえる（カードの「10/30 までの 7 日」と同じ。まだ届いていない日は棒の下に 1 行で書く）
  const win = chartWindow(series[current] ?? [], today, chartDays, arrived);

  // ファネルの図（2026-12-06 オーナーの依頼）。用語集と同じ 5 段に、選んだ期間の数字を入れる。数字のない段は「つなぐと出ます」
  const dl = isApp ? overview.kpiValues.downloads : undefined;
  const dlEnd = dl?.until ?? today;
  const iapUnits = appleConnected && dl && !dl.notArrived ? daily.iap.filter((r) => r.day > addDays(dlEnd, -days) && r.day <= dlEnd).reduce((n, r) => n + r.value, 0) : null;
  const funnel = buildFunnel({
    days,
    isApp,
    views: overview.kpiValues.views,
    reactions,
    hasLinks: Boolean(daily.linksSince),
    linkClicks: overview.kpiValues.link_clicks,
    downloads: dl,
    iapUnits,
    outcomes: overview.kpiValues.outcomes,
    apiSignups: apiPeriod("signup"),
    apiSubscribes: apiPeriod("subscribe"),
    activeSubscriptions: isApp ? activeSubscriptions : null,
    followers: overview.kpiValues.followers,
  });
  const funnelEmpty = funnel.stages.every((st) => st.value == null);
  const rows = win?.rows ?? [];
  const total = rows.reduce((n, r) => n + r.value, 0);

  return (
    <div className="flex flex-col gap-4 max-sm:gap-3">
      <PageHeader
        title="分析"
        sub={<GoalLine goals={goals} href={`${base}/roadmap`} />}
        actions={
          <>
            {/* 期間の切り替え（見本 A の「直近30日」の札）。グラフのタブは残す */}
            <nav aria-label="期間" className="flex gap-1.5">
              {METRICS_PERIODS.map((d) => (
                <Link
                  key={d}
                  href={`?days=${d}${typeof chart === "string" ? `&chart=${chart}` : ""}`}
                  scroll={false}
                  replace
                  aria-current={d === days ? "page" : undefined}
                  className={`${chipSolidClass(d === days)} hover:no-underline`}
                >
                  直近 {d} 日
                </Link>
              ))}
            </nav>
            {isApp && (
              <ButtonLink href={`${base}/stores`} variant="secondary" size="sm">
                ストアと課金をつなぐ
              </ButtonLink>
            )}
            {aiConfigured() ? (
              <ButtonLink href={`${base}/consult/new?start=review`} size="sm">
                AI と振り返る
              </ButtonLink>
            ) : (
              <NotReadyButton size="sm">AI と振り返る</NotReadyButton>
            )}
          </>
        }
      />
      <ConsultClosedBanner projectId={project.id} done={done} items={items} reviewed={reviewed} />
      {/* 分析を開いたときの「ひとこと」（4.47。1 日 1 回まで） */}
      <LearningTip trigger="analytics_opened" />

      {needReconnect.length > 0 && (
        <Notice>
          {needReconnect.map((s) => SNS[s].label).join("・")} の見られた数やフォロワーを見るには、つなぎ直しが要ります。
          <ButtonLink variant="secondary" size="sm" href={projectSettingsHref(project.id, "sns")} className="ml-2">
            つないだ SNS へ
          </ButtonLink>
          <HelpTip label="つなぎ直しが要る理由" align="right">
            数字を読む権限は、あとから追加した権限です。つなぎ直すと、SNS の画面で数字の権限を許可できます。
          </HelpTip>
        </Notice>
      )}
      {xOver && (
        <Notice>
          今月は X の数字の上限に達しました。来月 1 日からまた読みます。
          <HelpTip label="X の上限" align="right">
            X は数字を読むたびに費用がかかるため、1 人あたりの上限を決めています。それまでの X の数字は増えません。
          </HelpTip>
        </Notice>
      )}

      <div className={`grid ${COLS[kpis.length] ?? "grid-cols-3"} gap-4 max-lg:grid-cols-2 max-sm:grid-cols-1 max-sm:gap-3`}>
        {kpis.map((k) => (
          <KpiCard key={k} k={k} value={withPrevKnown(k, overview.kpiValues[k])} projectId={project.id} days={days} productType={project.product_type} />
        ))}
      </div>

      {/* 見出しは「ファネル」だと何の図かわからない（2026-12-06 ja-copy-reviewer の ✗）。用語は「?」の中で、粒が人数でないことと一緒に */}
      <Panel
        title="投稿が見られてから、どこまで進んだか"
        help={
          <HelpTip label="この図の説明">
            <Term k="marketingFunnel">マーケティングファネル</Term>の 5 段です。粒は、数の多い少ないを見るためのものです。数は右の文字で見ます。
          </HelpTip>
        }
        aside={`直近 ${days} 日`}
      >
        <FunnelChart stages={funnel.stages} rates={funnel.rates} />
        {funnelEmpty && (
          <div className="mt-3 flex flex-wrap gap-2">
            <ButtonLink variant="secondary" size="sm" href={projectSettingsHref(project.id, "sns")}>
              SNS をつなぐ →
            </ButtonLink>
            <ButtonLink variant="secondary" size="sm" href={`${base}/links`}>
              短縮リンクを作る →
            </ButtonLink>
          </div>
        )}
      </Panel>

      {/* 2 列（xl から。左に日ごとの数・SNS ごとのクリック・ストアが数えた SNS ごとの DL、右に投稿した日との関係・投稿ごとの順位・手で記録。左右の長さが釣り合うように）。docs/design/new_design/README.md の「中身の幅と 2 列」 */}
      <Columns
        main={
          <>
            <Panel title="日ごとの数" aside={win ? `${win.until ? "" : `直近 ${chartDays} 日 / `}合計 ${formatCount(total)} ${CHARTS[current].unit} / ${latestAside(rows, arrived, CHARTS[current].unit)}` : NOT_ARRIVED}>
              <TabList as="nav" className="mb-4" aria-label="グラフの数字">
                {chartKeys.map((k) => (
                  <Link key={k} href={`?chart=${k}${days === 30 ? "&days=30" : ""}`} scroll={false} replace aria-current={k === current ? "page" : undefined} className={`${tabClass(k === current)} hover:no-underline`}>
                    {k === "clicks" ? clickLabel(project.product_type) : CHARTS[k].label}
                  </Link>
                ))}
              </TabList>
              {!win ? (
                <ChartEmpty>{NOT_ARRIVED}</ChartEmpty>
              ) : total > 0 ? (
                <DailyBars rows={rows} note={win.note} label={`${current === "clicks" ? clickLabel(project.product_type) : CHARTS[current].label}の日ごとの数（${periodLabel(chartDays, win.until)}）`} />
              ) : (
                <ChartEmpty>
                  <p>{periodLabel(chartDays, win.until)}の{current === "clicks" ? clickLabel(project.product_type) : CHARTS[current].label}はまだありません。</p>
                  {current === "clicks" && (
                    <ButtonLink variant="secondary" size="sm" href={`${base}/links`}>
                      短縮リンクを付けて投稿する
                    </ButtonLink>
                  )}
                  {current === "posts" && (
                    <ButtonLink variant="secondary" size="sm" href={`${base}/compose`}>
                      投稿をつくる
                    </ButtonLink>
                  )}
                </ChartEmpty>
              )}
              {isApp && !series.downloads && (
                <p className="mt-3 text-sm text-muted">
                  ダウンロードは、
                  <InlineLink href={`${base}/stores`} className="font-bold text-fg">
                    ストアをつなぐ
                  </InlineLink>
                  と並べて見られます。
                </p>
              )}
            </Panel>
            <Panel title={`SNS ごとの${clickLabel(project.product_type)}`} aside={`直近 ${days} 日・${periodCompare(days)}`}>
              {overview.clicksBySns.some((c) => c.thisWeek > 0 || c.lastWeek > 0 || c.last30d > 0) ? (
                <>
                  <SnsClicksCompared rows={overview.clicksBySns} prevKnown={linksPrevKnown} />
                  {days !== 30 && <DisclosureBox label={`30 日間の${clickLabel(project.product_type)}を表示`} size="sm" className="mt-4">
                    <table className="num w-full text-sm text-fg">
                      <tbody>
                        {overview.clicksBySns.map((c) => (
                          <tr key={c.label} className="border-t border-line first:border-t-0">
                            <td className="py-1.5">{c.label}</td>
                            <td className="py-1.5 text-right font-bold">{formatCount(c.last30d)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </DisclosureBox>}
                </>
              ) : (
                <div className="flex flex-col items-start gap-2">
                  <p className="text-sm text-muted">
                    SNS ごとの<Term k="shortLink" />を付けて投稿すると、どの SNS から{isApp ? "ストア" : "リンク先のページ"}へ来たかが並びます。
                  </p>
                  <ButtonLink variant="secondary" size="sm" href={`${base}/links`}>
                    短縮リンクを作る
                  </ButtonLink>
                </div>
              )}
            </Panel>
            {showOutcomes && (
              <Panel
                title="成果"
                aside={`直近 ${days} 日`}
                help={
                  <HelpTip label="成果の数え方">
                    買ってもらった・申し込み・予約・問い合わせ・来店の数は、SNS からは読めません。お店の帳簿や予約の画面を見て、日ごとに入れてください。同じ日・同じ種類は上書きされ、0 を入れると消えます。入れていない日は数えません。会員登録など、自分のサイトから自動で送っている成果は、届いた数だけを数えます。その種類の、手で入れた数は数えません。
                  </HelpTip>
                }
              >
                <OutcomesBox
                  projectId={project.id}
                  rows={daily.outcomes}
                  total={series.outcomes ? dailySeries(series.outcomes, today, days).reduce((n, r) => n + r.value, 0) : 0}
                  goal={plan?.goal.goalType ?? null}
                  today={today}
                  auto={daily.outcomeAuto.map((t) => ({ type: t, total: apiPeriod(t) ?? 0 }))}
                  apiHref={`${base}/outcome-api`}
                />
              </Panel>
            )}
            {!showOutcomes && (
              // アプリで成果のカードを出さないときも、会員登録の数を送る画面への入口を置く（キーはその画面でしか作れないため）
              <Panel title="会員登録の数">
                <p className="text-sm text-muted">会員登録や有料の会員になった数を、自分のサイトから自動で送れます。ホームページの仕組みを、自分で変えられる人向けです。</p>
                <div className="mt-3">
                  <ButtonLink href={`${base}/outcome-api`} variant="secondary" size="sm">
                    成果を自動で記録する →
                  </ButtonLink>
                </div>
              </Panel>
            )}
            {sourcesShown && (
              <Panel
                title={
                  <>
                    DL の<Term k="trafficSource">流入元</Term>
                  </>
                }
                aside={sourceStores.length ? periodLabel(days, srcEnd < today ? srcEnd : undefined) : undefined}
                help={
                  <HelpTip label="流入元の数え方">
                    <span className="block">はじめてのダウンロードを、流入元ごとに分けた数です。</span>
                    <span className="mt-2 block">Google Play は、アプリのページを見てから入れた人だけを数えます。ページを見ずに入れた人は、数えません。ほかの端末にもう入れていた人も、数えません。App Store と Google Play で、数え方が少し違います。そのため、内訳の合計は DL の全体と合わないことがあります。</span>
                    <span className="mt-2 block">「リンク・SNS などのアプリ」には、短縮リンク以外から来た人も入ります。SNS のアプリの中で開いたリンクも、ここに入ります。数字は 2〜7 日遅れて届きます。</span>
                  </HelpTip>
                }
              >
                {sourceStores.length ? (
                  <DownloadSourcesBox
                    totals={sources}
                    yabumiLinks={sourcesYabumi}
                    downloads={sourcesDownloads}
                    stores={sourceStores}
                    missingStores={connectedStores.filter((s) => !sourceStores.includes(s))}
                  />
                ) : appleConnected && !playConnected && !daily.appleReports ? (
                  <div className="flex flex-col items-start gap-2">
                    <p className="text-sm text-muted">「ストアと課金をつなぐ」で「見た人の数のレポートを頼む」を押してください。頼むと、DL の流入元もわかります。</p>
                    <ButtonLink variant="secondary" size="sm" href={`/projects/${project.id}/stores`}>
                      ストアと課金をつなぐ
                    </ButtonLink>
                  </div>
                ) : (
                  <p className="text-sm text-muted">流入元の数は、まだ届いていません。届くまで数日かかります。</p>
                )}
              </Panel>
            )}
            {playConnected && (
              <Panel
                title="Google Play が数えた SNS ごとの DL"
                aside={periodLabel(days, playEnd < today ? playEnd : undefined)}
                help={
                  <HelpTip label="Google Play が数えた DL">
                   yabumi の短縮リンクから Google Play のページに来て、はじめてインストールした人の数です（Google Play の「ストアの掲載情報からの獲得」）。App Store の分は入っていません。3〜7 日遅れて届き、あとから直ることがあります。数が少ない流入元は、Google が「その他」にまとめるため、ここには出ません。
                  </HelpTip>
                }
              >
                <PlayDownloadsBox totals={playUtm} unreadable={daily.playUtmUnreadable} />
              </Panel>
            )}
            {appleConnected && (
              <Panel
                title="Apple が数えた SNS ごとの DL"
                aside={periodLabel(days, appleEnd < today ? appleEnd : undefined)}
                help={
                  <HelpTip label="Apple が数えた DL">
                   yabumi の短縮リンクから App Store に来て、はじめて DL した数です。Google Play の分は入っていません。Apple は 5 件未満の数を出しません。DL した人がわからないように、ほかの数も少し増減させています。日ごとの数を合計した数なので、5 件より少ないこともあります。2 日ほど遅れて届きます。
                  </HelpTip>
                }
              >
                <AppleDownloadsBox totals={apple} arrived={daily.appleCampaigns.length > 0} unreadable={daily.appleCampaignsUnreadable} requested={daily.appleReports} linkedSns={linkedSns} projectId={project.id} />
              </Panel>
            )}
          </>
        }
        side={
          <>
            <Panel title={effectKind === "downloads" ? "投稿した日とダウンロード" : "投稿した日とクリック"} aside={`直近 ${POST_EFFECT_DAYS} 日`}>
              <PostEffectBox kind={effectKind} effect={effect} projectId={project.id} isApp={isApp} clickName={clickLabel(project.product_type)} />
            </Panel>
            <Panel title="よく見られた投稿" aside="30 日">
              {overview.topViewed.length ? (
                <>
                  <Ranked projectId={project.id} grown={grown} rows={overview.topViewed.map((p) => ({ ...p, value: `${formatCount(p.views)} 回表示`, playDl: playDlOf(p.postId), appleDl: appleDlOf(p.postId) }))} />
                  {winners.winners.length > 0 && (
                    <div className="mt-2 flex flex-col items-start gap-2 border-t border-line pt-3">
                      <p className="text-sm">いつもより伸びた投稿が {winners.winners.length} 本あります。伸びた投稿の書き方を、次の投稿にも使えます。</p>
                      <ButtonLink variant="secondary" size="sm" href={`/projects/${project.id}/auto/winners`}>
                        伸びた投稿からフォーマットをつくる →
                      </ButtonLink>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-col items-start gap-2">
                  <p className="text-sm text-muted">
                    「SNS をつなぐ」で、数字を見ることも許可してください。つないだあとでも、つなぎ直すと許可できます。対象は Threads・Instagram・Facebook・X です。送ってから 1・3・7・30 日目の見られた数が、ここに並びます。
                  </p>
                  {!hasAutoSns && (
                    <ButtonLink variant="secondary" size="sm" href={projectSettingsHref(project.id, "sns")}>
                      SNS をつなぐ
                    </ButtonLink>
                  )}
                </div>
              )}
            </Panel>
            <Panel title="クリックの多い投稿" aside="30 日">
              {overview.topPosts.length ? (
                <Ranked projectId={project.id} grown={grown} rows={overview.topPosts.map((p) => ({ ...p, value: `${formatCount(p.clicks)} クリック`, playDl: playDlOf(p.postId), appleDl: appleDlOf(p.postId) }))} />
              ) : (
                <p className="text-sm text-muted">投稿の本文の{isApp ? "ストア" : "リンク先"}の URL を短縮リンクにして送ると、どの投稿からクリックされたかが並びます。</p>
              )}
            </Panel>
            <Panel
              title="note・Substack の数字"
              help={
                <HelpTip label="自分で記録する理由">
                  note と Substack の数字は、自動では取り込めません。note や Substack の画面で見た数字を、ここに入れてください。投稿して数日たってから入れるのが目安です。
                  {kpis.includes("views") && "入れた数は、上の「投稿の見られた数」に加わります。"}
                </HelpTip>
              }
              aside="数字は自分で入れます"
            >
              {manual.length ? (
                <ul>
                  {manual.map((m) => (
                    <li key={m.targetId} className="flex flex-col gap-2 border-t border-line py-3 first:border-t-0 first:pt-0">
                      <div className="flex flex-wrap items-center gap-x-3 text-sm">
                        <b>{SNS[m.sns].label}</b>
                        <Link href={`${base}/posts/${m.postId}`} className={`flex min-w-0 items-center gap-1 text-fg ${rowTitleLinkClass}`}>
                          <span className="truncate">{m.title}</span>
                          <RowChevron />
                        </Link>
                      </div>
                      <ManualMetricForm
                        projectId={project.id}
                        targetId={m.targetId}
                        views={m.views}
                        reactions={m.reactions}
                        viewsLabel={m.sns === "note" ? "ビュー" : "見られた数・Views"}
                        reactionsLabel={m.sns === "note" ? "スキ" : "いいね・Likes"}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">直近 60 日に、note・Substack に投稿した記録はありません。</p>
              )}
            </Panel>
          </>
        }
      />

      {later.length > 0 && (
        <DisclosureBox label="まだ集まっていない数字を表示" count={later.length} size="sm">
          <ul>
            {later.map((k) => (
              <li key={k}>
                <b className="text-fg">{KPIS[k].label}</b>
                <span className="ml-2">{KPIS[k].howToGet}</span>
              </li>
            ))}
          </ul>
        </DisclosureBox>
      )}
    </div>
  );
}

// 「● 要確認」の 1 行
function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border bg-surface px-5 py-3 text-sm max-sm:px-4">
      <b className="text-signal">● 要確認</b>
      {children}
    </div>
  );
}

// 順位つきの投稿の一覧（よく見られた・クリックの多い）。同じ書き出しの投稿を見分けられるように、送った日と SNS の札を添える
// grown: 伸びた投稿（いつもの何倍か。X の数字は使わない）。あれば「↑ 2.4 倍」を添える（↗ は外のページを開く印なので使わない）
function Ranked({ projectId, rows, grown }: { projectId: string; rows: (PostMeta & { postId: string; value: string; playDl?: number; appleDl?: number })[]; grown?: Map<string, WinnerHit> }) {
  return (
    <ol>
      {rows.map((r, i) => (
        <li key={r.postId} className="border-t border-dashed border-line first:border-t-0">
          <Link href={`/projects/${projectId}/posts/${r.postId}`} className="flex items-center gap-3 py-2 text-[14px] text-fg hover:no-underline hover:opacity-80">
            <span className="num w-4 shrink-0 font-bold text-faint">{i + 1}</span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate">{r.title}</span>
              <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                {r.sentAt && <span className="num">{shortDay(toYmd(new Date(r.sentAt)))}</span>}
                {r.sns.map((s) => (
                  <SnsMark key={s} sns={s} />
                ))}
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-0.5">
              <span className="num text-muted">{r.value}</span>
              {grown?.get(r.postId) && (
                <span className="num text-xs font-bold text-fg" title={`${SNS[grown.get(r.postId)!.sns].label} で${hitText(grown.get(r.postId)!)}`}>
                  ↑ {grown.get(r.postId)!.ratio} 倍
                </span>
              )}
              {r.playDl ? <span className="num text-xs text-faint">DL {formatCount(r.playDl)}（Google Play が数えた）</span> : null}
              {r.appleDl ? <span className="num text-xs text-faint">DL {formatCount(r.appleDl)}（Apple が数えた・少しずれます）</span> : null}
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

// SNS ごとのストアへのクリック（直近の期間の横棒と、その前の期間と比べた ▲▼）。前が 0 なら % は出さない
function SnsClicksCompared({ rows, prevKnown }: { rows: ClicksBySns[]; prevKnown: boolean }) {
  const shown = [...rows].sort((a, b) => b.thisWeek - a.thisWeek || b.last30d - a.last30d);
  const max = Math.max(1, ...shown.map((r) => r.thisWeek));
  return (
    <div className="flex flex-col gap-2.5">
      {shown.map((r) => {
        const delta = prevKnown ? pctChange(r.thisWeek, r.lastWeek) : null;
        return (
          <div key={r.label} className="grid grid-cols-[6.5rem_1fr_3.5rem_4.5rem] items-center gap-3 text-[15px] max-sm:grid-cols-[4.5rem_1fr_3rem_4rem] max-sm:gap-2 max-sm:text-sm">
            <span className="truncate text-muted">{r.sns ? SNS[r.sns].label : "SNS なし"}</span>
            <span className="h-2 overflow-hidden rounded-full bg-subtle" aria-hidden>
              <span className={`block h-full rounded-full ${r.sns ? SNS_COLOR[r.sns].bg : "bg-faint"}`} style={{ width: `${(r.thisWeek / max) * 100}%` }} />
            </span>
            <span className="num text-right font-bold">{formatCount(r.thisWeek)}</span>
            <span className="text-right text-xs">
              {delta !== null ? <Delta value={delta} unit="%" /> : <span className="text-faint">{prevKnown && r.thisWeek > 0 ? "前は 0" : "—"}</span>}
            </span>
          </div>
        );
      })}
      {!prevKnown && <p className="text-xs text-faint">前の期間は短縮リンクを作る前なので、比べていません。</p>}
    </div>
  );
}

// 投稿した日と DL（またはクリック）の 1 日あたりを並べる。どちらも MIN_DAYS 日そろうまでは比べない。相関であって原因ではないと書く
function PostEffectBox({ kind, effect, projectId, isApp, clickName }: { kind: "downloads" | "link_clicks" | null; effect: PostEffect | null; projectId: string; isApp: boolean; clickName: string }) {
  if (!kind || !effect) {
    return isApp ? (
      <div className="flex flex-col items-start gap-2">
        <p className="text-sm text-muted">
          ストアをつなぐか、短縮リンクを付けて投稿すると、投稿した日としなかった日の数を比べられます。
        </p>
        <ButtonLink variant="secondary" size="sm" href={`/projects/${projectId}/stores`}>
          ストアをつなぐ
        </ButtonLink>
      </div>
    ) : (
      <div className="flex flex-col items-start gap-2">
        <p className="text-sm text-muted">
          短縮リンクを付けて投稿すると、投稿した日としなかった日の{clickName}を比べられます。
        </p>
        <ButtonLink variant="secondary" size="sm" href={`/projects/${projectId}/links`}>
          短縮リンクを作る
        </ButtonLink>
      </div>
    );
  }
  const name = kind === "downloads" ? "ダウンロード" : "クリック";
  const range = `${shortDay(effect.from)}〜${shortDay(effect.to)}`;
  if (!effect.ready) {
    const left = Math.max(0, MIN_DAYS - effect.postedDays) + Math.max(0, MIN_DAYS - effect.quietDays);
    return (
      <div className="flex flex-col gap-2 text-sm">
        <p className="font-bold">早ければ、あと {left} 日で出ます</p>
        <p className="text-muted">
          「投稿した日とその翌日」と「それ以外の日」が、それぞれ {MIN_DAYS} 日たまると比べます。少ない日数で比べると、偶然の差が大きいためです。
        </p>
        <p className="num text-faint">
          いま: 投稿日と翌日 {effect.postedDays} 日・それ以外の日 {effect.quietDays} 日{effect.from <= effect.to && `（${range}）`}
        </p>
      </div>
    );
  }
  const fmt = (n: number) => (n >= 10 ? Math.round(n).toLocaleString("ja-JP") : n.toLocaleString("ja-JP", { maximumFractionDigits: 1 }));
  const max = Math.max(effect.postedAvg, effect.quietAvg);
  const times = effect.quietAvg > 0 ? effect.postedAvg / effect.quietAvg : null;
  return (
    <div className="flex flex-col gap-3">
      <BarRow label="投稿日と翌日" value={effect.postedAvg} max={max} barClass="bg-info" display={fmt(effect.postedAvg)} />
      <BarRow label="それ以外の日" value={effect.quietAvg} max={max} barClass="bg-faint" display={fmt(effect.quietAvg)} />
      <p className="text-sm">
        {times === null
          ? `投稿日と翌日以外の日の${name}は 0 でした。`
          : times >= 1.05
            ? `投稿日と翌日は、それ以外の日の約 ${times.toLocaleString("ja-JP", { maximumFractionDigits: 1 })} 倍の${name}でした。`
            : times <= 0.95
              ? `投稿日と翌日は、それ以外の日より${name}が少なめでした。`
              : `投稿日と翌日と、それ以外の日で、${name}はほとんど変わりませんでした。`}
        <span className="text-muted">
          （<Term k="correlation">相関</Term>です。投稿のおかげとは限りません）
        </span>
      </p>
      <p className="num text-xs text-faint">
        1 日あたり・{range}（{kind === "downloads" ? "ストアの数字が確定した日まで" : "昨日まで"}）・投稿日と翌日 {effect.postedDays} 日、それ以外の日 {effect.quietDays} 日
      </p>
    </div>
  );
}

// Google Play が数えた、SNS ごとの DL（yabumi の短縮リンクから Google Play のページに来て、はじめてインストールした人）。
// App Store の分は入らない。Google が「その他」にまとめた分は SNS に分けられないので、数だけ添える
function PlayDownloadsBox({ totals, unreadable }: { totals: PlayUtmTotals; unreadable: boolean }) {
  if (unreadable && totals.total === 0) {
    return <p className="text-sm text-muted">Google Play の流入元のレポートを読めませんでした（レポートの形が変わったのかもしれません）。読めるようになるまで、ここには数字を出しません。</p>;
  }
  if (totals.total === 0) {
    return (
      <p className="text-sm text-muted">
        この期間に、yabumi の短縮リンクから Google Play で入れた人は、まだ数えられていません（3〜7 日遅れて届きます。数が少ないと Google が「その他」にまとめます）。
      </p>
    );
  }
  const max = Math.max(1, ...totals.bySns.map((r) => r.value));
  return (
    <div className="flex flex-col gap-2.5">
      {totals.bySns.map((r) => (
        <BarRow key={r.sns ?? "link"} label={r.sns ? SNS[r.sns].label : "SNS なし"} value={r.value} max={max} barClass={r.sns ? SNS_COLOR[r.sns].bg : "bg-faint"} />
      ))}
      <p className="num text-xs text-faint">
        合計 {formatCount(totals.total)}・App Store の分は入っていません{totals.other > 0 && `・「その他」にまとめられた分 ${formatCount(totals.other)}（yabumi のリンク以外も入ります）`}
      </p>
      {unreadable && <p className="text-xs text-signal">一部の月の流入元のレポートを読めませんでした。その月の分は入っていません。</p>}
    </div>
  );
}

// Apple が数えた、SNS ごとのはじめてのダウンロード（キャンペーンリンク）。Apple は 5 人未満の数を省くので、
// 短縮リンクがあるのに数のない SNS は 0 と書かず「5 件未満」。数にはいつも「Apple がわざと少し増減させた数」と添える
function AppleDownloadsBox({
  totals,
  arrived,
  unreadable,
  requested,
  linkedSns,
  projectId,
}: {
  totals: PlayUtmTotals;
  // Apple の Detailed の回を 1 つでも読み終えたか（数が 0 の日も含む）
  arrived: boolean;
  unreadable: boolean;
  requested: boolean;
  linkedSns: (SnsKey | null)[];
  projectId: string;
}) {
  if (!requested) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-sm text-muted">
          App Store のページの閲覧数の依頼をすると、Apple が数えた、短縮リンクごとのはじめてのダウンロードも読めます。
        </p>
        <ButtonLink variant="secondary" size="sm" href={`/projects/${projectId}/stores`}>
          ストアと課金をつなぐ
        </ButtonLink>
      </div>
    );
  }
  if (unreadable && totals.total === 0) {
    return <p className="text-sm text-muted">Apple のダウンロードのレポートを読めませんでした（レポートの形が変わったのかもしれません）。読めるようになるまで、ここには数字を出しません。</p>;
  }
  const shown = new Map<SnsKey | null, number | null>();
  for (const r of totals.bySns) shown.set(r.sns, r.value);
  for (const s of linkedSns) if (!shown.has(s)) shown.set(s, null);
  if (shown.size === 0) {
    return <p className="text-sm text-muted">短縮リンクを付けて投稿すると、ここに Apple が数えた SNS ごとのダウンロードが並びます。</p>;
  }
  // どの SNS も数がないときは、空の棒を並べずに理由を出す（Apple は 5 人未満の値を省く。DL の少ないアプリでは全部が省かれる）
  if (totals.total === 0) {
    return (
      <div className="flex flex-col gap-1">
        {arrived ? (
          <>
            <p className="text-sm text-muted">この期間は、どの SNS も 5 件未満でした。</p>
            <p className="text-sm text-muted">Apple は、5 件未満の DL の数を出しません。</p>
            <p className="text-sm text-muted">SNS をまとめた DL の数は、「DL の流入元」で見られます。</p>
          </>
        ) : (
          <p className="text-sm text-muted">Apple が数えた DL は、まだ届いていません。届くまで数日かかります。</p>
        )}
        {unreadable && <p className="text-xs text-signal">一部の日のダウンロードのレポートを読めませんでした。その日の分は入っていません。</p>}
      </div>
    );
  }
  const max = Math.max(1, ...totals.bySns.map((r) => r.value));
  return (
    <div className="flex flex-col gap-2.5">
      {[...shown.entries()].map(([sns, value]) =>
        value === null ? (
          <div key={sns ?? "link"} className="grid grid-cols-[7rem_1fr_4.5rem] items-center gap-3 text-[15px] max-sm:grid-cols-[5rem_1fr_3.5rem] max-sm:text-sm">
            <span className="truncate text-muted">{sns ? SNS[sns].label : "SNS なし"}</span>
            <span className="h-2 rounded-full bg-subtle" aria-hidden />
            <span className="num text-right text-sm text-faint">5 件未満</span>
          </div>
        ) : (
          <BarRow key={sns ?? "link"} label={sns ? SNS[sns].label : "SNS なし"} value={value} max={max} barClass={sns ? SNS_COLOR[sns].bg : "bg-faint"} />
        ),
      )}
      <p className="text-xs text-faint">
        Apple がわざと少し増減させた数です。Google Play の分は入っていません。「5 件未満」と出る SNS は、Apple が省いたか、まだ届いていない分です。
      </p>
      {unreadable && <p className="text-xs text-signal">一部の日のダウンロードのレポートを読めませんでした。その日の分は入っていません。</p>}
    </div>
  );
}
