# TikTok の審査（監査）の準備

- **作成日**: 2026-10-11
- **いまの状態**: アプリの審査に通った（2026-12-23 18:17 に Live in production。Review comments は空。2026-12-27 に PMO が確認）。通ったのは Login Kit・Content Posting API・Webhooks、スコープは user.info.basic・video.publish・video.upload。ただし Content Posting API の Direct Post の欄には、まだ「Apply」（監査の申し込み）が出ていて、監査が通るまで直接投稿は Direct Post のガイドラインの制限（自分だけ・非公開のアカウント・24 時間で 5 人まで）を受ける。2026-12-27 に Vercel の TikTok の鍵を Production の鍵に替え（TIKTOK_AUDITED は監査が通るまで false のまま）、オーナーがつなぎ直した。次は Direct Post の監査の申し込み（デモ動画の台本と申し込みの文は、この文書の最後の 2 節）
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

## Direct Post の監査のデモ動画（2026-12-30 の台本）

監査の申し込みに添える 2 本。オーナーが PC で 1 人で撮る。画面の文は日本語のまま撮り、英語の字幕を付ける。

### 撮る前に

- 録画: macOS の「画面収録」（⌘⇧5）で、Chrome の窓だけを撮る。アドレスバー（yabumi.app）が映るようにする。Claude in Chrome は使わない（画面に印が重なるため。2026-12-05 と同じ）
- TikTok のアカウントを非公開にしておく（監査の前は、非公開のアカウントにしか直接投稿できない）
- yabumi は本番（https://yabumi.app）。プロジェクトは前回と同じ Demo Bakery を使う。TikTok はいったん「外す」で外しておく（動画 1 で「つなぐ」から見せるため）
- 写真を 3 枚用意する。デモ用のパンの写真など、人の顔や他社のロゴが写っていないもの
- 動画のあとで TikTok のアプリの画面を見せる場面は、PC のブラウザで https://www.tiktok.com を開き、自分のプロフィールで見せる。PC で自分だけの投稿が見えないときは、スマホの画面収録を最後に足す（3 本目にしてよい）
- 1 本は 5 分ほど・50MB 以下。大きいときは QuickTime の「書き出す → 1080p」で小さくする

### 送る投稿の中身（自分だけ・あとで消す）

| | 動画 1（今すぐ送る） | 動画 2（予約） | 動画 2（下書き） |
|---|---|---|---|
| 本文 | 焼きたてのクロワッサンが並びました。朝 8 時から、なくなりしだい終わりです。#パン屋 #クロワッサン | 週末は、季節のりんごのデニッシュを焼きます。数に限りがあります。#パン屋 #週末限定 | 新しいカンパーニュを試作しました。感想をお聞かせください。#パン屋 |
| TikTok のタイトル | 焼きたてのクロワッサン | 週末のりんごのデニッシュ | カンパーニュの試作 |
| 写真 | 3 枚 | 2 枚 | 1 枚 |
| 送り方 | そのまま投稿する | そのまま投稿する（予約） | TikTok のアプリに下書きとして送り、アプリで仕上げる |
| 公開範囲 | 自分だけ | 自分だけ | （下書きは選ばない） |

### 動画 1: つなぐ → 確認の欄 → 今すぐ直接投稿する（PC）

| # | 押す順・すること | 画面で見せる場所 | 英語の字幕 |
|---|---|---|---|
| 1 | yabumi.app にログインした状態で、Demo Bakery の「プロジェクトの設定」を開く | アドレスバーの yabumi.app と、「つないだ SNS」の TikTok の行 | Yabumi is a web app for planning and publishing social posts. |
| 2 | TikTok の「つなぐ」を押す | TikTok の許可の画面（アプリの名前 Yabumi と 3 つのスコープ）を 3 秒ほど止めて見せる | The user connects their own TikTok account with Login Kit. |
| 3 | 許可して yabumi に戻る | 「TikTok をつなぎました。」の帯と、TikTok の行のニックネーム | The account is now connected. |
| 4 | 「投稿をつくる」で、上の本文を貼る | 1 書く の画面 | The user writes the post in Yabumi. |
| 5 | 2 送り先 で TikTok を選び、TikTok の欄でタイトルを入れる | TikTok の欄のタイトルと説明 | The user can edit the TikTok title and description. |
| 6 | 3 画像・動画 で写真 3 枚を追加する。4 リンク は飛ばす | 写真が 3 枚並んだところ | Photos are added for a photo post. |
| 7 | 5 送る で「TikTok に送る内容の確認」までスクロールする | 「かけいぼ日和 @… として投稿します」の行（ニックネーム） | We call creator_info and show the creator's nickname. |
| 8 | 「要確認」の帯を見せてから、公開範囲のプルダウンを開く | 「選んでください」から始まること。全員と相互フォローの友だちが押せず、自分だけを選べること | No privacy level is preselected. Until the audit, only "Only me" can be chosen. |
| 9 | 「自分だけ」を選ぶ | 選んだあとのプルダウン | The user chooses the privacy level. |
| 10 | 「コメントを許可する」にカーソルを合わせる（押さない） | オフのままのチェック | Interactions are off by default. |
| 11 | 「宣伝の内容を含む」をオンにし、2 つの選択肢を見せる。「どちらかを選ぶと送れます」を見せてから、オフに戻す | Your brand と Branded content、「どちらかを選ぶと送れます」 | Commercial content disclosure is off by default. When it is on, the user must choose "Your brand" or "Branded content". |
| 12 | 「TikTok での見え方」と同意の文を見せる | プレビュー（透かしなし）と「By posting, you agree to TikTok's Music Usage Confirmation.」 | A preview without watermarks and the Music Usage Confirmation are shown before posting. |
| 13 | 「今すぐ送る」→ 確かめの「本当に今すぐ送る」を押す | 送っている途中の表示 | The user posts directly to their TikTok account. |
| 14 | 送信の結果を待つ | 「数分かかることがあります」の文と、送信の結果の TikTok の行 | We tell the user it may take a few minutes and check the post status. |
| 15 | tiktok.com のプロフィールを開く（見えなければスマホの画面収録を足す） | 自分だけの投稿として出たクロワッサンの投稿 | The post appears on TikTok as "Only me". |

