import type { SupabaseClient } from "@supabase/supabase-js";
import { AI_AUTO_NEW_USER_MONTHLY_USD, AI_AUTO_USER_MONTHLY_USD, AUTO_AI_PURPOSES } from "@/lib/ai/budget";
import type { Database } from "@/lib/supabase/database.types";

// 自動投稿の AI の枠（2026-12-27 本番の ddy: 画像の枠 31 枚を 12/23 に、文の AI の枠 $4.9 を 12/26 に使い切り、
// 画像なしの下書き〈理由は image_failed〉と、黙って飛ばした回〈理由は error〉になった。利用者には何も知らされなかった）。
// - 枠で断られた回は、理由を ai_limit にし、いつまた使えるか（来月 1 日）を書く（quotaDetail）
// - 使い切ったとき・残りが少なくなったとき（QUOTA_LOW_RUNS 回分）に、自動投稿の知らせ（スマホの通知とメール）で月に 1 回知らせる（collectQuotaNotices）
// 枠の値の正は DB の関数（ai_budget_check・ai_image_quota）。TS の値（budget.ts の AI_AUTO_USER_MONTHLY_USD・photo.ts の AUTO_PHOTO_LIMITS）は
// 同じ値にそろえ、tests/auto-post-limits.test.ts が見張る。値を変えるときは、その 2 か所と、DB の関数を定義し直すマイグレーションを 1 つ足す

type Db = SupabaseClient<Database>;

// 残りがこの回数分以下になったら知らせる
export const QUOTA_LOW_RUNS = 2;
// 1 回の自動投稿で使う文の AI の見込み（米ドル）。文を作る・送る前の確認・画像の場面を合わせた額。
// 2026-12 の本番（ddy）の実績が 35 回で $4.73（1 回 約 $0.135）だったので、少し多めにする。確かめる AI のモデルを変えたら見直す
export const AUTO_RUN_TEXT_USD = 0.14;

export type QuotaScope = "text" | "image";

const JST_MS = 9 * 3_600_000;

// 来月 1 日（日本時間）。年をまたぐときは年を付ける（12 月なら「2027/1/1」、11 月なら「12/1」。docs/design/ui-words.md の nenmatagi）
export function nextMonthStartLabel(now: Date): string {
  const j = new Date(now.getTime() + JST_MS);
  const m = j.getUTCMonth() + 2;
  return m > 12 ? `${j.getUTCFullYear() + 1}/1/1` : `${m}/1`;
}

// 今月（日本時間）の「2026-12」。知らせを月に 1 回にする鍵
export function jstMonthKey(now: Date): string {
  const j = new Date(now.getTime() + JST_MS);
  return `${j.getUTCFullYear()}-${String(j.getUTCMonth() + 1).padStart(2, "0")}`;
}

// 今月の始まり（日本時間の 1 日 0:00）
export function jstMonthStart(now: Date): Date {
  const j = new Date(now.getTime() + JST_MS);
  return new Date(Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), 1) - JST_MS);
}

// "2026-12-30" → "12/30"
const monthDay = (ymd: string) => {
  const [, m, d] = ymd.slice(0, 10).split("-").map(Number);
  return m && d ? `${m}/${d}` : null;
};

// いつから何をするか。利用者がすることではなく、yabumi が自動で戻すことを書く（「また使えます」「つくれます」とは書かない: docs/design/ui-words.md の matatsukae・2026-12-27 ja-copy-reviewer）
const resumeText = (scope: QuotaScope) => (scope === "image" ? "また画像を付けて送ります" : "また自動でつくって送ります");

// 枠で断られた理由の文（回の reason_detail・画面・知らせに出す）。status は、文の AI なら reserve_ai_usage、画像なら reserve_ai_images の返す理由。
// 枠ではない断り（運営者が止めている auto_post_hold・知らない理由）は null（呼ぶ側が、これまでどおりに扱う）。
// 画面では「枠」と書かず「AI を使える量」「AI で画像をつくれる量」と書く（docs/design/ui-words.md の waku・gazoai）
export function quotaDetail(scope: QuotaScope, status: string | undefined, now: Date, newUntil?: string | null): string | null {
  const image = scope === "image";
  const again = resumeText(scope);
  const next = nextMonthStartLabel(now);
  switch (status) {
    case "user_limit":
      return `${image ? "今月、AI で画像をつくれる量を使い切りました" : "今月、自動投稿で AI を使える量を使い切りました"}。${next} から、${again}`;
    case "global_limit":
      return `yabumi を使う人みんなで、今月 AI を使える量を使い切りました。${next} から、${again}`;
    case "new_user_limit":
    case "new_global_limit":
    case "new_users_limit": {
      const from = newUntil ? monthDay(newUntil) : null;
      return `登録から 7 日間は、AI を使える量が少なめです。その量を使い切りました。${from ? `${from} から` : "8 日目から"}、${again}`;
    }
    case "daily_limit":
    case "attempt_limit":
      return `${image ? "今日、AI で画像をつくれる回数を使い切りました" : "今日、AI で自動投稿をつくれる回数を使い切りました"}。明日から、${again}`;
    default:
      return null;
  }
}

