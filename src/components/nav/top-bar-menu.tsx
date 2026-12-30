import Link from "next/link";
import { DismissableDetails } from "@/components/ui/dismissable-details";
import { logout } from "@/lib/auth/actions";
import { LogoutForm } from "@/components/notes/draft-owner";
import { SubmitButton } from "@/components/ui/submit-button";
import type { ReactNode } from "react";
import { AccountAvatar } from "@/components/account/account-avatar";
import { AvatarDot } from "./avatar-dot";
import { GLOSSARY_NAV } from "./project-nav-items";

// プロジェクトの外の上部バー（TopBar）の、スマホの「メニュー」。用語集・アカウント設定・ログアウトをまとめる
// （320px の幅で、ロゴ・ダーク・メニューを 1 行に収めるため。PC ではメールアドレスとログアウトを並べる）
// avatar: 本人の画像（サーバーで読む MyAvatar を TopBar から渡す。渡さないときは頭文字。4.88）
export function TopBarMenu({ email, avatar }: { email: string; avatar?: ReactNode }) {
  return (
    <DismissableDetails className="group relative shrink-0">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-sm whitespace-nowrap text-muted hover:text-fg [&::-webkit-details-marker]:hidden">
        <span aria-hidden>≡</span>
        メニュー
      </summary>
      <div className="absolute right-0 z-20 mt-2 w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-border bg-surface py-1 text-sm text-fg shadow-pop">
        <Link href={GLOSSARY_NAV.href} className="block border-b border-line px-4 py-3 hover:bg-primary-soft hover:no-underline">
          {GLOSSARY_NAV.label}
        </Link>
        <Link href="/settings" className="flex items-center gap-3 px-4 py-3 hover:bg-primary-soft hover:no-underline">
          <AvatarDot>{avatar ?? <AccountAvatar email={email} avatarKey={null} size={32} />}</AvatarDot>
          <span className="min-w-0">
            アカウント設定
            <span className="block truncate text-xs text-muted">{email}</span>
          </span>
        </Link>
        <LogoutForm action={logout}>
          <SubmitButton pendingText="ログアウトしています…" className="block w-full px-4 py-3 text-left hover:bg-primary-soft">
            ログアウト
          </SubmitButton>
        </LogoutForm>
      </div>
    </DismissableDetails>
  );
}
