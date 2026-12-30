import Link from "next/link";
import type { ReactNode } from "react";
import { SkipPlanForm } from "@/components/projects/skip-plan-form";
import { buttonClass, ButtonLink, NotReadyButton } from "@/components/ui/button";
import { DisclosureBox, DisclosureChevron } from "@/components/ui/disclosure";
import { rowTitleLinkClass } from "@/components/ui/row-link";
import { attentionItems, type AttentionItem } from "@/lib/attention/dismissals";
import type { OverviewAutoBand } from "@/lib/auto-post/entry";
import { HOLD_TITLE } from "@/lib/auto-post/holds";
import type { CoachView } from "@/lib/coach/load";
import type { GoalReview } from "@/lib/goals/review";
import { isAttentionKind, NOW_VISIBLE, sortNowItems, type NowKind } from "@/lib/overview/now-order";
import { postTitle, type PostRow } from "@/lib/posts/queries";
import { projectSettingsHref } from "@/lib/projects/paths";
import { nowBandKind, STEPS, stepHref, weekTodoPhase } from "@/lib/projects/next-step";
import type { RoadmapItem } from "@/lib/roadmap/load";
import { todoAction } from "@/lib/roadmap/todo-kind";
import { isManualSns, SNS, SNS_KEYS, type SnsKey } from "@/lib/sns";
import { isByHand } from "@/lib/sns/by-hand";
import { dayOfMonth, formatShort, monthOf, weekdayLabel } from "@/lib/time";
import { TodoText } from "./now-band";
import { NowRowFrame } from "./now-row-close";

// ホームの「① いますること」（2026-12-30 オーナーの依頼）。前は 3 か所に散っていた要確認（目標の帯・送れなかった投稿の帯・自動投稿の帯）と
// いまのタスクを、1 つの箱に急ぐ順（src/lib/overview/now-order.ts）で 1 行ずつ。行ごとにボタンは 1 つ。4 件をこえたら「ほか ○ 件」で畳む。
// 説明の長い文は、行の先の画面か、開く欄に置く

type NowItem = {
  kind: NowKind;
  key: string;
  text: ReactNode;
  // 押すと別の画面へ（→）
  link?: { label: string; href: string };
  // 押すと、行の下に一覧が開く（⌄）
  list?: { label: string; body: ReactNode; open?: boolean };
  // ボタンの代わりに置くもの（最初のステップの「方針はあとにして…」と主ボタンなど）
  actions?: ReactNode;
  // × で閉じられる要確認の行（4.71）
  close?: AttentionItem[];
};

export type HomeNowProps = {
  projectId: string;
  aiEnabled: boolean;
  // はじめから「送れなかった投稿」の一覧を開いておく（カレンダーの「送れなかった投稿」から来たとき。?attention=open）
  openFailed?: boolean;
  auto: (OverviewAutoBand & { planNames: Record<string, string> }) | null;
  failed: PostRow[];
  overdue: PostRow[];
  manualDue: PostRow[];
  overdueTodos: RoadmapItem[];
  brokenSns: SnsKey[];
  commentsReconnect: SnsKey[];
  newComments: number;
  // いまのタスク（概要の前の帯と同じ判定。next-step.ts の nowBandKind・weekTodoPhase）
  task: {
    stepIndex: number;
    coach: CoachView | null;
    todos: RoadmapItem[];
    progress: Record<string, { actual: number; target: number } | null>;
    doneCount: number;
    carriedCount: number;
    goalReview: GoalReview | null;
    cycleMerged: boolean;
  };
};

export function HomeNow(props: HomeNowProps) {
  const items = sortNowItems(nowItems(props));
  const shown = items.slice(0, NOW_VISIBLE);
  const rest = items.slice(NOW_VISIBLE);
  // × のある行と無い行で、ボタンの位置をそろえる
  const hasClose = items.some((i) => i.close?.length);
  return (
    <section id="attention" className="scroll-mt-24 rounded-lg border border-border bg-surface px-5 py-4 max-sm:px-4">
      <h2 className="flex items-baseline gap-2 text-[16px] font-bold max-sm:text-[15px]">
        いますること
        {items.length > 0 && <span className="num text-sm font-normal text-muted">{items.length} 件</span>}
      </h2>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-muted">いますることはありません。</p>
      ) : (
        <>
          <ul className="mt-1">
            {shown.map((item, i) => (
              <NowRow key={item.key} item={item} projectId={props.projectId} primary={i === 0} hasClose={hasClose} />
            ))}
          </ul>
          {rest.length > 0 && (
            <DisclosureBox label={`ほか ${rest.length} 件を表示`} size="sm" className="mt-2" bodyClassName="mt-1">
              <ul>
                {rest.map((item) => (
                  <NowRow key={item.key} item={item} projectId={props.projectId} primary={false} hasClose={hasClose} />
                ))}
              </ul>
            </DisclosureBox>
          )}
        </>
      )}
    </section>
  );
}