export type QuotaState = { textUsdLeft: number; textRunsLeft: number; imagesLeft: number };

// その人の今月の残り（文の AI は ai_budget_check と同じ数え方。画像は ai_image_quota の値）
export async function quotaState(admin: Db, ownerId: string, now: Date): Promise<QuotaState> {
  const { data: img, error: e1 } = await admin.rpc("ai_image_quota", { p_owner_id: ownerId, p_auto: true, p_as_of: now.toISOString() });
  if (e1) throw e1;
  const q = img?.[0];
  const imagesLeft = q ? Math.max(0, q.user_monthly_limit - q.user_month_images) : 0;
  // 登録して 7 日までは、文の AI の枠が小さい（ai_budget_check の v_new_user_cap）
  const cap = q?.new_until ? AI_AUTO_NEW_USER_MONTHLY_USD : AI_AUTO_USER_MONTHLY_USD;
  const { data: rows, error: e2 } = await admin
    .from("ai_usage")
    .select("cost_usd")
    .eq("owner_id", ownerId)
    .in("purpose", [...AUTO_AI_PURPOSES])
    .gte("created_at", jstMonthStart(now).toISOString());
  if (e2) throw e2;
  const used = (rows ?? []).reduce((s, r) => s + Number(r.cost_usd ?? 0), 0);
  const textUsdLeft = Math.max(0, cap - used);
  return { textUsdLeft, textRunsLeft: Math.floor(textUsdLeft / AUTO_RUN_TEXT_USD), imagesLeft };
}

// 知らせ: 使い切った（auto_quota）・残りわずか（auto_quota_low）。プロジェクトごと・月ごと・枠の種類ごとに 1 回（key = "2026-12:text"）
export type QuotaNotice = {
  kind: "auto_quota" | "auto_quota_low";
  scope: QuotaScope;
  ownerId: string;
  projectId: string;
  projectName: string;
  key: string;
  // 使い切った: 断られた回の理由の文（quotaDetail）。残りわずか: 残りの回数・枚数
  detail?: string;
  left?: number;
  // 使い切った: 断られた回（運営者あての知らせに書く）
  runId?: string;
  planId?: string;
};

// 使い切ったことを知らせるのは、断られてから 3 日まで（ジョブが止まっていたあとに、古いものをまとめて送らない）
const RECENT_MS = 3 * 86_400_000;

// 知らせの文（スマホの通知。メールの行も同じ文を使う）。下書きに残った投稿は、予約しないと送られないことを必ず書く
export function quotaPush(n: Pick<QuotaNotice, "kind" | "scope" | "detail" | "left">, now: Date): { title: string; body: string } {
  const back = nextMonthStartLabel(now);
  const image = n.scope === "image";
  if (n.kind === "auto_quota") {
    // 題と同じ「今月、…を使い切りました」は本文で繰り返さず、いつから何をするかだけを書く（全体の上限・7 日まで・1 日の上限は、そのまま書く）
    const detail = n.detail?.startsWith("今月、") ? n.detail.split("。").slice(1).join("。") : n.detail;
    const when = detail?.trim() || `${back} から、${resumeText(n.scope)}`;
    return image
      ? { title: "AI で画像をつくれる量を使い切りました", body: `${when}。それまでの投稿は、画像なしの下書きに残ります。予約しないと送られません。確認して予約してください` }
      : { title: "自動投稿で AI を使える量を使い切りました", body: `${when}。それまで、新しい投稿はつくられません` };
  }
  // 残りわずかのつもりが、もう 0（断られた回はまだない）: 使い切った知らせと同じ文にする
  if (!n.left) return quotaPush({ ...n, kind: "auto_quota", detail: undefined }, now);
  return image
    ? { title: "AI で画像をつくれる量が残りわずかです", body: `今月の画像は、あと ${n.left} 枚です。使い切ると、${back} までの投稿は画像なしの下書きに残ります。予約しないと送られません` }
    : { title: "自動投稿で AI を使える量が残りわずかです", body: `今月 AI でつくれる自動投稿は、あと ${n.left} 本ほどです。使い切ると、${back} まで新しい投稿はつくられません` };
}

