import { formatJaDateTime } from "./format-time";

// 間違いが続いて止めているときの文（4.86。解除の時刻は日本の時刻）
export function mfaLockedMessage(until: Date): string {
  return `6 桁の間違いが続いたので、${formatJaDateTime(until)} まで入れられません。待つ間に、スマホの時計を自動設定にしてください。時刻をすぎたら、この画面を読み込み直してください。`;
}
