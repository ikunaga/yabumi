// SNS・GitHub が理由を返さずに断ったとき（混雑・障害など）に、利用者に出す文。何が起きたか＋どうすればよいか
// （2026-12-31 PM の指示。前は「X API の呼び出しに失敗しました（503）」）。状態の番号は、エラーの status とログに残る。
// 「X につながりませんでした」とは書かない。yabumi の「つなぐ」はアカウントを登録する意味なので、外れたと読まれる（ja-copy-reviewer。ui-words.md の sokutsugou）
export function unreachableMessage(label: string): string {
  return `${label} 側の都合で、うまくいきませんでした。しばらくしてから、もう一度試してください。`;
}

// 送るときの文。投稿の中身のせいではないことも添える
export function sendUnreachableMessage(label: string): string {
  return `${label} 側の都合で、送れませんでした。投稿の中身は関係ありません。しばらくしてから、もう一度送ってください。`;
}

// 送信の結果の文が、SNS 側の都合で送れなかったときのものか（送信の結果で「理由を見て、必要なら投稿を編集」を出さないため）
export function isSendUnreachable(message: string | null | undefined): boolean {
  return !!message && /^\S+ 側の都合で、送れませんでした。/.test(message);
}