type Scope = { ownerIds?: string[] };
const scoped = <Q extends { in: (col: string, v: string[]) => Q }>(q: Q, opts: Scope, col = "owner_id"): Q => (opts.ownerIds ? q.in(col, opts.ownerIds) : q);

// 知らせの候補を集める（送ったかどうかは、送るときに notification_log で確かめる）
export async function collectQuotaNotices(admin: Db, now: Date, opts: Scope = {}): Promise<QuotaNotice[]> {
  const month = jstMonthKey(now);
  const out: QuotaNotice[] = [];
  const seen = new Set<string>();
  const push = (n: QuotaNotice) => {
    const id = `${n.ownerId}:${n.projectId}:${n.kind}:${n.key}`;
    if (seen.has(id)) return;
    seen.add(id);
    out.push(n);
  };

  // 使い切った: 枠で断られた回（文の AI は飛ばした回、画像は下書きに残した回）。今月のものだけ
  const since = new Date(Math.max(now.getTime() - RECENT_MS, jstMonthStart(now).getTime())).toISOString();
  const { data: limited, error: e1 } = await scoped(
    admin.from("auto_runs").select("id, plan_id, owner_id, project_id, status, reason_detail, projects(name)").eq("reason", "ai_limit").in("status", ["skipped", "held"]).gt("updated_at", since),
    opts,
  );
  if (e1) throw e1;
  type LimitedRow = { id: string; plan_id: string; owner_id: string; project_id: string; status: string; reason_detail: string | null; projects: { name: string } | null };
  for (const r of limited as unknown as LimitedRow[]) {
    // 画像の枠は下書きに残した回。画像の場面を書く文の AI の枠で下書きに残した回は、文の AI の枠（理由の文の「画像をつくれ」で見分ける）
    const scope: QuotaScope = r.status === "held" && (r.reason_detail ?? "").includes("画像をつくれ") ? "image" : "text";
    push({ kind: "auto_quota", scope, ownerId: r.owner_id, projectId: r.project_id, projectName: r.projects?.name ?? "", key: `${month}:${scope}`, detail: r.reason_detail ?? undefined, runId: r.id, planId: r.plan_id });
  }

  // 残りわずか: 動いている回し方がある人ごとに数える（画像は、画像を付ける回し方があるプロジェクトだけ）
  const { data: plans, error: e2 } = await scoped(admin.from("auto_plans").select("owner_id, project_id, image, projects(name)").eq("status", "active"), opts);
  if (e2) throw e2;
  type PlanRow = { owner_id: string; project_id: string; image: unknown; projects: { name: string } | null };
  const byOwner = new Map<string, PlanRow[]>();
  for (const p of plans as unknown as PlanRow[]) byOwner.set(p.owner_id, [...(byOwner.get(p.owner_id) ?? []), p]);
  for (const [owner, mine] of byOwner) {
    const state = await quotaState(admin, owner, now);
    const projects = new Map<string, { name: string; image: boolean }>();
    for (const p of mine) {
      const cur = projects.get(p.project_id);
      projects.set(p.project_id, { name: p.projects?.name ?? "", image: (cur?.image ?? false) || !!p.image });
    }
    for (const [projectId, p] of projects) {
      const exhausted = (scope: QuotaScope) => out.some((n) => n.kind === "auto_quota" && n.ownerId === owner && n.projectId === projectId && n.scope === scope);
      if (state.textRunsLeft <= QUOTA_LOW_RUNS && !exhausted("text"))
        push({ kind: "auto_quota_low", scope: "text", ownerId: owner, projectId, projectName: p.name, key: `${month}:text`, left: state.textRunsLeft });
      if (p.image && state.imagesLeft <= QUOTA_LOW_RUNS && !exhausted("image"))
        push({ kind: "auto_quota_low", scope: "image", ownerId: owner, projectId, projectName: p.name, key: `${month}:image`, left: state.imagesLeft });
    }
  }
  return out;
}
