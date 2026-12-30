"use client";

import Link from "next/link";
import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";
import { QuickNote } from "@/components/notes/quick-note";
import { DismissableDetails } from "@/components/ui/dismissable-details";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { logout } from "@/lib/auth/actions";
import { LogoutForm } from "@/components/notes/draft-owner";
import { AccountAvatar } from "@/components/account/account-avatar";
import { AvatarDot } from "./avatar-dot";
import { activeNavKey, GLOSSARY_NAV, projectNavItems } from "./project-nav-items";
import { SubmitButton } from "@/components/ui/submit-button";

// スマホのヘッダーの「メニュー」。下のタブに入らない画面（自動投稿・下書き・ネタ帳など。タブの 5 つは出さない）と、アカウント・ログアウトへの入口。
// プロジェクトの切り替えとは役目が違うので分ける（切り替えはプロジェクト名、ここは画面の一覧）。
// ライト・ダークの切り替えもここに入れる（320px の幅で、ロゴ・プロジェクト名・メニューを 1 行に収めるため）
export function ProjectMobileMenu({
  projectId,
  email,
  projects,
  avatar,
  glossary = false,
}: {
  projectId: string;
  email: string;
  // 本人の画像（なければ頭文字）。サーバーで読むので、上の ProjectShell から渡す（4.88）
  avatar?: ReactNode;
  projects: { id: string; name: string }[];
  // 用語集を開いている（4.48）
  glossary?: boolean;
}) {
  const segment = useSelectedLayoutSegment();
  const active = glossary ? "glossary" : activeNavKey(segment);
  const pathname = usePathname();
  const ref = useRef<HTMLDivElement>(null);
  // 下のタブにある 5 つ（main）は出さない（2026-11-21 オーナーの指摘「下のタブに出ているメニューは、ここに出さなくていい」）
  const items = projectNavItems(projectId).filter((i) => !i.main);

  // 画面を移ったら閉じる（ヘッダーは画面をまたいで残るため）
  useEffect(() => {
    const details = ref.current?.closest("details");
    if (details) details.open = false;
  }, [pathname]);

  return (
    <DismissableDetails className="group relative shrink-0">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-sm whitespace-nowrap text-nav-fg hover:text-nav-strong [&::-webkit-details-marker]:hidden">
        <span aria-hidden>≡</span>
        メニュー
      </summary>
      <div ref={ref} className="absolute right-0 z-20 mt-2 w-64 overflow-hidden rounded-lg border border-border bg-surface py-1 text-sm text-fg shadow-pop">
        <div className="border-b border-line pb-1">
          <QuickNote projects={projects} projectId={projectId} variant="menu" />
        </div>
        <nav aria-label="プロジェクトのすべての画面">
          <ul>
            {items.map((item) =>
              item.href ? (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    aria-current={item.key === active ? "page" : undefined}
                    className="block px-4 py-3 hover:bg-primary-soft hover:no-underline aria-[current=page]:font-bold aria-[current=page]:text-primary"
                  >
                    {item.label}
                  </Link>
                </li>
              ) : (
                <li key={item.key}>
                  <span className="flex items-center justify-between px-4 py-3 opacity-55" aria-disabled="true">
                    {item.label}
                    <span className="text-[11px]">まだ使えません</span>
                  </span>
                </li>
              ),
            )}
          </ul>
        </nav>
        {/* プロジェクトの外の画面（用語集）。区切ってから置く */}
        <div className="mt-1 border-t border-line pt-1">
          <Link
            href={GLOSSARY_NAV.href}
            aria-current={active === "glossary" ? "page" : undefined}
            className="block px-4 py-3 hover:bg-primary-soft hover:no-underline aria-[current=page]:font-bold aria-[current=page]:text-primary"
          >
            {GLOSSARY_NAV.label}
          </Link>
        </div>
        <div className="mt-1 border-t border-line pt-1">
          <ThemeToggle tone="menu" />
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
      </div>
    </DismissableDetails>
  );
}
