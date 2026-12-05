// 投稿の画面の下のボタンの出し分け（送った投稿の画面で、押せない「予約する」を出さない。PM の通し確認 2026-10-30）
// - new: まだどの SNS にも送っていない → 予約する・今すぐ送る・下書きに保存する
// - partial: 一部の SNS だけ送った → 残りの SNS の分だけ予約・送る（送った SNS は送り直さない）
// - all_sent: 選んだ SNS にすべて送った（送信中・取り消し済みを含む）→ ボタンを出さず、1 行の案内と「yabumi から削除する」
import { formatShort, fromInputValue, weekdayLabel } from "@/lib/time";

export type SendMode = "new" | "partial" | "all_sent";

export function sendMode(a: { sentAny: boolean; toSend: number }): SendMode {
  if (!a.sentAny) return "new";
  return a.toSend > 0 ? "partial" : "all_sent";
}

// scheduled: 予約済みの投稿を編集しているとき。まだ予約していないように見える「予約する」「3 つの SNS に予約する」は出さない（2026-11-21 オーナーの指摘）
export function sendLabels(mode: SendMode, toSend: number, scheduled = false): { schedule: string; now: string; when: string } {
  if (scheduled && mode === "new") return { schedule: "予約を変更する", now: "今すぐ送る", when: "予約の日時に送る" };
  return { ...baseLabels(mode, toSend), when: "予約する" };
}

function baseLabels(mode: SendMode, toSend: number): { schedule: string; now: string } {
  if (mode === "partial") return { schedule: `残りの ${toSend} つの SNS に予約する`, now: "残りを今すぐ送る" };
  return { schedule: toSend > 0 ? `${toSend} つの SNS に予約する` : "予約する", now: "今すぐ送る" };
}

export type SentStatus = "pending" | "awaiting_approval" | "preparing" | "publishing" | "published" | "failed" | "deleted";

// 送った配信先の状態の出し方。text: 行やチップに出す言葉、plain: 文の中に入れるときの言葉（印を付けない。⑤ のまとめの「Threads（送信中）」など）
export const TARGET_STATE: Partial<Record<SentStatus, { text: string; plain: string; tone: string }>> = {
  published: { text: "✓ 送信済み", plain: "送信済み", tone: "font-bold text-success" },
  preparing: { text: "送信中", plain: "送信中", tone: "text-muted" },
  publishing: { text: "送信中", plain: "送信中", tone: "text-muted" },
  deleted: { text: "取り消し済み", plain: "取り消し済み", tone: "text-muted" },
  failed: { text: "! 失敗", plain: "失敗", tone: "font-bold text-danger" },
  // 自動の投稿の「確かめて送る」SNS（X など）で、まだ承認していないもの（docs/design/auto-post.md の 1.6）
  awaiting_approval: { text: "確認待ち", plain: "確認待ち", tone: "font-bold text-signal" },
};
const RETRY_STATE = { text: "送り直し待ち", plain: "送り直し待ち", tone: "font-bold text-signal" };
// 月の上限で「X は手で投稿する」を選んだ X（失敗ではない。送信の結果から手で投稿して記録する）
const BY_HAND_STATE = { text: "手動で投稿する番", plain: "手動で投稿する番", tone: "font-bold text-signal" };

// 送った配信先のいまの本当の状態（送信中・失敗・送り直し待ち・投稿済み・取り消し済み）。まだ送っていなければ null。
// ② の送り先と ⑤ のまとめに出す（送っている途中を「投稿済み」と出さない。2026-11-12 PMO の通しのテスト）
export function sentStateOf(r: { status: SentStatus; errorMessage: string | null; byHand?: boolean } | undefined): { text: string; plain: string; tone: string } | null {
  if (!r) return null;
  if (r.byHand) return BY_HAND_STATE;
  if (r.status === "pending") return r.errorMessage ? RETRY_STATE : null;
  return TARGET_STATE[r.status] ?? null;
}

// 見出し: 新しい投稿・下書き・予約した投稿・一部送った投稿・送った投稿（前は予約した投稿も「下書き・保存済み」だった。2026-11-13 PMO2 の確かめ）
// failedSend: 送ろうとして送れなかった投稿（isFailedSend）。予約した投稿とは出さない（2026-12-05 本番の確認。今すぐ送るで送れなかった投稿が「予約した投稿」と出ていた）
export function composeHeading(a: { postId: string | null; sentAny: boolean; mode: SendMode; savedStatus: "draft" | "scheduled" | null; failedSend?: boolean }): string {
  if (!a.postId) return "投稿をつくる";
  if (a.sentAny) return a.mode === "partial" ? "一部送信済みの投稿" : "送信済みの投稿";
  if (a.failedSend) return "送れなかった投稿";
  return a.savedStatus === "scheduled" ? "予約した投稿" : "下書き";
}

