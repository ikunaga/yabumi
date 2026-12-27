// 自動投稿の AI の枠の値（2026-12-27 オーナーの了承で上げた。20261227130000_auto_quota_raise）。
// 正は DB の関数の定数。TS の値（src/lib/ai/budget.ts・src/lib/ai/photo.ts。画面の文・運営者への知らせ・残りの計算に使う）が、
// いちばん新しい定義（その関数を作り直した最後のマイグレーション）の値と同じかを見張る。値を変えるときは、両方とマイグレーションを 1 つ足す
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AI_AUTO_GLOBAL_MONTHLY_USD, AI_AUTO_NEW_USER_MONTHLY_USD, AI_AUTO_USER_MONTHLY_USD } from "@/lib/ai/budget";
import { AUTO_PHOTO_LIMITS } from "@/lib/ai/photo";

function latestDefinition(fn: string): string {
  const dir = "supabase/migrations";
  const re = new RegExp(`create (or replace )?function public\\.${fn}\\(`);
  const last = readdirSync(dir)
    .filter((n) => n.endsWith(".sql"))
    .sort()
    .filter((n) => re.test(readFileSync(join(dir, n), "utf8")))
    .pop();
  if (!last) throw new Error(`${fn} の定義がありません`);
  const sql = readFileSync(join(dir, last), "utf8");
  const from = sql.search(re);
  return sql.slice(from, sql.indexOf("$$;", from));
}

describe("自動投稿の AI の枠（DB の関数と TS の値が同じ）", () => {
  it("文の AI: 1 人 月 $9・全体 月 $10・登録して 7 日まで $4.9 の 3 分の 1（ai_budget_check）", () => {
    const sql = latestDefinition("ai_budget_check");
    expect(sql).toContain(`c_auto_user_monthly_usd constant numeric := ${AI_AUTO_USER_MONTHLY_USD};`);
    expect(sql).toContain(`c_auto_global_monthly_usd constant numeric := ${AI_AUTO_GLOBAL_MONTHLY_USD};`);
    expect(sql).toContain("c_auto_new_user_monthly_usd constant numeric := 4.9 / 3;");
    expect(AI_AUTO_NEW_USER_MONTHLY_USD).toBeCloseTo(4.9 / 3, 10);
    // 1 人の枠を上げても、登録して 7 日までの 1 人の枠は 1 人の枠の 3 分の 1 にしない
    expect(sql).not.toContain("v_user_cap / 3");
  });

  it("画像: 1 人 月 62 枚・登録して 7 日まで 10 枚（ai_image_quota）・全体 月 $4（reserve_ai_images）", () => {
    const quota = latestDefinition("ai_image_quota");
    expect(quota).toContain(`c_user_monthly_images constant integer := case when p_auto then ${AUTO_PHOTO_LIMITS.userMonthlyImages} else 20 end;`);
    expect(quota).toContain(`c_new_user_monthly_images constant integer := case when p_auto then ${AUTO_PHOTO_LIMITS.newUserMonthlyImages} else 3 end;`);
    expect(latestDefinition("reserve_ai_images")).toContain(`c_global_monthly_usd constant numeric := case when p_auto then ${AUTO_PHOTO_LIMITS.globalMonthlyUsd} else 6.66 end;`);
  });

  it("全体の枠は 1 人の枠より小さくしない（画像は 1 枚 約 $0.034 で数える）", () => {
    expect(AI_AUTO_GLOBAL_MONTHLY_USD).toBeGreaterThanOrEqual(AI_AUTO_USER_MONTHLY_USD);
    expect(AUTO_PHOTO_LIMITS.globalMonthlyUsd).toBeGreaterThanOrEqual(AUTO_PHOTO_LIMITS.userMonthlyImages * 0.034);
  });
});
