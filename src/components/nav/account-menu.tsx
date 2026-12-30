import Link from "next/link";
import { DismissableDetails } from "@/components/ui/dismissable-details";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { logout } from "@/lib/auth/actions";
import { LogoutForm } from "@/components/notes/draft-owner";
import { SubmitButton } from "@/components/ui/submit-button";
import type { ReactNode } from "react";
import { AccountAvatar } from "@/components/account/account-avatar";

// PC の上の帯の右端の「アカウント」。本人の画像（なければメールアドレスの頭文字。4.88）の丸を押すと、ダークの切り替え・アカウント設定・ログアウトが開く
// avatar: 本人の画像（サーバーで読む MyAvatar を上の帯から渡す。渡さないときは頭文字。4.88）
export function AccountMenu({ email, avatar }: { email: string; avatar?: ReactNode }) {
  return (
    <DismissableDetails className="group relative shrink-0">
      <summary
        className="flex size-10 cursor-pointer list-none items-center justify-center overflow-hidden rounded-full border border-border bg-surface text-fg hover:border-input [&::-webkit-details-marker]:hidden"
        title={email}
      >
        {avatar ?? <AccountAvatar email={email} avatarKey={null} size={38} />}
        <span className="sr-only">{email} のアカウント</span>
      </summary>
      <div className="absolute right-0 z-20 mt-2 w-64 overflow-hidden rounded-lg border border-border bg-surface py-1 text-sm text-fg shadow-pop">
        <p className="truncate border-b border-line px-4 pt-2 pb-2.5 text-xs text-muted">{email}</p>
        <ThemeToggle tone="menu" />
        <Link href="/settings" className="block px-4 py-3 hover:bg-subtle hover:no-underline">
          アカウント設定
        </Link>
        <LogoutForm action={logout}>
          <SubmitButton pendingText="ログアウトしています…" className="block w-full px-4 py-3 text-left hover:bg-subtle">
            ログアウト
          </SubmitButton>
        </LogoutForm>
      </div>
    </DismissableDetails>
  );
}
