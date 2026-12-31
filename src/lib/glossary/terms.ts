// 用語解説（要求 F12、docs/architecture.md の 4.45）。画面に出てくるマーケティング用語と、運用しながら身につけたい基本の考え方を、素人にもわかる言葉で説明する。
// key は <Term k="...">・/glossary/<key>（詳細ページ）・前からの /glossary#key のリンク（入口で /glossary/<key> へ移す）が使うので変えない。将来は DB（glossary_terms）へ移し、AI による追加解説とつなげる。

import { xMonthYen, xPostYen } from "@/lib/sns/x/pricing";

// 「くわしく」を開くと出る中身。段落・箇条書き・比べる表（表はスマホでは行ごとのカードにする）
export type GlossaryBlock =
  | { kind: "p"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "table"; caption: string; head: string[]; rows: string[][] };

export type GlossaryTerm = {
  label: string;
  reading?: string;
  // いつも見せる説明（2〜3 文）。<Term> のポップアップにも出す
  summary: string;
  example?: string;
  // 長い説明・表・例（用語集の「くわしく」を開くと出る）
  details?: GlossaryBlock[];
  // 関係する語（用語集の「関連:」。key が用語集にあることをテストで確かめる）
  related?: string[];
};

export const glossary = {
  persona: {
    label: "ペルソナ",
    summary:
      "宣伝したいものを届けたい「たった一人の典型的な顧客像」。年齢・職業・悩み・SNS の使い方まで具体的に決めると、投稿の言葉選びがぶれなくなります。",
    example: "例:「子どもの習い事を探している 30 代の会社員。夜 22 時ごろ Instagram を眺めている」（教室の場合）。「残業続きで家計簿が続かない 28 歳。夜 23 時ごろ X を見ている」（アプリの場合）",
    related: ["contentPillar", "toneAndManner", "harm"],
  },
  conversion: {
    label: "コンバージョン",
    summary:
      "見てもらうだけでなく、こちらが望む行動まで進んでもらうこと。リンク先のページで「買う」「申し込む」「予約する」「ダウンロードする」などがそれに当たります。yabumi では、投稿からリンク先へ進んだ回数（短縮リンクのクリック）と、その先の成果を測ります。",
    example: "例: お店なら予約、教室なら体験の申し込み、ネットショップなら注文、アプリならダウンロード。",
    related: ["marketingFunnel", "kgi", "shortLink"],
  },
  kgi: {
    label: "KGI",
    reading: "ケージーアイ",
    summary: "最終的にたどり着きたいゴールの数字。例:「3 か月で体験の申し込み 30 件」「3 か月で 1,000 ダウンロード」。日々追う小さな数字は KPI と呼びます。",
    related: ["kpi", "milestone", "roadmap"],
  },
  kpi: {
    label: "KPI",
    reading: "ケーピーアイ",
    summary: "KGI に向かう途中で、日々追いかける小さな目標の数字。",
    example: "例: 予約のページへのクリックを週 15 回、投稿の見られた数を週 2,000 回。KPI は 1〜3 個に絞って決めます。投稿の本数は KPI にしません。毎週何本出すかは、「アカウントの方針」の「週の回数」で決めます。",
    related: ["kgi", "milestone", "roadmap", "marketingFunnel"],
  },
  milestone: {
    label: "中間の目標",
    summary: "KGI（3 か月の目標）を 4 週ごとに分けた、途中の目標の数字。4 週ごとに結果と比べて、次の 4 週の目標と投稿の本数を決め直します。",
    example: "例: KGI「3 か月で予約 30 件」→ 1 か月目 6 件・2 か月目 10 件・3 か月目 14 件（慣れるほど増えるので、後ろほど多めにします）。",
    related: ["kgi", "kpi", "roadmap"],
  },
  impression: {
    label: "インプレッション",
    summary: "投稿が画面に表示された回数。同じ人が 2 回見れば 2 と数えます。yabumi の分析では、「見られた数」と出します。",
    related: ["marketingFunnel", "awareness", "views", "reach"],
  },
  awareness: {
    label: "認知",
    reading: "にんち",
    summary:
      "宣伝したいもの（お店・商品・作品・アプリなど）の存在を知ってもらうこと。買う・申し込む・使うの手前の、いちばん最初の段階です。始めたばかりのアカウントは、まず認知を広げることを目標にするのが一般的です。",
    example: "例:「駅前でパン教室といえば、あの教室」と思い出してもらえる状態。",
    related: ["marketingFunnel", "impression"],
  },
  contentPillar: {
    label: "投稿の柱",
    summary:
      "アカウントで繰り返し発信する「投稿の種類」のこと。3〜4 本決めておくと、毎回ゼロからネタを考えずに済み、見る人にも「何のアカウントか」が伝わります。柱ごとに割合も決めると、宣伝ばかりになるのを防げます。",
    example: "例（焼き菓子のネットショップ）:「季節のお菓子 40%・作っている裏側 30%・お店の紹介 20%・顧客の声 10%」。",
    related: ["toneAndManner", "persona"],
  },
  concept: {
    label: "コンセプト",
    summary:
      "このアカウントが「誰の・どんな悩みを・どうやって解決するのか」を 1 文にまとめたもの。決めておくと、投稿やプロフィールで迷ったときの軸になり、見た人にも「自分のためのアカウントだ」と伝わります。",
    example: "例:「子どもの習い事に迷う 30 代の親の『続くか不安』を、体験と月謝の見える化で解決する教室」。",
    details: [
      {
        kind: "list",
        items: [
          "Who（誰の）: 届けたい相手。ペルソナで決めた人",
          "What（どんな悩みを）: その人が困っていること",
          "How（どうやって解決するか）: あなたの商品・サービスならではのやり方",
        ],
      },
      { kind: "p", text: "3 つをつなげて 1 文にします。長くなったら、いちばん伝えたいところだけを残します。" },
    ],
    related: ["persona", "story", "contentPillar", "harm"],
  },
  harm: {
    label: "HARM（人の 4 つの悩み）",
    reading: "ハーム",
    summary:
      "人が強く気にする悩み・望みを、健康（Health）・夢や仕事（Ambition）・人間関係（Relationship）・お金（Money）の 4 つに分けたもの。投稿が読む人のどの悩みに触れるかを決めておくと、「自分のことだ」と思ってもらいやすくなります。",
    example: "例: 整体院が「デスクワークの肩こり」（健康）に触れる投稿、教室が「子どもと過ごす時間」（人間関係）に触れる投稿。",
    details: [
      {
        kind: "table",
        caption: "4 つの悩み・望みと、投稿の例",
        head: ["分類", "どんな悩み・望みか", "投稿の例"],
        rows: [
          ["健康・美容（Health）", "体の不調、疲れ、見た目、食べ物の安心", "整体・ヨガ教室の「座りっぱなしで肩がつらい人へ」、パン屋の「子どもにも安心な材料のこと」"],
          ["夢・仕事（Ambition）", "うまくなりたい、資格や仕事、好きなことを形にしたい、時間がほしい", "教室の「資格を目指す人の 1 日」、フリーランスの「任せると楽になる作業」、作品の発信の「作り始めたころの話」"],
          ["人間関係（Relationship）", "家族や子ども、友だち、職場の人、ひとりの寂しさ", "お店の「家族で来られる時間帯」、アプリの「離れて暮らす親との連絡」"],
          ["お金（Money）", "節約、長く使えるか、払う価値があるか", "ネットショップの「長く使えて結局お得な選び方」、家計簿アプリの「続けるコツ」"],
        ],
      },
      { kind: "p", text: "全部に触れようとせず、1 つの投稿で 1 つに絞ります。届けたい相手が本当に持っている悩みを選びます。「アカウントの方針」の「相手の困りごと」に書いた悩みです。お知らせなど、どれにも当たらない投稿があってかまいません。" },
      {
        kind: "p",
        text: "不安をあおる書き方（「このままでは〜」「知らないと損」）はしません。健康・美容の効き目や、もうかることは約束しません（薬機法や景品表示法などの決まりがあります）。yabumi の AI も、ネタを出すときにこの考え方を使い、ネタの案に「悩み: 人間関係」のように出します。",
      },
    ],
    related: ["persona", "concept", "contentPillar"],
  },
  story: {
    label: "ストーリー（共感）",
    summary:
      "発信する人が、なぜ始めたのか・どんな経験をしてきたのか・どんな悩みを乗り越えたのかという話。似た商品やサービスが多い中で、「この人から買いたい」と思ってもらう理由になります。見た人が自分の経験と重ねやすく、覚えてもらいやすくなります。",
    example: "例:「体がかたくて最初のヨガ教室をやめた先生が、かたい人のための教室を開いた」。",
    details: [
      { kind: "p", text: "大きな成功の話でなくてかまいません。小さな失敗や迷いのほうが、共感されやすいこともあります。" },
      { kind: "p", text: "話を盛らず、本当のことだけを書きます。話したくないことは書かなくて大丈夫です。" },
    ],
    related: ["concept", "contentPillar", "buildInPublic"],
  },
  hashtag: {
    label: "ハッシュタグ",
    summary:
      "投稿に付ける「# から始まる言葉」。押すと同じ言葉の付いた投稿が並ぶので、その話題が好きな人に見つけてもらう入り口になります。人が多すぎるタグ（#おすすめ など）はすぐ流れて埋もれ、少なすぎるタグはだれも見ていません。届けたい相手が実際に見ている、話題のはっきりしたタグを、ネタに合うときだけ付けます。宣伝のためだけのタグ（#拡散希望 など）は嫌われるので使いません。",
    example: "例: 顧客に届けたいなら、作り手の言葉（#ハンドメイド作家 など）より、買う人の側の言葉（#手作りアクセサリー など）。",
    related: ["contentPillar", "ugc"],
  },
  toneAndManner: {
    label: "トンマナ",
    reading: "トーン・アンド・マナー",
    summary:
      "投稿の口調や雰囲気の決まりごと。です・ます調か、絵文字を使うか、専門用語を避けるかなどを決めておくと、誰が書いても・いつ書いても同じアカウントらしさが出ます。",
    example: "例:「です・ます調。親しみやすく。絵文字は 1 投稿に 1 つまで」。",
    related: ["contentPillar", "persona"],
  },
  roadmap: {
    label: "ロードマップ",
    summary:
      "最終の目標（KGI）までの道のりを、週ごとのタスクに分けて並べたもの。「今週は何をすればいいか」が見えるので、迷わずに続けられます。やってみて合わなければ、いつでも見直します。",
    example: "例: 目標「3 か月で予約 30 件」→ 1 週目「投稿の柱ごとに 1 本ずつ書く」、2 週目「反応のよかった柱でもう 1 本と、予約のページへの短縮リンク」。",
    related: ["kgi", "kpi", "milestone"],
  },
  proAccount: {
    label: "プロアカウント",
    summary:
      "Instagram の、仕事や活動の発信に使う種類のアカウントです。ビジネスとクリエイターの 2 つがあります。無料で、いつでも切り替えたり戻したりできます。投稿の見られた数などがわかるようになります。yabumi のようなツールから投稿できるのは、この種類だけです。",
    example: "切り替え方: Instagram のアプリ →「設定とアクティビティ」→「アカウントの種類とツール」→「プロアカウントに切り替える」。迷ったらクリエイターを選びます。",
    related: ["snsTraits"],
  },
  facebookPage: {
    label: "Facebook ページ",
    summary:
      "お店・サービス・作品などのために作る、Facebook の公開のページ。個人のプロフィールとは別のものです。yabumi のようなツールから Facebook に投稿できるのはページだけで、個人のプロフィールには投稿できません。",
    example: "作り方: Facebook →「メニュー」→「ページ」→「新しいページを作成」。お店・サービス・作品の名前で作るのがおすすめです。",
    related: ["snsTraits"],
  },
  newsletter: {
    label: "ニュースレター",
    summary:
      "登録してくれた読者に、メールで届ける定期的なお便り。SNS の投稿はおすすめの表示に左右されますが、ニュースレターは読者の受信箱に直接届きます。Substack はニュースレターを書いて届けるためのサービスです。",
    example: "例:「月に 1 回、新作と教室の予定を登録者に届ける」。",
    related: ["ownedAudience", "ownedMedia"],
  },
  ownedAudience: {
    label: "自分で持てる読者",
    summary:
      "SNS の運営の都合（表示の仕組みの変更やアカウントの停止）に左右されずに、自分から届けられる読者のこと。ニュースレターの読者のメールアドレスが代表です。SNS のフォロワーは、SNS の側の持ち物に近いと考えます。",
    related: ["newsletter", "ownedMedia"],
  },
  payPerUse: {
    label: "X の API の費用",
    summary:
      `X は、yabumi のようなツールから投稿するとき、1 本ごとにお金がかかります。使った分だけ払う方式です。本文に URL がない投稿は、1 本 約 ${xPostYen(false)} 円です。URL がある投稿は、1 本 約 ${xPostYen(true)} 円です。X に送る料金には、月の上限があります。上限は、1 人ごとと、yabumi を使う人みんなの分があります。上限に達すると、その月は yabumi から X に送れません。X のアプリで、手動で投稿してください。`,
    example: `例: 月 30 本、すべて URL なしなら約 ${xMonthYen(30, false)} 円です。すべて URL ありなら約 ${xMonthYen(30, true)} 円です。`,
    related: ["snsTraits", "shortLink"],
  },
  buildInPublic: {
    label: "Build in Public",
    reading: "ビルド・イン・パブリック",
    summary:
      "商品・作品・アプリを作っている途中の様子（迷ったこと、直したこと、なぜそう作ったか）を、そのまま SNS で見せる発信のしかた。完成した宣伝より身近に感じてもらいやすく、作り手を応援してくれる人が増えると、出したときに買ってもらう・使ってもらうきっかけになります。",
    example: "例:「新作のマグの色、3 回焼き直しました。釉薬の量をこう変えました」。アプリなら「通知が 2 回届く不具合に 3 日詰まりました。原因は〇〇でした」。",
    related: ["contentPillar", "ugc"],
  },
  storeListing: {
    label: "ストアページ",
    summary: "App Store や Google Play の、アプリの紹介ページ。ここからダウンロードされます（宣伝するものがアプリのとき）。",
    related: ["ownedMedia", "campaignLink"],
  },
  trafficSource: {
    label: "流入元",
    reading: "りゅうにゅうもと",
    summary:
      "人がどこから来たか。アプリなら、ストアの検索・おすすめ・リンクなどに分かれます。検索が多ければ、ストアに載せた名前や説明が効いています。リンクが多ければ、SNS やサイトでの紹介が効いています。",
    example: "例: 30 日間の DL が 40 件。検索から 25 件、リンクから 10 件。リンクのうち 6 件は、yabumi の短縮リンクから。",
    related: ["storeBrowse", "storeListing", "shortLink"],
  },
  storeBrowse: {
    label: "ストアのおすすめ",
    summary:
      "ストアの中を見て回るうちに、見つけてもらうこと。ストアの特集やランキングなどです。検索とちがい、名前を知らない人にも届きます。",
    related: ["trafficSource", "storeListing"],
  },
  shortLink: {
    label: "短縮リンク",
    summary:
      "長い URL の代わりに使う、短いリンク。yabumi の短縮リンクは、押されると回数を数えてから本当のリンク先（予約のページ・ネットショップ・ストアページなど）へ移ります。SNS ごとに別のリンクを使うと、どの SNS から何人来たかがわかります。",
    example: "例: go.yabumi.app/Ab3dE5fG を押すと、お店の予約のページが開く。",
    related: ["campaignLink", "conversion"],
  },
  correlation: {
    label: "相関",
    reading: "そうかん",
    summary:
      "2 つの数字が一緒に動くこと。「投稿した日は注文が多い」は相関で、投稿のおかげとは限りません（週末だった、ほかで紹介された、なども重なります）。続けて見て、同じ傾向がくり返すかを確認します。",
    related: ["kpi"],
  },
  campaignLink: {
    label: "キャンペーンリンク",
    summary:
      "どこから来た人かを、リンク先のサイトや解析の側でも見分けられるよう、URL に印を付けたもの。ふつうのサイトや予約・ネットのお店のページでは utm_source などを付けます（アプリなら、App Store では pt と ct、Google Play では utm_source）。yabumi の短縮リンクは、リンク先に自動で付けます。",
    example: "例: お店のサイトの解析（Google アナリティクスなど）で、どの SNS から何人来たかが見られる。アプリなら、App Store Connect の「キャンペーン」で SNS ごとのダウンロード数が見られる（数が少ないうちは出ません）。",
    related: ["shortLink"],
  },
  dns: {
    label: "DNS",
    reading: "ディーエヌエス",
    summary:
      "ドメイン（例: example.com）を、実際につながる先に結びつける「住所録」。ドメインを買ったサービス（お名前.com や Cloudflare など）の管理画面で、1 行ずつ追加して設定します。追加してから世界中に届くまで、数分〜数時間かかることがあります。",
    related: ["cname", "subdomain"],
  },
  cname: {
    label: "CNAME",
    reading: "シーネーム",
    summary: "DNS の行の種類の 1 つ。「このサブドメインは、あちらの名前と同じ場所につなぐ」という意味です。自分のドメインで短縮リンクを使うときは、この行を追加します。確認用の TXT の行も追加します。",
    example: "例: 名前 go、値 cname.vercel-dns.com",
    related: ["dns", "subdomain"],
  },
  variable: {
    label: "変数",
    reading: "へんすう",
    summary:
      "投稿ごとに変わる言葉です。本文や絵の説明に {名前} と書くと、そこに入ります。毎回 AI が考えるか、投稿をつくるときに自分で入れるかを選べます。どこにも書かない変数は、投稿に出ません。前の投稿と同じ言葉を選ばないための目印に使えます。",
    example: "例: 連想映画クイズの「映画」は、どこにも書かない変数です。AI が毎回ちがう映画を決め、その映画から {キーワード} を考えます。",
    related: [],
  },
  subdomain: {
    label: "サブドメイン",
    summary:
      "持っているドメインの前に、好きな言葉を付けて作る別の住所。追加の料金はかかりません。今のホームページやメールに影響しないので、短縮リンクには go.example.com のようなサブドメインを使います。",
    example: "例: example.com を持っていれば、go.example.com や link.example.com が作れる。",
    related: ["dns", "cname"],
  },
  marketingFunnel: {
    label: "マーケティングファネル",
    reading: "ファネルは「じょうご」のこと",
    summary:
      "顧客が、宣伝したものを知ってから行動し、また来てくれるまでの段階を、じょうごの形にたとえたもの。先の段に進むほど人数は減るので、どの段で止まっているかを見ると、次に直すところがわかります。",
    details: [
      {
        kind: "table",
        caption: "ファネルの段と、yabumi で見る数字",
        head: ["段", "顧客の様子", "yabumi で見る数字"],
        rows: [
          ["知る（認知）", "投稿がタイムラインやおすすめに出て、目にとまる", "見られた数・インプレッション"],
          ["興味を持つ", "いいね・保存をしたり、プロフィールを見に行ったりする", "各 SNS の画面で見られる反応"],
          ["比べる", "くわしく知りたくなり、サイトや予約のページを見に行く", "短縮リンクのクリック"],
          ["行動する（コンバージョン）", "予約する・買う・申し込む・ダウンロードする", "自分で記録する成果、ストアのダウンロード"],
          ["続ける", "また来る、ファンになる、人に勧める・口コミを書く", "フォロワーの数、顧客の投稿（UGC）"],
        ],
      },
      {
        kind: "p",
        text: "始めたばかりのうちは、まず上の段（知ってもらう）を太くします。見てもらえるようになったら、クリックから行動へのつながりを見ます。全部の段を一度に良くしようとしなくて大丈夫です。",
      },
    ],
    related: ["awareness", "impression", "shortLink", "conversion", "ugc"],
  },
  tripleMedia: {
    label: "トリプルメディア",
    summary:
      "情報を届ける場所を、オウンド（自分で持つ）・アーンド（人が広めてくれる）・ペイド（お金を払って載せる）の 3 つに分ける考え方。それぞれ得意なことが違うので、組み合わせて使います。",
    details: [
      {
        kind: "table",
        caption: "3 つのメディアの違い",
        head: ["種類", "どんなもの", "お店の例", "アプリの例", "得意なこと", "苦手なこと"],
        rows: [
          ["オウンド", "自分で持っていて、自由に出せる場所", "お店のサイト、ニュースレター、SNS のアカウント", "アプリのサイト、ストアページ、開発の記録のブログ", "好きなことを書け、費用が少ない", "見てもらえるまで時間がかかる"],
          ["アーンド", "ほかの人が自分から話題にしてくれる場所", "顧客の口コミや写真、グルメサイトのレビュー", "ストアのレビュー、使った人の紹介の投稿", "売り手の宣伝より信じてもらいやすい", "こちらの思いどおりにはならない"],
          ["ペイド", "お金を払って載せてもらう場所", "SNS の広告、地域の情報誌の広告", "SNS やストアの検索結果の広告", "早く、狙った相手に届く", "払うのをやめると届かなくなる"],
        ],
      },
      {
        kind: "p",
        text: "SNS のアカウントはオウンドに入れることが多いですが、だれに表示するかは SNS が決めます。ニュースレターのような「自分で持てる読者」も少しずつ育てておくと安心です。",
      },
    ],
    related: ["ownedMedia", "earnedMedia", "paidMedia", "ownedAudience"],
  },
  ownedMedia: {
    label: "オウンドメディア",
    summary:
      "自分で持っていて、中身や出し方を自分で決められる発信の場所。お店のサイト・ブログ・ニュースレター、SNS のアカウントなどです。お金はあまりかかりませんが、見てもらえるようになるまで時間がかかります。",
    example: "例: お店のサイトのお知らせ、教室のニュースレター。アプリなら、紹介のサイトやストアページ。",
    related: ["tripleMedia", "earnedMedia", "paidMedia", "newsletter"],
  },
  earnedMedia: {
    label: "アーンドメディア",
    summary:
      "顧客や記者など、ほかの人が自分から話題にしてくれる場所。口コミ・レビュー・紹介記事・顧客の投稿（UGC）などです。売り手の宣伝より信じてもらいやすい一方、こちらの思いどおりにはなりません。",
    example: "例: 来てくれた顧客が Instagram に載せたパンの写真。アプリなら、ストアのレビューや、使った人の紹介の投稿。",
    related: ["tripleMedia", "ugc", "ownedMedia", "paidMedia"],
  },
  paidMedia: {
    label: "ペイドメディア",
    summary:
      "お金を払って、決まった場所や相手に載せてもらうもの。SNS の広告、検索の広告、雑誌や情報誌の広告、インフルエンサーへの依頼などです。早く・狙った相手に届けられますが、払うのをやめると届かなくなります。",
    example: "例: 近所に住む 30 代に向けて、Instagram の広告を 1 週間出す。アプリなら、ストアの検索結果に出す広告。",
    related: ["tripleMedia", "organicVsAds", "ownedMedia", "earnedMedia"],
  },
  ugc: {
    label: "UGC",
    reading: "ユージーシー",
    summary:
      "顧客や使う人が、自分から投稿してくれる口コミ・写真・動画のこと（User Generated Content の略）。売り手の宣伝より信じてもらいやすく、アーンドメディアの代表です。",
    details: [
      { kind: "p", text: "頼み方の例:" },
      {
        kind: "list",
        items: [
          "お店のレジ横に「#こむぎ日和 を付けて載せてもらえたら、うれしいです」と小さなカードを置く",
          "アプリなら、投稿で「使っている画面を見せてください」と呼びかける",
          "載せてくれた人には、いいねやコメントでお礼を伝える",
        ],
      },
      {
        kind: "p",
        text: "顧客の投稿を、自分のアカウントや広告に無断で載せてはいけません。写真や文の権利は、投稿した人にあります。載せたいときは、本人に聞いて許可をもらい、だれの投稿かを書き添えます。",
      },
      {
        kind: "p",
        text: "お礼（値引きや品物）と引きかえに投稿してもらうときは、「#PR」などで宣伝だとわかるように書いてもらいます。宣伝であることを隠すと、頼んだ側（お店やアプリの作り手）が景品表示法の違反になります（ステルスマーケティングの規制。2023 年 10 月から）。",
      },
    ],
    related: ["earnedMedia", "hashtag", "tripleMedia"],
  },
  organicVsAds: {
    label: "オーガニック投稿と広告",
    reading: "オーガニックは「自然な」の意味",
    summary:
      "オーガニック投稿は、お金を払わずにふつうに投稿すること。広告は、お金を払って、まだフォローしていない人にも投稿を見せてもらうことです。yabumi はいま、オーガニック投稿を続けるのを助ける道具です。広告を出す機能は、まだありません。",
    details: [
      {
        kind: "table",
        caption: "オーガニック投稿と広告の違い",
        head: ["比べること", "オーガニック投稿", "広告"],
        rows: [
          ["お金", "かからない（作る手間はかかる）", "表示した回数やクリックに応じてかかる"],
          ["届く範囲", "主にフォロワーと、SNS がおすすめに出した人", "払った分だけ、狙った人（地域・年代・好み）に届く"],
          ["続く長さ", "投稿は残り、続けるほどアカウントに人が集まる", "払うのをやめると、すぐに届かなくなる"],
          ["向いている場面", "信頼を少しずつ育てる、ファンを作る", "開店やセールなど、決まった時期に一気に知らせる"],
        ],
      },
      {
        kind: "p",
        text: "まずはオーガニック投稿で、どんな投稿の反応がよいかを確認しておくと、広告を出すときに、反応のよかった投稿を選べてお金をむだにしにくくなります。",
      },
    ],
    related: ["paidMedia", "tripleMedia", "impression"],
  },
  seoVsSns: {
    label: "SEO と SNS の違い",
    reading: "SEO はエスイーオー",
    summary:
      "SEO は、Google などの検索で上のほうに出るように、サイトの中身を整えること。探している人に見つけてもらう方法です。SNS は、タイムラインやおすすめで、まだ探していない人と出会う方法です。",
    details: [
      {
        kind: "table",
        caption: "SEO と SNS の違い",
        head: ["比べること", "SEO（検索）", "SNS"],
        rows: [
          ["出会い方", "「駅前 パン教室」のように、探している人が見つける", "タイムラインやおすすめで、たまたま出会う"],
          ["効き始めるまで", "数か月かかることが多い", "投稿したその日から見てもらえることがある"],
          ["続く長さ", "上のほうに出れば、長く見つけてもらえる", "1 本の投稿が見られるのは、多くは数時間〜数日"],
          ["向いていること", "いま必要としている人に届く", "まだ知らない人に知ってもらう"],
        ],
      },
      {
        kind: "p",
        text: "組み合わせ方の例: SNS で知ってもらい、くわしいことはサイトやブログに書いて、短縮リンクで案内します。サイトの記事は検索からも見つけてもらえるので、両方が助け合います。",
      },
    ],
    related: ["tripleMedia", "shortLink", "awareness"],
  },
  snsTraits: {
    label: "SNS ごとの特徴",
    summary:
      "SNS ごとに、見ている人・好まれる中身・広がり方・リンクの扱いが違います。全部に同じ文を出すより、それぞれに合わせて少しずつ変えると届きやすくなります。仕様は変わることがあるので、気になるときは各 SNS の案内も確認してください。",
    details: [
      {
        kind: "table",
        caption: "主な SNS の特徴",
        head: ["SNS", "向いている中身", "見ている人", "広がり方", "リンク"],
        rows: [
          ["X", "短い文、いまの話題、作っている途中の話", "話題や新しい情報を早く知りたい人", "リポスト（共有）で、フォロワーの外へ一気に広がることがある", "本文に置ける。yabumi から送るときは費用が上がる"],
          ["Instagram", "写真・動画など、見た目で伝わるもの", "好きなものを眺めたい人、お店や商品を探す人", "おすすめ（発見）と、保存・共有で広がる", "本文の URL は押せない。プロフィールのリンクに置く"],
          ["Threads", "気軽な会話、日々のつぶやき", "Instagram も使っている人が多い", "おすすめに出やすく、フォロワーが少なくても読まれることがある", "本文に置ける"],
          ["Facebook", "地域のお知らせ、少し長めの文", "地域や仕事のつながりを大事にする人", "知り合いや、ページをフォローした人のつながりで広がる", "本文に置ける"],
          ["TikTok", "縦の短い動画", "楽しいもの・新しいものを探す人", "おすすめに出ると、フォロワーがいなくても一気に見られる", "本文の URL は押せない。プロフィールのリンクに置く"],
          ["YouTube", "長めの動画、使い方の説明、ショート動画", "調べもの・楽しみの両方で見る、幅広い人", "検索とおすすめで、長く見つけてもらえる", "説明欄に置ける"],
          ["note", "長めの文章、考えや裏側の話", "じっくり読みたい人、作り手の考えに興味がある人", "note の中のおすすめや、検索から読まれる", "本文に置ける"],
        ],
      },
      {
        kind: "p",
        text: "字数や画像の数などの決まりは、投稿をつくる画面の右側（SNS ごとの見え方）にも出ます。",
      },
    ],
    related: ["proAccount", "facebookPage", "payPerUse", "hashtag"],
  },
  // 2026-11-21 オーナーの Notion のタスク「インプレッションとか SNS マーケで重要な用語」で足した 25 語（SNS の分析・投稿の画面で出会う言葉。PM の確認）
  reach: {
    label: "リーチ",
    summary: "投稿を見た人の数です。同じ人が何回見ても、1 人と数えます。そのため、ふつうはインプレッションより少なくなります。",
    related: ["impression", "views", "follower"],
  },
  engagement: {
    label: "エンゲージメント",
    summary: "投稿への反応のことです。いいね・コメント・保存・シェアなどを合わせて数えます。",
    related: ["engagementRate", "save", "share"],
  },
  engagementRate: {
    label: "エンゲージメント率",
    summary: "反応の数を、見られた数で割った割合です。見られた数が違う投稿どうしでも、比べられます。",
    related: ["engagement", "views", "impression"],
  },
  ctr: {
    label: "クリック率",
    summary: "投稿が見られた回数のうち、リンクが押された割合です。YouTube では、動画の画像が表示されたあとに、再生された割合です。",
    related: ["shortLink", "views", "conversion"],
  },
  profileVisit: {
    label: "プロフィールへのアクセス",
    summary: "投稿を見た人が、あなたのプロフィールを開いた回数です。投稿に興味を持った人がどれくらいいるかの目安です。",
    related: ["follower", "reach"],
  },
  views: {
    label: "見られた数",
    summary: "投稿が見られた回数です。同じ人が 2 回見ると、2 回と数えます。SNS によって、インプレッション・再生回数などと呼び名が違います。",
    related: ["impression", "reach"],
  },
  nonFollowers: {
    label: "フォロワー以外",
    summary: "あなたをフォローしていない人のことです。Instagram と Threads の分析で、フォロワーと分けて出ます。フォロワー以外に見られた数が多いほど、新しい人に届いています。",
    related: ["follower", "reach", "recommended"],
  },
  retention: {
    label: "視聴者維持率",
    summary: "動画が、どこまで見続けられたかの割合です。YouTube の分析で、この名前で出ます。最後まで見られる動画ほど、多くの人に見せられやすくなります。",
    related: ["avgWatchTime", "algorithm"],
  },
  avgWatchTime: {
    label: "平均視聴時間",
    summary: "1 回の再生で、動画が見られた時間の平均です。YouTube と TikTok の分析で出ます。",
    related: ["retention", "views"],
  },
  save: {
    label: "保存",
    summary: "見た人が、あとで見返すために投稿を残すことです。X では「ブックマーク」、TikTok では「お気に入り」と呼びます。役に立つ投稿ほど、保存が増えます。",
    related: ["engagement", "share"],
  },
  share: {
    label: "シェア",
    summary: "見た人が、投稿をほかの人に送ったり、自分の投稿で紹介したりすることです。フォロワーでない人に届くきっかけになります。",
    related: ["repost", "engagement", "nonFollowers"],
  },
  repost: {
    label: "リポスト",
    summary: "ほかの人の投稿を、そのまま自分のフォロワーにも見せることです。X・Instagram・TikTok では、「リポスト」と呼びます。Threads では「再投稿」です。X では、前は「リツイート」と呼んでいました。",
    related: ["quote", "share"],
  },
  quote: {
    label: "引用",
    summary: "ほかの人の投稿に、自分の言葉を添えて紹介することです。X と Threads にあります。リポストは、言葉を添えずにそのまま見せます。",
    related: ["repost", "mention"],
  },
  mention: {
    label: "メンション",
    summary: "投稿の中で「@」に続けて相手のユーザーネームを書き、相手に知らせることです。",
    related: ["quote", "follower"],
  },
  pin: {
    label: "固定",
    summary: "選んだ投稿を、プロフィールのいちばん上に出しておくことです。X・Instagram・TikTok でできます。お知らせを残しておくのに向いています。",
    related: ["profileVisit", "feed"],
  },
  carousel: {
    label: "カルーセル",
    summary: "写真や動画を何枚も並べて、横にめくって見せる投稿です。Instagram や Threads でできます。TikTok では、写真投稿と呼びます。",
    related: ["feed", "reels"],
  },
  follower: {
    label: "フォロワー",
    summary: "あなたのアカウントをフォローして、新しい投稿を見られるようにした人です。YouTube では「チャンネル登録者」と呼びます。",
    related: ["nonFollowers", "reach", "profileVisit"],
  },
  algorithm: {
    label: "アルゴリズム",
    summary: "SNS が、だれにどの投稿を見せるかを決める仕組みです。反応が多い投稿ほど、多くの人の画面に出やすくなります。",
    related: ["recommended", "engagement", "feed"],
  },
  recommended: {
    label: "おすすめ",
    summary: "SNS が、フォローしていない人にも投稿を見せる場所です。TikTok の「おすすめ」や、Instagram の「発見」などです。",
    related: ["algorithm", "nonFollowers", "reels"],
  },
  feed: {
    label: "フィード",
    summary: "アプリを開くと流れてくる、投稿の一覧です。Instagram では、ふつうの投稿もフィードと呼びます。リールやストーリーズと分けるためです。",
    related: ["reels", "stories", "algorithm"],
  },
  reels: {
    label: "リール",
    summary: "Instagram と Facebook の、縦長の短い動画の投稿です。フォロワーでない人にも届きやすいのが特徴です。",
    related: ["stories", "shorts", "recommended"],
  },
  stories: {
    label: "ストーリーズ",
    summary: "Instagram と Facebook で、24 時間で消える投稿です。気軽な近況やお知らせに向いています。",
    related: ["reels", "feed"],
  },
  shorts: {
    label: "YouTube ショート",
    summary: "YouTube の、縦長で 3 分までの短い動画です。ふつうの動画より、知らない人に届きやすいです。",
    related: ["reels", "retention"],
  },
  topic: {
    label: "トピック",
    summary: "Threads で、投稿に 1 つ付けられる話題の名前です。同じ話題に興味のある人に、見つけてもらいやすくなります。",
    related: ["hashtag", "recommended"],
  },
  insight: {
    label: "インサイト",
    summary: "SNS のアプリにある、投稿の数字を見る画面です。Instagram と Threads で、この名前です。yabumi の「分析」でも、同じ数字の一部を見られます。",
    related: ["views", "reach", "engagement"],
  },
} satisfies Record<string, GlossaryTerm>;

