import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { MonthGrid } from "@/components/calendar/month-grid";
import { MonthMobile } from "@/components/calendar/month-mobile";
import { PLANNED_CARD, PLANNED_TEXT, type MonthDay } from "@/components/calendar/month-types";
import { AutoPostStoppedBanner } from "@/components/auto-post/stopped-banner";
import { showAutoPostStopped } from "@/lib/auto-post/job-enabled";
import { TodoButton, WeekBandView } from "@/components/calendar/roadmap-band";
import { CalendarViewSwitch } from "@/components/calendar/view-switch";
import { loadCalendarRoadmap, type CalendarTodo, type MilestoneNote } from "@/lib/calendar/roadmap";
import { autoReviewWarning, autoRunsRange, firstReviewPostIds, plannedAutoChips, postChipHref, type PlannedAutoChip } from "@/lib/calendar/auto-chips";
import { listUpcomingAutoRuns } from "@/lib/auto-post/queries";
import type { UpcomingAutoRun } from "@/lib/auto-post/types";
import { SNS } from "@/lib/sns";
import { displayStatus, postWarning, snsSummary } from "@/components/posts/post-chip";
import { CalendarSide } from "@/components/calendar/calendar-side";
import { TimeTrendsCard } from "@/components/calendar/time-trends-card";
import { WeekGrid } from "@/components/calendar/week-grid";
import { chipClass } from "@/components/ui/chip";
import { Metric } from "@/components/ui/metric";
import { loadCalendarStats, loadCalendarStatsBetween, type CalendarStats } from "@/lib/calendar/stats";
import { loadCoachView } from "@/lib/coach/load";
import { loadTimeTrends } from "@/lib/metrics/time-trends";
import { createClient } from "@/lib/supabase/server";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { LearningTip } from "@/components/learning/learning-tip";
import { SuccessBanner } from "@/components/ui/feedback";
import { SnsMark, SnsMarksCompact, StatusMark } from "@/components/ui/marks";
import { countPostsByDay, listPostsBetween, listUndatedDrafts, postTitle, type PostRow } from "@/lib/posts/queries";
import { CALENDAR_VIEW_COOKIE, resolveCalendarView } from "@/lib/calendar-view";
import { getProject } from "@/lib/projects/queries";
import { addDays, addMonths, dayOfMonth, formatTime, isYm, isYmd, monthGrid, monthOf, startOfYmd, toYmd, weekOf, weekdayLabel, ymOf } from "@/lib/time";

export const metadata: Metadata = { title: "カレンダー" };

const DONE: Record<string, string> = {
  scheduled: "予約しました。",
  deleted: "投稿を削除しました。",
};

function rangeLabel(days: string[]) {
  const [first, last] = [days[0], days[6]];
  const end = monthOf(first) === monthOf(last) ? `${dayOfMonth(last)} 日` : `${monthOf(last)} 月 ${dayOfMonth(last)} 日`;
  return `${monthOf(first)} 月 ${dayOfMonth(first)} 日 – ${end}`;
}

