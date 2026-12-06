# 使い方のヘルプ（右下の「?」）

2026-12-06 オーナーの了承（PM の依頼）。実装担当4 の feat/help-chat。マニュアルは実装担当 2 が src/content/manual/*.md に書く。

## 1. 何をするか

- ログイン後のどの画面でも、右下に「?」のボタンを出す。押すと小さな窓が開き、yabumi の使い方を AI に聞ける
- 答えの根拠はマニュアルだけ。マニュアルに書いていないことは「わかりません」と答え、お問い合わせ（contact@yuxport.com）のボタンを出す
- 何を投稿するか・フォロワーの増やし方などの相談は、「AI と相談」へ案内する（プロジェクトの中では、その画面へのボタンを付ける）
- 答えに関係する画面があれば、その画面へのボタン（→）を付ける。ボタンにできるのは、マニュアルの頭に書いたパスだけ
- 質問と答えは保存しない。窓を閉じるまで画面の中だけで持つ。画面を移っても、閉じるまでは残る
- AI の設定（ANTHROPIC_API_KEY）がないときは、窓に「まだ使えません」と出し、質問できない

## 2. マニュアルの書き方

ファイルの頭に、題と関係する画面のパスを書く（2026-12-06 PM の決定）。

```
---
title: 投稿をつくる
path: /projects/[id]/compose
---
```

- パスが複数あるときは `paths: [/projects/[id]/auto, /projects/[id]/auto/new]`、または `paths:` のあとに `- パス` を 1 行ずつ
- `[id]` は、ボタンを付けるときにいまのプロジェクトの id で埋める。プロジェクトの外（プロジェクトの一覧・設定など）では、`[id]` のあるパスのボタンは付けない
- パスは `/` で始まり、英数字・`-`・`_`・`[id]` だけ。`?`・`#`・外のサイトは受けない（tests/help-chat.test.ts が、置いたファイルのパスがどれも受けられる形かを確かめる）
- ボタンの名前は、そのファイルの title
- マニュアルは実装担当 2 の docs/user-manual（9 ファイル）を取り込んだ。中身を変えるときは、頭の書き方をこのとおりに保つ（tests/help-chat.test.ts が確かめる）

## 3. AI に送るもの

| 送るもの | 中身 |
|---|---|
| システムプロンプト | 答え方の指示と、マニュアルの全文（ファイル名の順。毎回同じなので、プロンプトキャッシュが効く） |
| 会話 | 同じ窓の直近 3 往復（質問 300 字まで・答え 600 字まで） |
| いまの画面 | パス。プロジェクトなどの id は `[id]` に置き換え、id は送らない |
| 質問 | 300 字まで |

返事は構造化出力で `{ kind: answer | unknown | marketing, answer, paths }`。サーバーで paths をマニュアルのパスと照らし合わせ、ないものは捨てる（3 つまで）。

## 4. 費用と上限

- モデルは Claude Haiku 5.5。サーバーで固定し、画面からは選べない。サーバー側の fallbacks は付けない（Haiku 5.5 にはない）。effort は low、出力の上限は 1,000 トークン
- 料金（2026-12-06、claude-api スキルの料金表）: 入力 $0.10・出力 $0.50 / 100 万トークン。入力が 10 万トークンをこえると $0.50・$2.50。キャッシュの読み出しは 0.1 倍、書き込みは 1.25 倍
- 1 回あたり（マニュアル 2 万トークン・会話 2,000 トークン・出力 800 トークン）: キャッシュが効いたとき 約 $0.0008、効かなかったとき 約 $0.003
- 1 人 1 日 30 回まで（DB の ai_budget_check。用途 help_chat。状態 help_chat_limit）。毎日使い切っても 1 か月 約 $2.8。ふだんの「1 日の往復 60 回」には数えない。月の金額は、ふだんの枠（1 人 $9.9・全体 $10）で一緒に数える
- 予約の見込みは、Haiku 5.5 の高いほうの単価（入力が長いとき）で数える（src/lib/ai/budget.ts の AI_CALL_MODEL）。ほかの呼び出しは、表のいちばん高いモデルの単価で数える

## 5. 作り

| もの | 場所 |
|---|---|
| 窓と「?」 | src/components/help/help-chat.tsx（src/app/(app)/layout.tsx で出す） |
| 位置 | src/app/globals.css の .help-anchor。スマホは下のタブ（data-bottom-tabs）と「＋ メモ」（data-fab）の上に置く |
| API | POST /api/help/ask（同じオリジンだけ・ログインが要る・32KB まで） |
| 流れ | src/lib/help/help-chat.ts（runHelpChat。withAiBudget を通す） |
| マニュアル | src/lib/help/manual.ts（読み方）、manual-files.ts（ファイルを読む。next.config.ts の outputFileTracingIncludes で /api/help/ask にだけ入れる） |
| AI | src/lib/ai/anthropic.ts の callHelpChat |
| 偽の AI | 環境変数 HELP_CHAT_FAKE_AI（ローカルの画面の確かめ用。Vercel・本番のビルドでは無視する）。質問に「天気」があれば unknown、「フォロワー」があれば marketing、ほかはマニュアルの最初のパスを付けた答え |
| DB | 20261206100000_help_chat_budget（ai_budget_check に help_chat を足しただけ。表・列は足さない） |
| テスト | tests/help-chat.test.ts、tests/help-chat.integration.test.ts、tests/ai-budget.test.ts |