### 動画 2: 予約の直接投稿・下書き・外す（PC）

予約は 5 分以上先にしか決められない。予約を決めたら、下書きの場面を先に撮り、予約の時刻を待つ（動画は待ち時間を切ってつなぐ）。

| # | 押す順・すること | 画面で見せる場所 | 英語の字幕 |
|---|---|---|---|
| 1 | 「投稿をつくる」で、りんごのデニッシュの本文・TikTok・写真 2 枚を入れる | 1〜3 の画面をさっと | The user prepares another post. |
| 2 | 5 送る で「予約する」を選び、日時を 10 分後にする | 日時の欄 | The user can schedule the post. |
| 3 | TikTok の欄で、公開範囲「自分だけ」を選び、同意の文を見せる | ニックネーム・公開範囲・同意の文 | The user reviews the same settings and agrees before scheduling. |
| 4 | 「予約する」を押す | 「予約済みです。」の画面 | The settings the user agreed to are saved with the schedule. |
| 5 | 「投稿をつくる」で、カンパーニュの本文・TikTok・写真 1 枚を入れる | 1〜3 の画面をさっと | Users can also send a draft instead. |
| 6 | 5 送る の TikTok の欄で「TikTok のアプリに下書きとして送り、アプリで仕上げる」を選び、「今すぐ送る」で送る | 送り方の選択と、送信の結果 | The photos are sent to the TikTok inbox as a draft (video.upload). |
| 7 | （予約の時刻まで待つ。録画は止めてよい） | | |
| 8 | 予約した投稿を開く | 送信の結果の TikTok の行（送信済み） | At the scheduled time, Yabumi reads creator_info again and posts only if nothing has changed. |
| 9 | tiktok.com のプロフィール（またはスマホの画面収録） | 予約で送った自分だけの投稿 | The scheduled post appears on TikTok as "Only me". |
| 10 | スマホの TikTok で「メッセージ（受信箱）」→「システム通知」の通知を開く（スマホの画面収録） | 下書きが編集の画面で開くところ | The user finishes the draft in the TikTok app. |
| 11 | yabumi の「プロジェクトの設定」で、TikTok の「外す」を押し、確かめの欄でもう一度外す | TikTok の行が「まだつないでいません」に戻るところ | The user can disconnect TikTok at any time. |

### 撮ったあとの片付け

1. TikTok のアプリ（スマホ）でプロフィールの鍵のタブを開き、クロワッサンとりんごのデニッシュの投稿を、それぞれ「…」→「削除」で消す。TikTok の API には投稿を消す窓口がないので、yabumi からは消せない
2. TikTok のアプリの受信箱に残ったカンパーニュの下書きは、仕上げずに破棄する（下書きを開いて戻り、「破棄」）。撮影で仕上げて投稿したときは、1. と同じく削除する
3. yabumi で、デモの投稿 3 本をそれぞれ開き、「この投稿を削除する」で消す
4. 動画 2 の最後に外した TikTok を、Demo Bakery ではなくふだん使うプロジェクトでつなぎ直す（Production の鍵でつなぐ。12/27 のつなぎ直しと同じ）
5. TikTok のアカウントを公開に戻すかは、監査が通るまで待つ（監査の前は、公開のアカウントには直接投稿できない）

## Direct Post の監査の申し込みの文（2026-12-30 の案）

使う人数の見込み: 1 日に 20 人・30 本ほど（2026-12-27 オーナーの決定）。フォームの項目と字数がわかったら合わせる。

### 1,000 字版

991 字（英語の文字数。空白と改行を含む）。

```
Yabumi (https://yabumi.app) is a web app that helps small businesses and creators plan and publish their own social media posts. Users connect their own TikTok account with Login Kit and publish photo posts to it with the Content Posting API.

Flow: each time the posting screen opens, we call creator_info and show the creator's nickname. The user edits the title and description and sees a preview without watermarks. They choose the privacy level from the options TikTok returns (nothing is preselected). Comments are off by default and locked if the creator disabled them. Commercial content disclosure is off by default; when on, the user must pick Your brand or Branded content. The Music Usage Confirmation is shown before posting. Users post now or schedule a time; before a scheduled post is sent, we call creator_info again and skip it if anything changed. After posting, we note it may take a few minutes and check the status.

Expected usage: about 20 users and 30 posts per day.
```

### 短い版

380 字。フォームの欄が短いとき（300〜500 字）に使う。

```
Yabumi (https://yabumi.app) helps small businesses and creators publish photo posts to their own TikTok accounts. Users review the creator's nickname, a preview, privacy level (not preselected), comments (off by default), commercial content disclosure and the Music Usage Confirmation before posting now or at a scheduled time. Expected usage: about 20 users and 30 posts per day.
```

- どちらも、画面の決まり（上の「投稿の画面の決まり」の 8 つ）と、予約の直前に creator_info を読み直す作り（docs/design/tiktok.md の 4.）に合わせてある。予約の直接投稿が認められなかったときは、TIKTOK_SCHEDULED_DIRECT=false にし、文から scheduled の部分を外す
- 人数の欄が数字だけなら「20」（1 日の利用者）と「30」（1 日の投稿）を入れる
