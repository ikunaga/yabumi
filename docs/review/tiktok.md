# TikTok の審査（監査）の準備

- **作成日**: 2026-10-11
- **いまの状態**: アプリの審査に通った（2026-12-23 18:17 に Live in production。Review comments は空。2026-12-27 に PMO が確認）。通ったのは Login Kit・Content Posting API・Webhooks、スコープは user.info.basic・video.publish・video.upload。ただし Content Posting API の Direct Post の欄には、まだ「Apply」（監査の申し込み）が出ていて、監査が通るまで直接投稿は Direct Post のガイドラインの制限（自分だけ・非公開のアカウント・24 時間で 5 人まで）を受ける。次は、Vercel の TikTok の鍵を Production の鍵に替え（TIKTOK_AUDITED は監査が通るまで false のまま）、Direct Post の監査を申し込むかを決める（docs/design/tiktok.md の 15.）
- 出典: [Content Posting API の始め方](https://developers.tiktok.com/doc/content-posting-api-get-started)、[コンテンツ共有のガイドライン](https://developers.tiktok.com/doc/content-sharing-guidelines)、[アプリ審査のガイドライン](https://developers.tiktok.com/doc/app-review-guidelines)、[スコープ](https://developers.tiktok.com/doc/tiktok-api-scopes)、[Login Kit（Web）](https://developers.tiktok.com/doc/login-kit-web)

## 監査の前と後

| | 監査の前 | 監査の後 |
|---|---|---|
| 投稿の公開範囲 | 自分だけ（SELF_ONLY）に限られる。投稿するアカウントも非公開である必要がある（Direct Post の資料: "Unaudited clients can only post to a private account."） | 利用者が選んだ範囲 |
| 使える人数 | 24 時間で 5 人まで | 制限なし（1 アカウント 1 日 約 15 本の上限は、監査の有無にかかわらず、他のアプリとの合計） |

- 申請: https://developers.tiktok.com/application/content-posting-api
- 認められない例: 他の SNS の中身を TikTok へ機械的に複製するだけのアプリ、自分やチームのアカウントにだけ上げる道具。yabumi は「利用者が TikTok 向けに作り、確かめてから送る」形にする
- 予約投稿（同意した時点と、実際に送る時刻が違う）を認めるかは【未確認】（2026-10-11 にもう一度、コンテンツ共有のガイドラインと Direct Post の資料を見たが、書かれていない）。「投稿の画面を出すときに最新の creator_info を読む」「同意のあとでだけ送る」の決まりがあるので、作る前に TikTok の開発者サポートに確かめる。それまでは、予約は下書き（Upload）で送る（architecture.md の 4.24）

## 下書き（Upload）と直接投稿（Direct Post）（2026-10-11）

| | 下書き（video.upload、/v2/post/publish/inbox/video/init/） | 直接投稿（video.publish、/v2/post/publish/video/init/） |
|---|---|---|
| 送ったあと | 利用者が TikTok のアプリの受信箱の通知を押し、アプリで仕上げて投稿する | そのまま投稿される（監査の前は「自分だけ」） |
| 上限 | 未完了のものは 24 時間で 5 件まで（spam_risk_too_many_pending_share） | 投稿は 1 アカウント 1 日 約 15 本（全部のアプリの合計） |
| yabumi での使い方（おすすめ） | 最初はこれだけ。予約もこれで送る | 監査のあと、まず「今すぐ送る」で |

- 動画の渡し方: FILE_UPLOAD（yabumi のサーバーが 5〜64MB ずつ送る）を使う。PULL_FROM_URL は、URL のドメインか URL の前半の所有確認が要り（3xx を返す URL は不可）、Supabase の URL（xxx.supabase.co）は yabumi のドメインではないので使えない
- init はトークン 1 つで 1 分 6 回まで。状態の確かめ（status/fetch）は 1 分 30 回まで、Webhook もある
- トークン: アクセス 24 時間、リフレッシュ 365 日。Web の Login Kit は state が必須、PKCE は必須ではない

## 申請に要るもの

| 項目 | 中身 | yabumi の状態 |
|---|---|---|
| アプリの名前 | 独自の名前。「TikTok」を含めない | Yabumi |
| アイコン | はっきりした画像。他社のブランドに似せない | 今の矢のマーク（scripts/build-brand-assets.mjs と同じ形）を 1024 で書き出したもの。docs/design/logo/icons/ios/AppIcon-1024.png は古いマークなので使わない |
| Web サイト | 外から開ける、完成した公式サイト（ログインの画面だけは不可）。利用規約とプライバシーポリシーへのリンクが、メニューを開かなくても見える | トップ（/）に説明とフッターのリンクがある。済み |
| URL の所有確認 | 2024-09-09 以降に作ったアプリは、利用規約・プライバシーポリシー・Web の URL の所有を確かめる（DNS に署名を入れるか、ファイルを置く） | yabumi.app で行う（README の R1）。DNS に署名を入れる方法（Cloudflare の DNS）か、ファイルを public/ に置く方法 |
| リダイレクト URI | https の絶対 URL、クエリと # は不可 | `/sns/tiktok/callback` を作る |
| デモ動画 | 1〜5 本、各 50MB 以下。最初の審査はサンドボックスで撮る。全体の流れと、申請したスコープをすべて見せる。動画に映るドメインと申請の URL を揃える | つなぐ機能ができてから |
| スコープ | user.info.basic（プロフィール）、video.publish（直接投稿）。下書きとして送るだけなら video.upload | 使わないスコープは外す（外さないと審査が遅れる） |

## 投稿の画面の決まり（Direct Post。監査で確かめられる）

作るときにそのまま守る。

1. 投稿の画面を開くたびに creator_info を読み、TikTok のニックネームを出す。投稿できない状態なら止めて知らせる。動画の長さを max_video_post_duration_sec と比べる
2. タイトルは利用者が直せる。yabumi が入れたハッシュタグなども直せる
3. 公開範囲は privacy_level_options から**利用者が選ぶ**。最初から選んだ状態にしない
4. コメント・Duet・Stitch は最初はすべてオフ。クリエイターが無効にしているものは押せない状態にする。写真はコメントだけ
5. 「商業的な内容の開示」のスイッチは最初はオフ。オンにしたら「自分のブランド（Your brand）」「ブランドコンテンツ（Branded content）」の少なくとも一方を選ばないと投稿できない。表示の文言は「Promotional content」「Paid partnership」。ブランドコンテンツは「自分だけ」にできない
6. 投稿のボタンの前に同意の文を出し、TikTok の公式のページにリンクする: 「By posting, you agree to TikTok's Music Usage Confirmation」（ブランドコンテンツを含むときは「By posting, you agree to TikTok's Branded Content Policy and Music Usage Confirmation.」）
7. プレビューを出す。yabumi の透かしやロゴを付けない
8. 投稿のあと「反映まで数分かかる」と出し、状態を確かめる（status fetch か Webhook）

## オーナーの作業（つなぐ機能を作るとき）

1. developers.tiktok.com でアプリを作る（Login Kit と Content Posting API を足す）
2. URL の所有確認（yabumi.app）
3. サンドボックスで、テストのアカウントを登録して動かす
4. デモ動画を撮って監査を申請する

## サンドボックスでの確かめ（2026-12-05、段 9）

- アプリ: Individual で作成。サンドボックスの鍵を Vercel の Production に入れ、TIKTOK_AUDITED=false。「つなぐ」は TIKTOK_TEST_USER_IDS の利用者（オーナー）にだけ出す
- 写真は PULL_FROM_URL で yabumi.app から取らせる。ドメインの所有確認は Cloudflare の DNS の TXT（Production 用とサンドボックス用の 2 つ。どちらも消さない）
- 送り先は、オーナーの TikTok のアカウントで、公開範囲はすべて「自分だけ」

| # | 試したこと | 結果 |
|---|---|---|
| A | 今すぐ送る・直接投稿・写真 2 枚 | 成功。アプリの鍵のタブに「非公開」で出た。自分だけの投稿は publicaly_available_post_id が来ないので、yabumi に URL は出ない |
| A' | アカウントが公開のまま送った | TikTok が unaudited_client_can_only_post_to_private_accounts で断り、yabumi は「アカウントを非公開に」の文を出した。非公開にして送り直すと成功 |
| B | AI で作った画像 1 枚を含めて直接投稿（is_aigc を init の本文の一番上に置く） | 断られずに成功。ただし、アプリの投稿にも「…」の中にも AI の印は見えなかった（下の注） |
| C | 下書き（MEDIA_UPLOAD）・写真 1 枚 | 成功。アプリの「システム通知」に「あなたが Yabumi で作成した動画が準備できました」が届いた（写真でも「動画」と出る） |
| D | 予約（約 15 分先）で直接投稿 | 予約の時刻に自動で送られ、成功。アプリの鍵のタブで確認 |

- AI の印（B）: 写真の投稿の資料（2026-11-25 更新）では is_aigc は本文の一番上で、「説明に AI-generated の印が付く」とある。yabumi は資料どおりに送ったが、自分だけの投稿では印が見えなかった。審査のあと、公開の投稿で印が出るかをもう一度確かめる。出なければ post_info の中（動画の置き場所）も試す
- 予約の直接投稿は、サンドボックスでは断られなかった。審査で認められるかは、引き続き審査で判断される。TikTok の開発者サイトの AI Assistant に聞いた答えも「資料には書かれていない。審査で判断する」だった（人の担当者の答えではない）。認められなかったときは、予約は下書きで送る作りに切り替える
- 画面の直し（この確かめで見つけたもの）: 直接投稿の結果に下書き用の「受信箱に届いていれば…」が出ていた。失敗した「今すぐ送る」が「予約した投稿」「予約を変更する」と出ていた

## 申請の画面に書く説明（Explain how each product and scope works。1000 字まで）

987 字。申請の前に、Production の設定にサンドボックスから Import してから貼る。

```
Yabumi (https://yabumi.app) is a web app that helps small businesses and creators plan and publish social posts.

Login Kit (user.info.basic): The user connects their own TikTok account in Yabumi's settings. The posting screen shows its nickname and avatar so the user can confirm which account they are posting to.

Content Posting API, Direct Post (video.publish): The user writes a photo post in Yabumi (title, description, photos), previews it, chooses the privacy level and comment and commercial content settings, agrees to TikTok's Music Usage Confirmation, and posts it to their own account now or at a time they chose. Before a scheduled post is sent, we read creator_info again and do not send it if the account or settings changed.

Content Posting API, Upload (video.upload): The user can instead send the photos to their TikTok inbox as a draft and finish the post in the TikTok app.

Webhooks: We receive authorization.removed and delete the stored tokens of that account.
```

## 申請（2026-12-05）

- Production の設定: アイコン（今の矢のマーク、1024）・名前 Yabumi・カテゴリ Business・規約とプライバシーポリシーの URL・Web（https://yabumi.app）・Login Kit（/sns/tiktok/callback）・Content Posting API（Direct Post オン。yabumi.app は Production でも確認済み）・Webhooks（/sns/tiktok/webhook）・スコープは user.info.basic、video.publish、video.upload の 3 つ
- 画面に出る説明（120 字まで）: "Helps small business owners plan, write and schedule social media posts, and publish them to TikTok after review."
- 申請の理由（120 字まで）: "Initial review: Login Kit and Content Posting API (Direct Post and Upload) for photo posts from our web app."
- デモ動画 4 本（オーナーの PC の ~/Movies/yabumi-tiktok-demo/）。PC はオーナーが自分で操作して撮った（Claude in Chrome で操作すると「Claude is working here」などの印が画面に重なり、人の操作に見えないため）
  1. PC: つなぐ → 投稿をつくる → 確認の欄（公開範囲・コメント・宣伝の内容・同意の文・プレビュー）→ 今すぐ送る → 結果
  2. スマホ: TikTok のアプリの鍵のタブに出た投稿（非公開・写真 3 枚・タイトルと説明）
  3. PC: 予約で直接投稿 → 下書きで送る → 予約の結果 → TikTok を外す
  4. スマホ: 予約で送った投稿と、システム通知から下書きが編集の画面で開くところ
- デモには、新しく作ったプロジェクト Demo Bakery を使った。送った投稿は、yabumi からも TikTok のアプリからも消した
