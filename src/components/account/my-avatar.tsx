import "server-only";
import { cache } from "react";
import { accountAvatarKey } from "@/lib/account/avatar-store";
import { createClient } from "@/lib/supabase/server";
import { AccountAvatar } from "./account-avatar";

// ログインしている本人の画像の鍵。上の帯の丸とスマホのメニューの両方で使うので、1 回の表示では 1 回だけ読む。
// ログインの確かめ（requireUser）は画面の側でしている。ここでは送り先を変えない（ログインしていなくても開ける /share の帯でも使うため）。
// 2 段階認証の 6 桁がまだのときは、RLS（mfa_required）で読めず、頭文字になる
export const myAvatarKey = cache(async (): Promise<string | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  return userId ? accountAvatarKey(supabase, userId) : null;
});

// 本人の画像（なければ頭文字）。上の帯の右端の丸・スマホのメニューの「アカウント設定」の行に出す（4.88）
export async function MyAvatar({ email, size }: { email: string; size: number }) {
  return <AccountAvatar email={email} avatarKey={await myAvatarKey()} size={size} />;
}