function Dot({ kind }: { kind: NowKind }) {
  // 朱は要確認の印だけ（CLAUDE.md のデザイン）。タスクと新しいコメントは灰
  return (
    <span aria-hidden className={`mt-[3px] shrink-0 text-[11px] ${isAttentionKind(kind) ? "text-signal" : "text-faint"}`}>
      ●
    </span>
  );
}

function NowRow({ item, projectId, primary, hasClose }: { item: NowItem; projectId: string; primary: boolean; hasClose: boolean }) {
  const text = (
    <span className="flex min-w-0 flex-1 items-start gap-2.5 max-sm:basis-full">
      <Dot kind={item.kind} />
      {isAttentionKind(item.kind) && <span className="sr-only">要確認: </span>}
      <span className="min-w-0 text-[15px] leading-[1.6] max-sm:text-[14px]">{item.text}</span>
    </span>
  );
  const body = item.list ? (
    <details open={item.list.open}>
      <summary className="flex cursor-pointer list-none items-center gap-3 py-2.5 [&::-webkit-details-marker]:hidden max-sm:flex-wrap max-sm:gap-y-2">
        {text}
        <span className={`${buttonClass({ variant: "secondary", size: "sm" })} max-sm:ml-6`}>
          {item.list.label}
          <DisclosureChevron className="size-3.5" />
        </span>
      </summary>
      <div className="pb-3 pl-6 text-sm text-fg">{item.list.body}</div>
    </details>
  ) : (
    <div className="flex items-center gap-3 py-2.5 max-sm:flex-wrap max-sm:gap-y-2">
      {text}
      <span className="flex shrink-0 items-center gap-2 max-sm:ml-6 max-sm:flex-wrap">
        {item.actions ??
          (item.link && (
            <ButtonLink href={item.link.href} variant={primary ? "primary" : "secondary"} size="sm">
              {item.link.label} →
            </ButtonLink>
          ))}
      </span>
    </div>
  );
  if (item.close?.length) {
    return (
      <NowRowFrame projectId={projectId} items={item.close} label="この要確認を閉じる">
        {body}
      </NowRowFrame>
    );
  }
  return (
    <li className="flex items-start gap-2 border-t border-line first:border-t-0">
      <div className="min-w-0 flex-1">{body}</div>
      {/* × の幅（BandCloseButton の幅から、外にはみ出す分を引いた幅） */}
      {hasClose && <span aria-hidden className="w-[34px] shrink-0 sm:w-6" />}
    </li>
  );
}

const labels = (sns: Iterable<SnsKey>) => {
  const set = new Set(sns);
  return SNS_KEYS.filter((k) => set.has(k))
    .map((k) => SNS[k].label)
    .join("・");
};

