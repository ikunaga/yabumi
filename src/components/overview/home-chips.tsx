import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { DismissableDetails } from "@/components/ui/dismissable-details";
import type { CoachView } from "@/lib/coach/load";
import { CYCLE_WEEKS, remainingText, type PaceStatus } from "@/lib/coach/pace";
import type { RoadmapItem } from "@/lib/roadmap/load";
import { formatValue, kpiLabel } from "@/lib/roadmap/schema";
import { SNS } from "@/lib/sns";

// ホームの「今すること」のタスクの行の文（TodoText）と、進み具合の 1 行の「投稿のペース」の札（PaceChip）。
// 前の「いまのタスク」の帯（now-band.tsx）から、新しいホームで使う 2 つだけを移した（2026-12-30）

// タスクの数の単位（売上は formatValue が「円」を付ける）
const KPI_UNIT: Partial<Record<RoadmapItem["kpi"] & string, string>> = { link_clicks: " 回", views: " 回", followers: " 人", store_page_views: " 回", downloads: " 件", outcomes: " 件" };

export function TodoText({ item, progress, only }: { item: RoadmapItem; progress: { actual: number; target: number } | null | undefined; only?: "progress" }): ReactNode {
  const p =
    item.kpi && progress ? (
      <span className="num ml-2 text-xs font-normal text-muted">
        {item.kpi === "posts"
          ? `${formatValue(item.kpi, progress.target)} 本のうち ${formatValue(item.kpi, progress.actual)} 本`
          : `${kpiLabel(item.kpi, item.sns)}は ${formatValue(item.kpi, progress.target)}${KPI_UNIT[item.kpi] ?? ""} のうち ${formatValue(item.kpi, progress.actual)}${KPI_UNIT[item.kpi] ?? ""}`}
      </span>
    ) : null;
  if (only === "progress") return p;
  return (
    <>
      {item.title}
      {p}
    </>
  );
}

// 伴走: 今週の回数（送った本数 / 目標）。押すと SNS ごとの回数と、続けた週が出る（4.27）
const PACE_STATUS: Record<PaceStatus, { text: string; className: string }> = {
  done: { text: "✓ 届きました", className: "font-bold text-success" },
  on_track: { text: "予約で届きます", className: "" },
  behind: { text: "● 遅れそう", className: "font-bold text-signal" },
  not_yet: { text: "これから", className: "opacity-70" },
  missed: { text: "届かなかった", className: "opacity-70" },
};

export function PaceChip({ projectId, view }: { projectId: string; view: CoachView }) {
  const { week, streak, cycle } = view;
  // 目標を超えた SNS の分は数えない（ほかの SNS の足りない分が見えなくなるため）
  const done = week.rows.reduce((n, r) => n + Math.min(r.published, r.target), 0);
  const target = week.rows.reduce((n, r) => n + r.target, 0);
  const behind = week.rows.some((r) => r.status === "behind");
  const state = week.achieved
    ? { text: "✓ 達成", cls: "text-success" }
    : week.covered
      ? { text: "予約で届きます", cls: "text-muted" }
      : behind
        ? { text: "● 遅れそう", cls: "text-signal" }
        : null;
  return (
    <DismissableDetails className="relative shrink-0">
      <summary className="flex cursor-pointer list-none items-baseline gap-1.5 rounded-full border border-border px-3 py-1 text-xs text-muted hover:border-input hover:text-fg [&::-webkit-details-marker]:hidden">
        <span>投稿のペース 今週</span>
        <b className="num text-fg">
          {done}/{target} 本
        </b>
        {state && <span className={`font-bold ${state.cls}`}>{state.text}</span>}
      </summary>
      <div className="absolute left-0 z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-lg bg-pop px-4 py-3 text-[13px] leading-[1.7] text-on-pop shadow-pop">
        <p className="font-bold">今週の投稿のペース</p>
        {cycle && !cycle.ended && <p className="text-xs opacity-80">{`1 か月の ${CYCLE_WEEKS} 週のうち、${cycle.weekIndex} 週目です`}</p>}
        {!week.achieved && !week.covered && <p>今週あと {remainingText(week)}</p>}
        <ul className="mt-1">
          {week.rows.map((r) => (
            <li key={r.sns} className="flex items-baseline gap-2">
              <b>{SNS[r.sns].label}</b>
              <span className="num">
                {r.published}/{r.target} 本{r.scheduled > 0 && `・予約 ${r.scheduled}`}
              </span>
              <span className={`text-xs ${PACE_STATUS[r.status].className}`}>{PACE_STATUS[r.status].text}</span>
            </li>
          ))}
        </ul>
        {streak > 0 && <p className="mt-1">続けた週: {streak} 週</p>}
        <p className="mt-2 text-xs opacity-80">送信済みの投稿と予約した投稿を数えます。週は月曜から数えます。遅れそうなときと毎週月曜に、メールでもお知らせします。</p>
        <p className="mt-2 flex flex-wrap gap-2">
          <ButtonLink variant="secondary" size="sm" href={`/projects/${projectId}/plan?open=first_month`}>
            週の回数を変える
          </ButtonLink>
          <ButtonLink variant="secondary" size="sm" href="/settings/notifications">
            お知らせの設定
          </ButtonLink>
        </p>
      </div>
    </DismissableDetails>
  );
}
