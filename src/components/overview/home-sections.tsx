import type { ReactNode } from "react";
import { ButtonLink, NotReadyButton } from "@/components/ui/button";
import { DisclosureChevron } from "@/components/ui/disclosure";
import { DismissableDetails } from "@/components/ui/dismissable-details";
import { SnsTag } from "@/components/ui/marks";
import type { OverviewAutoBand } from "@/lib/auto-post/entry";
import { HOLD_TITLE } from "@/lib/auto-post/holds";
import type { CoachView } from "@/lib/coach/load";
import { paceText, RISK_TITLE, type GoalRisk } from "@/lib/goals/risk";
import type { GoalMetric } from "@/lib/goals/schema";
import { formatMetric, md, METRIC_UNIT } from "@/lib/goals/view";
import type { PostRow } from "@/lib/posts/queries";
import { projectSettingsHref } from "@/lib/projects/paths";
import { isManualSns, SNS, SNS_KEYS, type SnsKey } from "@/lib/sns";
import type { ProjectSnsAccount } from "@/lib/sns/queries";
import { NextScheduled, Panel } from "./overview-panels";
import { PaceChip } from "./home-chips";

// ホームの 4 つの区分（2026-12-30 オーナーの依頼）のうち、② 今週の投稿と目標の 1 行・④ これから・見出しの横の SNS

// 小さな丸い札の見た目（押すと上に重なって開く。投稿のペースの札と同じ）
const chipClass =
  "flex cursor-pointer list-none items-baseline gap-1.5 rounded-full border border-border px-3 py-1 text-xs text-muted hover:border-input hover:text-fg [&::-webkit-details-marker]:hidden";
const popClass = "absolute z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-lg bg-pop px-4 py-3 text-[13px] leading-[1.7] text-on-pop shadow-pop";

// 見出しの横の「SNS 8 つ」。押すと、つないだ SNS の札と「つなぐ・外す」。前は見出しの下に札の列があり、数字を下に押し出していた
export function SnsMenu({ projectId, accounts, manualChannels }: { projectId: string; accounts: ProjectSnsAccount[]; manualChannels: { sns: string }[] }) {
  const active = new Set<SnsKey>(accounts.filter((a) => a.status === "active").map((a) => a.sns));
  const broken = new Set<SnsKey>(accounts.filter((a) => a.status !== "active" && !active.has(a.sns)).map((a) => a.sns));
  for (const m of manualChannels) if (SNS_KEYS.includes(m.sns as SnsKey) && isManualSns(m.sns as SnsKey)) active.add(m.sns as SnsKey);
  const shown = SNS_KEYS.filter((s) => active.has(s) || broken.has(s));
  if (shown.length === 0) return null;
  return (
    <DismissableDetails className="relative">
      <summary className={`${chipClass} text-[13px]`}>
        {broken.size > 0 && <span className="text-signal">●</span>}
        <span>
          つないだ SNS <span className="num">{shown.length}</span> つ
        </span>
        <DisclosureChevron className="size-3.5 self-center" />
      </summary>
      <div className={`${popClass} right-0`}>
        <p className="font-bold">つないだ SNS</p>
        <p className="mt-2 flex flex-wrap gap-1">
          {shown.map((s) => (
            <span key={s} className={broken.has(s) ? "opacity-50" : ""}>
              <SnsTag sns={s} />
            </span>
          ))}
        </p>
        {broken.size > 0 && <p className="mt-2">{SNS_KEYS.filter((s) => broken.has(s)).map((s) => SNS[s].label).join("・")} のつなぎ直しが要ります。</p>}
        <p className="mt-3">
          <ButtonLink variant="secondary" size="sm" href={projectSettingsHref(projectId, "sns")}>
            つなぐ・外す →
          </ButtonLink>
        </p>
      </div>
    </DismissableDetails>
  );
}

// ② 今週の投稿と目標の 1 行。「届かない見込み」を押すと、くわしい数と「目標を見直す」「届く方法を AI と考える」が開く
export function HomeProgress({
  projectId,
  coach,
  goal,
  risk,
  aiEnabled,
}: {
  projectId: string;
  coach: CoachView | null;
  goal: { label: string; metric: GoalMetric; value: number; target: number; endsOn: string | null } | null;
  risk: { risk: GoalRisk; metric: GoalMetric } | null;
  aiEnabled: boolean;
}) {
  return (
    <section aria-label="今週の投稿と目標" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-surface px-5 py-3 text-sm max-sm:px-4">
      {coach ? (
        <PaceChip projectId={projectId} view={coach} />
      ) : (
        <ButtonLink variant="secondary" size="sm" href={`/projects/${projectId}/plan?open=first_month`}>
          週に何本投稿するか決める
        </ButtonLink>
      )}
      {goal && (
        <span className="flex flex-wrap items-baseline gap-x-1.5 text-muted">
          <span aria-hidden className="text-faint max-sm:hidden">
            ・
          </span>
          目標 {goal.label}
          <b className="num text-fg">
            {formatMetric(goal.metric, goal.value)}/{formatMetric(goal.metric, goal.target)} {METRIC_UNIT[goal.metric]}
          </b>
          {goal.endsOn && <span className="num">・{md(goal.endsOn)} まで</span>}
        </span>
      )}
      {risk && <GoalRiskChip projectId={projectId} aiEnabled={aiEnabled} {...risk} />}
    </section>
  );
}

