import Link from "next/link";
import type { MouseEvent } from "react";
import { SNS_COLOR } from "@/components/ui/marks";
import { RowChevron, rowLinkClass } from "@/components/ui/row-link";
import { SNS, type SnsKey } from "@/lib/sns";

// 下書きの 1 行（下書きの一覧と、投稿をつくるの「下書きから続ける」で同じ見た目。2026-12-31 オーナーの指摘「文字がうるさい」）。
// 1 行目は題をふつうの太さで 1 行に切る。2 行目は薄い文字で、送り先（1 つ目の名前と「ほか n つ」）・送りたい日・編集した日だけ。
// 画像のある下書きは、左に小さな画像。送りたい日を過ぎた下書きには、朱の「●」と「送らずに過ぎました」
export type DraftView = { id: string; text: string; empty: boolean; sns: SnsKey[]; sendOn: string | null; overdue: boolean; updatedOn: string; thumbUrl: string | null };

export function DraftRowLink({ draft: d, href, onClick }: { draft: DraftView; href: string; onClick?: (e: MouseEvent<HTMLAnchorElement>) => void }) {
  return (
    <Link href={href} onClick={onClick} className={`flex items-center gap-3 py-2.5 hover:no-underline ${rowLinkClass}`}>
      {d.thumbUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- 署名つきの URL は期限があり、next/image の最適化を通さない
        <img src={d.thumbUrl} alt="" className="size-12 shrink-0 rounded-md border border-line object-cover" />
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={`truncate text-[15px] ${d.empty ? "text-muted" : "text-fg"}`}>{d.text}</span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
          {d.sns.length === 0 ? (
            // 送り先も日も決めていなければ、1 つにまとめる（「未定」が並ぶとうるさい。ja-copy-reviewer）
            <span>{d.sendOn ? "送り先は未定" : "送り先・送りたい日は未定"}</span>
          ) : (
            // 送り先は 1 つ目の名前と「ほか n つ」（色の点だけでは、どの SNS かわからない。ja-copy-reviewer）。全部の名前は title と読み上げで
            <span className="inline-flex items-center gap-1" title={d.sns.map((s) => SNS[s].label).join("・")}>
              <span aria-hidden className={`size-2 shrink-0 rounded-full ${SNS_COLOR[d.sns[0]].bg}`} />
              <span aria-hidden>
                {SNS[d.sns[0]].label}
                {d.sns.length > 1 && ` ほか ${d.sns.length - 1} つ`}
              </span>
              <span className="sr-only">送り先 {d.sns.map((s) => SNS[s].label).join("・")}</span>
            </span>
          )}
          {d.sendOn ? (
            <span className="num">
              {/* 過ぎた下書きは、朱の「●」の印だけ（朱は印だけの決まり。文は薄い文字のまま。2026-12-31 PM の判断） */}
              {d.overdue && (
                <span aria-hidden className="mr-1 text-signal">
                  ●
                </span>
              )}
              送りたい日 {d.sendOn}
              {d.overdue ? "・送らずに過ぎました" : "・まだ予約していません"}
            </span>
          ) : (
            d.sns.length > 0 && <span>送りたい日は未定</span>
          )}
          {/* スマホは 2 行目が折れて 3 行になるので、編集した日は出さない（開けばわかる） */}
          <span className="num max-sm:hidden">編集した日 {d.updatedOn}</span>
        </span>
      </span>
      <RowChevron />
    </Link>
  );
}
