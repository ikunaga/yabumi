// 使い方のヘルプ（右下の「?」から yabumi の使い方を AI に聞く。docs/design/help-chat.md）の決まった値。
// 画面（クライアント）とサーバーの両方から読むので、ここには値だけを置く

// 1 人 1 日の回数の上限（DB の ai_budget_check の c_help_chat_daily_runs と同じ値。20261206100000_help_chat_budget）
export const HELP_CHAT_DAILY_RUNS = 30;
// 1 回の質問の字数の上限
export const HELP_MAX_QUESTION = 300;
// AI に渡す会話の長さ（直近の往復の数）。それより前は渡さない
export const HELP_HISTORY_TURNS = 3;
// 画面が送ってくる AI の答え 1 つの字数の上限（それより長いものは切る。答えは 300 字くらいまでと頼んでいる）
export const HELP_MAX_ANSWER = 600;
// 答えに付ける画面へのボタンの数の上限
export const HELP_MAX_LINKS = 3;
