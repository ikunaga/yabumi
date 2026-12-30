"use client";

// 「① いますること」の要確認の行の ×（4.71。前の「● 要確認」の帯の × と同じ。閉じたことはサーバーに持つ）。新しく出たものだけがまた出る
import { useState, useTransition, type ReactNode } from "react";
import { BandCloseButton } from "@/components/ui/band-close";
import { closeAttention } from "@/lib/attention/actions";
import type { AttentionItem } from "@/lib/attention/dismissals";

const FAILED = "閉じられませんでした。画面を読み込み直してください。";

export function NowRowFrame({ projectId, items, label, children }: { projectId: string; items: AttentionItem[]; label: string; children: ReactNode }) {
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (closed) return null;
  return (
    <li className="flex items-start gap-2 border-t border-line first:border-t-0">
      <div className="min-w-0 flex-1">
        {children}
        {error && <p className="pb-2 text-sm text-danger">{error}</p>}
      </div>
      <BandCloseButton
        label={label}
        disabled={pending}
        className="mt-2.5 sm:mt-2.5"
        onClick={() =>
          start(async () => {
            setError(null);
            try {
              const r = await closeAttention(projectId, items);
              if (r.error) setError(r.error);
              else setClosed(true);
            } catch {
              setError(FAILED);
            }
          })
        }
      />
    </li>
  );
}
