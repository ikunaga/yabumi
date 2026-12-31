// 会話の画面（方針の相談・AI と相談・使い方の質問）: 送ったら入力欄はすぐ空にする。
// 送れなかったときは、送った文を入力欄へ戻す。ただし返事を待つ間に新しく書いた文があれば、そちらを残す（上書きしない）
export function draftAfterFailure(sent: string, current: string): string {
  return current.trim() === "" ? sent : current;
}