function nowItems(p: HomeNowProps): NowItem[] {
  const base = `/projects/${p.projectId}`;
  const out: NowItem[] = [];
  const a = p.auto;
  if (a?.held) out.push({ kind: "auto_hold", key: "auto_hold", text: HOLD_TITLE, link: { label: "自動投稿を見る", href: `${base}/auto` } });
  if (a && !a.held) {
    for (const r of a.heldRuns) {
      const name = a.planNames[r.planId];
      out.push({
        kind: "auto_held_run",
        key: `held-${r.planId}-${r.label}`,
        text: (
          <>
            {name ? `自動投稿「${name}」の` : "自動投稿の"}
            <span className="num">{r.label}</span> の投稿が止まっています
          </>
        ),
        link: { label: "投稿を見る", href: r.postId ? `${base}/posts/${r.postId}` : `${base}/auto/${r.planId}` },
      });
    }
    if (a.quota) out.push({ kind: "auto_quota", key: "auto_quota", text: "AI を使える量を使い切り、自動投稿が止まっています", link: { label: "見る", href: `${base}/auto` } });
    for (const s of a.stopped) out.push({ kind: "auto_stopped", key: `stopped-${s.id}`, text: `自動投稿「${s.name}」が止まり、この先は送られません`, link: { label: "理由を見る", href: `${base}/auto/${s.id}` } });
  }

  if (p.failed.length) {
    const sns = p.failed.flatMap((x) => x.targets.filter((t) => t.status === "failed" && !isByHand(t)).map((t) => t.sns));
    out.push({
      kind: "failed",
      key: "failed",
      text: (
        <>
          送れなかった {labels(sns)} の投稿 <span className="num">{p.failed.length}</span>{"\u00a0"}本
        </>
      ),
      list: {
        label: "見る",
        open: p.openFailed,
        body: (
          <ul className="flex flex-col gap-1">
            {p.failed.map((x) => {
              const f = x.targets.find((t) => t.status === "failed" && !isByHand(t));
              return (
                <li key={x.id}>
                  <Link href={`${base}/posts/${x.id}`} className={`font-bold ${rowTitleLinkClass}`}>
                    {postTitle(x.body, 30)}
                    {" ›"}
                  </Link>
                  {f && (
                    <span className="ml-2 text-muted wrap-anywhere">
                      {SNS[f.sns].label}: {f.error_message ?? "理由はわかりません"}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        ),
      },
      close: attentionItems({ failed: p.failed, overdue: [], manualDue: [], overdueTodos: [] }),
    });
  }
  if (p.brokenSns.length) {
    out.push({ kind: "sns_reconnect", key: "sns_reconnect", text: `${labels(p.brokenSns)} のつなぎ直しが要ります`, link: { label: "つなぎ直す", href: projectSettingsHref(p.projectId, "sns") } });
  }
  if (p.commentsReconnect.length) {
    out.push({
      kind: "comments_reconnect",
      key: "comments_reconnect",
      text: `${labels(p.commentsReconnect)} のコメントを見るには、つなぎ直しが要ります`,
      link: { label: "つないだ SNS へ", href: projectSettingsHref(p.projectId, "sns") },
    });
  }
  if (a && a.review > 0) {
    out.push({
      kind: "auto_review",
      key: "auto_review",
      text: (
        <>
          送る前に確認が要る自動投稿 <span className="num">{a.review}</span>{"\u00a0"}本
        </>
      ),
      link: { label: "確認する", href: `${base}/auto/review` },
    });
  }
  if (p.manualDue.length) {
    const manualSns = (x: PostRow) => x.targets.filter((t) => (isManualSns(t.sns) && t.status === "pending") || isByHand(t)).map((t) => t.sns);
    out.push({
      kind: "manual_due",
      key: "manual_due",
      text: (
        <>
          手動で投稿する番の {labels(p.manualDue.flatMap(manualSns))} <span className="num">{p.manualDue.length}</span>{"\u00a0"}本
        </>
      ),
      list: {
        label: "見る",
        body: (
          <>
            <p className="mb-1 text-xs text-muted">投稿を開いて本文をコピーし、note などに貼って投稿してください。終わったら、投稿の画面で記録してください。</p>
            <ul className="flex flex-col gap-1">
              {p.manualDue.map((x) => (
                <li key={x.id}>
                  <Link href={`${base}/posts/${x.id}`} className={rowTitleLinkClass}>
                    {postTitle(x.body, 30)}
                    {" ›"}
                  </Link>
                  <span className="ml-2 text-muted">{labels(manualSns(x))}</span>
                </li>
              ))}
            </ul>
          </>
        ),
      },
      close: attentionItems({ failed: [], overdue: [], manualDue: p.manualDue, overdueTodos: [] }),
    });
  }
  if (p.overdue.length) {
    out.push({
      kind: "overdue",
      key: "overdue",
      text: (
        <>
          予約時刻を過ぎても送られていない投稿 <span className="num">{p.overdue.length}</span>{"\u00a0"}本
        </>
      ),
      list: {
        label: "見る",
        body: (
          <>
            <p className="mb-1 text-xs text-muted">yabumi の側で送信が遅れています。動き出せば、自動で送られます。</p>
            <ul className="flex flex-col gap-1">
              {p.overdue.map((x) => (
                <li key={x.id}>
                  <Link href={`${base}/posts/${x.id}`} className={rowTitleLinkClass}>
                    <span className="num text-muted">{x.planned_at ? formatShort(x.planned_at) : ""}</span> {postTitle(x.body, 30)}
                    {" ›"}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ),
      },
      close: attentionItems({ failed: [], overdue: p.overdue, manualDue: [], overdueTodos: [] }),
    });
  }
  if (p.overdueTodos.length) {
    out.push({
      kind: "overdue_todos",
      key: "overdue_todos",
      text: (
        <>
          予定日を過ぎたタスク <span className="num">{p.overdueTodos.length}</span>{"\u00a0"}件
        </>
      ),
      list: {
        label: "見る",
        body: (
          <>
            <p className="mb-1 text-xs text-muted">やらないことにしたら、ロードマップの「やらない」で消えます。</p>
            <ul className="flex flex-col gap-1.5">
              {p.overdueTodos.slice(0, 5).map((i) => (
                <li key={i.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="num text-xs font-bold">
                    {monthOf(i.plannedOn!)}/{dayOfMonth(i.plannedOn!)} {weekdayLabel(i.plannedOn!)}
                  </span>
                  <b>{i.title}</b>
                  <ButtonLink variant="secondary" size="sm" href={todoAction(base, i, { aiEnabled: false }).href}>
                    この内容で投稿をつくる
                  </ButtonLink>
                </li>
              ))}
            </ul>
          </>
        ),
      },
      close: attentionItems({ failed: [], overdue: [], manualDue: [], overdueTodos: p.overdueTodos }),
    });
  }
  out.push(...taskItems(p));
  if (p.newComments > 0) {
    out.push({
      kind: "new_comments",
      key: "new_comments",
      text: (
        <>
          新しいコメント <span className="num">{p.newComments}</span>{"\u00a0"}件
        </>
      ),
      link: { label: "見る", href: `${base}/comments` },
    });
  }
  return out;
}

// いまのタスクの行（前の「いまのタスク」の帯と同じ判定。済んだときと、決めることがないときは出さない）
function taskItems(p: HomeNowProps): NowItem[] {
  const { stepIndex, coach, todos, progress, doneCount, carriedCount, goalReview, cycleMerged } = p.task;
  const base = `/projects/${p.projectId}`;
  const kind = nowBandKind({ stepIndex, cycleEnded: Boolean(coach?.cycle?.ended), goalReview: Boolean(goalReview), cycleMerged });
  if (kind === "step") {
    const step = STEPS[stepIndex];
    return [
      {
        kind: "task",
        key: "step",
        text: (
          <>
            <span className="text-muted">
              最初のステップ <span className="num">{stepIndex + 1}/{STEPS.length}</span>
            </span>{" "}
            {step.title}
          </>
        ),
        actions: (
          <>
            {step.key === "plan" && <SkipPlanForm projectId={p.projectId} />}
            {step.available ? (
              <ButtonLink href={stepHref(step.key, p.projectId)} size="sm">
                {step.cta} →
              </ButtonLink>
            ) : (
              <NotReadyButton size="sm">{step.cta}</NotReadyButton>
            )}
          </>
        ),
      },
    ];
  }
  if (kind === "goal_review" && goalReview) {
    const name = goalReview.goal.statement ?? "";
    return [
      {
        kind: "task",
        key: "goal_review",
        text: goalReview.kind === "reached" ? `目標「${name}」に届きました` : `目標「${name}」の期限が来ました`,
        link: p.aiEnabled ? { label: "AI と振り返る", href: `${base}/consult/new?start=goal_review&goal=${goalReview.goal.id}` } : { label: "ロードマップで終える", href: `${base}/roadmap` },
      },
    ];
  }
  if (kind === "cycle_ended") {
    return [
      {
        kind: "task",
        key: "cycle_ended",
        text: "この 1 か月が終わりました。振り返って、次の 1 か月の目標と回数を決めましょう",
        link: p.aiEnabled ? { label: "AI と振り返る", href: `${base}/consult/new?start=month_review` } : { label: "次の 1 か月を決める", href: `${base}/plan?open=first_month` },
      },
    ];
  }
  const roadmap = `${base}/roadmap`;
  const carried: NowItem[] =
    carriedCount > 0
      ? [
          {
            kind: "carried",
            key: "carried",
            text: (
              <>
                前の週のタスクが <span className="num">{carriedCount}</span>{"\u00a0"}件残っています
              </>
            ),
            link: { label: "見る", href: roadmap },
          },
        ]
      : [];
  const phase = weekTodoPhase({ open: todos.length, finished: doneCount, carried: carriedCount });
  if (phase === "carried") return carried;
  if (phase === "none") return [{ kind: "task", key: "undecided", text: "今週のタスクを決めましょう", link: { label: "決める", href: roadmap } }];
  if (phase !== "open") return [];
  return [
    ...todos.map((t) => {
      const action = todoAction(base, t, { aiEnabled: p.aiEnabled });
      return { kind: "task" as const, key: `todo-${t.id}`, text: <TodoText item={t} progress={progress[t.id]} />, link: { label: action.label, href: action.href } };
    }),
    ...carried,
  ];
}