export default async function CalendarPage(props: PageProps<"/projects/[id]/calendar">) {
  const [{ id }, searchParams] = await Promise.all([props.params, props.searchParams]);
  const project = await getProject(id);
  if (!project) notFound();

  const today = toYmd(new Date());
  const base = `/projects/${project.id}`;
  const done = typeof searchParams.done === "string" ? DONE[searchParams.done] : undefined;
  // 表示は URL に持つ（?view=week&week=YYYY-MM-DD / ?view=month&month=YYYY-MM）。指定がなければ、最後に選んだ表示（cookie）、それもなければ週
  const view = resolveCalendarView(searchParams, (await cookies()).get(CALENDAR_VIEW_COOKIE)?.value);
  if (view === "month") {
    const ym = isYm(searchParams.month) ? searchParams.month : ymOf(today);
    return <MonthView projectId={project.id} productType={project.product_type} base={base} ym={ym} today={today} done={done} />;
  }

  const days = weekOf(isYmd(searchParams.week) ? searchParams.week : today);
  const isThisWeek = days.includes(today);
  // 数字と右の列の「SNS ごと」は、表示している週で数える（下書きと送れなかったは、いつのものでも）。
  // 前は今週なら今月、ほかの週は木曜の月で数え、週の中の予約が数に入らないことがあった（2026-11-13 PMO2 の確かめ）
  const [weekFrom, weekTo] = [startOfYmd(days[0]).toISOString(), startOfYmd(addDays(days[6], 1)).toISOString()];
  const [posts, undated, { bands, milestones }, stats, upcoming, side, autoRuns] = await Promise.all([
    listPostsBetween(project.id, weekFrom, weekTo),
    listUndatedDrafts(project.id),
    loadCalendarRoadmap(project.id, [days[0]], today, project.product_type),
    loadCalendarStatsBetween(project.id, days[0], addDays(days[6], 1)),
    listUpcoming(project.id),
    loadSide(project.id),
    loadAutoRuns(project.id, weekFrom, weekTo),
  ]);
  // 自動の回（docs/design/auto-post.md の 1.6）: 作る前の回は点線の札、確かめ待ちの投稿は確かめ待ちの画面へ
  const planned = plannedAutoChips(autoRuns, base);
  const firstReview = firstReviewPostIds(autoRuns);
  const plannedByDay = new Map<string, PlannedAutoChip[]>(days.map((d) => [d, []]));
  for (const c of planned) plannedByDay.get(toYmd(new Date(c.dueAt)))?.push(c);
  const band = bands.get(days[0]);
  const todosByDay = plannedTodos(band ? [band] : []);
  const byDay = new Map<string, PostRow[]>(days.map((d) => [d, []]));
  for (const p of posts) byDay.get(toYmd(new Date(p.planned_at!)))?.push(p);

  // 「月」に切り替えたときの月: 今週なら今月、ほかの週はその週の木曜の月（週の多くの日がある月）
  const monthHref = `${base}/calendar?view=month&month=${ymOf(isThisWeek ? today : days[3])}`;

  return (
    <div className="flex flex-col gap-4">
      <Header
        switcher={<CalendarViewSwitch current="week" weekHref={`${base}/calendar?view=week&week=${days[0]}`} monthHref={monthHref} />}
        label={rangeLabel(days)}
        milestones={milestones}
        hasPlanned={planned.length > 0}
        nav={[
          { href: `${base}/calendar?view=week&week=${addDays(days[0], -7)}`, label: "← 前の週" },
          ...(isThisWeek ? [] : [{ href: `${base}/calendar?view=week`, label: "今週" }]),
          { href: `${base}/calendar?view=week&week=${addDays(days[0], 7)}`, label: "次の週 →" },
        ]}
        navLabel="週の切り替え"
      />

      {done && <SuccessBanner>{done}</SuccessBanner>}
      {showAutoPostStopped({ enabledEnv: process.env.AUTO_POST_ENABLED, hasPlanned: planned.length > 0 }) && <AutoPostStoppedBanner />}
      {/* 予約したあとの「ひとこと」（4.47。1 日 1 回まで） */}
      {done === DONE.scheduled && <LearningTip trigger="post_scheduled" />}

      <StatCards stats={stats} period="この週" base={base} />

      <div className="grid grid-cols-[minmax(0,1fr)_300px] gap-4 max-xl:grid-cols-1">
        <div className="flex min-w-0 flex-col gap-4">
          {/* PC: 時刻 × 曜日のマス目（上にロードマップのタスクと週の目標の帯） */}
          {band && (band.todos.length > 0 || band.goals.length > 0) && (
            <div className="overflow-hidden rounded-lg border border-border bg-surface">
              <WeekBandView band={band} base={base} today={today} />
            </div>
          )}
          <div className="max-md:hidden">
            <WeekGrid days={days} today={today} posts={posts} planned={planned} hrefOf={(p) => postChipHref(p, base, firstReview)} todosByDay={todosByDay} base={base} />
          </div>

          {/* スマホ: 日付ごとの縦リスト */}
          <ol className="flex flex-col gap-3.5 md:hidden">
            {days.map((d) => {
              const isToday = d === today;
              const list = byDay.get(d) ?? [];
              const autoList = plannedByDay.get(d) ?? [];
              return (
                <li key={d} className="flex flex-col gap-1.5">
                  <p className={`text-[13px] font-bold ${isToday ? "text-fg" : "text-muted"}`}>
                    {monthOf(d)}/{dayOfMonth(d)}（{weekdayLabel(d)}）{isToday && " 今日"}
                  </p>
                  {(todosByDay.get(d) ?? []).map((t) => (
                    <TodoButton key={t.id} todo={t} base={base} variant="list" />
                  ))}
                  {list.length + autoList.length === 0 ? (
                    <Link href={`${base}/compose?date=${d}`} className="rounded-md border border-dashed border-input px-3.5 py-2.5 text-[13px] text-faint hover:no-underline">
                      ＋ 投稿をつくる
                    </Link>
                  ) : (
                    <>
                      {list.map((p) => (
                        <MobilePostCard key={p.id} post={p} href={postChipHref(p, base, firstReview)} extraWarning={autoReviewWarning(p, firstReview)} highlight={isToday} />
                      ))}
                      {autoList.map((c) => (
                        <MobilePlannedCard key={c.id} chip={c} />
                      ))}
                    </>
                  )}
                </li>
              );
            })}
          </ol>

          <TimeTrendsCard trends={side.trends} />
          <UndatedDrafts posts={undated} base={base} />
        </div>
        <CalendarSide stats={stats} period="この週" upcoming={upcoming} base={base} week={side.week} />
      </div>

      <MobileComposeButton base={base} />
    </div>
  );
}

