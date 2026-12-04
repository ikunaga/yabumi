"use client";

import { guardAction } from "@/lib/client-errors";
import { useActionState } from "react";
import { skipPlan } from "@/lib/plan/actions";
import { Button } from "@/components/ui/button";

// 「方針はあとにして、SNS をつなぐ」（概要の「いまのタスク」の帯）。保存に失敗したときは、ボタンの下に理由を出す
export function SkipPlanForm({ projectId }: { projectId: string }) {
  const [state, action, pending] = useActionState(guardAction(skipPlan.bind(null, projectId), (m) => ({ error: m })), {});
  return (
    <form action={action}>
      <Button type="submit" variant="secondary" size="sm" disabled={pending} className="max-sm:w-full">
        方針はあとにして、SNS をつなぐ
      </Button>
      {state.error && (
        <p role="alert" className="mt-1 text-xs font-semibold text-danger">
          {state.error}
        </p>
      )}
    </form>
  );
}
