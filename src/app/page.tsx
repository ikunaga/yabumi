import Link from "next/link";
import { ClearNoteDrafts } from "@/components/notes/draft-owner";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { Shot } from "@/components/lp/shot";
import { WaitlistForm } from "@/components/lp/waitlist-form";
import { buttonClass } from "@/components/ui/button";
import { InlineLink } from "@/components/ui/inline-link";
import { HelpTip } from "@/components/ui/help";
import { DisclosureBox } from "@/components/ui/disclosure";
import { SnsTag } from "@/components/ui/marks";
import { Metric } from "@/components/ui/metric";
import type { SnsKey } from "@/lib/sns";
import { SuccessBanner } from "@/components/ui/feedback";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { createClient } from "@/lib/supabase/server";

// yabumi の LP（ログイン前のトップ。F19、決定 D30。docs/architecture.md の 4.29）。
// 新規登録は閉じている（D24 の ①）ので、興味を持った人は招待を申し込む（いまは招待制の無料の試用。D24 の ②）。
// ログイン済みの人はプロジェクトへ移る

// short は見出しの下の 1 行。body は「くわしく」に畳む（2026-10-30 オーナーの決定）
const pains = [
  {
    pain: "ネタがない",
    short: "メモ 1 行や写真 1 枚から、AI が案にします",
    answer: "投稿のネタは、AI が出します",
    body: "思いついたことを、どの画面からでも「＋ メモ」で残せます。あとで AI が、メモから投稿の案を出します。メモがなくても、AI が毎回の文を書きます。",
  },
  {
    pain: "時間がない",
    short: "決めた曜日と時刻に、AI が書いて送ります",
    answer: "書くのも送るのも、yabumi が代わりに",
    body: "自動投稿を始めると、決めた曜日と時刻に AI が文を書き、SNS に送ります。X だけは、送る前にあなたが中身を確認します。自分で書いた文を、まとめて予約することもできます。",
  },
  {
    pain: "何を見ればいいかわからない",
    short: "どの投稿を見て、何人がリンクを開いたかを伝えます",
    answer: "数字は、AI が読んで伝えます",
    body: "投稿を見た人の数と、リンクを開いた人の数を数えます。数字の読み方と次に試すことを、やさしい言葉で添えます。くわしく見たくなったら、投稿ごとの数字も見られます。",
  },
  {
    pain: "続かない",
    short: "忙しい週も、決めた時刻に送ります",
    answer: "忘れていても、代わりに思い出させます",
    body: "自動投稿なら、忙しい週も決めた時刻に送ります。X だけは、送る前に確認のお知らせが届きます。投稿が少ない週も、画面やメールでお知らせします。",
  },
];

// yabumi（AI）が代わりにすること。利用者がやることは、この下に 1 行だけ書く（2026-12-05 オーナーの了承。LP の直し）
const steps = [
  { title: "AI が方針の案を出す", short: "質問に答えると、誰に何を出すかの案が出ます", body: "AI のふみが 1 つずつ質問し、答えに合わせて案と理由を出します。選んでいくと、誰に・何を・どんな投稿で届けるかが決まります。マーケティングの用語は、出てきたときに解説します。" },
  { title: "AI が投稿の文と画像をつくる", short: "ネタ帳のメモや写真から、毎回の投稿を書きます", body: "いつも使う投稿のひな形や、ネタ帳のメモから、AI が投稿の文を書きます。画像も AI でつくれます。AI が書いたような言い回しがないかも見ます。" },
  { title: "決めた時刻に自動で送る", short: "X・Threads・Instagram・Facebook ページへ", body: "決めた曜日と時刻に、yabumi が SNS に送ります。X だけは、送る前にあなたが中身を確認します。Instagram は、プロアカウントで使えます。note・Substack は、文を用意してお知らせします。" },
  { title: "数字を AI が読む", short: "どの投稿を見て、何人がリンクを開いたかを伝えます", body: "投稿を見た人の数と、リンクを開いた人の数を数えます。数字の読み方と次に試すことを、やさしい言葉で添えます。" },
];