// 見出しの行: 見出し・週と月の切り替え・期間・前後への移動・凡例（自動でつくって送る投稿は、その期間にあるときだけ）
function Header({
  switcher,
  label,
  milestones,
  nav,
  navLabel,
  hasPlanned,
}: {
  switcher: ReactNode;
  label: string;
  milestones: MilestoneNote[];
  nav: { href: string; label: string }[];
  navLabel: string;
  hasPlanned: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <h1 className="text-[26px] font-bold max-sm:text-[22px]">カレンダー</h1>
      {switcher}
      <span className="num text-[16px] text-muted">{label}</span>
      {/* その期間の中間の目標（小さく） */}
      {milestones.map((m) => (
        <span key={m.key} className="num text-[13px] text-faint max-sm:basis-full">
          {m.text}
        </span>
      ))}
      <nav aria-label={navLabel} className="flex items-center gap-1.5">
        {nav.map((n) => (
          <Link key={n.href} href={n.href} className={`${chipClass()} hover:no-underline`}>
            {n.label}
          </Link>
        ))}
      </nav>
      <Legend hasPlanned={hasPlanned} />
    </div>
  );
}

// 上の数字のカード（見本 C の上の 4 つ）。いまあるもの（予約・投稿済み・下書き・送れなかった）だけ
// period: 数えた期間（「12 月」「この週」）。base: /projects/<id>（「下書き」は下書きの一覧へ、「送れなかった投稿」はその投稿か概要の要確認へ）
function StatCards({ stats, period, base }: { stats: CalendarStats; period: string; base: string }) {
  return (
    <div className="grid grid-cols-4 gap-4 max-lg:grid-cols-2 max-sm:gap-2.5">
      <Metric label={`${period}の予約`} value={stats.scheduled} unit="本" />
      <Metric label={`${period}の送信済み`} value={stats.posted} unit="本" />
      <Metric label="下書き" value={stats.drafts} unit="本" href={`${base}/drafts`} />
      {/* 送れなかった投稿は、いつのものでも、送り直すか取り消すまで数える（週・月で区切ると、ほかの週の送れなかった投稿が見えなくなる）。
          見出しはほかの画面と同じ「送れなかった投稿」にし、ほかのカード（この週の… / n 月の…）と範囲が違うことは添え書きで伝える
          （2026-11-13 PMO2 の 3 回目の確認。「直す」を使わない名前に 2026-12-06 PM の依頼で変えた）。
          押すと、1 件ならその投稿、2 件以上なら概要の「要確認」（開いた形）へ */}
      <Metric
        label="送れなかった投稿"
        value={<span className={stats.failed > 0 ? "text-danger" : ""}>{stats.failed}</span>}
        unit="本"
        note="いつの分も数える"
        href={stats.failed === 1 && stats.failedPostId ? `${base}/posts/${stats.failedPostId}` : stats.failed > 1 ? `${base}?attention=open#attention` : undefined}
        linkLabel={stats.failed === 1 ? "その投稿を見る" : "一覧を見る"}
      />
    </div>
  );
}

