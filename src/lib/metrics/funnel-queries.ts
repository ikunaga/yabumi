import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { sumReactions } from "@/lib/metrics/funnel";
import { addDays } from "@/lib/time";

// ファネルの図（src/lib/metrics/funnel.ts）の「興味を持つ」と「続ける」の数を読む。読むだけ（DB の変更なし。RLS で本人の分だけ）

const CHUNK = 200;

// 期間に送った投稿（日本時間の送った日が、今日で終わる days 日の中。閲覧数の数え方 metrics_period_totals と同じ）の反応の合計。
// 配信先ごとに、いちばん新しい日（day_index が最大）の数字を使う。手で入れた note・Substack の反応も足す。
// 反応の数字が 1 つもなければ null（「SNS をつなぐと出ます」。0 とは分ける）
export async function loadPeriodReactions(supabase: SupabaseClient<Database>, projectId: string, today: string, days: number): Promise<number | null> {
  const from = addDays(today, -(days - 1));
  // 日本時間の from 0:00（UTC では前の日の 15:00）から
  const since = new Date(`${from}T00:00:00+09:00`).toISOString();
  const { data: targets, error } = await supabase
    .from("post_targets")
    .select("id, posts!inner(project_id)")
    .eq("posts.project_id", projectId)
    .not("published_at", "is", null)
    .gte("published_at", since);
  if (error) throw error;
  const ids = (targets ?? []).map((t) => t.id);
  if (!ids.length) return null;

  const latest = new Map<string, { day: number; values: Record<string, unknown> }>();
  const manual: number[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    const [{ data: metrics, error: e1 }, { data: hand, error: e2 }] = await Promise.all([
      supabase.from("post_metrics").select("post_target_id, day_index, values").in("post_target_id", part),
      supabase.from("manual_post_metrics").select("reactions").in("post_target_id", part),
    ]);
    if (e1) throw e1;
    if (e2) throw e2;
    for (const m of metrics ?? []) {
      const cur = latest.get(m.post_target_id);
      if (!cur || m.day_index > cur.day) latest.set(m.post_target_id, { day: m.day_index, values: (m.values ?? {}) as Record<string, unknown> });
    }
    for (const h of hand ?? []) if (typeof h.reactions === "number") manual.push(h.reactions);
  }
  return sumReactions(
    [...latest.values()].map((l) => l.values),
    manual,
  );
}

// RevenueCat の続いている定期購入（いちばん新しい日の active_subscriptions）。つないでいない・数字がなければ null
export async function loadActiveSubscriptions(supabase: SupabaseClient<Database>, projectId: string): Promise<number | null> {
  const { data, error } = await supabase.from("store_daily").select("values").eq("project_id", projectId).eq("source", "revenuecat").order("day", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  const n = (data?.values as Record<string, unknown> | null)?.active_subscriptions;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null;
}
