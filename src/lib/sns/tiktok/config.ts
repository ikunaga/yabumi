import "server-only";
import { envReady } from "@/lib/env-check";
import { appUrl } from "@/lib/sns/threads/config";
import type { TikTokConfig } from "./api";

// TikTok の連携（docs/design/tiktok.md）。鍵は環境変数から読み、画面にもログにも出さない
export const TIKTOK_PATHS = {
  connect: "/sns/tiktok/connect",
  callback: "/sns/tiktok/callback",
  webhook: "/sns/tiktok/webhook",
  // 写真を渡す入口（https://yabumi.app/tiktok-media/<トークン>.jpg。TikTok には「URL の前半」で登録する）
  media: "/tiktok-media",
} as const;

export function tiktokConfig(): TikTokConfig {
  const clientKey = process.env.TIKTOK_CLIENT_KEY;
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET;
  if (!clientKey || !clientSecret) throw new Error("環境変数 TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET が設定されていません。");
  return { clientKey, clientSecret, redirectUri: `${appUrl()}${TIKTOK_PATHS.callback}` };
}

export function tiktokConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return envReady("TikTok の接続", ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "APP_URL"], env);
}

// TikTok の審査（監査）が済んだか。済むまでは「自分だけ」の投稿しかできない（docs/design/tiktok.md の 9.）。既定は済んでいない
export function tiktokAudited(): boolean {
  return process.env.TIKTOK_AUDITED === "true";
}

// 予約した投稿を、直接投稿で送ってよいか（既定は送ってよい）。TikTok の監査で、同意と送る時刻が離れる直接投稿が認められなかったら、
// Vercel の環境変数 TIKTOK_SCHEDULED_DIRECT=false にする。予約するときは、下書き（TikTok のアプリで仕上げる）だけを選べる（docs/design/tiktok.md の 4.）
export function tiktokScheduledDirect(env: Record<string, string | undefined> = process.env): boolean {
  return env.TIKTOK_SCHEDULED_DIRECT !== "false";
}

// 予約の直接投稿を止めているとき（TIKTOK_SCHEDULED_DIRECT=false）の理由
export const SCHEDULED_DIRECT_OFF = "予約した TikTok の投稿は、アプリに下書きで届きます。「送り方」で、2 つ目の下書きとして送るほうを選んでください。";

// 保存の前の確かめ: 予約で直接投稿を選んだのに、止めているなら理由
export function scheduledDirectProblem(mode: string, scheduled: boolean, env: Record<string, string | undefined> = process.env): string | null {
  return scheduled && mode === "DIRECT_POST" && !tiktokScheduledDirect(env) ? SCHEDULED_DIRECT_OFF : null;
}

// 審査の前に「つなぐ」を出す yabumi の利用者（ユーザー ID をカンマで区切る）。
// サンドボックスの鍵は、TikTok に登録したテストのアカウントしか許可しない。ほかの人が押すと TikTok の画面でエラーになるので、
// 審査が済むまでは、ここに入れた人にだけ「つなぐ」を出し、ほかの人には「まだ使えません」を出す（docs/design/tiktok.md の 9.）
export function tiktokTestUserIds(env: Record<string, string | undefined> = process.env): string[] {
  return (env.TIKTOK_TEST_USER_IDS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

// この利用者に TikTok の「つなぐ」を出してよいか。鍵がそろい、審査が済んでいるか、審査の前ならテストの利用者であること
export function tiktokConnectableFor(userId: string | null | undefined, env: Record<string, string | undefined> = process.env): boolean {
  if (!tiktokConfigured(env)) return false;
  if (env.TIKTOK_AUDITED === "true") return true;
  return !!userId && tiktokTestUserIds(env).includes(userId.toLowerCase());
}
