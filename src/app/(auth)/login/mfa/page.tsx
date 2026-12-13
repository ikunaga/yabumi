import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LostAuthenticatorNote, MfaTitle } from "@/components/mfa/code-field";
import { MfaLoginForm } from "@/components/mfa/mfa-login-form";
import { LogoutForm } from "@/components/notes/draft-owner";
import { Button } from "@/components/ui/button";
import { logout } from "@/lib/auth/actions";
import { mfaState } from "@/lib/auth/mfa";
import { currentMfaLock } from "@/lib/auth/mfa-attempts";
import { mfaLockedMessage } from "@/lib/auth/mfa-lock";
import { safeNextPath } from "@/lib/auth/redirect";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "2 段階認証" };

// ログインのとき、パスワードのあとに認証アプリの 6 桁を入れる画面（4.84）。
// 2 段階認証を有効にしていて、まだ 6 桁を入れていない人を、proxy・requireUser・ログインの処理がここへ送る
export default async function MfaVerifyPage(props: PageProps<"/login/mfa">) {
  const searchParams = await props.searchParams;
  const next = safeNextPath(searchParams.next);
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/login");
  const state = await mfaState(supabase, data.claims.aal);
  // 2 段階認証が無いか、もう 6 桁を入れている
  if (state.status === "ok") redirect(next);
  // 間違いが続いて止めているなら、解除の時刻を出し、欄とボタンを押せなくする（4.86）
  const lock = await currentMfaLock(data.claims.sub);
  const initialError = lock
    ? mfaLockedMessage(lock)
    : state.status === "error" || searchParams.error === "unavailable"
      ? "2 段階認証を確認できませんでした。時間をおいてもう一度お試しください。"
      : undefined;

  return (
    <div className="flex flex-col gap-5">
      <h1 className="font-heading text-[28px] font-bold max-md:mt-6 max-md:text-[26px]">
        <MfaTitle />
      </h1>
      <p className="-mt-2 text-[14px] leading-7 text-muted">認証アプリを開いて、yabumi の 6 桁の数字を入れてください。</p>
      <MfaLoginForm next={next} initialError={initialError} initialLocked={Boolean(lock)} />
      <LostAuthenticatorNote />
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-[14px] text-muted">
        別のアカウントで入るときは
        <LogoutForm action={logout}>
          <Button type="submit" variant="secondary" size="sm">
            ログアウトする
          </Button>
        </LogoutForm>
      </div>
    </div>
  );
}
