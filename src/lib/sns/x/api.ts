import { unreachableMessage } from "@/lib/sns/unreachable";
import { createHash, randomBytes } from "node:crypto";

// X API v2 の OAuth 2.0（Authorization Code + PKCE）と投稿（docs/architecture.md の 4.13）。
// X の API は使った分だけ払う方式（投稿 1 本 $0.015、URL があると $0.20）。費用の記録と上限は publisher.ts と x/spend.ts

export const X_AUTHORIZE_URL = "https://x.com/i/oauth2/authorize";
export const X_API_URL = "https://api.x.com";

// offline.access がないとリフレッシュトークンが出ず、2 時間でつなぎ直しになる。
// media.write は画像を送るため（2026-10-11 に追加。それより前につないだアカウントは、つなぎ直すまで画像を送れない。docs/architecture.md の 4.18）
export const X_SCOPES = ["tweet.read", "tweet.write", "users.read", "offline.access", "media.write"] as const;

export type XConfig = { clientId: string; clientSecret: string; redirectUri: string };

export class XApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    // OAuth のエラー（invalid_grant など）や、API の problem の type の末尾（UsageCapExceeded など）
    readonly code?: string,
  ) {
    super(message);
    this.name = "XApiError";
  }
}

// ===== PKCE =====
export function newCodeVerifier(): string {
  return randomBytes(32).toString("base64url");
}

