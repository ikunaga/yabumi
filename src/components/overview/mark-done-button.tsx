"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { setItemStatus } from "@/lib/roadmap/actions";

// ホームの「今すること」のタスクの行から、数字で数えないタスク（プロフィールに置く・振り返るなど、yabumi の外で済ませるもの）を完了にする。
// 押すとその行が消える（setItemStatus がホームを作り直す）。取り消しはロードマップの画面のチェックで。
// 2026-11-12 PMO の通しテスト: 帯から済みにする手段がなく、ロードマップのチェックに気づかないと「済んでいるのに反映されない」になった
// variant: 前は "link" で下線の文字だけにしていた。押すものは枠のボタンにする（2026-12-04 オーナーの指示）ので、どちらも同じ見た目
export function MarkDoneButton({ projectId, itemId, title }: { projectId: string; itemId: string; title: string; variant?: "button" | "link" }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = () =>
    startTransition(async () => {
      setError(null);
      const res = await setItemStatus(projectId, itemId, "done");
      if (res.error) setError(res.error);
    });
  return (
    <>
      <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={run} aria-label={`「${title}」を完了にする`}>
        完了にする
      </Button>
      {error && (
        <span role="alert" className="text-xs text-danger">
          {error}
        </span>
      )}
    </>
  );
}