export type GlossaryKey = keyof typeof glossary;
export const GLOSSARY_KEYS = Object.keys(glossary) as GlossaryKey[];

// 用語集の分類（4.45・4.49）。分類ごとにページ（/glossary/c/<id>）を分け、入口（/glossary）に分類のカードを並べる。どの語もどれか 1 つに入れる（テストで確かめる）。
// note: 入口のカードのひと言。cover: 入口のカードに小さく出す、代表の語の挿絵。id は語の key と重ねない（古い /glossary#<id> を見分けるため）
export const GLOSSARY_CATEGORY_IDS = ["goals", "flow", "posting", "media", "sns", "tech"] as const;
export type GlossaryCategoryId = (typeof GLOSSARY_CATEGORY_IDS)[number];
export type GlossaryCategory = { id: GlossaryCategoryId; label: string; note: string; cover: GlossaryKey; keys: GlossaryKey[] };

export const GLOSSARY_CATEGORIES: GlossaryCategory[] = [
  { id: "goals", label: "目標と計画", note: "ゴールの決め方と、そこまでの道のり", cover: "kgi", keys: ["kgi", "milestone", "kpi", "roadmap", "persona"] },
  { id: "flow", label: "顧客の流れと数字", note: "知ってもらってから行動するまでと、そこで見る数字", cover: "marketingFunnel", keys: ["marketingFunnel", "awareness", "impression", "conversion", "correlation", "reach", "engagement", "engagementRate", "ctr", "profileVisit", "views", "nonFollowers", "retention", "avgWatchTime"] },
  { id: "posting", label: "発信のしかた", note: "何を、どんな口調で投稿するか", cover: "contentPillar", keys: ["contentPillar", "concept", "harm", "story", "toneAndManner", "hashtag", "buildInPublic", "ugc", "save", "share", "repost", "quote", "mention", "pin", "carousel", "variable"] },
  { id: "media", label: "メディアと広告", note: "自分の場所・口コミ・広告の使い分け", cover: "tripleMedia", keys: ["tripleMedia", "ownedMedia", "earnedMedia", "paidMedia", "organicVsAds", "seoVsSns", "ownedAudience", "newsletter"] },
  { id: "sns", label: "SNS ごと", note: "SNS ごとの特徴と、つなぐときの準備", cover: "snsTraits", keys: ["snsTraits", "proAccount", "facebookPage", "payPerUse", "follower", "algorithm", "recommended", "feed", "reels", "stories", "shorts", "topic", "insight"] },
  { id: "tech", label: "リンクと技術", note: "短縮リンクと、自分のドメインの設定の言葉", cover: "shortLink", keys: ["shortLink", "campaignLink", "storeListing", "trafficSource", "storeBrowse", "dns", "cname", "subdomain"] },
];

