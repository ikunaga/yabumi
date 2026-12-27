// ui-wording-ignore-file: 運営者あてのメールの文（利用者の画面には出ない。2026-11-21 PM）
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { notifyOperatorOnce, type OperatorNotifyDeps, type OperatorNotifyResult } from "./operator";

// yabumi 全体の月の上限（X・AI）の 80% に達したら、運営者にメールで知らせる（docs/cost-review.md の「見つけた穴」）。
// 上限に達すると全員がその月は使えなくなるので、その前に、上限を上げるか、使い方のおかしい人がいないかを確かめられるように。
// 同じ月の同じ上限は 1 回だけ（key に月を入れる）。本文に利用者の情報は入れない
export const BUDGET_ALERT_RATIO = 0.8;

export type BudgetKind = "x" | "ai" | "ai_auto" | "image" | "image_auto";

const LABEL: Record<BudgetKind, { name: string; env: string; where: string }> = {
  x: {
    name: "X の API",
    env: "X_MONTHLY_BUDGET_USD",
    where: "select owner_id, sum(cost_usd) from sns_api_usage where sns = 'x' and created_at >= date_trunc('month', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo' group by 1 order by 2 desc limit 10;",
  },
  ai: {
    name: "AI（Claude API）",
    // 文章の AI の上限は、DB の reserve_ai_usage の中で固定している（セキュリティ確認 2026-11-03 の M2）。上げるときはマイグレーションで変える
    env: "reserve_ai_usage の c_global_monthly_usd",
    where: "select owner_id, sum(cost_usd) from ai_usage where created_at >= date_trunc('month', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo' group by 1 order by 2 desc limit 10;",
  },
  // 自動の投稿の AI（docs/design/auto-post.md の A4）。ふだんの AI と別の枠で、DB の reserve_ai_usage の中で固定している
  ai_auto: {
    name: "自動投稿の AI（Claude API）",
    env: "reserve_ai_usage の c_auto_global_monthly_usd",
    where: "select owner_id, sum(cost_usd) from ai_usage where purpose in ('auto_post', 'auto_post_check', 'auto_post_sample', 'auto_post_scene') and created_at >= date_trunc('month', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo' group by 1 order by 2 desc limit 10;",
  },
  // 画像の AI の上限は、DB の reserve_ai_images の中で固定している（D35）。上げるときはマイグレーションで変える
  image: {
    name: "AI の画像（Gemini API）",
    env: "reserve_ai_images の c_global_monthly_usd",
    where: "select owner_id, sum(images), sum(cost_usd) from ai_image_jobs where status <> 'failed' and not auto and created_at >= date_trunc('month', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo' group by 1 order by 3 desc limit 10;",
  },
  // 自動の投稿の AI の画像（docs/design/auto-sample-image.md の Q6）。手でつくる分と別の枠で、DB の reserve_ai_images の中で固定している（p_auto のとき $4。2026-12-27 に $3 から上げた）
  image_auto: {
    name: "自動投稿の AI の画像（Gemini API）",
    env: "reserve_ai_images の c_global_monthly_usd（p_auto のとき）",
    where: "select owner_id, sum(images), sum(cost_usd) from ai_image_jobs where status <> 'failed' and auto and created_at >= date_trunc('month', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo' group by 1 order by 3 desc limit 10;",
  },
};

// 日本時間の年月（"2026-10"）
function jstMonth(now: Date): string {
  return new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 7);
}

export function budgetAlertKey(kind: BudgetKind, now: Date, scope?: string | null): string {
  return `budget_80:${kind}:${jstMonth(now)}${scope ? `:${scope}` : ""}`;
}

export function budgetAlertMail(kind: BudgetKind, spentUsd: number, budgetUsd: number) {
  const l = LABEL[kind];
  const full = spentUsd >= budgetUsd;
  return {
    subject: full ? `${l.name} の今月の費用が、yabumi 全体の上限に達しました` : `${l.name} の今月の費用が、yabumi 全体の上限の ${Math.round(BUDGET_ALERT_RATIO * 100)}% に達しました`,
    text: [
      "yabumi の運営者へのお知らせです（自動で送っています）。",
      "",
      `${l.name} の今月の費用（日本時間の月初から）: $${spentUsd.toFixed(2)}`,
      `yabumi 全体の月の上限（${l.env}）: $${budgetUsd.toFixed(2)}`,
      full
        ? "上限に達したので、今月の残りは全員が自動では使えません（X は手動で投稿して記録、AI は手で入力）。"
        : "上限に達すると、今月の残りは全員が自動では使えなくなります。",
      "",
      "確認すること:",
      "1. Supabase の SQL Editor で、費用の多い利用者がいないかを見る:",
      `   ${l.where}`,
      "2. 1 人に偏っているなら、利用者ごとの上限を下げるか、悪用として止める",
      `3. 普通に使う人が増えたのなら、${l.env} を上げる（月の予算と、docs/cost-review.md を確認してから）`,
      "",
      "同じお知らせは、同じ月に 1 回だけ送ります。",
    ].join("\n"),
  };
}

// spentUsd が上限の 80% 以上なら知らせる。知らせたかどうか（"skipped" は今月もう知らせた、null はまだ 80% に達していない）
export async function alertIfNearBudget(
  admin: SupabaseClient<Database>,
  kind: BudgetKind,
  spentUsd: number,
  budgetUsd: number,
  // scope: 上限を数える範囲を利用者に絞ったとき（テスト）、その ID。知らせた記録の key を分け、本番の知らせとぶつからないようにする
  deps: { now?: Date; notify?: OperatorNotifyDeps; scope?: string | null } = {},
): Promise<OperatorNotifyResult | "skipped" | null> {
  if (!(budgetUsd > 0) || spentUsd < budgetUsd * BUDGET_ALERT_RATIO) return null;
  return notifyOperatorOnce(admin, budgetAlertKey(kind, deps.now ?? new Date(), deps.scope), 40, budgetAlertMail(kind, spentUsd, budgetUsd), deps.notify);
}

// 知らせるのに失敗しても、本来の処理（送信・AI の呼び出し）は止めない
export async function alertIfNearBudgetSafely(...args: Parameters<typeof alertIfNearBudget>): Promise<void> {
  await alertIfNearBudget(...args).catch((e) => console.error("[budget] 運営者への知らせに失敗しました", e instanceof Error ? e.message : e));
}