type Feature = { name: string; title: string; body: string; shot?: { name: string; alt: string } };

const features: Feature[] = [
  { name: "compose", title: "まとめて予約", body: "1 つの本文を、選んだ SNS にまとめて予約します。SNS ごとの字数や画像の数は、yabumi が確認します。", shot: { name: "compose", alt: "投稿をつくる画面。下書きと、送り先の SNS ごとの字数と状態" } },
  { name: "calendar", title: "カレンダー", body: "週と月の表示で、予約・送信済み・下書きを一目で。空いている日から投稿をつくれます。", shot: { name: "calendar", alt: "カレンダーの週の表示。予約と送信済みの印" } },
  { name: "notes", title: "ネタ帳と AI のネタ出し", body: "思いついたことを写真 1 枚と一緒に残すと、AI がメモから投稿の案を出します。", shot: { name: "notes", alt: "ネタ帳の画面。まだ使っていないメモの一覧" } },
  { name: "metrics", title: "数字を AI が読む", body: "見た人の数と、リンクを開いた人の数を、1 つの画面で見られます。数字の読み方と次に試すことを、やさしい言葉で添えます。", shot: { name: "metrics", alt: "分析の画面。投稿の見られた数と、リンク先へのクリックの数字" } },
  { name: "plan", title: "方針を AI と整理", body: "誰に向けて何を発信するかを、AI が質問しながら一緒に整理します。", shot: { name: "plan", alt: "アカウントの方針の画面。項目ごとの決めたこと" } },
  { name: "coach", title: "投稿のペースのお知らせ", body: "週に何本出すかは、AI が案を出します。少ない週は、yabumi からお知らせが届きます。", shot: { name: "coach", alt: "yabumi の「ホーム」。今週のペースと「いまのタスク」が出ます" } },
];

// 必要になったら使えること（最初は使わなくてよい。目標・数字をくわしく決めたくなった人向け）
const moreFeatures = [
  { title: "AI っぽさチェック", body: "自分で書いた文も、AI が書いたような言い回しがないかを見られます。" },
  { title: "画像をつくる", body: "文字の画像や図解を、自分でもつくれます。写真に文字を入れることもできます。" },
  { title: "短縮リンク", body: "SNS ごとにリンクを分けて、どの SNS から何人来たかを数えます。" },
  { title: "目標と週ごとのタスク", body: "目標を決めると、週ごとの進み具合を見られます。" },
];

// 宣伝するものがアプリのときだけ使える機能（決定 D34）。アプリでない人が「自分向けではない」と離れないよう、本文から外して後ろにまとめる
const appFeatures = [
  { title: "GitHub の更新から下書き", body: "リポジトリをつなぐと、紹介文や、更新を伝える投稿の案を AI がつくります。" },
  { title: "ストアの数字", body: "App Store と Google Play の数字を取り込みます。投稿の効果と並べて見られます。" },
  { title: "アプリの課金の数字", body: "アプリ内課金の売上は、App Store をつなぐと見られます。RevenueCat をつなぐと、定期購入の続いている人数も見られます。" },
];

const sns: { group: string; items: SnsKey[]; ready: boolean }[] = [
  { group: "yabumi から自動で投稿", items: ["x", "threads", "instagram", "facebook"], ready: true },
  { group: "文面を用意して手動で投稿", items: ["note", "substack"], ready: true },
  { group: "まだ使えません", items: ["tiktok", "youtube"], ready: false },
];

// 最初の画面の下の数字（見本 A の上の 4 つの形）。どれも、いまの yabumi の決まりそのまま
const facts = [
  { label: "自動投稿", value: "4", unit: "つの SNS", note: "X・Threads・Instagram・Facebook ページ" },
  { label: "文を用意", value: "2", unit: "つの SNS", note: "note・Substack の文も AI がつくります" },
  { label: "いまの料金", value: "0", unit: "円", note: "招待制の試用。勝手に請求は始まりません" },
];

