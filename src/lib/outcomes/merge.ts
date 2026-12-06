import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Daily } from "@/lib/overview/numbers";
import { OUTCOME_API_TYPES, type OutcomeApiType } from "./api-rules";

// 成果の数え方（docs/design/outcome-api.md の 5.2。2026-12-06 PM の了承）:
// - 種類ごとに「自動」（API で 1 件でも届いたことがある）か「手で記録」のどちらか一方だけを数える
// - 成果の合計（KPI の「成果」・日ごとのグラフ・ファネルの「行動する」）は、手で記録した分（自動の種類を除く）と、API の signup
// - subscribe（有料の会員になった）は合計に足さない（申し込んだ人が有料になると、同じ人を 2 回数えるため）。別に出す

export type ManualOutcomeRow = { day: string; action: string; count: number };
export type ApiOutcomeRow = { day: string; event_type: string; count: number };

export type OutcomeData = {
  // API で届いたことがある種類（手で入れる欄では選べない）
  autoTypes: OutcomeApiType[];
  // 成果の合計の日ごと（記録のない日は入らない）
  combined: Daily[];
  // API で届いた分の、種類ごとの日ごと
  api: Record<OutcomeApiType, Daily[]>;
  // 合計を数え始めた日（いちばん古い記録の日）。なければ null
  firstDay: string | null;
};

const byDay = (rows: { day: string; count: number }[]): Daily[] =>
  Object.entries(rows.reduce<Record<string, number>>((m, r) => ({ ...m, [r.day]: (m[r.day] ?? 0) + r.count }), {}))
    .map(([day, value]) => ({ day, value }))
    .sort((a, b) => a.day.localeCompare(b.day));

export function mergeOutcomes(manual: ManualOutcomeRow[], api: ApiOutcomeRow[], autoTypes: readonly string[], firstDays: { manual: { day: string; action: string }[]; api: { day: string; event_type: string }[] }): Omit<OutcomeData, "autoTypes"> {
  const auto = new Set(autoTypes);
  const counted = [...manual.filter((r) => !auto.has(r.action)), ...api.filter((r) => r.event_type === "signup")];
  const first = [...firstDays.manual.filter((r) => !auto.has(r.action)).map((r) => r.day), ...firstDays.api.filter((r) => r.event_type === "signup").map((r) => r.day)].sort()[0] ?? null;
  return {
    combined: byDay(counted),
    api: Object.fromEntries(OUTCOME_API_TYPES.map((t) => [t, byDay(api.filter((r) => r.event_type === t))])) as Record<OutcomeApiType, Daily[]>,
    firstDay: first,
  };
}

// from 以降（日本時間の日）の成果を読む。どれも本人だけが読める表から（RLS）
export async function loadOutcomeData(supabase: SupabaseClient<Database>, projectId: string, from: string): Promise<OutcomeData> {
  const [manual, api, autoRows, firstDays] = await Promise.all([
    supabase.from("project_outcomes_daily").select("day, action, count").eq("project_id", projectId).gte("day", from),
    supabase.from("outcome_events_daily").select("day, event_type, count").eq("project_id", projectId).gte("day", from),
    // 届いたことがある種類（期間によらない。種類は 2 つなので、種類ごとに 1 行だけ見る）
    Promise.all(OUTCOME_API_TYPES.map((t) => supabase.from("outcome_events_daily").select("event_type").eq("project_id", projectId).eq("event_type", t).limit(1))),
    // 種類ごとのいちばん古い日（比べられるかを決める）
    supabase.rpc("outcome_first_days", { p_project_id: projectId }),
  ]);
  if (manual.error) throw manual.error;
  if (api.error) throw api.error;
  for (const r of autoRows) if (r.error) throw r.error;
  if (firstDays.error) throw firstDays.error;
  const autoTypes = OUTCOME_API_TYPES.filter((_, i) => (autoRows[i].data ?? []).length > 0);
  const firsts = firstDays.data ?? [];
  return {
    autoTypes,
    ...mergeOutcomes(manual.data ?? [], api.data ?? [], autoTypes, {
      manual: firsts.filter((r) => r.source === "manual").map((r) => ({ day: r.day, action: r.kind })),
      api: firsts.filter((r) => r.source === "api").map((r) => ({ day: r.day, event_type: r.kind })),
    }),
  };
}