export function isGlossaryKey(k: string): k is GlossaryKey {
  return Object.hasOwn(glossary, k);
}

export function termTitle(term: GlossaryTerm) {
  return term.reading ? `${term.label}（${term.reading}）` : term.label;
}

// 語の分類（用語集の詳細ページのパンくずと、前と次）
export function categoryOf(k: GlossaryKey): (typeof GLOSSARY_CATEGORIES)[number] {
  return GLOSSARY_CATEGORIES.find((c) => c.keys.includes(k))!;
}

// 同じ分類の中の前と次の語（端ではない）
export function neighbors(k: GlossaryKey): { prev: GlossaryKey | null; next: GlossaryKey | null } {
  const keys = categoryOf(k).keys;
  const i = keys.indexOf(k);
  return { prev: keys[i - 1] ?? null, next: keys[i + 1] ?? null };
}

export function glossaryHref(k: GlossaryKey): string {
  return `/glossary/${k}`;
}

// 挿絵（public/glossary/<key>.webp。scripts/glossary-illustrations.mjs で一度だけ作る。4.45）
export function illustrationSrc(k: GlossaryKey): string {
  return `/glossary/${k}.webp`;
}

export function illustrationAlt(term: GlossaryTerm): string {
  return `${term.label} のイメージのイラスト`;
}

export function isGlossaryCategoryId(id: string): id is GlossaryCategoryId {
  return (GLOSSARY_CATEGORY_IDS as readonly string[]).includes(id);
}

export function categoryById(id: GlossaryCategoryId): GlossaryCategory {
  return GLOSSARY_CATEGORIES.find((c) => c.id === id)!;
}

// 分類のページ（4.49）
export function categoryHref(id: GlossaryCategoryId): string {
  return `/glossary/c/${id}`;
}

// 前の 1 ページの用語集のリンク（/glossary#<key>・/glossary#cat-<id>・/glossary#<id>）を、新しいページに移す先。移さないものは null
// 壊れた %（%E3 だけ・%ZZ など）は読めないので、移さない（decodeURIComponent が投げて画面が落ちないように。セキュリティ確認 2026-11-06 の L5）
export function legacyGlossaryHashTarget(hash: string): string | null {
  let h: string;
  try {
    h = decodeURIComponent(hash.replace(/^#/, ""));
  } catch {
    return null;
  }
  if (!h) return null;
  if (isGlossaryKey(h)) return glossaryHref(h);
  const id = h.replace(/^cat-/, "");
  return isGlossaryCategoryId(id) ? categoryHref(id) : null;
}
