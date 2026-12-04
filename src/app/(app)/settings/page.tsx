import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { WithdrawForm } from "@/components/account/withdraw-form";
import { TopBar } from "@/components/nav/top-bar";
import { Card, CardHeader } from "@/components/ui/card";
import { Columns } from "@/components/ui/columns";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/user";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "ログインと退会" };

// アカウント: メールアドレス、パスワードの変更、退会（docs/architecture.md の 4.14・4.16）
export default async function SettingsPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const [{ count: snsCount }, { count: githubCount }] = await Promise.all([
    supabase.from("social_accounts").select("id", { count: "exact", head: true }).in("sns", ["threads", "instagram", "facebook"]),
    supabase.from("github_installations").select("installation_id", { count: "exact", head: true }),
  ]);

  return (
    <>
      <TopBar
        email={user.email}
        crumb={
          <span className="flex items-center gap-2">
            <Link href="/projects" className="hover:text-fg hover:no-underline">
              プロジェクト
            </Link>
            <span className="text-muted">/</span>
            <b>ログインと退会</b>
          </span>
        }
        mobileBack={{ href: "/projects", title: "ログインと退会" }}
      />
      <main className="flex flex-col gap-5 px-12 py-10 max-lg:px-8 max-sm:gap-4 max-sm:px-4 max-sm:py-5">
        <PageHeader title="ログインと退会" />

        <Columns
          main={
            <>
              <Card className="overflow-hidden">
                <CardHeader title="ログイン" />
                <dl className="flex flex-col gap-3 px-6 pt-1 pb-5 text-[14px]">
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    <dt className="w-32 text-muted">メールアドレス</dt>
                    <dd className="break-all">{user.email}</dd>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <dt className="w-32 text-muted">パスワード</dt>
                    <dd>
                      <ButtonLink variant="secondary" size="sm" href="/reset-password">
                        パスワードを変える
                      </ButtonLink>
                    </dd>
                  </div>
                </dl>
              </Card>

              <Card className="overflow-hidden">
                <CardHeader title="お知らせ" />
                <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-6 pt-1 pb-5 text-[14px] leading-7">
                  <span>投稿のペースのお知らせ。メールとスマホの通知を選べます</span>
                  <ButtonLink variant="secondary" size="sm" href="/settings/notifications">
                    お知らせの設定
                  </ButtonLink>
                </p>
              </Card>

              <Card className="overflow-hidden">
                <CardHeader title="スマホのホーム画面" />
                <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-6 pt-1 pb-5 text-[14px] leading-7">
                  <span>アプリのように開けるようにします</span>
                  <ButtonLink variant="secondary" size="sm" href="/settings/add-to-home">
                    スマホのホーム画面に追加する
                  </ButtonLink>
                </p>
              </Card>
            </>
          }
          side={
            <Card className="overflow-hidden">
              <CardHeader title="退会する" />
              <div className="flex flex-col gap-4 px-6 pt-1 pb-5 text-[14px] leading-7">
                <p>退会すると、yabumi に保存しているあなたのデータをすべて消します。元に戻せません。</p>
                <ul className="list-disc pl-5">
                  <li>消えるもの: アカウント・プロジェクト・アカウントの方針・投稿</li>
                  <li>投稿は、下書き・予約・送信の記録がすべて消えます</li>
                  <li>AI との会話、つないだ SNS とそのトークン、GitHub のつながりも消えます</li>
                  <li>X は、X の側でも yabumi を外します。GitHub は、yabumi の GitHub App を外します</li>
                  <li>
                    SNS への送信済みの投稿は消しません。消したい投稿があれば、退会の前に、投稿の画面の「SNS から取り消す」を使ってください
                  </li>
                  {(snsCount ?? 0) > 0 && (
                    <li>
                      Threads・Instagram・Facebook の側から yabumi を外すことは、yabumi からはできません。それぞれのアプリの設定の「ウェブサイトのアクセス許可」（Facebook は「ビジネス統合」）から yabumi を削除してください
                    </li>
                  )}
                  {(githubCount ?? 0) > 0 && <li>GitHub App を外せなかったときは、GitHub の Settings → Applications から外せます</li>}
                  <li>AI と SNS の API にかかった費用の記録（会話や投稿の中身は含みません）は、あなたとの紐づけを外して 13 か月残します</li>
                </ul>
                <WithdrawForm />
              </div>
            </Card>
          }
        />
      </main>
    </>
  );
}
