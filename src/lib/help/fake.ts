import type { CallHelp } from "./help-chat";

// 画面の確かめで、本物の AI を使わずに答えを出す（環境変数 HELP_CHAT_FAKE_AI。Vercel・本番のビルドでは、値があっても使わない）。
// 質問に「天気」があれば unknown、「フォロワー」があれば marketing、ほかは「投稿をつくる」の画面（なければマニュアルの最初のパス）を付けた答え
export function helpFakeMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!env.HELP_CHAT_FAKE_AI?.trim() && !env.VERCEL_ENV && env.NODE_ENV !== "production";
}

export const fakeCallHelp: CallHelp = async ({ system, messages }) => {
  const last = messages.at(-1);
  const text = last && Array.isArray(last.content) ? last.content.map((b) => (b.type === "text" ? b.text : "")).join("") : "";
  // 答えの文に合う「投稿をつくる」の画面があればそれを、なければマニュアルの最初のパスを付ける
  const all = [...system.map((b) => b.text).join("").matchAll(/paths="([^"]*)"/g)].flatMap((m) => m[1].split(" ").filter(Boolean));
  const firstPath = all.find((p) => p.endsWith("/compose")) ?? all[0] ?? null;
  const output = text.includes("天気")
    ? { kind: "unknown", answer: "わかりません。天気のことは、yabumi の使い方のマニュアルに書いていないためです。", paths: [] }
    : text.includes("フォロワー")
      ? { kind: "marketing", answer: "フォロワーの増やし方のような宣伝の相談は、「AI と相談」の画面でできます。あなたの状況に合わせて一緒に考えます。", paths: [] }
      : {
          kind: "answer",
          answer: "1. 下のボタンから「投稿をつくる」の画面を開きます。\n2. 本文を書くか、「AI に整えてもらう」を押します。\n3. 送り先の SNS を選んで「予約する」を押します。",
          paths: firstPath ? [firstPath] : [],
        };
  return { output, stopReason: "end_turn", model: "fake-help", usage: { inputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 0 } };
};
