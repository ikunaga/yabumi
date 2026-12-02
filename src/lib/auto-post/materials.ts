import type { SupabaseClient } from "@supabase/supabase-js";
import type { RoundProposal } from "@/lib/ai/format-round-ai";
import { proposeRound, SERIES_ROUND_BUDGET_MS, SeriesRoundFailed } from "./series-round";
import { budgeted } from "@/lib/ai/budget";
import { callAutoSeriesRound, type callFormatRound } from "@/lib/ai/anthropic";
import type { PlanData } from "@/lib/plan/schema";
import { listRounds } from "@/lib/post-formats/rounds";
import { X_FIXED_BODY, aiVars, fixedBodySeries, isSeries, readPlanVars, roundTitle, seriesForPlan, undecidedPlanVars, usedRoundKeys, varModesChanged } from "@/lib/post-formats/series";
import { fillFormat, formatTagsFor, unfilledSlots } from "@/lib/post-formats/schema";
import { seriesLength } from "./series-length";
import { getFormat } from "@/lib/post-formats/store";
import type { SnsKey } from "@/lib/sns";
import type { Database } from "@/lib/supabase/database.types";
import type { AutoPlan, AutoRunReason } from "./types";
import { defaultTagsFor, readDefaultHashtags } from "@/lib/projects/default-hashtags";

// 自動の回の材料を選ぶ（docs/design/auto-post.md の 2.1）。サーバーの権限で読むので、必ずプロジェクトと持ち主で絞る

type Db = SupabaseClient<Database>;

export type Material = {
  // AI に渡す材料（<material> の中身）
  text: string;
  // 画面に出す短い名前（通知には出さない）
  label: string;
  // 使った材料（auto_runs.material_ref）
  ref: Record<string, string | number | null>;
  // 本文に入れてよい URL（行き先）
  allowedUrls: string[];
  // 投稿に写すメモの画像（ネタ帳）
  noteIds?: string[];
  // シリーズは AI で文を作らず、型に入れた文をそのまま使う（SNS ごとに同じ文。タグはフォーマットの毎回付けるタグ）
  fixedTexts?: Partial<Record<SnsKey, string>>;
  fixedTags?: Partial<Record<SnsKey, string[]>>;
  // fixedBody: 本文が毎回同じシリーズ（前の投稿と似ているかを本文で見ない。重なりは変数の言葉で、案を選ぶときに見ている）
  // values: その回の変数の言葉（どこにも出ない変数・「毎回同じ言葉」を含む。記録と画像に使う）
  series?: { formatId: string; values: Record<string, string>; fixedBody?: boolean };
};

export type NoMaterial = { none: true; reason: AutoRunReason; detail: string };

// 前の回で使った材料（新しい順。作り終えた回と、作っている途中・予約中の回）
export type PastRef = Record<string, unknown>;