const faqs: { q: string; a: ReactNode }[] = [
  {
    q: "費用はかかりますか？",
    a: "いまは招待制の試用で、無料です。AI などには 1 人あたりの月の上限があります。有料のプランを始めるときは、前もってお知らせします（無料のまま使える範囲も残す予定です）。",
  },
  {
    q: "AI には何を送りますか？",
    a: (
      <>
        AI（Anthropic の Claude）には、案や下書きをつくるのに要るものだけを送ります。たとえば、宣伝するものの説明、アカウント設計の内容、投稿の下書き、ネタ帳で選んだメモの本文です。パスワードや SNS の鍵は送りません。Anthropic は、送られた内容を既定ではモデルの学習に使いません。くわしくは
        <InlineLink href="/privacy">
          プライバシーポリシー
        </InlineLink>
        に書いています。
      </>
    ),
  },
  {
    q: "データはどう扱われますか？",
    a: "預かったデータは、yabumi の機能のためだけに使い、広告に使ったり売ったりしません。データは自分で消せて、退会するとすぐに消えます。AI との会話は最後のやり取りから 1 年で自動で消します。",
  },
  {
    q: "どの SNS に対応していますか？",
    a: "X と Threads に、yabumi から投稿・予約できます。Instagram のプロアカウントと Facebook ページにもできます。note・Substack は、yabumi で文をつくれます。投稿は、手動でします。TikTok・YouTube は、まだ使えません。",
  },
  {
    q: "招待はいつ届きますか？",
    a: "いまは 10 人ほどで試していただいていて、申し込みの順にご案内します（時期は決まっていません。お断りすることもあります）。申し込みは、確認のメールのリンクからいつでも取り消せます。",
  },
  {
    q: "マーケティングの知識がなくても使えますか？",
    a: "はい。yabumi は、マーケティングがはじめての方を前提にしています。ひとりでお店や教室をしている人、ネットで物を売る人、アプリを作る人、作品や発信をしている人も使えます。空欄を自分で埋めるのではなく、AI が質問しながら一緒に整理し、案と理由を出すので、選んでいけば進みます。",
  },
];

const section = "w-full px-12 max-lg:px-8 max-sm:px-4";
// 日本語を文節で折る（対応していないブラウザでは、ふつうの折り方になる）
const h2 = "text-[28px] leading-[1.4] font-bold [word-break:auto-phrase] max-sm:text-[22px]";
const card = "rounded-lg border border-border bg-surface";

