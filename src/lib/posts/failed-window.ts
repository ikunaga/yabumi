// ホームの「今すること」とカレンダーの数に出す、送れなかった配信先の期間（失敗してから 7 日。2026-12-30 オーナーの了承）。
// 前は × で閉じたもの（post_targets.attention_closed_at）を除いていたが、× をなくしたので見ない。7 日より前の失敗は、投稿の画面にだけ残る
export const FAILED_SHOWN_DAYS = 7;
export function failedShownSince(now = new Date()): string {
  return new Date(now.getTime() - FAILED_SHOWN_DAYS * 24 * 60 * 60 * 1000).toISOString();
}
