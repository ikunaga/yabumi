import { ButtonLink } from "@/components/ui/button";
import { Hato } from "@/components/ui/hato";
import { glossaryHref } from "@/lib/glossary/terms";
import type { TodayTerm } from "@/lib/learning/today";

// ホームの「今日の用語」（4.47）。PC（xl）は左の列の推移の下で、右の列と下の端がそろうように残りの高さいっぱいに伸ばす。
// 伸びても間延びしないよう、用語と説明は上、［くわしく →］は下の端にそろえる。スマホなどは「これから」の下の小さなカード。
// 横長の帯はやめた（2026-12-30 オーナーの指摘）。毎日変わるので「×」は置かない（2026-12-31 オーナーの指示）。
// 出したくない人は、お知らせの設定の「学びの表示」でオフにする
// hato: 隅にキャラクター（教える）を出すか。ホームの「今すること」が空でキャラクターがそちらに出るときは false
export function TodayTermCard({ term, hato = true, className = "" }: { term: TodayTerm; hato?: boolean; className?: string }) {
  return (
    <aside aria-label="今日の用語" className={`flex flex-col rounded-lg border border-border bg-surface px-5 py-4 max-sm:px-4 ${className}`}>
      {/* 隅にキャラクター（教える）。文の右に置き、カードの高さは増やさない */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[14px] font-bold text-muted">今日の用語</h2>
          <p className="mt-1 text-[15px] font-bold">{term.label}</p>
          <p className="mt-0.5 text-sm leading-[1.7] text-muted">{term.summary}</p>
        </div>
        {hato && <Hato mood="teaching" size={48} className="max-sm:hidden" />}
      </div>
      <div className="mt-auto pt-3">
        <ButtonLink variant="secondary" size="sm" href={glossaryHref(term.key)}>
          くわしく →
        </ButtonLink>
      </div>
    </aside>
  );
}
