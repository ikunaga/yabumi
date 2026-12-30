// 利用規約・プライバシーポリシーの版を決める、ただ 1 つの場所（決定 D31。docs/legal.md の「施行したあとの変え方」）。持ち主は実装担当2。
// 版の正は LEGAL_VERSIONS だけ。②の変更をするときに人が書き換えるのは、ここに 1 件足すことだけ。施行日（version）を過ぎると、
// 今の版（currentLegalVersion）・ページの施行日（effectiveDateLabel）・変更のお知らせの終わりが自動で切り替わる。
// 新しい本文に入れ替えるデプロイは、施行日にする。施行日を 2 か所に書かない

export type LegalDoc = "terms" | "privacy";

export type LegalRevision = {
  // 施行日（日本時間の日付、ISO の形 "YYYY-MM-DD"）。これが版の名前（同意の記録もこの値で持つ）
  version: string;
  // 変わる（変わった）文書
  docs: LegalDoc[];
  // 変わる点の要約（1 行ずつ。お知らせ・帯・メール・改定の履歴に出す）
  summary: string[];
  // 利用者に不利な変更か（料金・責任・機能を外すなど。知らせる期間が 30 日以上になる。不利でなければ 14 日以上）
  adverse: boolean;
  // 知らせ始める日（ISO）。最初の制定は null
  noticeFrom: string | null;
  // 前もって知らせずに施行した理由（noticeFrom が null のときだけ）。施行の時点で利用者が運営者だけで、運営者が了承したときに限る（docs/legal.md）
  noticeWaived?: string;
};

