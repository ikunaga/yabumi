import type { SupabaseClient } from "@supabase/supabase-js";
import { InvalidImageError, sanitizeJpeg } from "@/lib/media/jpeg";
import { appleIdFromUrl } from "@/lib/stores/app-store";
import type { Database } from "@/lib/supabase/database.types";
import { isUuid } from "@/lib/uuid";
import { ProjectIconError } from "./icon-store";
import { MAX_PROJECT_ICON_BYTES, PROJECT_ICON_SIZE } from "./icon";

// App Store のアイコンを、プロジェクトのアイコンの候補として取ってくる（2026-12-30 オーナーの了承。docs/architecture.md の 4.87）。
// 「App Store のアイコンを取り込む」を押したときだけ呼ぶ。Apple に送るのはアプリの ID と国だけ。
// 取りに行く画像は Apple の画像のホスト（*.mzstatic.com）の https だけに絞り、転送（redirect）も断る（SSRF を防ぐ）。
// 候補は画面に見せるだけで、利用者が「使う」を押したら、上げた画像と同じ道（saveProjectIcon）で置く

type Db = SupabaseClient<Database>;
export type IconFetch = (input: string, init: RequestInit) => Promise<Response>;

export const ITUNES_LOOKUP_URL = "https://itunes.apple.com/lookup";
const TIMEOUT_MS = 8_000;
// Apple の画像は 256 四方の JPEG で 10〜40KB ほど
const MAX_DOWNLOAD_BYTES = MAX_PROJECT_ICON_BYTES;

export const APP_STORE_ICON_ERRORS = {
  noUrl: "下の「App Store の URL」を入れて保存すると、使えます。",
  // 上限は 3 つ（reserve_project_icon_fetch）。どれだけ待てばよいかを分けて書く（ja-copy-reviewer）
  limitGlobal: "混み合っています。1 分ほどおいてお試しください。",
  limitHour: "取り込める回数を超えました。1 時間後にお試しください。",
  limitDay: "今日はもう取り込めません。明日またお試しください。",
  notFound: "App Store のアイコンが見つかりませんでした。URL を確認してください。",
  failed: "App Store から取り込めませんでした。時間をおいてお試しください。",
} as const;

const LIMIT_ERRORS: Record<string, string> = {
  global: APP_STORE_ICON_ERRORS.limitGlobal,
  user_hour: APP_STORE_ICON_ERRORS.limitHour,
  user_day: APP_STORE_ICON_ERRORS.limitDay,
};

// App Store の URL の国（apps.apple.com/jp/app/… の jp）。ないときは jp
export function appStoreCountry(url: string): string {
  const m = url.match(/^https:\/\/apps\.apple\.com\/([a-z]{2})\//i);
  return m ? m[1].toLowerCase() : "jp";
}

// Lookup の答えの画像の URL を、256 四方の JPEG の URL にする。Apple の画像のホストの https でなければ null
export function artworkUrl256(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !url.hostname.endsWith(".mzstatic.com") || url.port || url.username || url.password) return null;
  const path = url.pathname.replace(/\/\d+x\d+(bb|cc|sr)?\.(jpg|jpeg|png|webp)$/i, `/${PROJECT_ICON_SIZE}x${PROJECT_ICON_SIZE}bb.jpg`);
  if (path === url.pathname) return null;
  url.pathname = path;
  url.search = "";
  url.hash = "";
  return url.toString();
}

async function get(fetcher: IconFetch, url: string): Promise<Response> {
  return fetcher(url, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
}

// 候補の画像（256 四方の JPEG。メタデータは消してある）
export async function fetchAppStoreIcon(db: Db, admin: Db, projectId: string, fetcher: IconFetch = fetch): Promise<Uint8Array> {
  if (!isUuid(projectId)) throw new ProjectIconError("プロジェクトが見つかりません");
  const { data: project, error } = await db.from("projects").select("id, owner_id, app_store_url").eq("id", projectId).maybeSingle();
  if (error) throw error;
  if (!project) throw new ProjectIconError("プロジェクトが見つかりません");
  const appId = appleIdFromUrl(project.app_store_url);
  if (!project.app_store_url || !appId) throw new ProjectIconError(APP_STORE_ICON_ERRORS.noUrl);

  // 本人ごとと全体の上限（通った呼び出しだけを数える。断った分は数えない）
  const { data: reserved, error: reserveError } = await admin.rpc("reserve_project_icon_fetch", { p_owner_id: project.owner_id });
  if (reserveError) throw reserveError;
  if (reserved !== "ok") throw new ProjectIconError(LIMIT_ERRORS[reserved] ?? APP_STORE_ICON_ERRORS.limitGlobal);

  let artwork: string | null;
  try {
    const lookup = new URL(ITUNES_LOOKUP_URL);
    lookup.searchParams.set("id", appId);
    lookup.searchParams.set("country", appStoreCountry(project.app_store_url));
    const res = await get(fetcher, lookup.toString());
    if (!res.ok) throw new Error(`lookup ${res.status}`);
    const body = (await res.json()) as { results?: { artworkUrl512?: unknown; artworkUrl100?: unknown }[] };
    const app = body.results?.[0];
    artwork = artworkUrl256(app?.artworkUrl512) ?? artworkUrl256(app?.artworkUrl100);
  } catch (e) {
    console.error("[app-store-icon] Lookup に失敗しました", e instanceof Error ? e.message : e);
    throw new ProjectIconError(APP_STORE_ICON_ERRORS.failed);
  }
  if (!artwork) throw new ProjectIconError(APP_STORE_ICON_ERRORS.notFound);

  let bytes: Uint8Array;
  try {
    const res = await get(fetcher, artwork);
    if (!res.ok) throw new Error(`artwork ${res.status}`);
    if (Number(res.headers.get("content-length") ?? 0) > MAX_DOWNLOAD_BYTES) throw new Error("artwork too large");
    bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_DOWNLOAD_BYTES) throw new Error("artwork too large");
  } catch (e) {
    console.error("[app-store-icon] 画像を読めませんでした", e instanceof Error ? e.message : e);
    throw new ProjectIconError(APP_STORE_ICON_ERRORS.failed);
  }
  try {
    const clean = sanitizeJpeg(bytes);
    if (clean.width !== PROJECT_ICON_SIZE || clean.height !== PROJECT_ICON_SIZE) throw new InvalidImageError("大きさが違います");
    return clean.bytes;
  } catch (e) {
    if (e instanceof InvalidImageError) throw new ProjectIconError(APP_STORE_ICON_ERRORS.notFound);
    throw e;
  }
}