export default async function Home(props: PageProps<"/">) {
  const { done } = await props.searchParams;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (data?.claims) redirect("/projects");

  return (
    <div className="flex flex-1 flex-col bg-bg">
      {/* 上の灰の帯（ログイン後の上の帯と同じ形） */}
      <header className="sticky top-0 z-20 border-b border-border bg-nav">
        <div className={`${section} flex h-[60px] items-center gap-7 max-sm:h-14 max-sm:gap-3`}>
          <span className="flex max-sm:hidden">
            <Brand href="/" />
          </span>
          <span className="flex sm:hidden">
            <Brand href="/" size="sm" />
          </span>
          <nav aria-label="ページの中" className="flex items-center gap-6 text-[17px] font-bold text-muted max-md:hidden">
            <a href="#features" className="hover:text-fg">
              できること
            </a>
            <a href="#price" className="hover:text-fg">
              料金
            </a>
            <a href="#faq" className="hover:text-fg">
              よくある質問
            </a>
          </nav>
          <div className="ml-auto flex items-center gap-4 max-sm:gap-3">
            <ThemeToggle />
            <Link href="/login" className={buttonClass({ variant: "secondary", size: "sm" })}>
              ログイン
            </Link>
            <a href="#apply" className={`${buttonClass({ size: "sm" })} max-sm:hidden`}>
              招待を申し込む
            </a>
          </div>
        </div>
      </header>

      {done === "withdrawn" && (
        <div className={`${section} pt-6`}>
          <SuccessBanner>退会しました。保存していたデータは消しました。ご利用ありがとうございました。</SuccessBanner>
          <ClearNoteDrafts />
        </div>
      )}

      <main className="flex flex-col gap-20 pt-14 pb-20 max-sm:gap-14 max-sm:pt-8 max-sm:pb-14">
        {/* 最初の画面 */}
        <section className={`${section} flex flex-col gap-10 max-sm:gap-8`}>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] items-center gap-12 max-lg:grid-cols-1 max-lg:gap-8">
            <div className="flex flex-col gap-6 max-sm:gap-5">
              <p className="flex flex-col gap-1">
                {/* ロゴに添える一言（ONE ARROW, EVERY FEED）。LP の最初と下の帯だけに出す（docs/design/new_design/README.md の「ロゴ」） */}
                <span className="text-[13px] font-bold tracking-[.25em] text-faint">ONE ARROW, EVERY FEED</span>
                <span className="text-[15px] font-bold text-muted">ひとりで売る人のための SNS 運用ツール</span>
              </p>
              <h1 className="text-[48px] leading-[1.35] font-bold text-pretty max-lg:text-[40px] max-sm:text-[30px] max-sm:leading-[1.45]">
                {/* 行の途中で折れないように、1 行ずつまとめる */}
                <span className="inline-block">いいものはある。</span>
                <br />
                <span className="inline-block">でも発信は苦手。</span>
              </h1>
              <p className="text-[17px] leading-[1.8] text-muted max-sm:text-[15px]">投稿の文は AI が書き、決めた時刻に yabumi が SNS に送ります。</p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 max-sm:flex-col max-sm:items-stretch">
                <a href="#apply" className={buttonClass({ size: "lg", className: "px-8" })}>
                  招待を申し込む（無料）
                </a>
                <span className="text-[14px] text-faint">いまは 10 人ほどの招待制です</span>
              </div>
            </div>
            <Shot name="compose" alt="投稿をつくる画面。1 つの文面を、X・Threads・Instagram・Facebook ページにまとめて予約する" priority sizes="(max-width: 1024px) 100vw, 720px" />
          </div>
          <ul className="grid grid-cols-3 gap-4 max-sm:grid-cols-1 max-sm:gap-2.5">
            {facts.map((f) => (
              <li key={f.label}>
                <Metric label={f.label} value={f.value} unit={f.unit} note={f.note} className="h-full" />
              </li>
            ))}
          </ul>
        </section>

        {/* 悩みと解決 */}
        <section className={`${section} flex flex-col gap-6`} aria-labelledby="pains">
          <h2 id="pains" className={h2}>
            こんなことで止まっていませんか
          </h2>
          <ul className="grid grid-cols-4 gap-4 max-xl:grid-cols-2 max-md:grid-cols-1">
            {pains.map((p) => (
              <li key={p.pain} className={`${card} flex flex-col gap-3 px-6 py-5 max-sm:px-4`}>
                <span className="w-fit rounded-full bg-subtle px-2.5 py-0.5 text-[13px] font-bold text-muted">「{p.pain}」</span>
                <p className="text-[18px] leading-[1.5] font-bold [word-break:auto-phrase]">{p.answer}</p>
                <p className="text-[14px] leading-[1.7] text-faint">{p.short}</p>
                <DisclosureBox label="yabumi でどう楽になるかを表示" size="sm" className="mt-auto">{p.body}</DisclosureBox>
              </li>
            ))}
          </ul>
        </section>

        {/* yabumi が代わりにすること */}
        <section className={`${section} flex flex-col gap-6`} aria-labelledby="flow">
          <h2 id="flow" className={h2}>
            yabumi が代わりにすること
          </h2>
          <ol className="grid grid-cols-4 gap-4 max-lg:grid-cols-2 max-sm:grid-cols-1">
            {steps.map((s, i) => (
              <li key={s.title} className={`${card} flex flex-col gap-2 px-6 py-5 max-sm:px-4`}>
                <span className="num text-metric leading-none font-bold max-sm:text-[30px]">{i + 1}</span>
                <b className="text-[18px]">{s.title}</b>
                <p className="text-[14px] leading-[1.7] text-faint">{s.short}</p>
                <DisclosureBox label={`「${s.title}」の説明を表示`} size="sm" className="mt-auto">{s.body}</DisclosureBox>
              </li>
            ))}
          </ol>
          <p className="text-[17px] leading-[1.8] font-bold max-sm:text-[15px]">あなたがするのは、SNS をつなぐことと、AI の質問に答えて案を選ぶことです。X だけは、送る前に中身を見てください。</p>
        </section>

        {/* 機能の一覧 */}
        <section id="features" className={`${section} flex scroll-mt-20 flex-col gap-6`} aria-labelledby="features-title">
          <h2 id="features-title" className={h2}>
            できること
          </h2>
          <ul className="grid grid-cols-3 gap-4 max-xl:grid-cols-2 max-md:grid-cols-1">
            {features.map((f) => (
              <li key={f.name} className={`${card} flex flex-col overflow-hidden`}>
                {f.shot && (
                  <div className="border-b border-line bg-surface2 p-3 [&>div]:rounded-md">
                    <Shot name={f.shot.name} alt={f.shot.alt} sizes="(max-width: 768px) 100vw, (max-width: 1280px) 50vw, 33vw" />
                  </div>
                )}
                <div className="flex flex-col gap-1.5 px-6 py-5 max-sm:px-4">
                  <h3 className="text-[18px] font-bold">{f.title}</h3>
                  <p className="text-[14px] leading-[1.7] text-muted">{f.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* 必要になったら使えること */}
        <section className={`${section} flex flex-col gap-6`} aria-labelledby="more-title">
          <div className="flex flex-col gap-2">
            <h2 id="more-title" className={h2}>
              必要になったら使えること
            </h2>
            <p className="text-[15px] leading-[1.8] text-muted">最初は使わなくても大丈夫です。慣れてきたら、使ってみてください。</p>
          </div>
          <ul className="grid grid-cols-4 gap-4 max-xl:grid-cols-2 max-sm:grid-cols-1">
            {moreFeatures.map((f) => (
              <li key={f.title} className={`${card} flex flex-col gap-1 px-6 py-4 max-sm:px-4`}>
                <b className="text-[16px]">{f.title}</b>
                <p className="text-[14px] leading-[1.7] text-muted">{f.body}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* 対応 SNS */}
        <section className={`${section} flex flex-col gap-6`} aria-labelledby="sns">
          <h2 id="sns" className={h2}>
            対応している SNS
          </h2>
          <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
            {sns.map((g) => (
              <div key={g.group} className={`${card} flex flex-col gap-3 px-6 py-5 max-sm:px-4`}>
                <b className="text-[16px]">{g.group}</b>
                <ul className={`flex flex-wrap gap-2 ${g.ready ? "" : "opacity-60"}`}>
                  {g.items.map((k) => (
                    <li key={k}>
                      <SnsTag sns={k} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* 料金 */}
        <section id="price" className={`${section} flex scroll-mt-20 flex-col gap-6`} aria-labelledby="price-title">
          <h2 id="price-title" className={h2}>
            料金
          </h2>
          <div className={`${card} grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-8 px-8 py-7 max-md:grid-cols-1 max-md:gap-4 max-sm:px-5 max-sm:py-5`}>
            <div className="flex flex-col gap-1.5">
              <p className="text-[16px] text-muted">いまは招待制の試用</p>
              <p className="num text-[64px] leading-none font-bold max-sm:text-[44px]">
                0<span className="ml-1.5 text-[20px] font-bold text-muted">円</span>
              </p>
            </div>
            <ul className="flex list-disc flex-col gap-1.5 self-center pl-5 text-[15px] leading-[1.8]">
              <li>すべての機能を使えます（AI などには 1 人あたりの月の上限があります）</li>
              <li>10 人ほどの招待制で、申し込みの順にご案内します（時期は決まっていません。お断りすることもあります）</li>
              <li>有料のプランを始めるときは、前もってお知らせします。勝手に請求が始まることはありません</li>
            </ul>
          </div>
        </section>

        {/* アプリを作る人へ（宣伝するものがアプリのときだけの機能。決定 D34） */}
        <section className={`${section} flex flex-col gap-4`} aria-labelledby="apps-title">
          <div className={`${card} flex flex-col gap-4 px-8 py-6 max-sm:px-5 max-sm:py-5`}>
            <div className="flex flex-col gap-1">
              <h2 id="apps-title" className="text-[20px] font-bold max-sm:text-[18px]">
                アプリを作る人へ
              </h2>
              <p className="text-[15px] leading-[1.8] text-muted">宣伝するものがアプリのときは、次の機能も使えます。</p>
            </div>
            <ul className="grid grid-cols-3 gap-x-6 gap-y-3 max-md:grid-cols-1">
              {appFeatures.map((f) => (
                <li key={f.title} className="flex flex-col gap-0.5">
                  <b className="text-[15px]">{f.title}</b>
                  <p className="text-[14px] leading-[1.7] text-muted">{f.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* よくある質問 */}
        <section id="faq" className={`${section} flex scroll-mt-20 flex-col gap-6`} aria-labelledby="faq-title">
          <h2 id="faq-title" className={h2}>
            よくある質問
          </h2>
          <div className={`${card} flex flex-col overflow-hidden`}>
            {faqs.map((f) => (
              <details key={f.q} className="group border-line [&:not(:first-child)]:border-t">
                <summary className="flex cursor-pointer items-center justify-between gap-4 px-6 py-4 text-[16px] font-bold max-sm:px-4 [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <span aria-hidden className="text-muted transition-transform group-open:rotate-45">
                    ＋
                  </span>
                </summary>
                <p className="px-6 pb-5 text-[15px] leading-[1.8] text-muted max-sm:px-4">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* 招待の申し込み */}
        <section id="apply" className={`${section} scroll-mt-20`} aria-labelledby="apply-title">
          <div className={`${card} grid grid-cols-[minmax(0,1fr)_440px] gap-12 px-10 py-9 max-lg:grid-cols-1 max-lg:gap-6 max-sm:px-5 max-sm:py-6`}>
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <h2 id="apply-title" className={h2}>
                  招待を申し込む
                </h2>
                <HelpTip label="招待のしくみ">
                  いまは 10 人ほどの招待制で、無料で試していただいています。申し込みの順にご案内します（時期は決まっていません。お断りすることもあります）。招待が届いたら、メールのボタンからパスワードを決めるだけで使い始められます。
                </HelpTip>
              </div>
              <p className="text-[15px] leading-[1.8] text-muted">メールアドレスを入れていただくと、申し込みの順にご案内します。</p>
            </div>
            <WaitlistForm />
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-nav">
        <div className={`${section} flex flex-wrap items-center gap-x-6 gap-y-3 py-6 text-[14px] text-muted max-sm:text-[13px]`}>
          <span className="flex items-center gap-3">
            <Brand href="/" size="sm" />
            <span className="text-[12px] font-bold tracking-[.2em] text-faint max-sm:hidden">ONE ARROW, EVERY FEED</span>
          </span>
          <nav className="flex flex-wrap gap-x-6 gap-y-2 sm:ml-auto">
            <Link href="/terms" className="hover:text-fg">
              利用規約
            </Link>
            <Link href="/privacy" className="hover:text-fg">
              プライバシーポリシー
            </Link>
            <Link href="/login" className="hover:text-fg">
              ログイン
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
