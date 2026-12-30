import { isAppProject, isDevProject } from "@/lib/projects/product-types";
import { GithubCard } from "@/components/projects/github-card";
import { githubConfigured } from "@/lib/github/config";
import { listDestinations } from "@/lib/projects/destinations";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { AutoBackButton } from "@/components/auto-post/auto-back-button";
import { readAutoBack } from "@/lib/auto-post/back";
import { ScrollToHash } from "@/components/ui/scroll-to-hash";
import { DefaultHashtagsCard } from "@/components/projects/default-hashtags-card";
import { DeleteProjectButton } from "@/components/projects/delete-project-button";
import { ProjectForm } from "@/components/projects/project-form";
import { ProjectIconCard } from "@/components/projects/project-icon-card";
import { SnsAccountsCard } from "@/components/projects/sns-accounts-card";
import { youtubeConfigured, youtubeOAuthTesting } from "@/lib/sns/youtube/config";
import { SnsResultBanner } from "@/components/projects/sns-result-banner";
import { DisclosureBox } from "@/components/ui/disclosure";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorBanner, SuccessBanner } from "@/components/ui/feedback";
import { updateProject } from "@/lib/projects/actions";
import { readDefaultHashtags } from "@/lib/projects/default-hashtags";
import { getProject } from "@/lib/projects/queries";
import { getAccountPlan } from "@/lib/plan/queries";
import { facebookConfigured } from "@/lib/sns/facebook/config";
import { instagramConfigured } from "@/lib/sns/instagram/config";
import { readReplacedCookie, SNS_REPLACED_COOKIE } from "@/lib/sns/link";
import { listProjectSnsAccounts } from "@/lib/sns/queries";
import { threadsConfigured } from "@/lib/sns/threads/config";
import { tiktokConnectableFor } from "@/lib/sns/tiktok/config";
import { xConfigured } from "@/lib/sns/x/config";
import { xSpendThisMonth } from "@/lib/sns/x/spend";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "プロジェクトの設定" };

// プロジェクトの設定（つないだ SNS・このアプリについて・GitHub（アプリと Web のサービスのとき）・いちばん下に畳んだ削除）。SNS をつないだあとはここに戻る（src/lib/projects/paths.ts）
export default async function ProjectSettingsPage(props: PageProps<"/projects/[id]/edit">) {
  const { id } = await props.params;
  // ?back= は自動投稿のウィザードの「つなぐ」「商品のページのリンクを入れる →」などから来たとき（src/lib/auto-post/back.ts）
  const { connected, sns_error, sns, done, back } = await props.searchParams;
  const toWizard = readAutoBack(id, back);
  const project = await getProject(id);
  if (!project) notFound();
  const supabase = await createClient();
  const xReady = xConfigured();
  const userId = (await supabase.auth.getClaims()).data?.claims?.sub;
  const [snsAccounts, { data: manualChannels }, xSpend, destinations, accountPlan, repoLink] = await Promise.all([
    listProjectSnsAccounts(project.id),
    supabase.from("project_manual_channels").select("sns, profile_url").eq("project_id", project.id),
    xReady ? xSpendThisMonth() : null,
    listDestinations(supabase, project.id),
    // いつものタグの欄に出す、アカウント設計のハッシュタグの候補
    getAccountPlan(project.id),
    // GitHub の欄（アプリと Web のサービスのときだけ読む）
    isDevProject(project) ? supabase.from("project_github_repos").select("full_name").eq("project_id", project.id).maybeSingle().then((r) => r.data) : null,
  ]);
  // 同じ SNS の別のアカウントから付け替えたとき（つないだ直後だけ）。新しいアカウントの名前は今つながっているものから
  const replacedNames = typeof connected === "string" ? readReplacedCookie((await cookies()).get(SNS_REPLACED_COOKIE)?.value) : [];
  const connectedAccount = snsAccounts.find((a) => a.sns === connected && a.status === "active");
  const connectedName = connectedAccount ? (connectedAccount.handle ? `@${connectedAccount.handle}` : connectedAccount.displayName) : null;

  return (
    // 区分はみな同じ幅の 1 列にそろえ、画面の真ん中に置く（1920 でも広がりすぎない）。上から アイコンと名前・つないだ SNS・いつものタグ・基本の情報・GitHub
    // （2026-12-30 オーナーの指摘「スペースの使い方が適当すぎる」と、組み直しの了承）
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-5 max-sm:gap-4">
      <AutoBackButton projectId={project.id} back={back} />
      <ScrollToHash />
      <PageHeader title="プロジェクトの設定" />

      <SnsResultBanner connected={connected} error={sns_error} sns={sns} replaced={replacedNames} connectedName={connectedName} />
      {done === "saved" && <SuccessBanner>保存しました。</SuccessBanner>}
      {done === "destinations_failed" && <ErrorBanner>プロジェクトは作りましたが、リンク先の URL を保存できませんでした。下の欄で入れ直してください。</ErrorBanner>}

      <ProjectIconCard project={project} appStore={isAppProject(project) && Boolean(project.app_store_url)} />

      <SnsAccountsCard
        projectId={project.id}
        accounts={snsAccounts}
        manualChannels={manualChannels ?? []}
        connectable={{ threads: threadsConfigured(), x: xReady, instagram: instagramConfigured(), facebook: facebookConfigured(), tiktok: tiktokConnectableFor(userId), youtube: youtubeConfigured() }}
        xSpend={xSpend}
        youtubeTesting={youtubeOAuthTesting()}
      />

      <DefaultHashtagsCard
        projectId={project.id}
        initial={readDefaultHashtags(project.default_hashtags)}
        planHashtags={accountPlan ? accountPlan.plan.hashtags.items.map((h) => h.tag).filter(Boolean) : []}
        connected={[...new Set(snsAccounts.filter((a) => a.status === "active").map((a) => a.sns))]}
      />

      <ProjectForm
        action={updateProject.bind(null, project.id)}
        initial={project}
        initialDestinations={destinations}
        title={isAppProject(project) ? "このアプリについて" : "宣伝するもの"}
        titleAs="h2"
        submitLabel="保存する"
        pendingLabel="保存しています…"
        cancelHref={toWizard?.href ?? `/projects/${project.id}`}
        // 保存したあとも、ウィザードに戻るボタンを出す（形を確かめた値だけを渡す。updateProject でも確かめ直す）
        back={toWizard ? back : undefined}
        settings
      />

      {isDevProject(project) && <GithubCard projectId={project.id} repo={repoLink?.full_name ?? null} configured={githubConfigured()} />}

      {/* 削除は目立たせず、いちばん下に畳んで置く（2026-11-02 オーナーの指示）。開くと説明と確認の欄が出る */}
      <DisclosureBox label="プロジェクトを削除する欄を表示" className="mt-6 border-t border-line pt-5" bodyClassName="mt-2 text-[14px] leading-[1.75] text-muted">
        <div className="flex max-w-xl flex-col gap-4 pt-1">
          <p>削除すると、このプロジェクトの情報は元に戻せません。</p>
          <DeleteProjectButton projectId={project.id} projectName={project.name} />
        </div>
      </DisclosureBox>
    </div>
  );
}
