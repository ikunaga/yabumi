import { TikTokApiError } from "@/lib/sns/tiktok/api";

// 接続の失敗をログに出すための文。Vercel のログに残るので、トークン・認可のコード・鍵は載せない

const clip = (v: string | null, max = 300) => (v ? v.replace(/[\r\n]+/g, " ").slice(0, max) : "");

// TikTok の認可画面から code なしで戻ったとき（?error=…&error_description=…）。state と code は出さない
export function tiktokDenyReason(params: URLSearchParams): string {
  return `error=${clip(params.get("error"), 80) || "(なし)"} error_description=${clip(params.get("error_description")) || "(なし)"}`;
}

// トークンの交換・名前の読み取りで投げられたもの
export function describeError(e: unknown): string {
  if (e instanceof TikTokApiError) return `TikTokApiError status=${e.status} code=${clip(e.code, 80) || "(なし)"} message=${clip(e.message)}`;
  if (e instanceof Error) return `${e.name}: ${clip(e.message)}`;
  return clip(String(e));
}