// 右の列の今週の投稿のあと何本（伴走と同じ計算。週の回数を決めていなければ null）と、時間帯の傾向
async function loadSide(projectId: string) {
  const supabase = await createClient();
  const [coach, trends] = await Promise.all([loadCoachView(supabase, projectId), loadTimeTrends(projectId, supabase)]);
  return { week: coach?.week ?? null, trends };
}

// 次の予約（これから 60 日の予約のうち、近い 3 件）
async function listUpcoming(projectId: string): Promise<PostRow[]> {
  const now = new Date();
  const until = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000);
  const posts = await listPostsBetween(projectId, now.toISOString(), until.toISOString(), 20);
  return posts.filter((p) => displayStatus(p) === "scheduled").slice(0, 3);
}

// 表示している期間の、これからの自動の回。読めなくてもカレンダーは出す
async function loadAutoRuns(projectId: string, fromIso: string, toIso: string): Promise<UpcomingAutoRun[]> {
  const range = autoRunsRange(fromIso, toIso);
  if (!range) return [];
  return listUpcomingAutoRuns(projectId, range.from, range.until).catch((e) => {
    console.error("[calendar] 自動の回", e instanceof Error ? e.message : e);
    return [];
  });
}

function Legend({ hasPlanned }: { hasPlanned: boolean }) {
  return (
    <div className="ml-auto flex gap-4 text-[13px] text-muted max-md:hidden">
      <span className="font-bold text-success">✓ 送信済み</span>
      <span className="font-bold text-danger">! 失敗</span>
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className="h-3 w-4 rounded-sm border border-dashed border-input" />
        下書き
      </span>
      {hasPlanned && (
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className={`grid h-3 w-4 place-items-center rounded-sm text-[10px] leading-none font-bold ${PLANNED_TEXT} ${PLANNED_CARD}`}>
            ↻
          </span>
          自動でつくって送る投稿
        </span>
      )}
    </div>
  );
}