// 予約（今すぐ送るも「いま送る予約」として保存する）の投稿で、送ろうとして送れなかった配信先があり、まだどこにも送れていないもの。
// 送れなかったのは送る時刻が来たあとなので、今すぐ送ったものも、予約の時刻に送ったものも、もう「予約」ではない。
// 予約の時刻・「予約を変更する」を出さず、「送れなかった投稿」として「今すぐ送る」か「予約する」で送り直してもらう。
// 「手動で投稿する」を選んだ配信先（byHand）は失敗の扱いではないので数えない
export function isFailedSend(a: {
  postId: string | null;
  savedStatus: "draft" | "scheduled" | null;
  sentAny: boolean;
  results: { status: SentStatus; byHand?: boolean }[];
}): boolean {
  return a.postId !== null && a.savedStatus === "scheduled" && !a.sentAny && a.results.some((r) => r.status === "failed" && !r.byHand);
}

// 送れなかった投稿の見出しの横の 1 行（「12/5 14:10 に送れませんでした」）。予約の時刻の代わりに、送ろうとした時刻を出す。
// savedPlannedAt は保存した送る時刻（日本時間の入力の値 "YYYY-MM-DDTHH:MM"）。今すぐ送るは押した時刻、予約は予約の時刻で、どちらも送ろうとした時刻
export function failedSendLine(savedPlannedAt: string | null | undefined): string | null {
  const iso = savedPlannedAt ? fromInputValue(savedPlannedAt) : null;
  return iso ? `${formatShort(iso)} に送れませんでした` : null;
}

// URL のない TikTok の送信済みの札と説明（docs/design/tiktok.md の 6. と 8.）。
// draft: 下書き（受信箱）として送った。selfOnly: 直接投稿で公開範囲が「自分だけ」（審査の前は ID も URL も来ない）
export function tiktokNoUrlText(a: { publishedAt: string | null; draft: boolean; selfOnly: boolean }): { head: string; note: string } {
  if (a.draft) {
    return {
      head: a.publishedAt ? `${formatShort(a.publishedAt)} に TikTok の下書きへ送信` : "TikTok の下書きに送信済み",
      note: "TikTok のアプリの受信箱に届いていれば、通知から開いて仕上げてください。取り消すときは TikTok のアプリから",
    };
  }
  return {
    head: a.publishedAt ? `${formatShort(a.publishedAt)} に TikTok へ投稿` : "送信済み",
    note: a.selfOnly
      ? "自分だけに見える投稿です。TikTok のアプリで、自分のプロフィールから見られます。取り消すときは、TikTok のアプリから"
      : "TikTok のアプリで、自分のプロフィールから見られます。取り消すときは、TikTok のアプリから",
  };
}

// 送信の結果を読み直す間隔と回数（SNS の側で画像・動画を処理している配信先があるあいだ。2026-11-18 PMO の付箋 25）。
// 画像は 1〜2 分、動画は数分かかる。20 秒ごとに 30 回（10 分）までで止め、そのあとは「読み込み直して」と出す
export const RESULT_POLL_MS = 20_000;
export const RESULT_POLL_MAX = 30;
export function isProcessing(status: SentStatus): boolean {
  return status === "preparing" || status === "publishing";
}

// 送信を始めたあとの帯（done=preparing・sending）を、結果が出たあとも出し続けない（2026-12-05 PM の指示）。
// 渡すのは yabumi が送る配信先だけ（手動で投稿する配信先は除く）。まだ送っていない・処理中のものがあれば null（始めたときの帯のまま）。
// 全部終わっていれば、送れなかったものがあるかで帯を選ぶ
export function settledNoticeKey(statuses: SentStatus[]): "sent" | "send_failed" | null {
  if (statuses.length === 0 || statuses.some((s) => isProcessing(s) || s === "pending" || s === "awaiting_approval")) return null;
  return statuses.includes("failed") ? "send_failed" : "sent";
}

// 予約済みの投稿の 1 文（「この投稿は 11/21（土）21:00 に、X・Threads・Instagram に予約済みです。」）。
// plannedAt は日本時間の入力の値（"YYYY-MM-DDTHH:MM"）。SNS がなければ「予約済みです」だけ
export function scheduledSentence(plannedAt: string, snsNames: string[]): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(plannedAt);
  const when = m ? `${dayWithWeekday(m[1])}${m[2]}` : "";
  const to = snsNames.length ? `、${snsNames.join("・")} に` : "";
  return when ? `この投稿は ${when} に${to}予約済みです。` : "この投稿は予約済みです。";
}

// 「11/21（土）」
export function dayWithWeekday(ymd: string): string {
  return `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}（${weekdayLabel(ymd)}）`;
}
