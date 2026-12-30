import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { rowTitleLinkClass } from "@/components/ui/row-link";
import type { ReactNode } from "react";
import { BarRow } from "@/components/ui/metric";
import { SNS_COLOR, SnsMark, SnsTag } from "@/components/ui/marks";
import { DisclosureBox } from "@/components/ui/disclosure";
import { AttentionFrame } from "./attention-close";
import { attentionItems } from "@/lib/attention/dismissals";
import type { ClicksBySns } from "@/lib/metrics/queries";
import { slotLabel } from "@/lib/overview/numbers";
import { postTitle, type PostRow } from "@/lib/posts/queries";
import { projectSettingsHref } from "@/lib/projects/paths";
import type { RoadmapItem } from "@/lib/roadmap/load";
import { todoAction } from "@/lib/roadmap/todo-kind";
import { isManualSns, SNS, SNS_KEYS, type SnsKey } from "@/lib/sns";
import { isByHand } from "@/lib/sns/by-hand";
import type { ProjectSnsAccount } from "@/lib/sns/queries";
import { dayOfMonth, formatShort, monthOf, weekdayLabel } from "@/lib/time";

// 概要の右の列などの箱（見本 A の .box。見出しと右に小さな添え書き）
// help は見出しの横の「?」（<HelpTip />）。見出しの中に入れると h2 の中に details が入るので、横に置く
export function Panel({ title, help, aside, children, className = "" }: { title: ReactNode; help?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-border bg-surface px-5 py-4 max-sm:px-4 ${className}`}>
      {/* 見出しと右の数が 1 行に入らないとき（分析のスマホの「直近 30 日 / 合計 / 最新」など）は、見出しを折らずに右の数を次の行へ */}
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex items-center gap-2">
          <h2 className="text-[16px] font-bold max-sm:text-[15px]">{title}</h2>
          {help}
        </div>
        {aside && <span className="num text-sm text-faint">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

// SNS ごとのストアへのクリック（見本 A の「媒体別」。30 日）
// twoColumns: 5 つをこえたら、sm から 2 列に並べて高さを抑える（ホームの 2 段め。上から下へ多い順）
export function SnsClicks({ rows, twoColumns = false }: { rows: ClicksBySns[]; twoColumns?: boolean }) {
  const max = Math.max(1, ...rows.map((r) => r.last30d));
  const split = twoColumns && rows.length > 5;
  return (
    <div
      className={split ? "flex flex-col gap-2.5 sm:grid sm:grid-flow-col sm:gap-x-10" : "flex flex-col gap-2.5"}
      style={split ? { gridTemplateRows: `repeat(${Math.ceil(rows.length / 2)}, auto)` } : undefined}
    >
      {rows.map((r) => (
        <BarRow key={r.label} label={r.sns ? SNS[r.sns].label : "SNS なし"} value={r.last30d} max={max} barClass={r.sns ? SNS_COLOR[r.sns].bg : "bg-faint"} />
      ))}
    </div>
  );
}

// 次の予約（見本 A。時刻・SNS の印・本文の 1 行目）
export function NextScheduled({ projectId, posts, now }: { projectId: string; posts: PostRow[]; now: Date }) {
  return (
    <ul>
      {posts.map((p) => {
        const sns = [...new Set(p.targets.filter((t) => t.status !== "deleted").map((t) => t.sns))];
        // 「手で投稿する」を選んだ X・TikTok は、手で出すとわかる印にする
        const byHand = new Set(p.targets.filter(isByHand).map((t) => t.sns));
        return (
          <li key={p.id} className="border-t border-dashed border-line first:border-t-0">
            <Link href={`/projects/${projectId}/posts/${p.id}`} className="flex items-center gap-2 py-2 text-[14px] text-fg hover:no-underline hover:opacity-80">
              <span className="num w-[5.5rem] shrink-0 text-muted">{p.planned_at ? slotLabel(p.planned_at, now) : ""}</span>
              <span className="flex shrink-0 gap-1">
                {sns.length >= 4 ? (
                  <span className="inline-flex h-5 items-center rounded-sm border border-input px-1.5 text-[11px] font-bold text-muted">{sns.length} つの SNS</span>
                ) : (
                  sns.map((s) => <SnsMark key={s} sns={s} byHand={byHand.has(s)} dotOnly />)
                )}
              </span>
              <span className="min-w-0 flex-1 truncate">{postTitle(p.body, 40)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// つないだ SNS の札の並びと「つなぐ・外す」（設定の画面へ）。1 つもなければ出さない（「いまのタスク」が SNS をつなぐになる）
export function ConnectedSnsLine({
  projectId,
  accounts,
  manualChannels,
}: {
  projectId: string;
  accounts: ProjectSnsAccount[];
  manualChannels: { sns: string }[];
}) {
  const active = new Set<SnsKey>(accounts.filter((a) => a.status === "active").map((a) => a.sns));
  const broken = new Set<SnsKey>(accounts.filter((a) => a.status !== "active" && !active.has(a.sns)).map((a) => a.sns));
  for (const m of manualChannels) if (SNS_KEYS.includes(m.sns as SnsKey) && isManualSns(m.sns as SnsKey)) active.add(m.sns as SnsKey);
  const shown = SNS_KEYS.filter((s) => active.has(s) || broken.has(s));
  if (shown.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted">
      <span>つないだ SNS</span>
      <span className="flex flex-wrap gap-1">
        {shown.map((s) => (
          <span key={s} className={broken.has(s) ? "opacity-50" : ""}>
            <SnsTag sns={s} />
          </span>
        ))}
      </span>
      {broken.size > 0 && <span className="font-bold text-signal">● つなぎ直しが要る SNS があります</span>}
      <ButtonLink variant="secondary" size="sm" href={projectSettingsHref(projectId, "sns")}>
        つなぐ・外す
      </ButtonLink>
    </div>
  );
}

// 要確認（送れなかった投稿・予約を過ぎた投稿・手で投稿する番・予定日を過ぎたタスク）。あるときだけ、開くと一覧。× で閉じられる（4.71）
export function AttentionStrip({
  projectId,
  failed,
  overdue,
  manualDue,
  overdueTodos,
  open,
}: {
  projectId: string;
  // はじめから開いておく（カレンダーの「送れなかった投稿」から来たとき。?attention=open）
  open?: boolean;
  failed: PostRow[];
  overdue: PostRow[];
  manualDue: PostRow[];
  overdueTodos: RoadmapItem[];
}) {
  const parts = [
    failed.length && `送れなかった投稿 ${failed.length} 本`,
    overdue.length && `予約を過ぎた投稿 ${overdue.length} 本`,
    manualDue.length && `手動で投稿する番の投稿 ${manualDue.length} 本`,
    overdueTodos.length && `予定日を過ぎたタスク ${overdueTodos.length} 件`,
  ].filter(Boolean);
  const total = failed.length + overdue.length + manualDue.length + overdueTodos.length;
  if (total === 0) return null;
  const base = `/projects/${projectId}`;
  return (
    // × で、いま出している項目を閉じる（4.71。新しく出たものだけがまた出る）
    <AttentionFrame projectId={projectId} items={attentionItems({ failed, overdue, manualDue, overdueTodos })}>
      <DisclosureBox
        open={open}
        bodyClassName="mt-2 text-[14px] leading-[1.75] text-muted"
        label={
          <>
            <b className="text-signal">● 要確認</b>　{parts.join("・")}
          </>
        }
      >
        <div className="flex flex-col gap-3 text-fg">
          {failed.length > 0 && (
            <Group title="送れなかった投稿">
              {failed.map((p) => {
                const f = p.targets.find((t) => t.status === "failed" && !isByHand(t));
                return (
                  <li key={p.id}>
                    <Link href={`${base}/posts/${p.id}`} className={`font-bold ${rowTitleLinkClass}`}>
                      {postTitle(p.body, 30)}{"\u00a0›"}
                    </Link>
                    {f && (
                      // SNS のエラーの文には、途中で切れない長い文字の列（URL や ID）が入ることがある。スマホで右にはみ出さないよう、どこでも折り返す（2026-11-28）
                      <span className="ml-2 text-muted wrap-anywhere">
                        {SNS[f.sns].label}: {f.error_message ?? "理由はわかりません"}
                      </span>
                    )}
                  </li>
                );
              })}
            </Group>
          )}
          {overdue.length > 0 && (
            <Group title="予約時刻を過ぎても送られていない投稿" note="yabumi の側で送信が遅れています。動き出せば、自動で送られます。">
              {overdue.map((p) => (
                <li key={p.id}>
                  <Link href={`${base}/posts/${p.id}`} className={rowTitleLinkClass}>
                    <span className="num text-muted">{p.planned_at ? formatShort(p.planned_at) : ""}</span> {postTitle(p.body, 30)}{"\u00a0›"}
                  </Link>
                </li>
              ))}
            </Group>
          )}
          {manualDue.length > 0 && (
            <Group title="手動で投稿する番です" note="note・Substack は、自動では送られません。「手動で投稿する」を選んだ X・TikTok も同じです。投稿の画面で本文をコピーして投稿し、投稿したことを記録してください。">
              {manualDue.map((p) => (
                <li key={p.id}>
                  <Link href={`${base}/posts/${p.id}`} className={rowTitleLinkClass}>
                    {postTitle(p.body, 30)}{"\u00a0›"}
                  </Link>
                  <span className="ml-2 text-muted">
                    {p.targets
                      .filter((t) => (isManualSns(t.sns) && t.status === "pending") || isByHand(t))
                      .map((t) => SNS[t.sns].label)
                      .join("・")}
                  </span>
                </li>
              ))}
            </Group>
          )}
          {overdueTodos.length > 0 && (
            <Group title="予定日を過ぎたタスク" note="やらないことにしたら、ロードマップの「やらない」で消えます。">
              {overdueTodos.slice(0, 5).map((i) => (
                <li key={i.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="num text-xs font-bold">
                    {monthOf(i.plannedOn!)}/{dayOfMonth(i.plannedOn!)} {weekdayLabel(i.plannedOn!)}
                  </span>
                  <b>{i.title}</b>
                  {/* 予定日を過ぎたタスクは、投稿するタスクだけ（overdueItems。4.42） */}
                  <ButtonLink variant="secondary" size="sm" href={todoAction(base, i, { aiEnabled: false }).href}>
                    この内容で投稿をつくる
                  </ButtonLink>
                </li>
              ))}
            </Group>
          )}
        </div>
      </DisclosureBox>
    </AttentionFrame>
  );
}

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-sm font-bold">{title}</p>
      {note && <p className="text-xs text-muted">{note}</p>}
      <ul className="mt-1 flex flex-col gap-1 text-sm">{children}</ul>
    </div>
  );
}
