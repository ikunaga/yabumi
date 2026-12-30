"use client";

import { ButtonLink } from "@/components/ui/button";
import { glossaryHref } from "@/lib/glossary/terms";
import { useState, useTransition } from "react";
import { BandCloseButton } from "@/components/ui/band-close";
import { dismissTodayTerm } from "@/lib/learning/actions";
import type { TodayTerm } from "@/lib/learning/today";

// ホームの「今日の用語」（4.47）。PC（xl）は左の列の推移の下で、右の列と下の端がそろうように残りの高さいっぱいに伸ばす。
// 伸びても間延びしないよう、用語と説明は上、［くわしく →］は下の端にそろえる。スマホなどは「これから」の下の小さなカード。
// 横長の帯はやめた（2026-12-30 オーナーの指摘）。「×」でその日は出さない（サーバーに閉じた日を記録する）
export function TodayTermCard({ projectId, term, className = "" }: { projectId: string; term: TodayTerm; className?: string }) {
  const [hidden, setHidden] = useState(false);
  const [, startTransition] = useTransition();
  if (hidden) return null;
  return (
    <aside aria-label="今日の用語" className={`flex flex-col rounded-lg border border-border bg-surface px-5 py-4 max-sm:px-4 ${className}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[14px] font-bold text-muted">今日の用語</h2>
        <BandCloseButton
          label="今日の用語を閉じる。今日はもう出しません"
          onClick={() => {
            setHidden(true);
            // 閉じたことを記録できなくても、画面全体をエラーにしない（この画面では消えたまま。読み込み直すとまた出る）
            startTransition(async () => {
              try {
                await dismissTodayTerm(projectId);
              } catch {}
            });
          }}
        />
      </div>
      <p className="mt-1 text-[15px] font-bold">{term.label}</p>
      <p className="mt-0.5 text-sm leading-[1.7] text-muted">{term.summary}</p>
      <div className="mt-auto pt-3">
        <ButtonLink variant="secondary" size="sm" href={glossaryHref(term.key)}>
          くわしく →
        </ButtonLink>
      </div>
    </aside>
  );
}
