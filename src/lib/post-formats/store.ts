import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { cleanFormatImage, readFormatImage, type FormatImage } from "./image";
import { z } from "zod";
import { cleanSeries, okVarName, seriesProblem, MAX_FORMAT_VARS, type FormatSeries } from "./series";
import { MAX_POST_FORMATS, MAX_POST_FORMATS_PER_USER, formatInputSchema, readFormatHashtags, readFormatSns, type PostFormat, type PostFormatInput } from "./schema";

// 投稿のフォーマットの読み書き（利用者の権限のクライアントで。RLS で本人のものだけ。20261110120000_post_formats）

type Db = SupabaseClient<Database>;

export class FormatError extends Error {
  constructor(readonly userMessage: string) {
    super(userMessage);
    this.name = "FormatError";
  }
}

const FAILED = "保存できませんでした。時間をおいてもう一度お試しください。";
const NOT_FOUND = "フォーマットが見つかりません。画面を読み込み直してください。";
const COLUMNS = "id, name, purpose, body, example, pillar, hashtags, series, image, sns";

type Row = Omit<PostFormat, "hashtags" | "series" | "image" | "sns"> & { hashtags: unknown; series: unknown; image: unknown; sns: unknown };
// 本文・画像の設定に書いてあるのに一覧にない名前は「自分で入れる」変数として足す（古い形の行・保存の前の行も同じに読む）
const toFormat = (r: Row): PostFormat => {
  const image = readFormatImage(r.image);
  return { ...r, hashtags: readFormatHashtags(r.hashtags), series: cleanSeries(r.series, { body: r.body, image }), image, sns: readFormatSns(r.sns) };
};

// series は保存する形にそろえて必ず入れる。本文・画像の設定に書いた {名前} は、一覧になければ「自分で入れる」変数として足す（変数が 0 なら {}）。
// image も同じく必ず入れる（渡さなければ {}。画像なし）。型の文にない穴を使っていれば断る（docs/design/format-image.md の 5.1）
export function checkFormat(input: unknown): Omit<PostFormatInput, "series" | "image"> & { series: FormatSeries; image: FormatImage | Record<string, never> } {
  const p = formatInputSchema.safeParse(input);
  if (!p.success) throw new FormatError(p.error.issues[0]?.message ?? "入力の形式が正しくありません。");
  const series = cleanSeries(p.data.series, { body: p.data.body, image: readFormatImage(p.data.image) });
  const problem = seriesProblem(series);
  if (problem) throw new FormatError(problem);
  const img = cleanFormatImage(p.data.image, series);
  if (img.problem) throw new FormatError(img.problem);
  return { ...p.data, series: series.vars.length ? series : ({} as FormatSeries), image: img.image ?? {} };
}

export async function listFormats(db: Db, projectId: string): Promise<PostFormat[]> {
  const { data, error } = await db.from("post_formats").select(COLUMNS).eq("project_id", projectId).order("position").order("created_at");
  if (error) throw error;
  return (data ?? []).map(toFormat);
}

// 1 つ読む（本人の、このプロジェクトのものだけ）。なければ null
export async function getFormat(db: Db, projectId: string, id: string): Promise<PostFormat | null> {
  const { data } = await db.from("post_formats").select(COLUMNS).eq("project_id", projectId).eq("id", id).maybeSingle();
  return data ? toFormat(data) : null;
}

// 足す（並びはいちばん後ろ）。上限は DB が数える（同時に足しても超えない）
export async function addFormat(db: Db, projectId: string, input: unknown): Promise<string> {
  const v = checkFormat(input);
  const { data: last } = await db.from("post_formats").select("position").eq("project_id", projectId).order("position", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await db
    .from("post_formats")
    .insert({ project_id: projectId, ...v, position: Math.min(100, (last?.position ?? -1) + 1) })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23514" && error.message.includes("1 人")) throw new FormatError(`フォーマットは 1 人 ${MAX_POST_FORMATS_PER_USER} 個までです（ほかのプロジェクトの分も数えます）。使わないものを削除してから追加してください。`);
    if (error.code === "23514" && error.message.includes("プロジェクト")) throw new FormatError(`フォーマットは 1 つのプロジェクトに ${MAX_POST_FORMATS} 個までです。使わないものを削除してから追加してください。`);
    if (error.code === "42501") throw new FormatError(NOT_FOUND);
    throw new FormatError(FAILED);
  }
  return data.id;
}

export async function updateFormat(db: Db, projectId: string, id: string, input: unknown): Promise<void> {
  const { sns, ...rest } = checkFormat(input);
  // 送り先の欄のない古い画面から来たときは、送り先を変えない（空で上書きしない）
  const v = input && typeof input === "object" && "sns" in input ? { ...rest, sns } : rest;
  const { data, error } = await db.from("post_formats").update(v).eq("project_id", projectId).eq("id", id).select("id");
  if (error) throw new FormatError(FAILED);
  if (!data?.length) throw new FormatError(NOT_FOUND);
}

// 変数の名前を変えた組（開いたときの名前 → いまの名前）。12 組まで。DB の rename_format_vars でも同じことを確かめる
const renamesSchema = z
  .array(z.object({ from: z.string().refine((n) => okVarName(n) && n.trim() === n), to: z.string().refine((n) => okVarName(n) && n.trim() === n) }).refine((r) => r.from !== r.to))
  .max(MAX_FORMAT_VARS)
  .refine((rs) => new Set(rs.map((r) => r.from)).size === rs.length && new Set(rs.map((r) => r.to)).size === rs.length);
export const RENAME_FAILED = "フォーマットは保存しました。前の投稿で使った言葉に、新しい名前を反映できませんでした。もう一度「保存する」を押してください。";

// 名前を変えた変数の、記録の言葉と自動投稿の回し方の決め方を付け替える（フォーマットを保存したあとに呼ぶ。
// 20261204110000_rename_format_vars。持ち主の確かめと付け替えは DB の関数が 1 つのトランザクションで行う）
export async function renameFormatVars(db: Db, id: string, renames: unknown): Promise<void> {
  const p = renamesSchema.safeParse(renames ?? []);
  if (!p.success) throw new FormatError("入力の形式が正しくありません。");
  if (!p.data.length) return;
  const { error } = await db.rpc("rename_format_vars", { p_format_id: id, p_renames: p.data });
  if (error) {
    console.error("[post-formats] rename_format_vars", error.code, error.message);
    throw new FormatError(RENAME_FAILED);
  }
}

export async function deleteFormat(db: Db, projectId: string, id: string): Promise<void> {
  const { data, error } = await db.from("post_formats").delete().eq("project_id", projectId).eq("id", id).select("id");
  if (error) throw new FormatError(FAILED);
  if (!data?.length) throw new FormatError(NOT_FOUND);
}
