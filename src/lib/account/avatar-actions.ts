"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { AccountAvatarError, removeAccountAvatar, saveAccountAvatar } from "./avatar-store";

// 個人のアカウントの画像を変える・外す（docs/architecture.md の 4.88）。アカウント設定の画面から呼ぶ
// createClient() は Server Action のとき 2 段階認証を確かめる（6 桁がまだなら /login/mfa へ）。avatar-store は admin で書くので、必ず先に呼ぶ

const FAILED = "画像を保存できませんでした。時間をおいて、もう一度お試しください。";

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof AccountAvatarError) return { error: e.message };
    console.error("[account-avatar]", e instanceof Error ? e.message : e);
    return { error: FAILED };
  }
  // 上の帯の丸は、どの画面のレイアウトにもある
  revalidatePath("/", "layout");
  return {};
}

// 画面で 256×256 の JPEG にした画像（フォームの avatar）
export async function uploadAccountAvatar(formData: FormData): Promise<{ error?: string }> {
  const file = formData.get("avatar");
  if (!(file instanceof File)) return { error: "画像を選んでください" };
  const supabase = await createClient();
  return run(async () => saveAccountAvatar(supabase, createAdminClient(), new Uint8Array(await file.arrayBuffer())));
}

export async function deleteAccountAvatar(): Promise<{ error?: string }> {
  const supabase = await createClient();
  return run(() => removeAccountAvatar(supabase, createAdminClient()));
}
