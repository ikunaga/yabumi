import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { InvalidImageError, sanitizeJpeg } from "@/lib/media/jpeg";
import type { Database } from "@/lib/supabase/database.types";
import { isUuid } from "@/lib/uuid";
import { isProjectIconColor, MAX_PROJECT_ICON_BYTES, PROJECT_ICON_BUCKET, PROJECT_ICON_SIZE, projectIconPath } from "./icon";

type Db = SupabaseClient<Database>;

// 利用者に見せる理由つきの失敗
export class ProjectIconError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProjectIconError";
  }
}

// 本人のプロジェクトか（db は利用者のログインのクライアント。RLS で他人のものは読めない）
async function ownProject(db: Db, projectId: string) {
  if (!isUuid(projectId)) return null;
  const { data, error } = await db.from("projects").select("id, owner_id, icon_key").eq("id", projectId).maybeSingle();
  if (error) throw error;
  return data;
}

async function removeFile(admin: Db, path: string) {
  const { error } = await admin.storage.from(PROJECT_ICON_BUCKET).remove([path]);
  // 消しそこねても、毎日の片付け（cleanupProjectIcons）が拾う
  if (error) console.error("[project-icon] 前のアイコンを消せませんでした", error.message);
}

// アイコンの画像を置き換える。画面で 256×256 の JPEG にしたものを受け取り、中身を確かめてメタデータを消してから置く
export async function saveProjectIcon(db: Db, admin: Db, projectId: string, input: Uint8Array): Promise<{ iconKey: string }> {
  const project = await ownProject(db, projectId);
  if (!project) throw new ProjectIconError("プロジェクトが見つかりません");
  if (input.length > MAX_PROJECT_ICON_BYTES) throw new ProjectIconError("画像が大きすぎます。もう一度選んでください");
  let clean;
  try {
    clean = sanitizeJpeg(input);
  } catch (e) {
    if (e instanceof InvalidImageError) throw new ProjectIconError("画像を読めませんでした。別の画像を選んでください");
    throw e;
  }
  if (clean.width !== PROJECT_ICON_SIZE || clean.height !== PROJECT_ICON_SIZE) throw new ProjectIconError("画像を読めませんでした。別の画像を選んでください");

  const iconKey = randomUUID();
  const path = projectIconPath(project.owner_id, project.id, iconKey);
  const { error: upError } = await admin.storage.from(PROJECT_ICON_BUCKET).upload(path, clean.bytes, { contentType: "image/jpeg", upsert: false });
  if (upError) throw upError;
  const { error } = await db.from("projects").update({ icon_key: iconKey }).eq("id", project.id);
  if (error) {
    await removeFile(admin, path);
    throw error;
  }
  if (project.icon_key) await removeFile(admin, projectIconPath(project.owner_id, project.id, project.icon_key));
  return { iconKey };
}

// アイコンの画像を外す（頭文字の丸に戻る）
export async function removeProjectIcon(db: Db, admin: Db, projectId: string): Promise<void> {
  const project = await ownProject(db, projectId);
  if (!project) throw new ProjectIconError("プロジェクトが見つかりません");
  if (!project.icon_key) return;
  const { error } = await db.from("projects").update({ icon_key: null }).eq("id", project.id);
  if (error) throw error;
  await removeFile(admin, projectIconPath(project.owner_id, project.id, project.icon_key));
}

// 頭文字の丸の色（null で ID から決める色に戻す）
export async function setProjectIconColor(db: Db, projectId: string, color: number | null): Promise<void> {
  if (color !== null && !isProjectIconColor(color)) throw new ProjectIconError("色を選び直してください");
  const project = await ownProject(db, projectId);
  if (!project) throw new ProjectIconError("プロジェクトが見つかりません");
  const { error } = await db.from("projects").update({ icon_color: color }).eq("id", project.id);
  if (error) throw error;
}

// 画面に出す画像（route から）。本人のプロジェクトでない・アイコンがないときは null
export async function readProjectIcon(db: Db, admin: Db, projectId: string): Promise<{ bytes: Uint8Array; iconKey: string } | null> {
  const project = await ownProject(db, projectId);
  if (!project?.icon_key) return null;
  const { data, error } = await admin.storage.from(PROJECT_ICON_BUCKET).download(projectIconPath(project.owner_id, project.id, project.icon_key));
  if (error || !data) return null;
  return { bytes: new Uint8Array(await data.arrayBuffer()), iconKey: project.icon_key };
}

// プロジェクトを削除したあと・退会の前に、そのプロジェクトのアイコンのファイルを消す。失敗しても止めない（毎日の片付けが拾う）
export async function removeProjectIconFiles(admin: Db, ownerId: string, projectId: string): Promise<void> {
  const folder = `${ownerId}/${projectId}`;
  const { data, error } = await admin.storage.from(PROJECT_ICON_BUCKET).list(folder, { limit: 100 });
  if (error) {
    console.error("[project-icon] アイコンの一覧を読めませんでした", error.message);
    return;
  }
  if (data.length) await admin.storage.from(PROJECT_ICON_BUCKET).remove(data.map((f) => `${folder}/${f.name}`)).then(({ error: rmError }) => {
    if (rmError) console.error("[project-icon] アイコンを消せませんでした", rmError.message);
  });
}

// 毎日の片付け: いまのアイコンでないファイルで 1 日たったもの。ownerId を渡すとその利用者の分だけ（結合テスト用）
export async function cleanupProjectIcons(admin: Db, { limit = 200, ownerId, now }: { limit?: number; ownerId?: string; now?: Date } = {}): Promise<{ removed: number }> {
  const { data, error } = await admin.rpc("cleanup_project_icon_candidates", { p_limit: limit, ...(ownerId ? { p_owner_id: ownerId } : {}), ...(now ? { p_now: now.toISOString() } : {}) });
  if (error) throw error;
  if (!data.length) return { removed: 0 };
  const { error: rmError } = await admin.storage.from(PROJECT_ICON_BUCKET).remove(data.map((d) => d.storage_path));
  if (rmError) throw rmError;
  return { removed: data.length };
}