function GoalRiskChip({ projectId, aiEnabled, risk, metric }: { projectId: string; aiEnabled: boolean; risk: GoalRisk; metric: GoalMetric }) {
  return (
    <DismissableDetails className="relative">
      <summary className={chipClass}>
        <b className="text-signal">● {risk.level === "off" ? "届かない見込み" : "届かないかも"}</b>
        <DisclosureChevron className="size-3.5 self-center" />
      </summary>
      <div className={`${popClass} left-0`}>
        <p className="font-bold">{RISK_TITLE[risk.level]}</p>
        <p className="mt-1">{paceText(metric, risk)}。</p>
        <p className="mt-3 flex flex-wrap gap-2">
          <ButtonLink variant="secondary" size="sm" href={`/projects/${projectId}/roadmap?revise=1#goal-risk`}>
            目標を見直す →
          </ButtonLink>
          {aiEnabled ? (
            <ButtonLink variant="secondary" size="sm" href={`/projects/${projectId}/consult/new?start=goal_rescue`}>
              届く方法を AI と考える →
            </ButtonLink>
          ) : (
            <NotReadyButton variant="text" size="sm">
              届く方法を AI と考える
            </NotReadyButton>
          )}
        </p>
      </div>
    </DismissableDetails>
  );
}

// ④ これから: 自動投稿の状態と次の予約。止まった回などの要確認は ① に出すので、ここは状態の 1 行だけ
// autoNone: 自動投稿をまだ 1 つも作っていない（読めなかったときは false。「まだありません」と出さない）
export function HomeUpcoming({ projectId, auto, autoNone = false, scheduled, now, className }: { projectId: string; auto: OverviewAutoBand | null; autoNone?: boolean; scheduled: PostRow[]; now: Date; className?: string }) {
  const base = `/projects/${projectId}`;
  return (
    <Panel
      title="これから"
      className={className}
      aside={
        <ButtonLink href={`${base}/calendar`} variant="secondary" size="sm">
          カレンダー →
        </ButtonLink>
      }
    >
      {auto && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line pb-3">
          <span className="flex flex-wrap items-baseline gap-x-2 text-[14px]">
            <AutoState auto={auto} />
          </span>
          <ButtonLink href={`${base}/auto`} variant="secondary" size="sm">
            自動投稿を見る →
          </ButtonLink>
        </div>
      )}
      {scheduled.length ? (
        <NextScheduled projectId={projectId} posts={scheduled} now={now} />
      ) : (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-muted">予約した投稿はまだありません。</p>
          <ButtonLink variant="secondary" size="sm" href={`${base}/compose`}>
            投稿をつくる →
          </ButtonLink>
        </div>
      )}
      {/* 自動投稿をまだ設定していないとき（予約の下。予約の空の欄と同じ形） */}
      {!auto && autoNone && (
        <div className="mt-3 flex flex-col items-start gap-2 border-t border-line pt-3">
          <p className="text-sm text-muted">自動投稿は、まだ設定していません。曜日と時刻を決めると、AI が投稿を書いて送ります。</p>
          <ButtonLink variant="secondary" size="sm" href={`${base}/auto/new`}>
            自動投稿をはじめる →
          </ButtonLink>
        </div>
      )}
    </Panel>
  );
}

function AutoState({ auto }: { auto: OverviewAutoBand }): ReactNode {
  if (auto.held) return <b className="text-muted">‖ {HOLD_TITLE}</b>;
  if (auto.quota) return <b className="text-muted">‖ 自動投稿は、いま新しい投稿をつくれません</b>;
  if (auto.active === 0) return <b className="text-muted">‖ 自動投稿は止めています</b>;
  return (
    <>
      <b>
        <span className="text-primary">↻</span> 自動投稿を <span className="num">{auto.active}</span> 件運用中です
      </b>
      {auto.next && (
        <span className="text-muted">
          次は <span className="num">{auto.next.label}</span> に{auto.next.sns.length > 0 && ` ${auto.next.sns.map((s) => SNS[s].label).join("・")} へ`}送ります
        </span>
      )}
    </>
  );
}
