"use client";

import { guardAction } from "@/lib/client-errors";
import { useActionState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { addItemForm, type RoadmapFormState } from "@/lib/roadmap/actions";
import { AUTO_KPIS, kpiChoices, MAX_ITEM_TITLE } from "@/lib/roadmap/schema";

const input =
  "rounded-md border border-input bg-surface px-2.5 py-1.5 text-sm text-fg outline-none focus:border-primary focus:shadow-[0_0_0_1px_var(--primary)] max-sm:text-[16px]";

// タスクを 1 つ足す。週は選べる週（今週から 8 週先まで）から
// example: タスクの例。宣伝するものの種類の、投稿のテーマの例から作る（「柱」とは書かない。2026-12-31 ja-copy-reviewer・PM）
export function AddItemForm({ projectId, weeks, example }: { projectId: string; weeks: { value: string; label: string }[]; example: string }) {
  const [state, action, pending] = useActionState<RoadmapFormState, FormData>(guardAction(addItemForm.bind(null, projectId), (m) => ({ error: m })), {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) form.current?.reset();
  }, [state]);
  return (
    <form ref={form} action={action} className="flex flex-col gap-2 px-6 py-4 text-sm max-sm:px-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs text-muted">
          タスク
          <input name="title" required maxLength={MAX_ITEM_TITLE} placeholder={example} className={`${input} w-full`} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          週
          <select name="week_start" defaultValue={weeks[0]?.value} className={input}>
            {weeks.map((w) => (
              <option key={w.value} value={w.value}>
                {w.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-xs text-muted max-sm:w-full">
          このタスクで増やしたい数字
          <span className="flex min-w-0 items-center gap-1">
            <select name="kpi" defaultValue="" className={`${input} min-w-0 max-sm:flex-1`}>
              <option value="">なし</option>
              {kpiChoices(AUTO_KPIS).map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <input name="target" inputMode="decimal" placeholder="増やす数" aria-label="目標の値" className={`${input} w-[72px] shrink-0`} />
          </span>
        </label>
        <Button type="submit" size="sm" variant="secondary" disabled={pending}>
          追加する
        </Button>
      </div>
      {state.error && (
        <p role="alert" className="text-xs font-semibold text-danger">
          {state.error}
        </p>
      )}
    </form>
  );
}
