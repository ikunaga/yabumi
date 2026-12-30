import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { InvalidImageError, sanitizeJpeg } from "@/lib/media/jpeg";
import type { Database } from "@/lib/supabase/database.types";
import { ACCOUNT_AVATAR_BUCKET, ACCOUNT_AVATAR_SIZE, accountAvatarPath, MAX_ACCOUNT_AVATAR_BYTES } from "./avatar";

type Db = SupabaseClient<Database>;

// 個人のアカウントの画像（docs/architecture.md の 4.88）。db は利用者のログインのクライアント（本人を決めるのと、RLS で本人の行を読むのに使う）、
// admin は secret キーのクライアント（ファイルを置く・消す、account_avatars に書く。利用者には select しか grant していない）
// 2 段階認証: admin で書くので RLS の mfa_required は通らない。呼ぶ側（avatar-actions.ts）は、Server Action の中で
// createClient()（src/lib/supabase/server.ts）を呼び、6 桁がまだなら /login/mfa へ送って止めてから、ここを呼ぶこと。
// 読む側（readAccountAvatar・accountAvatarKey）は、ログインのクライアントで読むので mfa_required で止まる

// 利用者に見せる理由つきの失敗
export class AccountAvatarError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccountAvatarError";
  }
}

async function me(db: Db): Promise<string> {
  const { data } = await db.auth.getUser();
  if (!data.user) throw new AccountAvatarError("ログインが切れました。ログインし直してから、もう一度選んでください");
  return data.user.id;
}

async function currentKey(admin: Db, userId: string): Promise<string | null> {
  const { data, error } = await admin.from("account_avatars").select("avatar_key").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data?.avatar_key ?? null;
}

async function removeFile(admin: Db, path: string) {
  const { error } = await admin.storage.from(ACCOUNT_AVATAR_BUCKET).remove([path]);
  // 消しそこねても、毎日の片付け（cleanupAccountAvatars）が拾う
  if (error) console.error("[account-avatar] 前の画像を消せませんでした", error.message);
}

// 画像を置き換える。画面で 256×256 の JPEG にしたものを受け取り、中身を確かめてメタデータを消してから置く。
// 鍵を書くのはファイルを置いたあと（置いていない鍵を指さないように）
export async function saveAccountAvatar(db: Db, admin: Db, input: Uint8Array): Promise<{ avatarKey: string }> {
  const userId = await me(db);
  if (input.length > MAX_ACCOUNT_AVATAR_BYTES) throw new AccountAvatarError("画像が大きすぎます。別の画像を選んでください");
  let clean;
  try {
    clean = sanitizeJpeg(input);
  } catch (e) {
    if (e instanceof InvalidImageError) throw new AccountAvatarError("画像を読めませんでした。別の画像を選んでください");
    throw e;
  }
  if (clean.width !== ACCOUNT_AVATAR_SIZE || clean.height !== ACCOUNT_AVATAR_SIZE) throw new AccountAvatarError("画像を読めませんでした。別の画像を選んでください");

  const before = await currentKey(admin, userId);
  const avatarKey = randomUUID();
  const path = accountAvatarPath(userId, avatarKey);
  const { error: upError } = await admin.storage.from(ACCOUNT_AVATAR_BUCKET).upload(path, clean.bytes, { contentType: "image/jpeg", upsert: false });
  if (upError) throw upError;
  const { error } = await admin.from("account_avatars").upsert({ user_id: userId, avatar_key: avatarKey, updated_at: new Date().toISOString() });
  if (error) {
    await removeFile(admin, path);
    throw error;
  }
  if (before) await removeFile(admin, accountAvatarPath(userId, before));
  return { avatarKey };
}

// 画像を外す（頭文字の丸に戻る）
export async function removeAccountAvatar(db: Db, admin: Db): Promise<void> {
  const userId = await me(db);
  const before = await currentKey(admin, userId);
  if (!before) return;
  const { error } = await admin.from("account_avatars").delete().eq("user_id", userId);
  if (error) throw error;
  await removeFile(admin, accountAvatarPath(userId, before));
}

// いまの画像の鍵（画面の丸に出すため）。本人の行だけを、ログインのクライアントで読む（RLS）
export async function accountAvatarKey(db: Db, userId: string): Promise<string | null> {
  const { data } = await db.from("account_avatars").select("avatar_key").eq("user_id", userId).maybeSingle();
  return data?.avatar_key ?? null;
}

// 画面に出す画像（route から）。ログインしている本人の画像だけ。ないときは null
export async function readAccountAvatar(db: Db, admin: Db): Promise<{ bytes: Uint8Array; avatarKey: string } | null> {
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return null;
  const avatarKey = await accountAvatarKey(db, userId);
  if (!avatarKey) return null;
  const { data, error } = await admin.storage.from(ACCOUNT_AVATAR_BUCKET).download(accountAvatarPath(userId, avatarKey));
  if (error || !data) return null;
  return { bytes: new Uint8Array(await data.arrayBuffer()), avatarKey };
}

// 退会の前に、その人の画像のファイルを消す。失敗しても止めない（毎日の片付けが拾う）
export async function removeAccountAvatarFiles(admin: Db, userId: string): Promise<void> {
  const { data, error } = await admin.storage.from(ACCOUNT_AVATAR_BUCKET).list(userId, { limit: 100 });
  if (error) {
    console.error("[account-avatar] 画像の一覧を読めませんでした", error.message);
    return;
  }
  if (!data.length) return;
  const { error: rmError } = await admin.storage.from(ACCOUNT_AVATAR_BUCKET).remove(data.map((f) => `${userId}/${f.name}`));
  if (rmError) console.error("[account-avatar] 画像を消せませんでした", rmError.message);
}

// 毎日の片付け: いまの画像でないファイルで 1 日たったもの。userId を渡すとその利用者の分だけ（結合テスト用）
export async function cleanupAccountAvatars(admin: Db, { limit = 200, userId, now }: { limit?: number; userId?: string; now?: Date } = {}): Promise<{ removed: number }> {
  const { data, error } = await admin.rpc("cleanup_account_avatar_candidates", { p_limit: limit, ...(userId ? { p_user_id: userId } : {}), ...(now ? { p_now: now.toISOString() } : {}) });
  if (error) throw error;
  if (!data.length) return { removed: 0 };
  const { error: rmError } = await admin.storage.from(ACCOUNT_AVATAR_BUCKET).remove(data.map((d) => d.storage_path));
  if (rmError) throw rmError;
  return { removed: data.length };
}
