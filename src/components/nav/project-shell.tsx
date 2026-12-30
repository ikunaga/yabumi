import type { ReactNode } from "react";
import { MyAvatar } from "@/components/account/my-avatar";
import { Brand } from "@/components/brand";
import { QuickNote, QuickNoteFab } from "@/components/notes/quick-note";
import { AccountMenu } from "./account-menu";
import { ProjectMobileMenu } from "./project-mobile-menu";
import { ProjectNavLinks } from "./project-nav-links";
import { ProjectSwitcher } from "./project-switcher";
import type { ProjectIconData } from "@/components/projects/project-icon";

// プロジェクト内の画面の枠（決定 D33）。PC は上の横並びのメニュー（ロゴ・プロジェクトの切り替え・5 項目・その他・＋ メモ・アカウント）。
// スマホは上の帯（ロゴ・プロジェクト名・メニュー）と下のタブ（5 項目）
export function ProjectShell({
  project,
  projects,
  email,
  glossary = false,
  children,
}: {
  project: ProjectIconData;
  projects: ProjectIconData[];
  email: string;
  // 用語集を、プロジェクトの中から開いた（このプロジェクトの帯のまま出し、More の Glossary を選んだ印にする。4.48）
  glossary?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col">
      {/* PC: 上の横並びのメニュー */}
      <header className="sticky top-0 z-20 border-b border-border bg-nav max-sm:hidden">
        <div className="flex h-[60px] items-center gap-7 px-12 max-lg:gap-3 max-lg:px-8">
          <Brand href="/projects" />
          <ProjectSwitcher current={project} projects={projects} variant="bar" />
          <nav aria-label="プロジェクトのメニュー" className="min-w-0">
            <ProjectNavLinks projectId={project.id} variant="bar" glossary={glossary} />
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-3">
            <QuickNote projects={projects} projectId={project.id} variant="topbar" />
            <AccountMenu email={email} avatar={<MyAvatar email={email} size={38} />} />
          </div>
        </div>
      </header>

      {/* スマホ: 上の帯 */}
      <header className="flex items-center justify-between gap-3 border-b border-border bg-nav px-4 pt-[18px] pb-3 sm:hidden">
        <Brand href="/projects" size="sm" />
        <div className="flex min-w-0 items-center gap-4 max-[359px]:gap-3">
          <ProjectSwitcher current={project} projects={projects} variant="header" />
          <ProjectMobileMenu projectId={project.id} email={email} projects={projects} avatar={<MyAvatar email={email} size={32} />} glossary={glossary} />
        </div>
      </header>

      <main className="min-w-0 flex-1 px-12 py-10 max-lg:px-8 max-sm:px-4 max-sm:pt-5 max-sm:pb-28">{children}</main>

      {/* スマホ: ネタ帳に残す「＋ メモ」（下のタブの上の右下） */}
      <QuickNoteFab projects={projects} projectId={project.id} />

      {/* スマホ: 下のタブ */}
      <nav
        aria-label="プロジェクトのメニュー"
        data-bottom-tabs
        className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-nav pb-[env(safe-area-inset-bottom)] sm:hidden"
      >
        <ProjectNavLinks projectId={project.id} variant="tabs" glossary={glossary} />
      </nav>
    </div>
  );
}
