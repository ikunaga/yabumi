import { gunzipSync } from "node:zlib";
import { ASC_API, ascJwt, parseTsv, StoreApiError, type AscCredential } from "./app-store";
import type { SourceCounts, SourceKind } from "@/lib/metrics/download-sources";

// App Store Connect の Analytics Reports（ストアのページの閲覧数。docs/architecture.md の 4.22）。
// https://developer.apple.com/documentation/analytics-reports
// 依頼（ONGOING）を作れるのは Admin のキーだけ。yabumi は Admin のキーを保存せず、作るときに 1 回だけ使う。
// 読むのは、預かっている Sales and Reports のキー（読めるかは【未確認】。読めなければ画面に理由を出す）

type Fetch = typeof fetch;

async function asc<T>(cred: AscCredential, path: string, init: RequestInit = {}, fetchImpl: Fetch = fetch, now = new Date()): Promise<{ status: number; json: T }> {
  const res = await fetchImpl(`${ASC_API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${ascJwt(cred, now)}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, json };
}

function ascError(status: number, what: string): StoreApiError {
  if (status === 401) return new StoreApiError(`${what}: キーが使えませんでした。Issuer ID・Key ID・秘密鍵が同じキーのものか確認してください。`, 401);
  if (status === 403) return new StoreApiError(`${what}: このキーには権限がありません。`, 403);
  return new StoreApiError(`${what}: App Store Connect から読めませんでした（${status}）。時間をおいて読み直します。`, status);
}

type Resource = { id: string; attributes?: Record<string, unknown> };

// アプリの、続けて作られる（ONGOING）依頼があればその ID。なければ作る（Admin のキーで）
export async function ensureOngoingRequest(adminCred: AscCredential, appAppleId: string, fetchImpl: Fetch = fetch, now = new Date()): Promise<string> {
  const existing = await asc<{ data?: Resource[] }>(adminCred, `/v1/apps/${encodeURIComponent(appAppleId)}/analyticsReportRequests?filter[accessType]=ONGOING`, {}, fetchImpl, now);
  if (existing.status === 403) throw new StoreApiError("このキーでは依頼を作れません。役割が「Admin」のキーを使ってください（保存はしません）。", 403);
  if (existing.status === 404) throw new StoreApiError("App Store のアプリが見つかりませんでした。プロジェクトの App Store の URL（id の数字）を確認してください。", 404);
  if (existing.status >= 300) throw ascError(existing.status, "依頼を確認できませんでした");
  const found = existing.json.data?.find((r) => !(r.attributes as { stoppedDueToInactivity?: boolean } | undefined)?.stoppedDueToInactivity);
  if (found) return found.id;
  const created = await asc<{ data?: Resource }>(
    adminCred,
    "/v1/analyticsReportRequests",
    {
      method: "POST",
      body: JSON.stringify({ data: { type: "analyticsReportRequests", attributes: { accessType: "ONGOING" }, relationships: { app: { data: { type: "apps", id: appAppleId } } } } }),
    },
    fetchImpl,
    now,
  );
  if (created.status === 403) throw new StoreApiError("このキーでは依頼を作れません。役割が「Admin」のキーを使ってください（保存はしません）。", 403);
  if (created.status >= 300 || !created.json.data?.id) throw ascError(created.status, "依頼を作れませんでした");
  return created.json.data.id;
}

// YYYY-MM-DD の日を n 日ずらす
export function shiftDay(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

// 日ごと（DAILY）の回の一覧。dates を渡すと、その processingDate の回だけを Apple に頼む（filter[processingDate]）。
// 一覧はページに分かれて返るので、次のページ（links.next）もたどる（Apple の返す順に頼らない）
const MAX_INSTANCE_PAGES = 10;
async function listInstances(cred: AscCredential, reportId: string, dates: string[] | null, what: string, fetchImpl: Fetch, now: Date): Promise<{ id: string; processingDate: string }[]> {
  const filter = dates ? `&filter[processingDate]=${dates.join(",")}` : "";
  let path: string | null = `/v1/analyticsReports/${encodeURIComponent(reportId)}/instances?filter[granularity]=DAILY${filter}&limit=200`;
  const out: { id: string; processingDate: string }[] = [];
  for (let page = 0; path && page < MAX_INSTANCE_PAGES; page++) {
    const res: { status: number; json: { data?: Resource[]; links?: { next?: string } } } = await asc(cred, path, {}, fetchImpl, now);
    if (res.status >= 300) throw ascError(res.status, what);
    for (const r of res.json.data ?? []) {
      const processingDate = String(r.attributes?.processingDate ?? "");
      if (/^\d{4}-\d{2}-\d{2}$/.test(processingDate)) out.push({ id: r.id, processingDate });
    }
    const next = res.json.links?.next;
    path = next && next.startsWith(`${ASC_API}/`) ? next.slice(ASC_API.length) : null;
  }
  return out;
}

// from〜to（両端を含む）の日。filter[processingDate] に渡す（長くなりすぎるときは null にして、全部をたどる）
function daysBetween(from: string, to: string, max = 62): string[] | null {
  const out: string[] = [];
  for (let d = from; d <= to; d = shiftDay(d, 1)) {
    if (out.length >= max) return null;
    out.push(d);
  }
  return out;
}

// ページの閲覧のレポート（App Store Discovery and Engagement の Standard）の日ごとの回のうち、processingDate が since より後のもの（古い順）
export async function listDailyInstances(cred: AscCredential, requestId: string, since: string | null, fetchImpl: Fetch = fetch, now = new Date()): Promise<{ id: string; processingDate: string }[]> {
  const reports = await asc<{ data?: Resource[] }>(cred, `/v1/analyticsReportRequests/${encodeURIComponent(requestId)}/reports?filter[category]=APP_STORE_ENGAGEMENT`, {}, fetchImpl, now);
  if (reports.status >= 300) throw ascError(reports.status, "ストアのページの閲覧数");
  const names = (reports.json.data ?? []).map((r) => ({ id: r.id, name: String(r.attributes?.name ?? "") }));
  // Detailed は 5 未満を省いてノイズを足すので、Standard を使う
  const report = names.find((r) => /discovery and engagement/i.test(r.name) && /standard/i.test(r.name)) ?? names.find((r) => /discovery and engagement/i.test(r.name));
  if (!report) return []; // 依頼から 1〜2 日はまだない
  const dates = since ? daysBetween(shiftDay(since, 1), now.toISOString().slice(0, 10)) : null;
  if (dates && !dates.length) return [];
  return (await listInstances(cred, report.id, dates, "ストアのページの閲覧数", fetchImpl, now))
    .filter((r) => !since || r.processingDate > since)
    .sort((a, b) => a.processingDate.localeCompare(b.processingDate));
}

// 1 回分（instance）を読み、日ごとのページの閲覧（Page view）と表示（Impression）の回数にする。同じ日付は後の回の数字で上書きする
export async function readInstance(cred: AscCredential, instanceId: string, fetchImpl: Fetch = fetch, now = new Date()): Promise<Record<string, { page_views: number; impressions: number }>> {
  const segments = await asc<{ data?: Resource[] }>(cred, `/v1/analyticsReportInstances/${encodeURIComponent(instanceId)}/segments`, {}, fetchImpl, now);
  if (segments.status >= 300) throw ascError(segments.status, "ストアのページの閲覧数");
  const days: Record<string, { page_views: number; impressions: number }> = {};
  for (const seg of segments.json.data ?? []) {
    const url = String(seg.attributes?.url ?? "");
    if (!url.startsWith("https://")) continue;
    const res = await fetchImpl(url, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw ascError(res.status, "ストアのページの閲覧数");
    const buf = Buffer.from(await res.arrayBuffer());
    const text = (buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf).toString("utf8");
    for (const row of parseTsv(text)) {
      const date = row["Date"];
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const d = (days[date] ??= { page_views: 0, impressions: 0 });
      const counts = Number(row["Counts"]) || 0;
      if (/^page ?view$/i.test(row["Event"] ?? "")) d.page_views += counts;
      else if (/^impression$/i.test(row["Event"] ?? "")) d.impressions += counts;
    }
  }
  return days;
}

// ===== キャンペーン（ct）ごとのはじめてのダウンロード（数字の段 5） =====
// App Store Downloads の Detailed（https://developer.apple.com/documentation/analytics-reports/app-download）。
// Campaign の列は Detailed だけ（2024-11-19 から）。Detailed は 5 人未満の値を省き、少しの乱数を足す（68% は ±2、99.7% は ±6。
// https://developer.apple.com/documentation/analytics-reports/privacy）。Download Type が First-time Download の行だけを数える

export type CampaignDay = { by_source: Record<string, number>; by_campaign: Record<string, number> };

// 回の TSV の行を、yabumi の ct（<SNS の名前か link>-<リンクのコード>。links/rules.ts）ごとに日ごとに足す。
// 要る列（Date・Download Type・Campaign・Counts）がなければ readable: false
export function summarizeCampaigns(rows: Record<string, string>[], header: string[], sources: readonly string[]): { readable: boolean; days: Record<string, CampaignDay> } {
  const cols = header.map((h) => h.trim().toLowerCase());
  if (!["date", "download type", "campaign", "counts"].every((n) => cols.includes(n))) return { readable: false, days: {} };
  const key = (row: Record<string, string>, name: string) => Object.entries(row).find(([k]) => k.trim().toLowerCase() === name)?.[1]?.trim() ?? "";
  const known = new Set(sources.map((s) => s.toLowerCase()));
  const days: Record<string, CampaignDay> = {};
  for (const r of rows) {
    const date = key(r, "date");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (!/^first-time download$/i.test(key(r, "download type"))) continue;
    const m = /^([a-z]+)-(.+)$/i.exec(key(r, "campaign"));
    if (!m || !known.has(m[1].toLowerCase())) continue;
    // 乱数で小さくなっても、0 より下にはしない
    const n = Math.max(0, Math.round(Number(key(r, "counts")) || 0));
    if (n === 0) continue;
    const d = (days[date] ??= { by_source: {}, by_campaign: {} });
    const source = m[1].toLowerCase();
    d.by_source[source] = (d.by_source[source] ?? 0) + n;
    d.by_campaign[m[2]] = (d.by_campaign[m[2]] ?? 0) + n;
  }
  return { readable: true, days };
}

// ===== はじめてのダウンロードの流入元（Source Type）ごと（2026-12-16 オーナーの依頼） =====
// App Store Downloads の Standard の回の Source Type の列（https://developer.apple.com/documentation/analytics-reports/app-download の Glossary）。
// 値: App Store search・App Store browse・Web referrer・App referrer・App Clip・Unavailable・Institutional purchase。
// Detailed は 5 人未満の値を省くので、DL の少ないアプリではどの日も行が残らない（2026-12-27 の ddy）。Standard は Source Type を持ち、
// 省くことも乱数もない（https://developer.apple.com/documentation/analytics-reports/privacy）。Source Info（参照元のアプリ・サイト）は預からない
const SOURCE_TYPE_KIND: [RegExp, SourceKind][] = [
  [/search/i, "search"],
  [/browse/i, "browse"],
  [/web/i, "link"],
  [/app ?referr|app ?clip/i, "app"],
];

// 要る列（Date・Download Type・Source Type・Counts）がなければ readable: false。
// 回に出てきた日（更新や再ダウンロードの行だけの日も）は、はじめてのダウンロードが 0 でも空の内訳にする（読み終えて 0 件の日）
export function summarizeSourceTypes(rows: Record<string, string>[], header: string[]): { readable: boolean; days: Record<string, SourceCounts> } {
  const cols = header.map((h) => h.trim().toLowerCase());
  if (!["date", "download type", "source type", "counts"].every((n) => cols.includes(n))) return { readable: false, days: {} };
  const key = (row: Record<string, string>, name: string) => Object.entries(row).find(([k]) => k.trim().toLowerCase() === name)?.[1]?.trim() ?? "";
  const days: Record<string, SourceCounts> = {};
  for (const r of rows) {
    const date = key(r, "date");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    days[date] ??= {};
    if (!/^first-time download$/i.test(key(r, "download type"))) continue;
    const n = Math.max(0, Math.round(Number(key(r, "counts")) || 0));
    if (n === 0) continue;
    const type = key(r, "source type");
    const kind = SOURCE_TYPE_KIND.find(([re]) => re.test(type))?.[1] ?? "unknown";
    const d = (days[date] ??= {});
    d[kind] = (d[kind] ?? 0) + n;
  }
  return { readable: true, days };
}

// App Store Downloads のレポート（Detailed と Standard）の ID。依頼から 1〜2 日はまだないので、ないほうは undefined
export async function findDownloadReports(cred: AscCredential, requestId: string, fetchImpl: Fetch = fetch, now = new Date()): Promise<{ detailed?: string; standard?: string }> {
  const reports = await asc<{ data?: Resource[] }>(cred, `/v1/analyticsReportRequests/${encodeURIComponent(requestId)}/reports?filter[category]=APP_STORE_COMMERCE`, {}, fetchImpl, now);
  if (reports.status >= 300) throw ascError(reports.status, "ダウンロードのレポート");
  const names = (reports.json.data ?? []).map((r) => ({ id: r.id, name: String(r.attributes?.name ?? "") })).filter((r) => /download/i.test(r.name));
  return { detailed: names.find((r) => /detailed/i.test(r.name))?.id, standard: names.find((r) => /standard/i.test(r.name))?.id };
}

// ダウンロードのレポートの日ごとの回（processingDate が since から今日まで。新しい順に limit まで）
export async function listDownloadInstances(cred: AscCredential, reportId: string, since: string, limit: number, fetchImpl: Fetch = fetch, now = new Date()): Promise<{ id: string; processingDate: string }[]> {
  const dates = daysBetween(since, now.toISOString().slice(0, 10), 400) ?? [];
  if (!dates.length) return [];
  return (await listInstances(cred, reportId, dates, "ダウンロードのレポート", fetchImpl, now))
    .filter((r) => r.processingDate >= since)
    .sort((a, b) => b.processingDate.localeCompare(a.processingDate))
    .slice(0, limit);
}

// 1 回分の TSV（いくつかの segment）を読む。見出しは最初の segment のもの
export async function readInstanceTsv(cred: AscCredential, instanceId: string, fetchImpl: Fetch = fetch, now = new Date()): Promise<{ header: string[]; rows: Record<string, string>[] }> {
  const segments = await asc<{ data?: Resource[] }>(cred, `/v1/analyticsReportInstances/${encodeURIComponent(instanceId)}/segments`, {}, fetchImpl, now);
  if (segments.status >= 300) throw ascError(segments.status, "ダウンロードのレポート");
  let header: string[] = [];
  const rows: Record<string, string>[] = [];
  for (const seg of segments.json.data ?? []) {
    const url = String(seg.attributes?.url ?? "");
    if (!url.startsWith("https://")) continue;
    const res = await fetchImpl(url, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw ascError(res.status, "ダウンロードのレポート");
    const buf = Buffer.from(await res.arrayBuffer());
    const text = (buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf).toString("utf8");
    const first = text.split(/\r?\n/).find((l) => l.trim());
    if (first && !header.length) header = first.split("\t").map((h) => h.trim());
    rows.push(...parseTsv(text));
  }
  return { header, rows };
}
