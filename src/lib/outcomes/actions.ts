"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { OUTCOME_API_LIMITS, OUTCOME_API_TYPES, generateOutcomeKey, toBytea } from "./api-rules";

// 成果を自動で記録する画面の操作（docs/design/outcome-api.md の 5.1）。
// キーの全文は、作った直後の応答で 1 回だけ返し、どこにも保存しない（DB にはハッシュだけ）

export type IssueKeyState = { error?: string; key?: string };

export async function issueOutcomeKey(projectId: string, _prev: IssueKeyState, formData: FormData): Promise<IssueKeyState> {
  if (!z.uuid().safeParse(projectId).success) return { error: "入力の形式が正しくありません。" };
  const label = String(formData.get("label") ?? "").trim();
  if ([...label].length > 40) return { error: "名前は 40 字までにしてください。" };
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return { error: "ログインし直してください。" };
  // 本人のプロジェクトか（RLS で読めるか）を先に確かめる。DB の関数でも owner を確かめる
  const { data: project } = await supabase.from("projects").select("id").eq("id", projectId).maybeSingle();
  if (!project) return { error: "プロジェクトが見つかりません。" };
  const { key, hash, prefix } = generateOutcomeKey();
  const { data, error } = await createAdminClient().rpc("issue_outcome_api_key", { p_owner_id: userId, p_project_id: projectId, p_key_hash: toBytea(hash), p_prefix: prefix, p_label: label });
  if (error) return { error: "キーを作れませんでした。時間をおいてもう一度お試しください。" };
  if (data === "too_many") return { error: `使えるキーは ${OUTCOME_API_LIMITS.keysPerProject} つまでです。使っていないキーを使えなくすると、新しく作れます。` };
  if (data === "too_many_today") return { error: `キーを作れるのは、1 日 ${OUTCOME_API_LIMITS.keysPerDay} つまでです。明日またお試しください。` };
  if (data !== "ok") return { error: "プロジェクトが見つかりません。" };
  revalidatePath(`/projects/${projectId}/outcome-api`);
  return { key };
}

export async function revokeOutcomeKey(projectId: string, keyId: string): Promise<void> {
  if (!z.uuid().safeParse(projectId).success || !z.uuid().safeParse(keyId).success) return;
  const supabase = await createClient();
  await supabase.rpc("revoke_outcome_api_key", { p_key_id: keyId });
  revalidatePath(`/projects/${projectId}/outcome-api`);
}

export type DeleteApiOutcomesState = { error?: string; ok?: boolean };

// API で届いた分を、種類ごとにすべて削除する。消すと、その種類はまた手で記録できるようになる（2026-12-06 PM の指示）
export async function deleteApiOutcomes(projectId: string, type: string): Promise<DeleteApiOutcomesState> {
  if (!z.uuid().safeParse(projectId).success || !(OUTCOME_API_TYPES as readonly string[]).includes(type)) return { error: "入力の形式が正しくありません。" };
  const supabase = await createClient();
  const { error } = await supabase.from("outcome_events_daily").delete().eq("project_id", projectId).eq("event_type", type);
  if (error) return { error: "削除できませんでした。時間をおいてもう一度お試しください。" };
  revalidatePath(`/projects/${projectId}`, "layout");
  return { ok: true };
}
