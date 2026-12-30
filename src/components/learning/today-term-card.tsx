"use client";

import { ButtonLink } from "@/components/ui/button";
import { glossaryHref } from "@/lib/glossary/terms";
import { useState, useTransition } from "react";
import { BandCloseButton } from "@/components/ui/band-close";
import { dismissTodayTerm } from "@/lib/learning/actions";
import type { TodayTerm } from "@/lib/learning/today";

// ホームの「今日の用語」（4.47）。右の列の「これから」の下の小さなカード（スマホは「これから」の下）。
// 横長の帯はやめた（2026-12-30 オーナーの指摘）。「×」でその日は出さない（サーバーに閉じた日を記録する）
export function TodayTermCard({ projectId, term }: { projectId: string; term: TodayTerm }) {
  const [hidden, setHidden] = useState(false);
  const [, startTransition] = useTransition();
  if (hidden) return null;
  return (
    <aside aria-label="今日の用語" className="rounded-lg border border-border bg-surface px-5 py-4 max-sm:px-4">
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
      <ButtonLink variant="secondary" size="sm" href={glossaryHref(term.key)} className="mt-3">
        くわしく →
      </ButtonLink>
    </aside>
  );
}