export function codeChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function authorizeUrl(config: XConfig, state: string, verifier: string): string {
  const url = new URL(X_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("scope", X_SCOPES.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge(verifier));
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

type ErrorBody = {
  error?: string;
  error_description?: string;
  title?: string;
  detail?: string;
  type?: string;
  errors?: { message?: string; title?: string; detail?: string; type?: string }[];
};

function lastPart(type: string | undefined): string | undefined {
  return type ? type.split("/").pop() : undefined;
}

async function call<T>(input: string, init: RequestInit): Promise<T> {
  // 応答が来ないまま待ち続けると、トークンの延長の権利（30 秒）が切れて二重の延長になりうるので、20 秒で打ち切る
  const res = await fetch(input, { ...init, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  const json = (await res.json().catch(() => ({}))) as T & ErrorBody;
  if (!res.ok) {
    // 応答にトークンが含まれることはないが、念のためメッセージだけを残す
    const first = json.errors?.[0];
    const message = json.error_description ?? json.detail ?? first?.detail ?? first?.message ?? json.title ?? unreachableMessage("X");
    throw new XApiError(message, res.status, json.error ?? lastPart(json.type) ?? lastPart(first?.type) ?? first?.title);
  }
  return json;
}

// ===== トークン =====
export type XTokens = { accessToken: string; refreshToken: string | null; expiresAt: Date; scopes: string[] };

function basicAuth(config: XConfig): string {
  return `Basic ${Buffer.from(`${encodeURIComponent(config.clientId)}:${encodeURIComponent(config.clientSecret)}`).toString("base64")}`;
}

type TokenResponse = { access_token: string; refresh_token?: string; expires_in: number; scope?: string };

function toTokens(json: TokenResponse, now: Date): XTokens {
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? null,
    expiresAt: new Date(now.getTime() + json.expires_in * 1000),
    scopes: json.scope ? json.scope.split(" ") : [...X_SCOPES],
  };
}

async function tokenRequest(config: XConfig, params: Record<string, string>, now: Date): Promise<XTokens> {
  const json = await call<TokenResponse>(`${X_API_URL}/2/oauth2/token`, {
    method: "POST",
    headers: { Authorization: basicAuth(config), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  return toTokens(json, now);
}

// 認可コード → アクセストークン（2 時間）とリフレッシュトークン
export function exchangeCode(config: XConfig, code: string, verifier: string, now = new Date()): Promise<XTokens> {
  return tokenRequest(config, { grant_type: "authorization_code", code, redirect_uri: config.redirectUri, code_verifier: verifier }, now);
}

// リフレッシュトークンでアクセストークンを取り直す。リフレッシュトークンは使い捨てで、新しいものが返る（古いものは使えなくなる）
export function refreshTokens(config: XConfig, refreshToken: string, now = new Date()): Promise<XTokens> {
  return tokenRequest(config, { grant_type: "refresh_token", refresh_token: refreshToken }, now);
}

// トークンを X 側で取り消す（SNS を外す・退会のとき）。リフレッシュトークンを取り消すと、そこから出たアクセストークンも使えなくなる
export async function revokeToken(config: XConfig, token: string, hint: "access_token" | "refresh_token"): Promise<void> {
  await call<{ revoked?: boolean }>(`${X_API_URL}/2/oauth2/revoke`, {
    method: "POST",
    headers: { Authorization: basicAuth(config), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token, token_type_hint: hint }),
  });
}

function bearer(token: string) {
  return { Authorization: `Bearer ${token}` };
}

// ===== ユーザー（$0.010。つなぐときに 1 回だけ） =====
export type XProfile = { id: string; username: string; name: string };

export async function fetchMe(token: string): Promise<XProfile> {
  const json = await call<{ data: { id: string; username: string; name: string } }>(`${X_API_URL}/2/users/me`, {
    method: "GET",
    headers: bearer(token),
  });
  return { id: String(json.data.id), username: json.data.username ?? "", name: json.data.name ?? "" };
}

// ===== 投稿（$0.015、URL があると $0.20）と削除（無料） =====
export async function createPost(token: string, text: string): Promise<{ id: string }> {
  const json = await call<{ data: { id: string } }>(`${X_API_URL}/2/tweets`, {
    method: "POST",
    headers: { ...bearer(token), "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  return { id: String(json.data.id) };
}

export async function deletePost(token: string, postId: string): Promise<void> {
  await call<{ data: { deleted: boolean } }>(`${X_API_URL}/2/tweets/${encodeURIComponent(postId)}`, {
    method: "DELETE",
    headers: bearer(token),
  });
}

// ユーザー名がなくても開ける投稿の URL
export function postUrl(postId: string): string {
  return `https://x.com/i/web/status/${postId}`;
}

// ===== 画像（docs/architecture.md の 4.18。スコープ media.write が要る） =====
// 1 回で送る方式（https://docs.x.com/x-api/media/upload-media）。静止画は 5MB まで、1 つの投稿に 4 枚まで。
// アップロードの料金は料金表にない（2026-10-11）。代わりの文（media metadata）は 1 回 $0.005
export async function uploadImage(token: string, bytes: Uint8Array): Promise<string> {
  const body = new FormData();
  body.append("media", new Blob([bytes as BlobPart], { type: "image/jpeg" }), "image.jpg");
  body.append("media_category", "tweet_image");
  body.append("media_type", "image/jpeg");
  const json = await call<{ data: { id: string } }>(`${X_API_URL}/2/media/upload`, { method: "POST", headers: bearer(token), body });
  return String(json.data.id);
}

export async function setImageAltText(token: string, mediaId: string, altText: string): Promise<void> {
  await call<unknown>(`${X_API_URL}/2/media/metadata`, {
    method: "POST",
    headers: { ...bearer(token), "Content-Type": "application/json" },
    body: JSON.stringify({ id: mediaId, metadata: { alt_text: { text: altText } } }),
  });
}

// aiMade: AI で作った画像を含む（made_with_ai で AI の印を付ける。投稿の欄で、画像のアップロードには欄がない。
// https://docs.x.com/x-api/posts/create-post 。docs/design/auto-sample-image.md の 2.3）
export async function createPostWithMedia(token: string, text: string, mediaIds: string[], aiMade = false): Promise<{ id: string }> {
  const json = await call<{ data: { id: string } }>(`${X_API_URL}/2/tweets`, {
    method: "POST",
    headers: { ...bearer(token), "Content-Type": "application/json" },
    body: JSON.stringify({ text, media: { media_ids: mediaIds }, ...(aiMade ? { made_with_ai: true } : {}) }),
  });
  return { id: String(json.data.id) };
}

// ===== 動画（docs/design/video.md の 5.。スコープ media.write が要る） =====
// 分けて送る方式（https://docs.x.com/x-api/media/quickstart/media-upload-chunked）: initialize → append（5MB ずつ）→ finalize →
// 処理が終わるまで状態を見る（processing_info）。上げただけでは投稿されない。投稿の動画は 20 分・8GB まで。
// 1080×1920 が通るかは資料で決め切れない（「1280×1024 まで」）【未確認】。W2 で 1 本送って確かめる
export const X_VIDEO_CHUNK_BYTES = 5 * 1024 * 1024;

export type XMediaProcessing = { state: "pending" | "in_progress" | "succeeded" | "failed" | string; checkAfterSecs?: number; error?: string };

type ProcessingInfo = { state?: string; check_after_secs?: number; error?: { message?: string; name?: string } };
const toProcessing = (p: ProcessingInfo | undefined): XMediaProcessing | null =>
  p ? { state: p.state ?? "pending", ...(p.check_after_secs ? { checkAfterSecs: p.check_after_secs } : {}), ...(p.error ? { error: p.error.message ?? p.error.name } : {}) } : null;

export async function initVideoUpload(token: string, totalBytes: number): Promise<string> {
  const json = await call<{ data: { id: string } }>(`${X_API_URL}/2/media/upload/initialize`, {
    method: "POST",
    headers: { ...bearer(token), "Content-Type": "application/json" },
    body: JSON.stringify({ media_type: "video/mp4", total_bytes: totalBytes, media_category: "tweet_video" }),
  });
  return String(json.data.id);
}

export async function appendVideoChunk(token: string, mediaId: string, index: number, bytes: Uint8Array): Promise<void> {
  const body = new FormData();
  body.append("media", new Blob([bytes as BlobPart], { type: "application/octet-stream" }), "chunk");
  body.append("segment_index", String(index));
  await call<unknown>(`${X_API_URL}/2/media/upload/${encodeURIComponent(mediaId)}/append`, { method: "POST", headers: bearer(token), body });
}

// 上げ終えたことを知らせる。処理が要るときは processing_info が返る（返らなければ、もう使える）
export async function finalizeVideoUpload(token: string, mediaId: string): Promise<XMediaProcessing | null> {
  const json = await call<{ data: { processing_info?: ProcessingInfo } }>(`${X_API_URL}/2/media/upload/${encodeURIComponent(mediaId)}/finalize`, {
    method: "POST",
    headers: bearer(token),
  });
  return toProcessing(json.data?.processing_info);
}

export async function videoUploadStatus(token: string, mediaId: string): Promise<XMediaProcessing | null> {
  const url = new URL(`${X_API_URL}/2/media/upload`);
  url.searchParams.set("command", "STATUS");
  url.searchParams.set("media_id", mediaId);
  const json = await call<{ data: { processing_info?: ProcessingInfo } }>(url.toString(), { method: "GET", headers: bearer(token) });
  return toProcessing(json.data?.processing_info);
}
