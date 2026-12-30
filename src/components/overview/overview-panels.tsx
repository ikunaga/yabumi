import Link from "next/link";
import type { ReactNode } from "react";
import { BarRow } from "@/components/ui/metric";
import { SNS_COLOR, SnsMark } from "@/components/ui/marks";
import type { ClicksBySns } from "@/lib/metrics/queries";
import { slotLabel } from "@/lib/overview/numbers";
import { postTitle, type PostRow } from "@/lib/posts/queries";
import { SNS } from "@/lib/sns";
import { isByHand } from "@/lib/sns/by-hand";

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
