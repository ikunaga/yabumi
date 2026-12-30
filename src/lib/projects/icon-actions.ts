"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fetchAppStoreIcon } from "./app-store-icon";
import { ProjectIconError, removeProjectIcon, saveProjectIcon, setProjectIconColor } from "./icon-store";

// プロジェクトのアイコンを変える・外す・色を選ぶ（docs/architecture.md の 4.87）。設定の画面（段 2）から呼ぶ

const FAILED = "アイコンを保存できませんでした。時間をおいて、もう一度お試しください。";

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ProjectIconError) return { error: e.message };
    console.error("[project-icon]", e instanceof Error ? e.message : e);
    return { error: FAILED };
  }
  revalidatePath("/projects", "layout");
  return {};
}

// 画面で 256×256 の JPEG にした画像（フォームの icon）
export async function uploadProjectIcon(projectId: string, formData: FormData): Promise<{ error?: string }> {
  const file = formData.get("icon");
  if (!(file instanceof File)) return { error: "画像を選んでください" };
  const supabase = await createClient();
  return run(async () => saveProjectIcon(supabase, createAdminClient(), projectId, new Uint8Array(await file.arrayBuffer())));
}

export async function deleteProjectIcon(projectId: string): Promise<{ error?: string }> {
  const supabase = await createClient();
  return run(() => removeProjectIcon(supabase, createAdminClient(), projectId));
}

export async function chooseProjectIconColor(projectId: string, color: number | null): Promise<{ error?: string }> {
  const supabase = await createClient();
  return run(() => setProjectIconColor(supabase, projectId, color));
}

// App Store のアイコンの候補（data URL）。画面で見せ、「使う」を押したら uploadProjectIcon で置く
export async function appStoreIconCandidate(projectId: string): Promise<{ dataUrl?: string; error?: string }> {
  const supabase = await createClient();
  try {
    const bytes = await fetchAppStoreIcon(supabase, createAdminClient(), projectId);
    return { dataUrl: `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}` };
  } catch (e) {
    if (e instanceof ProjectIconError) return { error: e.message };
    console.error("[project-icon] App Store", e instanceof Error ? e.message : e);
    return { error: FAILED };
  }
}
