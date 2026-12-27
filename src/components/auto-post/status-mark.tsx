import { STOP_REASON_TEXT } from "@/lib/auto-post/labels";
import type { AutoPlan } from "@/lib/auto-post/types";

// 回し方の状態の印（1.6）: ↻ 動いている（押す色ではなく文字の色）／‖ 止めている（muted）／! 止まった（朱の印だけ）。
// held: 運営者が利用者ごとに止めている（auto_post_holds）。動いている回し方も回を作らないので「運営者が止めています」と出す
// limited: AI を使える量を使い切っている（entry.ts の quotaLimitedDetail）。動いている回し方も新しい投稿をつくらないので「運用中」とは出さない
export function PlanStatusMark({ plan, held = false, limited = false }: { plan: Pick<AutoPlan, "status" | "stopReason">; held?: boolean; limited?: boolean }) {
  if (held && plan.status === "active")
    return (
      <span className="inline-flex items-center gap-1 text-sm text-muted">
        <span aria-hidden="true">‖</span>yabumi の運営が止めています
      </span>
    );
  if (limited && plan.status === "active")
    return (
      <span className="inline-flex items-center gap-1 text-sm text-muted">
        <span aria-hidden="true">‖</span>いま新しい投稿をつくれません
      </span>
    );
  if (plan.status === "active")
    return (
      <span className="inline-flex items-center gap-1 text-sm font-bold text-fg">
        <span aria-hidden="true">↻</span>運用中
      </span>
    );
  if (plan.status === "paused")
    return (
      <span className="inline-flex items-center gap-1 text-sm text-muted">
        <span aria-hidden="true">‖</span>止めている
      </span>
    );
  return (
    // 理由が長いと「止まった」が折れるので、flex ではなく文の流れで折り返す（2026-11-21。変数が変わったときの理由）
    <span className="text-sm font-bold">
      <span className="mr-1 text-signal" aria-hidden="true">
        !
      </span>
      止まった
      {plan.stopReason && <span className="font-normal text-muted">・{STOP_REASON_TEXT[plan.stopReason]}</span>}
    </span>
  );
}