function UndatedDrafts({ posts: undated, base }: { posts: PostRow[]; base: string }) {
  return (
    <>
      {undated.length > 0 && (
        <Card>
          <CardHeader title="日付のない下書き" action={`${undated.length} 本`} />
          <ul>
            {undated.map((p) => (
              <li key={p.id} className="border-b border-line last:border-b-0">
                <Link
                  href={`${base}/posts/${p.id}`}
                  className="grid grid-cols-[1fr_auto] items-center gap-3 px-6 py-3 text-[15px] hover:bg-surface2 hover:no-underline max-sm:px-4"
                >
                  <span className="truncate">{postTitle(p.body, 40)}</span>
                  <SnsMarksCompact sns={p.targets.map((t) => t.sns)} />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function MobileComposeButton({ base }: { base: string }) {
  return (
    <div className="md:hidden">
      <ButtonLink href={`${base}/compose`} className="w-full" size="lg">
        ＋ 投稿をつくる
      </ButtonLink>
    </div>
  );
}

// 月の表示（F06）。6 週分の投稿を一度に読み、日ごとの数は DB で数える（読む行には上限があるので、行を数えない）
const MONTH_POST_LIMIT = 500;

async function MonthView({ projectId, productType, base, ym, today, done }: { projectId: string; productType: string | null; base: string; ym: string; today: string; done?: string }) {
  const grid = monthGrid(ym);
  const [from, to] = [startOfYmd(grid[0]).toISOString(), startOfYmd(addDays(grid[41], 1)).toISOString()];
  const weekStarts = Array.from({ length: grid.length / 7 }, (_, i) => grid[i * 7]);
  const [posts, counts, undated, { bands: bandMap, milestones }, stats, upcoming, side, autoRuns] = await Promise.all([
    listPostsBetween(projectId, from, to, MONTH_POST_LIMIT),
    countPostsByDay(projectId, from, to),
    listUndatedDrafts(projectId),
    loadCalendarRoadmap(projectId, weekStarts, today, productType),
    loadCalendarStats(projectId, ym),
    listUpcoming(projectId),
    loadSide(projectId),
    loadAutoRuns(projectId, from, to),
  ]);
  const bands = weekStarts.map((w) => bandMap.get(w));
  const firstReview = firstReviewPostIds(autoRuns);
  const todosByDay = plannedTodos([...bandMap.values()]);

  const items = new Map<string, MonthDay["items"]>(grid.map((d) => [d, []]));
  for (const p of posts) {
    const status = displayStatus(p);
    items.get(toYmd(new Date(p.planned_at!)))?.push({
      id: p.id,
      href: postChipHref(p, base, firstReview),
      time: formatTime(p.planned_at!),
      sns: snsSummary(p, true),
      snsKeys: p.targets.map((t) => t.sns),
      title: postTitle(p.body, 28),
      status,
      warning: autoReviewWarning(p, firstReview) ?? postWarning(p),
      auto: Boolean(p.autoRunId),
    });
  }
  // 作る前の自動の回（情報の色の点線の札・↻ の印）。DB の日ごとの数（投稿）には入らないので、その日の数に足す
  const plannedCount = new Map<string, number>();
  const planned = plannedAutoChips(autoRuns, base);
  for (const c of planned) {
    const d = toYmd(new Date(c.dueAt));
    const list = items.get(d);
    if (!list) continue;
    list.push({ id: c.id, href: c.href, time: formatTime(c.dueAt), sns: c.sns.map((k) => SNS[k].label).join(" / "), snsKeys: c.sns, title: c.title, status: "planned", warning: null, auto: true, statusLabel: c.label });
    plannedCount.set(d, (plannedCount.get(d) ?? 0) + 1);
  }
  const days: MonthDay[] = grid.map((d) => {
    const list = (items.get(d) ?? []).sort((a, b) => a.time.localeCompare(b.time));
    const auto = plannedCount.get(d) ?? 0;
    return { ymd: d, day: dayOfMonth(d), inMonth: ymOf(d) === ym, isToday: d === today, count: Math.max(counts.get(d) ?? 0, list.length - auto) + auto, items: list, todos: todosByDay.get(d) ?? [] };
  });
  const isThisMonth = ym === ymOf(today);
  // 週に切り替えるときは、今月なら今週、ほかの月はその月の 1 日の週
  const weekHref = isThisMonth ? `${base}/calendar?view=week` : `${base}/calendar?view=week&week=${ym}-01`;
  const monthLink = (m: string) => `${base}/calendar?view=month&month=${m}`;
  const month = Number(ym.slice(5, 7));

  return (
    <div className="flex flex-col gap-4">
      <Header
        switcher={<CalendarViewSwitch current="month" weekHref={weekHref} monthHref={monthLink(ym)} />}
        label={`${ym.slice(0, 4)} 年 ${month} 月`}
        milestones={milestones}
        hasPlanned={plannedCount.size > 0}
        nav={[
          { href: monthLink(addMonths(ym, -1)), label: "← 前の月" },
          ...(isThisMonth ? [] : [{ href: monthLink(ymOf(today)), label: "今月" }]),
          { href: monthLink(addMonths(ym, 1)), label: "次の月 →" },
        ]}
        navLabel="月の切り替え"
      />

      {done && <SuccessBanner>{done}</SuccessBanner>}
      {showAutoPostStopped({ enabledEnv: process.env.AUTO_POST_ENABLED, hasPlanned: planned.length > 0 }) && <AutoPostStoppedBanner />}
      {/* 予約したあとの「ひとこと」（4.47。1 日 1 回まで） */}
      {done === DONE.scheduled && <LearningTip trigger="post_scheduled" />}

      <StatCards stats={stats} period={`${month} 月`} base={base} />

      <div className="grid grid-cols-[minmax(0,1fr)_300px] gap-4 max-xl:grid-cols-1">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="max-md:hidden">
            <MonthGrid days={days} base={base} bands={bands} today={today} />
          </div>
          <div className="md:hidden">
            <MonthMobile key={ym} days={days} base={base} initial={isThisMonth ? today : `${ym}-01`} bands={bands} today={today} />
          </div>
          <TimeTrendsCard trends={side.trends} />
          <UndatedDrafts posts={undated} base={base} />
        </div>
        <CalendarSide stats={stats} period={`${month} 月`} upcoming={upcoming} base={base} week={side.week} />
      </div>

      <MobileComposeButton base={base} />
    </div>
  );
}

function MobilePostCard({ post, href, extraWarning, highlight }: { post: PostRow; href: string; extraWarning: string | null; highlight: boolean }) {
  const status = displayStatus(post);
  const warning = extraWarning ?? postWarning(post);
  return (
    <Link
      href={href}
      className={`flex flex-col gap-1.5 rounded-md bg-surface px-3.5 py-3 hover:no-underline ${highlight ? "border border-primary" : status === "draft" ? "border border-dashed border-input" : "border border-border"}`}
    >
      <span className="flex items-center gap-1.5 text-[13px]">
        <span className="num text-faint">{post.planned_at ? formatTime(post.planned_at) : ""}</span>
        {post.targets.map((t) => (
          <SnsMark key={t.id} sns={t.sns} dotOnly />
        ))}
        <span className="ml-auto">
          <StatusMark status={status} />
        </span>
      </span>
      <span className="text-[15px]">
        <AutoMark show={Boolean(post.autoRunId)} />
        {postTitle(post.body, 28)}
      </span>
      {warning && <span className="text-[13px] font-semibold text-signal">{warning}</span>}
    </Link>
  );
}

// 作る前の自動の回（スマホの週の表示）。情報の色の点線の枠（下書きの灰色の点線とは別）で、押すと回し方の画面へ
function MobilePlannedCard({ chip }: { chip: PlannedAutoChip }) {
  return (
    <Link href={chip.href} className={`flex flex-col gap-1.5 rounded-md px-3.5 py-3 hover:no-underline ${PLANNED_CARD}`}>
      <span className="flex items-center gap-1.5 text-[13px]">
        <span className="num text-faint">{formatTime(chip.dueAt)}</span>
        {chip.sns.map((s) => (
          <SnsMark key={s} sns={s} />
        ))}
        <span className={`ml-auto text-sm whitespace-nowrap ${PLANNED_TEXT}`}>{chip.label}</span>
      </span>
      <span className="text-[15px]">
        <AutoMark show planned />
        {chip.title}
      </span>
    </Link>
  );
}

function AutoMark({ show, planned = false }: { show: boolean; planned?: boolean }) {
  if (!show) return null;
  return (
    <>
      <span aria-hidden className={`mr-1 ${planned ? PLANNED_TEXT : "text-primary"}`}>
        ↻
      </span>
      <span className="sr-only">自動投稿・</span>
    </>
  );
}

// 予定日のあるタスクを、日ごとに
function plannedTodos(bands: { todos: CalendarTodo[] }[]): Map<string, CalendarTodo[]> {
  const out = new Map<string, CalendarTodo[]>();
  for (const b of bands) for (const t of b.todos) if (t.plannedOn) out.set(t.plannedOn, [...(out.get(t.plannedOn) ?? []), t]);
  return out;
}