// 施行日の古い順。最初の 1 件は制定（2026-10-12）。施行日が先の行は「予定の変更」（upcomingLegalChange）
export const LEGAL_VERSIONS: readonly LegalRevision[] = [
  { version: "2026-10-12", docs: ["terms", "privacy"], summary: ["制定"], adverse: false, noticeFrom: null },
  {
    version: "2026-10-30",
    docs: ["privacy"],
    summary: [
      "利用規約とプライバシーポリシーに同意した記録（版・日時・どこで同意したか）を預かることを書き足しました",
      "規約やポリシーを変えるときに、施行日の前に画面とメールでお知らせする仕組みと、そのための記録と cookie を書き足しました",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待の前）で、運営者が了承した（2026-10-30）",
  },
  {
    // D34・D35。本番に出した日に施行した（D35 は同じ日のうちに足した）
    version: "2026-11-02",
    docs: ["terms", "privacy"],
    summary: [
      "yabumi を、アプリに限らず、宣伝したい商品・サービス・作品がある人のための道具にしました（利用規約 第 1 条）",
      "宣伝するものの種類、行き先の URL、利用者が入れる成果（買った・申し込んだ・予約などの数）を預かり、分析と AI との相談に使います（プライバシーポリシー 第 1 条・送り先・保存期間）",
      "入力欄のマイクのボタンで使う音声入力（ブラウザの音声認識の機能。yabumi は音声を受け取りません）の扱いを書き足しました（プライバシーポリシー 外部のサービスに送るもの）",
      // D35。利用者がオーナーだけのため、同じ日の版に入れた（2026-11-02 オーナーの指示）
      "AI で写真や絵をつくれるようにしました。AI で作った画像には印を付けます。実在の人に似せたり、本物の写真のように見せて誤解させたりする使い方を禁止事項に足しました（利用規約 AI の案・してはいけないこと）",
      "AI で画像をつくるときに、絵の説明を Google（Gemini API）に送ります。作った枚数と費用を記録し、候補の画像は 1 日で消します（プライバシーポリシー 送り先・預かる情報・保存期間）",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（2026-10-30 のあとも招待していない）で、運営者が了承した（2026-11-02）",
  },
  {
    // 学びの記録（今日の用語・ひとこと。4.47）。施行日は本番に出す日（デプロイが翌日以降なら PM がその日に直す）
    version: "2026-11-03",
    docs: ["privacy"],
    summary: [
      "使いながらマーケティングの用語を覚えられる「今日の用語」と「ひとこと」を足しました。読んだ用語と、出したひとことの記録を預かります（プライバシーポリシー 預かる情報・使い道・保存期間）",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待していない）で、運営者が了承した（2026-11-03）",
  },
  {
    // X の人気の投稿をネタの元にする（A・B。architecture.md の 4.52）。施行日は本番に出す日（デプロイが翌日以降なら PM がその日に直す）
    version: "2026-11-06",
    docs: ["terms", "privacy"],
    summary: [
      "X で人気の投稿をネタの元にできるようにしました。貼った投稿の URL と写した文を AI に送り、ネタ出しの会話に残します。yabumi の中で探すときは、検索の言葉を X に送り、公開の投稿を取り寄せて表示します（保存しません）（プライバシーポリシー 預かる情報・送り先・保存期間）",
      "X の人気の投稿を探す回数の上限と、他の人の投稿を書き写して自分のものとして投稿することの禁止を足しました（利用規約 料金と上限・してはいけないこと）",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待していない）で、運営者が了承した（2026-11-06）",
  },
  {
    // 絵の説明のフォーマット（architecture.md の 4.25 の ②）と、プロジェクトの数の上限（利用規約。1 日 1 版なので同じ版に入れた）。
    // 施行日は本番に出す日（了承は 2026-11-07。本番に出すのが 2026-11-09 になったので、施行日をその日に付け直した）
    version: "2026-11-09",
    docs: ["terms", "privacy"],
    summary: [
      "AI で画像をつくるときの絵の説明を、フォーマットとして登録して使い回せるようにしました。登録したフォーマットを預かり、絵の説明の案を作るときに AI（Anthropic）に送ります（プライバシーポリシー 預かる情報・送り先・保存期間）",
      "プロジェクトは 1 人 10 個まで作れるようにしました（利用規約の『料金と上限』）。",
    ],
    // 今まで無制限だったプロジェクトの数を縛るので、利用者に不利な変更（知らせる期間は置かない理由は noticeWaived）
    adverse: true,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待していない）で、運営者が了承した（2026-11-07）",
  },
  {
    // 投稿のフォーマット（docs/design/post-formats.md、architecture.md の 4.56。② として扱った。了承は 2026-11-10）。
    // 施行日は本番に出す日（PM が本番に出す日に合わせる）
    version: "2026-11-11",
    docs: ["privacy"],
    summary: [
      "くり返し出す投稿の型を「投稿のフォーマット」として登録し、投稿をつくるときに使えるようにしました。登録したフォーマットを預かり、AI でフォーマットの案を作るときと、フォーマットに沿って投稿に整えるときに AI（Anthropic）に送ります（プライバシーポリシー 預かる情報・使い道・送り先・保存期間）",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待していない）で、運営者が了承した（2026-11-10）",
  },
  // シリーズ投稿（docs/design/format-series.md の 5。②。オーナーが了承 2026-11-13）と、整えた画像の元を預かる（architecture.md の 4.68。②。保存期間が延びるため。了承は 2026-11-13）。
  // 同じ日に出すので 1 つの版にまとめた（1 日 1 版）。施行日は本番に出す日に PM が合わせる
  {
    version: "2026-11-14",
    docs: ["privacy"],
    summary: [
      "投稿のフォーマットを「シリーズ」にして、一部の穴を AI が毎回ちがう中身で埋められるようにしました。シリーズの設定と、回ごとの答えと穴の言葉（シリーズの記録）を預かり、次の回の案を作るときに AI（Anthropic）に送ります（プライバシーポリシー 預かる情報・使い道・送り先・保存期間）",
      "投稿に添えた画像に見出しを付けた・縦横を整えた・調整したとき、あとで直したり元に戻したりできるように、元の画像と整え方も預かります。元の画像は、その画像と同じ期間置きます（前は投稿に添えないまま 1 日で消していました）（プライバシーポリシー 預かる情報・保存期間）",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待していない）で、運営者が了承した（2026-11-13）",
  },
  // SNS のコメントに気付く（docs/legal.md の「SNS のコメントに気付く版」。② として扱った。了承は 2026-11-14）。施行日は本番に出す日に PM が合わせる
  {
    version: "2026-11-15",
    docs: ["privacy"],
    summary: [
      "Threads・Instagram・Facebook で yabumi から送った投稿に付いたコメント（書いた人の名前・本文・日時）を、送ってから 7 日まで読み、画面に並べて、新しいコメントの件数をスマホに知らせるようにしました。コメントは 30 日で消し（SNS を外したとき・投稿を取り消したとき・退会したときはすぐに）、AI には送りません（プライバシーポリシー 預かる情報・使い道・送り先・保存期間・消し方）",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待していない）で、運営者が了承した（2026-11-14）",
  },
  // TikTok の連携（docs/legal.md の「案: TikTok の連携」）・投稿に動画を添える（docs/design/video.md の 9.、「案: 投稿に動画を添える」）・
  // YouTube の連携（「案: YouTube の連携」）。どれも ② として扱い、オーナーの了承は 2026-11-15。
  // 前は 2026-11-16（TikTok）と 2026-11-17（動画・YouTube）の 2 つの版に分けていたが、2026-11-15 に main を本番に出すので 1 つの版にまとめた。
  // 1 日 1 版の決まりで、2026-11-15 は SNS のコメントの版で使っている（すでに本番に出した）ため、その次の日の版にした。
  // 2026-11-15 に本番に出し、2026-11-16 に施行する（オーナーが了承 2026-11-15）
  {
    version: "2026-11-16",
    docs: ["terms", "privacy"],
    summary: [
      "TikTok をつないで、写真の投稿を送れるようにしました（そのまま投稿する・TikTok のアプリの受信箱に下書きとして送る）。TikTok に、投稿のタイトルと説明・添えた画像・公開範囲などの設定・AI で作った画像かどうか・アクセストークンを送り、送るときに選んだ設定と同意した日時を預かります（プライバシーポリシー 預かる情報・送り先・外国への送信・保存期間・消し方）",
      "TikTok に送るときは、公開範囲・コメント・宣伝の内容の表示を利用者が選び、TikTok の音楽の利用の確認（とブランドコンテンツのポリシー）に同意することと、TikTok への投稿は本サービスからは取り消せないことを書き足しました（利用規約 SNS との連携）",
      "投稿に動画を添えられるようにしました。動画（利用者の端末で MP4 の形にそろえ、撮影の場所などの情報を取り除いたもの）と長さ・大きさを預かり、Threads・Instagram・Facebook に送ります。送り終えて 1 日で消します（プライバシーポリシー 預かる情報・送り先・保存期間・消し方）",
      "動画の上限（長さ・大きさ・1 か月の本数）と、権利を持っていない音楽・映像や、写っている人の同意を得ていない動画を送らないことを書き足しました（利用規約 料金・してはいけないこと）",
      "YouTube をつないで、動画を送れるようにしました。YouTube API サービスを使い、YouTube（Google）に、動画・タイトル・説明・公開範囲・子ども向けかどうか・改変や合成の申告・カテゴリ・アクセストークンを送り、チャンネルの名前と、送るときに選んだ設定と同意した日時、アップロードの途中の情報を預かります。Google のプライバシーポリシーと、Google の設定からの取り消し方を書き足しました（プライバシーポリシー 預かる情報・送り先・YouTube API サービスの利用・保存期間・消し方）",
      "YouTube に送るときは YouTube 利用規約に従い、公開範囲・子ども向けかどうか・改変や合成の申告を利用者が選ぶことと、上げた動画は本サービスからは直したり消したりしないことを書き足しました（利用規約 SNS との連携）",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待していない）で、運営者が了承した（2026-11-15）",
  },
  // 自動の投稿（docs/legal.md の「案: 自動の投稿」。docs/design/auto-post.md の 6.2）。② として扱い、オーナーの了承は 2026-11-17。
  // 投稿のフォーマットの画像（「案: 投稿のフォーマットの画像」。② として扱い、オーナーの了承は 2026-11-17）も、同じ日に出す前提でこの版にまとめた（1 日 1 版）。
  // 2026-11-17 に施行した（タグ legal-2026-11-17）
  {
    version: "2026-11-17",
    docs: ["terms", "privacy"],
    summary: [
      "決めた曜日と時刻に AI が投稿を作って送る『自動の投稿』を足しました。自動の投稿の設定・回ごとの記録・承認の記録・お知らせの予定を預かり、文を作るときに設計と材料と前の回の本文を AI（Anthropic）に送ります（プライバシーポリシー 預かる情報・使い道・送り先・保存期間）",
      "自動の投稿は利用者が設定して同意したときだけ動き、送った投稿の責任は利用者にあること、X・TikTok・YouTube は承認したものだけ送ること、運営者が自動の投稿を止めることがあることを書き足しました（利用規約 本サービスでできること・AI の案・利用の停止）",
      // 投稿のフォーマットの画像（docs/legal.md の「案: 投稿のフォーマットの画像」。オーナーの了承 2026-11-17）。
      // 今は自動の投稿と同じ日に出す前提で、この版に 1 行足した。別の日に出すなら、この行を新しい版に移す（tests/format-image-legal.test.ts）
      "投稿のフォーマットに画像の設定を持たせ、その回の穴の言葉から AI の画像をつくれるようにしました。画像の設定を預かり、画像をつくるときに、絵の説明と穴に入れた言葉（シリーズの答えを含む）を AI（Anthropic・Google）に送ります（プライバシーポリシー 預かる情報・送り先）",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待していない）で、運営者が了承した（2026-11-17）",
  },
  // 運営者が利用者ごとに自動の投稿を止める（docs/legal.md の「運営者が自動の投稿を止めた記録の版」。② として扱い、オーナーの了承は 2026-11-18）。
  // 2026-11-18 に本番に出し、同じ日に施行する（2026-11-18 オーナーがデプロイを了承）
  {
    version: "2026-11-18",
    docs: ["privacy"],
    summary: [
      "利用規約に反するおそれがあるときに、運営者が利用者ごとに自動の投稿を止めた記録（止めた・解除した日時、運営者のメモ）を預かり、退会まで残すことを書き足しました（プライバシーポリシー 預かる情報・使い道・保存期間）",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待していない）で、運営者が了承した（2026-11-18）",
  },
  // 伸びた投稿からフォーマットの案（docs/legal.md の「伸びた投稿からの提案の版」。docs/design/winning-posts.md の 7.）。② として扱う（PM の判断 2026-11-19）。
  // 施行日は 2026-11-20 で確定（2026-11-20 オーナーが /privacy の文を了承）。同じ日のほかの ② の変更は、この版の summary に足す
  // 伴走の毎週の振り返りに目標の数字を入れる（docs/legal.md の「伴走の毎週の振り返りに目標の数字を入れる版」。② として扱った。docs/design/goals-model.md の 13.3）も、この版の summary に足した（2026-11-20 オーナーの了承）
  {
    version: "2026-11-20",
    docs: ["privacy"],
    summary: [
      "いつもより伸びた自分の投稿から、投稿のフォーマットの案を AI がつくれるようにしました。案をつくるときに、選んだ投稿の本文と、いつもの何倍見られたか・押されたか（倍率だけ）を AI（Anthropic）に送ります。毎週の振り返りのメールに、伸びた投稿の本文の 1 行目を入れます（プライバシーポリシー 送り先）",
      "伴走の毎週の振り返りに、目標の進み具合（メールは目標の文と数字、スマホの通知は数字だけ。届かない見込みのときはそのこと）を入れるようにしました（プライバシーポリシー 外部のサービスに送るもの）",
      "自動の投稿で、見本に指示を出して書き方を直し、同じ材料から作り直せるようにしました。書き方の指示を設定に預かり、作った見本を 1 日だけ預かります（見本はそのまま最初の回にもできます）。（プライバシーポリシー 預かる情報・使い道・送り先・保存期間）",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待していない）で、運営者が了承した（2026-11-19）",
  },
  // 自動の回の画像と、サーバーで重ねる見出し・AI の印（docs/legal.md の「案: 自動の回の画像」。docs/design/auto-sample-image.md の 6.・10.・11.）。
  // ② として扱い、2026-11-20 オーナーが了承。2026-11-20 の版は施行済みなので、1 日 1 版で 2026-11-21 に出す（PM）
  {
    version: "2026-11-21",
    docs: ["terms", "privacy"],
    summary: [
      "自動の投稿で、設定すると回ごとに AI の画像をつくって添え、AI が書いた見出しを重ねられるようにしました。そのとき、あなたがその場で押していなくても、絵の説明を AI（Google）に、画像の場面を書くための本文を AI（Anthropic）に送ります。AI で作った画像を送るときは、Threads・Instagram・X に AI で作ったことの印を付けます（プライバシーポリシー 預かる情報・使い道・送り先、利用規約 AI の案）",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待していない）で、運営者が了承した（2026-11-20）",
  },
  // 自動投稿の知らせをメールでも送る（docs/legal.md の「案: 自動投稿の知らせをメールでも送る」。② として扱い、2026-11-23 オーナーが了承。
  // 誰も招待していないので知らせる期間を省き、本番に出す日を施行日にする。feat/auto-post-mail・legal/auto-post-mail）
  {
    version: "2026-11-23",
    docs: ["privacy"],
    summary: [
      "自動投稿で、確認が要るときや止まったときに、メールでも知らせるようにしました。このメールは、「お知らせの設定」で止められます。メールには、プロジェクトの名前・自動投稿の設定の名前・送る日時・SNS の名前・止まった理由・画面へのリンクを入れ、投稿の本文は入れません（プライバシーポリシー 預かる情報・使い道・送り先・消し方）",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待していない）で、運営者が了承した（2026-11-23）",
  },
  // 使い方のヘルプ（docs/legal.md の「使い方のヘルプ」。docs/design/help-chat.md）。新しい使い道なので ② として扱い、2026-12-06 オーナーが了承。
  // 誰も招待していないので知らせる期間を省き（2026-11-02 と同じ形）、本番に出す日を施行日にする（12-07 に出すなら PM がその日に直す）
  {
    version: "2026-12-06",
    // 成果を受け取る API は、同じ日の版に書き足した（利用者が運営者だけの間は、② も本番に出す日を施行日にし、同じ日に版があればそこに書き足す。2026-12-06 オーナーの指示。docs/legal.md の「成果を受け取る API」）
    docs: ["terms", "privacy"],
    summary: [
      "画面の右下の「?」から、yabumi の使い方を AI に聞けるようにしました。書いた質問、直前に聞いた 3 回分の質問と答え、いま開いている画面のアドレスを AI（Anthropic）に送ります。プロジェクトや投稿の中身は送りません。質問と答えは yabumi には保存せず、AI の利用量だけを記録します（プライバシーポリシー 預かる情報・使い道・送り先）",
      "自分のサイトやアプリのサーバーから、会員登録と有料の会員になった数を API で送り、分析の「成果」に出せるようにしました。種類・日・件数（短縮リンクから来た人のときは、どの SNS とどの短縮リンクか）の日ごとの合計と、API のキーのハッシュ、受けた数・断った数を預かります。顧客の氏名・メールアドレス・会員の ID などは受け取りません（プライバシーポリシー 預かる情報・使い道・送り先・保存期間・消し方）",
      "API のキーは利用者が自分の責任で管理し、漏れたおそれがあるときはすぐに使えなくすることと、API で個人を特定できる情報を送らないことを書き足しました（利用規約 利用者が入れた内容）",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待していない）で、運営者が了承した（2026-12-06）",
  },
  // 2 段階認証（docs/legal.md の「2 段階認証」。4.84）。新しく預かる情報（認証アプリの秘密のキー、6 桁を確認した日時と IP アドレス）なので ② として扱う。
  // 利用者が運営者だけの間は、本番に出す日を施行日にする（2026-12-06 オーナーの指示）。日付は仮。取り込むときに PM が本番に出す日に合わせる
  {
    version: "2026-12-13",
    docs: ["terms", "privacy"],
    summary: [
      "ログインに、2 段階認証（パスワードのあとに、スマホの認証アプリの 6 桁も入れる）を選べるようにしました。有効にした方の、認証アプリの秘密のキーと、6 桁を確認した日時・IP アドレスを預かります。止めるか退会すると消します（プライバシーポリシー 預かる情報・保存期間・消し方・安全のための取り組み）",
      "パスワードを変えるとき、ログインから 24 時間たっていれば、メールの確認のコードで本人かどうかを確かめるようにしました（プライバシーポリシー 安全のための取り組み）",
      "2 段階認証の認証アプリは利用者が管理し、なくしたときは運営者が本人と確認できるまでログインできないことを書き足しました（利用規約 登録とアカウント）",
      "いつもと違う端末からのログイン、パスワードの変更、2 段階認証の設定の変更を、メールで本人に知らせるようにしました。そのため、ログインに使ったブラウザの印（cookie のランダムな番号から作った値）と大まかな端末の名前・日時を預かります（プライバシーポリシー 預かる情報・使い道・外部のサービス・保存期間・安全のための取り組み・cookie）",
      "2 段階認証の 6 桁を続けて間違えたときに一時止めるため、間違えた回数と止めた時刻を預かります（プライバシーポリシー 預かる情報・保存期間・安全のための取り組み）",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待していない）。利用者が運営者だけの間は、② も知らせる期間を置かず、本番に出す日を施行日にする（2026-12-06 オーナーの指示）。2 段階認証は 2026-12-12 オーナーの了承。ログインの見張り（端末の知らせ・6 桁の失敗の上限）は 2026-12-13 オーナーの了承（PM の依頼）",
  },
  // プロジェクトのアイコン（docs/legal.md の「プロジェクトのアイコン」。4.87）。新しく預かる情報（アイコンの画像・色・App Store から取り込んだ日時）と、
  // 新しい送り先（Apple の iTunes Search API にアプリの ID と国を送る）なので ② として扱う。
  // アカウントの画像（docs/legal.md の「アカウントの画像」。4.88）も新しく預かる情報なので ② で、同じ日の版に書き足した
  {
    version: "2026-12-30",
    docs: ["privacy"],
    summary: [
      "プロジェクトごとにアイコンを付けられるようにしました。選んだ画像は 256 ピクセル四方の JPEG に縮め、撮影の場所などの情報を消して預かります。頭文字の丸の色も預かります（プライバシーポリシー 預かる情報・使い道・保存期間・消し方）",
      "アプリのプロジェクトでは、「App Store のアイコンを取り込む」を押すと、App Store の URL にあるアプリの ID と国を Apple に送り、アイコンを取り込みます。取り込める回数に上限があるため、取り込んだ日時を 1 日だけ預かります（プライバシーポリシー 預かる情報・使い道・外部のサービスに送るもの・保存期間）",
      "アカウントに画像を設定できるようにしました。プロジェクトのアイコンと同じく、256 ピクセル四方の JPEG に縮め、撮影の場所などの情報を消して預かります。画面の右上の丸に出し、見えるのは本人だけです（プライバシーポリシー 預かる情報・使い道・保存期間・消し方）",
    ],
    adverse: false,
    noticeFrom: null,
    noticeWaived: "施行の時点で利用者は運営者だけ（招待していない）。利用者が運営者だけの間は、② も知らせる期間を置かず、本番に出す日を施行日にする（2026-12-06 オーナーの指示）。プロジェクトのアイコンと App Store からの取り込みは 2026-12-30 オーナーの了承（PM の依頼）。アカウントの画像は 2026-12-30 オーナーの依頼で、PM の指示で同じ版に書き足した",
  },
];

// 知らせる期間（日）。利用者に不利でない変更は 14 日以上、不利な変更は 30 日以上（2026-10-12 オーナーの決定）
export const NOTICE_DAYS = { normal: 14, adverse: 30 } as const;

// 日本時間の今日（ISO "YYYY-MM-DD"）
export function todayJst(now: Date = new Date()): string {
  return new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

// 施行日が今日（日本時間）以前の版のうち、最新のもの
export function currentRevision(now: Date = new Date(), history: readonly LegalRevision[] = LEGAL_VERSIONS): LegalRevision {
  const today = todayJst(now);
  const past = history.filter((r) => r.version <= today);
  return past.at(-1) ?? history[0];
}

// 今の版の名前（施行日の ISO）。同意の記録と再同意の比較は、これだけを使う
export function currentLegalVersion(now: Date = new Date(), history: readonly LegalRevision[] = LEGAL_VERSIONS): string {
  return currentRevision(now, history).version;
}

// 施行日が今日より後の変更（いちばん近いもの）。なければ null。知らせ始める日の前でも返す（出すかどうかは noticeStarted で決める）
export function upcomingLegalChange(now: Date = new Date(), history: readonly LegalRevision[] = LEGAL_VERSIONS): LegalRevision | null {
  const today = todayJst(now);
  return history.find((r) => r.version > today) ?? null;
}

// 知らせ始める日を過ぎているか（ページのお知らせ・帯・メールは、この日から出す）
export function noticeStarted(change: LegalRevision, now: Date = new Date()): boolean {
  return change.noticeFrom !== null && change.noticeFrom <= todayJst(now);
}

// 施行済みの版（改定の履歴。古い順）
export function publishedHistory(now: Date = new Date(), history: readonly LegalRevision[] = LEGAL_VERSIONS): LegalRevision[] {
  const today = todayJst(now);
  return history.filter((r) => r.version <= today);
}

// "2026-10-12" → "2026年10月12日"
export function formatLegalDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${y}年${m}月${d}日`;
}

// ページなどに出す、今の版の施行日。doc を渡すと、その文書が最後に変わった版の施行日（利用規約のページで、変わっていない規約の施行日を動かさない）
export function effectiveDateLabel(now: Date = new Date(), doc?: LegalDoc, history: readonly LegalRevision[] = LEGAL_VERSIONS): string {
  if (!doc) return formatLegalDate(currentLegalVersion(now, history));
  const changed = publishedHistory(now, history).filter((r) => r.docs.includes(doc));
  return formatLegalDate((changed.at(-1) ?? currentRevision(now, history)).version);
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

// 版の一覧の決まりを確かめる（テストで使う）。問題があれば、その説明を返す
export function historyProblems(history: readonly LegalRevision[] = LEGAL_VERSIONS): string[] {
  const problems: string[] = [];
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  history.forEach((r, i) => {
    if (!iso.test(r.version)) problems.push(`${r.version}: 施行日は YYYY-MM-DD で書く`);
    if (i > 0 && r.version <= history[i - 1].version) problems.push(`${r.version}: 施行日の古い順に並べる`);
    if (!r.summary.length || !r.docs.length) problems.push(`${r.version}: 要約と、変わる文書を書く`);
    if (i === 0) return;
    if (r.noticeFrom === null && r.noticeWaived?.trim()) return;
    if (!r.noticeFrom || !iso.test(r.noticeFrom)) {
      problems.push(`${r.version}: 知らせ始める日（noticeFrom）を書く`);
      return;
    }
    const need = r.adverse ? NOTICE_DAYS.adverse : NOTICE_DAYS.normal;
    if (daysBetween(r.noticeFrom, r.version) < need) problems.push(`${r.version}: 知らせ始める日から施行日まで ${need} 日以上あける（${r.adverse ? "不利な変更" : "不利でない変更"}）`);
  });
  return problems;
}

// ログイン後の帯に出す変更。予定の変更があり、知らせ始める日を過ぎていて、その版の帯をまだ閉じていない（seenVersion と違う）ときだけ。
// 施行日を過ぎると予定の変更でなくなるので、出さない
export function legalBannerChange(now: Date, seenVersion: string | undefined, history: readonly LegalRevision[] = LEGAL_VERSIONS): LegalRevision | null {
  const change = upcomingLegalChange(now, history);
  if (!change || !noticeStarted(change, now) || seenVersion === change.version) return null;
  return change;
}
