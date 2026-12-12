import Link from "next/link";
import type { ReactNode } from "react";
import { TopBar } from "@/components/nav/top-bar";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

// 2 段階認証の設定の画面（有効にする・止める。4.84）の枠。「ログインと退会」の下に置く
export function MfaSettingsShell({ email, title, children }: { email: string; title: string; children: ReactNode }) {
  return (
    <>
      <TopBar
        email={email}
        crumb={
          <span className="flex items-center gap-2">
            <Link href="/settings" className="hover:text-fg hover:no-underline">
              ログインと退会
            </Link>
            <span className="text-muted">/</span>
            <b>{title}</b>
          </span>
        }
        mobileBack={{ href: "/settings", title }}
      />
      <main className="flex flex-col gap-5 px-12 py-10 max-lg:px-8 max-sm:gap-4 max-sm:px-4 max-sm:py-5">
        <PageHeader title={title} />
        <Card className="flex max-w-2xl flex-col gap-4 px-6 py-5 max-sm:px-4">{children}</Card>
      </main>
    </>
  );
}
