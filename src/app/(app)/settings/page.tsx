import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { ErrorBanner, SuccessBanner } from "@/components/ui/feedback";
import { MfaTitle } from "@/components/mfa/code-field";
import { MAX_TOTP_FACTORS, verifiedTotpFactors } from "@/lib/auth/mfa";
import { AccountAvatarCard } from "@/components/account/account-avatar-card";
import { myAvatarKey } from "@/components/account/my-avatar";
import { WithdrawForm } from "@/components/account/withdraw-form";
import { TopBar } from "@/components/nav/top-bar";
import { Card, CardHeader } from "@/components/ui/card";
import { Columns } from "@/components/ui/columns";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/user";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "アカウント設定" };

// アカウント: 画像（4.88）、メールアドレス、パスワードの変更、退会（docs/architecture.md の 4.14・4.16）
export default async function SettingsPage(props: PageProps<"/settings">) {
  const user = await requireUser();
  const searchParams = await props.searchParams;
  const supabase = await createClient();
  const [{ data: snsRows }, { count: githubCount }, { data: authUser }, avatarKey] = await Promise.all([
    supabase.from("social_accounts").select("sns").in("sns", ["x", "threads", "instagram", "facebook"]),
    supabase.from("github_installations").select("installation_id", { count: "exact", head: true }),
    supabase.auth.getUser(),
    myAvatarKey(),
  ]);
  // 退会の説明は、つないでいる SNS・GitHub の分だけ出す（2026-12-31 ja-copy-reviewer）
  const connected = new Set((snsRows ?? []).map((r) => r.sns as string));
  const hasGithub = (githubCount ?? 0) > 0;
  // 2 段階認証（4.84）。運営の画面から送られてきた運営者には、有効にするよう案内する
  // 認証アプリは 2 つまで（なくしたときの予備）。古い順
  const factors = verifiedTotpFactors(authUser.user?.factors).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const operatorNeedsMfa = searchParams.mfa === "admin" && factors.length === 0;
  const mfaDone = typeof searchParams.done === "string" ? MFA_DONE[searchParams.done] ?? null : null;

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
            <b>アカウント設定</b>
          </span>
        }
        mobileBack={{ href: "/projects", title: "アカウント設定" }}
      />
      <main className="flex flex-col gap-5 px-12 py-10 max-lg:px-8 max-sm:gap-4 max-sm:px-4 max-sm:py-5">
        <PageHeader title="アカウント設定" />

        <Columns
          main={
            <>
              <AccountAvatarCard email={user.email} avatarKey={avatarKey} />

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

              <div id="mfa" className="scroll-mt-24">
              <Card className="overflow-hidden">
                <CardHeader title={<MfaTitle />} />
                <div className="flex flex-col gap-3 px-6 pt-1 pb-5 text-[14px] leading-7">
                  {operatorNeedsMfa && <ErrorBanner>運営の画面を開くには、2 段階認証を有効にしてください。</ErrorBanner>}
                  {mfaDone && <SuccessBanner>{mfaDone}</SuccessBanner>}
                  {factors.length > 0 ? (
                    <>
                      <p>
                        <b>有効</b>
                        <span className="text-muted">。ログインのとき、認証アプリの 6 桁の数字も入れます</span>
                      </p>
                      <ul className="flex flex-col divide-y divide-line border-y border-line">
                        {factors.map((f, i) => (
                          <li key={f.id} className="py-2">
                            {i === 0 ? "最初に登録したスマホ" : "あとから追加したスマホ"}
                            <span className="text-muted">・{formatFactorDate(f.createdAt)}</span>
                          </li>
                        ))}
                      </ul>
                      {factors.length < MAX_TOTP_FACTORS && <p className="text-muted">スマホをなくしたときのために、別のスマホにも入れておけます。</p>}
                      <div className="flex flex-wrap gap-3">
                        {factors.length < MAX_TOTP_FACTORS && (
                          <ButtonLink variant="secondary" size="sm" href="/settings/mfa">
                            認証アプリを追加する
                          </ButtonLink>
                        )}
                        {factors.length > 1 && (
                          <ButtonLink variant="secondary" size="sm" href="/settings/mfa/remove">
                            なくしたスマホの登録を削除する
                          </ButtonLink>
                        )}
                        <ButtonLink variant="secondary" size="sm" href="/settings/mfa/disable">
                          2 段階認証を止める
                        </ButtonLink>
                      </div>
                    </>
                  ) : (
                    <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span>有効にすると、ログインのときに認証アプリの 6 桁の数字も入れます</span>
                      <ButtonLink variant={operatorNeedsMfa ? "primary" : "secondary"} size="sm" href="/settings/mfa">
                        2 段階認証を有効にする
                      </ButtonLink>
                    </p>
                  )}
                </div>
              </Card>
              </div>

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
                <p>退会すると、yabumi に保存しているあなたのデータをすべて削除します。元に戻せません。</p>
                <ul className="list-disc pl-5">
                  <li>削除するのは、yabumi のアカウントと、登録した商品やサービスです。「アカウントの方針」と投稿も削除します</li>
                  <li>Instagram などの SNS のアカウントは、削除されません</li>
                  <li>yabumi の下書き・予約・送信済みの投稿を、すべて削除します。予約していた投稿は、送られなくなります</li>
                  <li>AI との会話と、SNS につなぐための情報も削除します{hasGithub && "。GitHub のつながりも削除します"}</li>
                  <li>
                    SNS に送信済みの投稿は、退会しても SNS に残ります。取り消したい投稿は、退会の前に「送信済みの投稿」から開いてください。「X から取り消す」のように、SNS の名前のボタンを押します
                    {connected.has("instagram") && "。Instagram の投稿は、Instagram のアプリで取り消してください"}
                  </li>
                  {connected.has("x") && <li>X の設定に出ている yabumi は、退会のときに自動で外れます</li>}
                  {(connected.has("threads") || connected.has("instagram")) && (
                    <li>
                      Threads と Instagram は、各アプリで yabumi を外してください。アプリの「設定」の「ウェブサイトのアクセス許可」から外せます
                    </li>
                  )}
                  {connected.has("facebook") && <li>Facebook も、アプリで yabumi を外してください。アプリの「設定」の「ビジネス統合」から外せます</li>}
                  {hasGithub && <li>GitHub につないだ yabumi は、退会のときに自動で外れます</li>}
                  {hasGithub && <li>GitHub に yabumi が残っていたら、「Settings」を開きます。「Applications」から yabumi を外せます</li>}
                  <li>退会しても、yabumi の運営が払った費用の記録は 13 か月残します。AI や SNS を使ったときの費用です。あなたの名前やメールアドレスとは結びつけません。会話や投稿の中身は残しません</li>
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

// 有効にした日（日本時間）
function formatFactorDate(iso: string): string {
  return new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric" }).format(new Date(iso));
}

// 2 段階認証の操作のあとの知らせ
const MFA_DONE: Record<string, string> = {
  mfa_on: "2 段階認証を有効にしました。",
  mfa_off: "2 段階認証を止めました。",
  mfa_added: "認証アプリを追加しました。",
  mfa_removed: "なくしたスマホの登録を削除しました。",
};