const DAY = 86_400_000;
const jstDate = (d: Date) => new Date(d.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
const clip = (s: string, n: number) => ([...s].length > n ? `${[...s].slice(0, n).join("")}…` : s);

// ネタ帳のメモ: 使っていないメモの古い順（写真つきを先にする選び方も）。ほかの回が使う予定のメモは除く
async function pickNote(admin: Db, plan: AutoPlan & { ownerId: string }, past: PastRef[]): Promise<Material | NoMaterial> {
  const taken = new Set(past.map((r) => r.note_id).filter((v): v is string => typeof v === "string"));
  const { data: notes, error } = await admin
    .from("idea_notes")
    .select("id, body, created_at")
    .eq("project_id", plan.projectId)
    .eq("owner_id", plan.ownerId)
    .is("used_at", null)
    .order("created_at")
    .limit(100);
  if (error) throw error;
  const free = notes.filter((n) => !taken.has(n.id) && n.body.trim());
  if (!free.length) return { none: true, reason: "no_material", detail: "使っていないメモがありません" };
  const { data: photos } = await admin.from("media_files").select("note_id").in("note_id", free.map((n) => n.id)).eq("kind", "image");
  const withPhoto = new Set((photos ?? []).map((p) => p.note_id));
  const note = plan.materials.note_order === "photo_first" ? (free.find((n) => withPhoto.has(n.id)) ?? free[0]) : free[0];
  const photo = withPhoto.has(note.id);
  return {
    text: `種類: ネタ帳のメモ（利用者が生活の中で書き留めたこと。書かれていないできごと・感想・数字は加えない）\n写真: ${photo ? "あり（投稿に添える。写っているものは見えていないので書かない）" : "なし"}\nメモ:\n${note.body.trim()}`,
    label: `メモ: ${clip(note.body.trim().replace(/\s+/g, " "), 20)}`,
    ref: { note_id: note.id },
    allowedUrls: [],
    noteIds: [note.id],
  };
}

// 商品・サービスの紹介: 行き先を順に回す（前の回の次）。切り口（悩み）は前の回と変えさせる
async function pickDestination(admin: Db, plan: AutoPlan & { ownerId: string }, past: PastRef[]): Promise<Material | NoMaterial> {
  let q = admin.from("project_destinations").select("id, kind, label, url").eq("project_id", plan.projectId).eq("owner_id", plan.ownerId).order("position");
  if (plan.materials.destination_ids?.length) q = q.in("id", plan.materials.destination_ids);
  const { data, error } = await q;
  if (error) throw error;
  if (!data.length) return { none: true, reason: "no_material", detail: "リンク先の URL がありません" };
  const lastId = past.find((r) => typeof r.destination_id === "string")?.destination_id;
  const i = data.findIndex((d) => d.id === lastId);
  const d = data[(i + 1) % data.length];
  const lastConcern = past.find((r) => typeof r.concern === "string")?.concern;
  return {
    text: [
      "種類: 商品・サービスの紹介（プロジェクトの説明・届けたい相手・アカウント設計に書かれたことだけで、このリンク先を紹介する）",
      `リンク先: ${d.label}`,
      `使ってよい URL: ${d.url}`,
      lastConcern && lastConcern !== "none" ? `前の投稿の切り口は「${lastConcern}」でした。今回は別の悩みや望みから書く` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    label: `リンク先: ${clip(d.label, 20)}`,
    ref: { destination_id: d.id },
    allowedUrls: [d.url],
  };
}

// 柱ごとの定番: 送る SNS に付いた柱を順に回す
function pickPillar(plan: AutoPlan, planData: PlanData, past: PastRef[]): Material | NoMaterial {
  const sns = Object.keys(plan.targets) as SnsKey[];
  const pillars = planData.pillars.items.filter((p) => p.name.trim() && (p.sns.length === 0 || p.sns.some((s) => sns.includes(s))));
  if (!pillars.length) return { none: true, reason: "no_material", detail: "アカウントの方針で、投稿のテーマが決まっていません" };
  const last = past.find((r) => typeof r.pillar === "string")?.pillar;
  const i = pillars.findIndex((p) => p.name === last);
  const p = pillars[(i + 1) % pillars.length];
  return {
    text: `種類: 柱ごとの定番（いつ出しても古くならない話。なぜこれを始めたか・届けたい相手の困りごと・使い方や選び方のコツ・よく聞かれることなど。紹介文と設計に書かれていない商品・機能・実績は書かない）\n柱: ${p.name}${p.example.trim() ? `\n柱の例（話題を示すだけ。文はまねない）: ${p.example.trim()}` : ""}`,
    label: `柱: ${clip(p.name, 20)}`,
    ref: { pillar: p.name },
    allowedUrls: [],
  };
}

// お知らせ・季節: 送る日（日本時間）と次の日の予定。1 つの予定は 2 回まで。なければ季節のあいさつ（飛ばす設定なら飛ばす）
async function pickEvent(admin: Db, plan: AutoPlan & { ownerId: string }, past: PastRef[], dueAt: Date): Promise<Material | NoMaterial> {
  const day = jstDate(dueAt);
  const next = jstDate(new Date(dueAt.getTime() + DAY));
  const { data, error } = await admin
    .from("project_events")
    .select("id, on_date, body")
    .eq("project_id", plan.projectId)
    .eq("owner_id", plan.ownerId)
    .gte("on_date", day)
    .lte("on_date", next)
    .order("on_date");
  if (error) throw error;
  const used = (id: string) => past.filter((r) => r.event_id === id).length;
  const e = data.find((x) => used(x.id) < 2);
  if (e) {
    const when = e.on_date === day ? "今日" : "明日";
    return {
      text: `種類: お知らせ（利用者が書いた予定。書かれていない値段・時間・内容は加えない）\n日付: ${e.on_date}（送る日から見て${when}）\n予定: ${e.body.trim()}`,
      label: `予定: ${clip(e.body.trim(), 20)}`,
      ref: { event_id: e.id },
      allowedUrls: [],
    };
  }
  if (plan.materials.skip_if_empty) return { none: true, reason: "no_material", detail: "この日の予定がありません" };
  const month = Number(day.slice(5, 7));
  return {
    text: `種類: 季節のあいさつ（${month} 月。季節そのもの〈気温・旬・行事の一般的なこと〉を、商品・サービスに無理なくつなげる。特定の日付の催し・割引・新商品は作らない）`,
    label: `季節: ${month} 月`,
    ref: { season: month },
    allowedUrls: [],
  };
}

// シリーズ: 次の回の変数の言葉を AI に出させ（用途は自動の投稿の枠。見本のときは auto_post_sample で、本番の 1 日 10 回に数えない）、型に入れる（docs/design/format-series.md の 1.2）。
// 「自分で入れる」変数は、回し方で決めた決め方（毎回同じ言葉 / AI に考えてもらう）で入れる。
// フォーマットの変数が保存のときから変わった・決め方のない変数がある回し方は、作らずに止めて知らせる（format_changed。黙って空のまま送らない）
// linkSuffix: SNS ごとに本文の最後に付く文（X のリンク。x-link.ts）。変数の言葉は、これとタグの行を含めて字数に収まるように選ばせる（2026-11-30）
async function pickSeries(
  admin: Db,
  plan: AutoPlan & { ownerId: string },
  planData: PlanData,
  project: ProjectRow,
  deps: MaterialDeps,
  purpose: MaterialPurpose,
  linkSuffix: Partial<Record<SnsKey, string>>,
): Promise<Material | NoMaterial> {
  const formatId = plan.materials.format_id;
  const format = formatId ? await getFormat(admin, plan.projectId, formatId) : null;
  if (!format) return { none: true, reason: "no_material", detail: "シリーズのフォーマットが見つかりません" };
  const choices = readPlanVars(plan.materials.format_vars);
  // format_var_modes がない回し方は、変数の仕組みより前に保存したもの（決め方のない変数がなければ、そのまま動かす）
  const savedModes = plan.materials.format_var_modes;
  if ((savedModes !== undefined && varModesChanged(savedModes, format.series)) || undecidedPlanVars(format.series, choices).length)
    return { none: true, reason: "format_changed", detail: "フォーマットの変数が変わりました。「編集」で、変数の決め方を選び直してください" };
  const { series, fixed } = seriesForPlan(format.series, choices);
  if (!isSeries(series)) return { none: true, reason: "cannot_write", detail: "AI が考える変数がないフォーマットは、自動では書けません" };
  const planFormat = { ...format, series };
  // 本文が毎回同じフォーマットは X に送れない（ウィザードと保存で選べないようにしている。あとからフォーマットを変えたとき）
  const fixedBody = fixedBodySeries(format.body, series);
  if (fixedBody && plan.targets.x) return { none: true, reason: "cannot_write", detail: X_FIXED_BODY };
  const rounds = await listRounds(admin, format.id);
  const used = usedRoundKeys(series, rounds);
  const targetSns = Object.keys(plan.targets) as SnsKey[];
  const defaults = readDefaultHashtags(project.default_hashtags ?? null);
  const tagsFor = (s: SnsKey) => {
    const t = formatTagsFor(format.hashtags, s);
    return t.length ? t : defaultTagsFor(defaults, s);
  };
  const length = seriesLength(format.body, targetSns, tagsFor, linkSuffix, fixed);
  let p: RoundProposal | undefined;
  // 作り直しても字数に収まる案が出ず、いちばん短い案を使ったときの、こえた字数（engine が下書きに回す）
  let overBy: number | undefined;
  if (deps.fakeSeries) {
    // 偽の AI（AUTO_POST_FAKE_AI）: 変数を偽の言葉で埋める。本物の AI（Anthropic）は呼ばない（画面の確かめで外に出ないように。2026-11-21 PM の指摘）
    const n = rounds.length + 1;
    // ui-wording-ignore: 偽の AI の言葉（画面の確かめ用。本番では使わない）
    p = { values: Object.fromEntries(aiVars(series).map((v) => [v.name, `（偽の AI）${v.name} ${n}`])), checks: [] };
  } else {
    const call = budgeted(
      admin,
      purpose === "auto_post_sample" ? { userId: plan.ownerId, purpose: "auto_post_sample", call: "auto_series_round" } : { userId: plan.ownerId, purpose: "auto_post", call: "auto_series_round" },
      deps.callFormatRound ?? callAutoSeriesRound,
    );
    // 使える案が出るまで、決めた回数と時間の内で作り直す（2026-11-28。前は 1 回で諦めて回を飛ばしていた）
    const r = await proposeRound(
      {
        project: { name: project.name, description: project.description, targetAudience: project.target_audience, productType: project.product_type },
        plan: planData,
        format: planFormat,
        rounds,
        fixed,
        used,
        length,
      },
      call,
      { now: deps.now, budgetMs: deps.seriesUntil !== undefined ? Math.min(SERIES_ROUND_BUDGET_MS, deps.seriesUntil - (deps.now ?? Date.now)()) : undefined },
    );
    const log = { planId: plan.id, formatId: format.id, ok: r.ok, attempts: r.attempts.length, detail: r.attempts.map((a) => ({ stop: a.stop, model: a.model, dropped: a.dropped, ms: a.ms, error: a.error })) };
    if (!r.ok) {
      console.error("[auto-post] シリーズの次の投稿の案を出せませんでした", JSON.stringify(log));
      // 本番の回は、飛ばさずに投げる。ジョブが「作れなかった回」にして、送る時刻まで間があれば次のジョブ（5〜10 分後）でやり直す（engine.ts の makeDueRuns）。
      // 見本は、その場で理由を返す
      if (purpose === "auto_post") throw new SeriesRoundFailed(r.detail);
      return { none: true, reason: "cannot_write", detail: r.detail };
    }
    if (r.attempts.length > 1) console.warn("[auto-post] シリーズの案を作り直しました", JSON.stringify(log));
    p = r.proposal;
    overBy = r.overBy;
  }
  // 変数の中身は、広く知られた作品・ものごとの一般的な事実だけ（format-series.md の 4.）。「確かめてほしいところ」の数は記録だけ残し、送る前は AI っぽさチェックに任せる
  if (!p) return { none: true, reason: "cannot_write", detail: "前と重ならない次の投稿の案を出せませんでした" };
  const values = { ...fixed, ...p.values };
  // 言葉の入らない変数があれば、本文に【名前】が残る（書き加えるところ）。黙って送らずに、書けなかった回にする
  // （本文の【】は、フォーマットの飾りとして利用者が書いたものもあるので、checks.ts では数えない。2026-11-23）
  const unfilled = unfilledSlots(format.body, values);
  if (unfilled.length) return { none: true, reason: "cannot_write", detail: `フォーマットの変数 ${unfilled.map((n) => `{${n}}`).join("・")} に言葉が入りませんでした` };
  const text = fillFormat(format.body, values);
  const sns = Object.keys(plan.targets) as SnsKey[];
  const title = roundTitle(series, values) || Object.values(p.values).join("・");
  return {
    text: `シリーズ「${format.name}」の次の投稿`,
    label: `シリーズ: ${clip(title, 20)}`,
    ref: { format_id: format.id, answer: title.slice(0, 100), checks: p.checks.length, ...(overBy ? { over_by: overBy } : {}) },
    allowedUrls: [],
    fixedTexts: Object.fromEntries(sns.map((s) => [s, text])),
    fixedTags: Object.fromEntries(sns.map((s) => [s, formatTagsFor(format.hashtags, s)])),
    series: { formatId: format.id, values, fixedBody },
  };
}

// default_hashtags: プロジェクトの「いつものタグ」（20261117100000。どの使い道の回にも付ける）
export type ProjectRow = { name: string; description: string | null; target_audience: string | null; product_type: string | null; default_hashtags?: unknown };
// fakeSeries: 偽の AI のとき、シリーズの空欄を偽の言葉で埋める（本物の AI を呼ばない）
// now: シリーズの作り直しの時間を測る時計（テストで差し替える）
// seriesUntil: シリーズの案の作り直しを、この時刻（ミリ秒）までにする（ジョブの関数の時間の上限から決める。engine.ts の makeDueRuns）
export type MaterialDeps = { callFormatRound?: typeof callFormatRound; fakeSeries?: boolean; now?: () => number; seriesUntil?: number };
// 材料を選ぶときの AI の用途（本番の回は auto_post、見本は auto_post_sample。2026-11-21 のセキュリティ確認の M1）
export type MaterialPurpose = "auto_post" | "auto_post_sample";

export async function pickMaterial(
  admin: Db,
  args: { plan: AutoPlan & { ownerId: string }; planData: PlanData; project: ProjectRow; past: PastRef[]; dueAt: Date; purpose?: MaterialPurpose; linkSuffix?: Partial<Record<SnsKey, string>> },
  deps: MaterialDeps = {},
): Promise<Material | NoMaterial> {
  const m = await pickByKind(admin, args, deps);
  if (isNoMaterial(m)) return m;
  // 本文とは別に付けるタグ: SNS ごとに、シリーズのフォーマットのタグ → なければプロジェクトのいつものタグ（2026-11-17。タグのない SNS は持たない）
  const defaults = readDefaultHashtags(args.project.default_hashtags ?? null);
  const fixedTags: Partial<Record<SnsKey, string[]>> = {};
  for (const s of Object.keys(args.plan.targets) as SnsKey[]) {
    const tags = m.fixedTags?.[s]?.length ? m.fixedTags[s]! : defaultTagsFor(defaults, s);
    if (tags.length) fixedTags[s] = tags;
  }
  return { ...m, fixedTags };
}

function pickByKind(
  admin: Db,
  args: { plan: AutoPlan & { ownerId: string }; planData: PlanData; project: ProjectRow; past: PastRef[]; dueAt: Date; purpose?: MaterialPurpose; linkSuffix?: Partial<Record<SnsKey, string>> },
  deps: MaterialDeps,
): Promise<Material | NoMaterial> | Material | NoMaterial {
  switch (args.plan.kind) {
    case "notes":
      return pickNote(admin, args.plan, args.past);
    case "product":
      return pickDestination(admin, args.plan, args.past);
    case "pillars":
      return pickPillar(args.plan, args.planData, args.past);
    case "events":
      return pickEvent(admin, args.plan, args.past, args.dueAt);
    case "series":
      return pickSeries(admin, args.plan, args.planData, args.project, deps, args.purpose ?? "auto_post", args.linkSuffix ?? {});
    default:
      // 伸びた投稿の言い直し・開発の進みは段階 B
      return { none: true, reason: "no_material", detail: "この使い道は、まだ自動では回せません" };
  }
}

export const isNoMaterial = (m: Material | NoMaterial): m is NoMaterial => "none" in m;
