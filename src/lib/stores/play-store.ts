import type { SupabaseClient } from "@supabase/supabase-js";
import type { CredentialKeys } from "@/lib/crypto/credential-cipher";
import { notifyOperatorOnce, type OperatorNotifyDeps } from "@/lib/notify/operator";
import type { Database, Json } from "@/lib/supabase/database.types";
import { appleIdFromUrl, StoreApiError, type AscCredential } from "./app-store";
import { ensureOngoingRequest, findDownloadReports, listDailyInstances, listDownloadInstances, readInstance, readInstanceTsv, shiftDay, summarizeCampaigns, summarizeSourceTypes } from "./app-store-analytics";
import {
  createServiceAccount,
  decodeCsv,
  deleteServiceAccount,
  downloadObject,
  impersonate,
  installsObject,
  parseCsvWithHeader,
  summarizePlayTraffic,
  summarizePlayUtm,
  trafficSourceObject,
  type PlayUtmDay,
  listObjects,
  listUserServiceAccounts,
  managerAccessToken,
  managerKeyFromEnv,
  newAccountId,
  parseCsv,
  storePerformanceObject,
  summarizePlay,
  type ManagerKey,
} from "./google";
import { openStoredCredential, withoutProjectJoin } from "./store";
import type { SourceCounts } from "@/lib/metrics/download-sources";
import { SNS_KEYS } from "@/lib/sns";
import { LEGAL } from "@/lib/legal/info";

// yabumi の短縮リンクが Google Play の referrer に入れる utm_source（SNS の名前。SNS を決めていないリンクは "link"。links/rules.ts）
const UTM_SOURCES = [...SNS_KEYS, "link"] as const;

// Google Play の取り込みと、App Store のストアのページの閲覧数（docs/architecture.md の 4.22、段取り ⑤）。admin は RLS を通らないクライアント。
// 呼ぶ側で、ownerId がログイン中の利用者で、projectId がその人のものであることを確かめておく

type Admin = SupabaseClient<Database>;
export type GoogleDeps = { managerKey?: ManagerKey | null; fetch?: typeof fetch; now?: () => Date; keys?: CredentialKeys };

function requireKey(deps: GoogleDeps): ManagerKey {
  const key = deps.managerKey === undefined ? managerKeyFromEnv() : deps.managerKey;
  if (!key) throw new StoreApiError("Google Play は、まだ使えません。準備ができたら、この画面でつなぐことができます。", 503);
  return key;
}

// ===== Google Play =====

// この利用者・プロジェクト専用のサービスアカウントを用意する（あれば使い回す）。利用者は返ったメールアドレスを Play Console に招待する
export async function startPlayConnection(admin: Admin, ownerId: string, projectId: string, deps: GoogleDeps = {}): Promise<string> {
  const { data: existing } = await admin.from("play_connections").select("service_account_email").eq("project_id", projectId).eq("owner_id", ownerId).maybeSingle();
  if (existing) return existing.service_account_email;
  const key = requireKey(deps);
  const token = await managerAccessToken(key, deps.fetch, deps.now?.());
  // メールアドレスは ID とプロジェクトで決まるので、先に記録してから Google の側に作る（記録のないアカウントを消す片付けと重ならないように）
  const accountId = newAccountId();
  const email = `${accountId}@${key.project_id}.iam.gserviceaccount.com`;
  const { error } = await admin.from("play_connections").insert({ project_id: projectId, owner_id: ownerId, service_account_email: email });
  if (error) {
    // 1 人がつなげる数・30 日に作れる数の上限（DB のトリガー。Google Cloud のアカウントの数をほかの人の分まで使わないように）
    if (error.message.includes("play_connection_limit")) throw new StoreApiError("Google Play をつなげるのは 3 つのプロジェクトまでです。使っていないプロジェクトの Google Play を外してください。", 429);
    // 全員を合わせた上限（メールアドレスを変えて登録し直しても、Google Cloud のアカウントを使い切れないように）
    if (error.message.includes("play_connection_capacity")) throw new StoreApiError("いまは、Google Play を新しくつなげません。yabumi を使う人みんなで、30 日につなげる数の上限に達しました。あなたの操作のせいではありません。遅くとも 30 日のうちに、またつなぐことができます。", 503);
    if (error.message.includes("play_connection_rate")) throw new StoreApiError(`Google Play のつなぎ直しは、30 日に 5 回までです。いまは、この上限に達しています。最後につなぎ直した日から 30 日のうちに、またつなぐことができます。${LEGAL.contact ? `急ぐときは、${LEGAL.contact} に知らせてください。` : ""}`, 429);
    // 同時に 2 回押されたなど。先に入った方を使う
    const { data: again } = await admin.from("play_connections").select("service_account_email").eq("project_id", projectId).eq("owner_id", ownerId).maybeSingle();
    if (again) return again.service_account_email;
    throw error;
  }
  try {
    const created = await createServiceAccount(key, token, accountId, `yabumi ${projectId.slice(0, 8)}`, deps.fetch);
    if (created !== email) throw new Error(`作ったアカウントのメールアドレスが想定と違います（${created}）`);
  } catch (e) {
    await admin.from("play_connections").delete().eq("project_id", projectId).eq("owner_id", ownerId);
    throw e;
  }
  return email;
}

// ===== 悪用への備え（決定 D22） =====
// 全員を合わせた、直近 30 日の作成数。DB のトリガーの上限（80。20261011340200）に近づいたら、運営者にメールで知らせる。
// しきい値は PLAY_CAPACITY_NOTIFY_AT（カンマ区切り。既定 "60,80"）で変えられる。それぞれ 30 日に 1 回だけ
export const PLAY_CAPACITY_LIMIT = 80;

export function playCapacityThresholds(raw: string | undefined = process.env.PLAY_CAPACITY_NOTIFY_AT): number[] {
  const list = (raw ?? "60,80")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
  return [...new Set(list.length ? list : [60, 80])].sort((a, b) => a - b);
}

export async function checkPlayCapacity(
  admin: Admin,
  deps: { thresholds?: number[]; notify?: OperatorNotifyDeps; now?: () => Date } = {},
): Promise<{ count: number; notified: number[] }> {
  const now = deps.now?.() ?? new Date();
  const { count, error } = await admin
    .from("play_account_creations")
    .select("id", { count: "exact", head: true })
    .gt("created_at", new Date(now.getTime() - 30 * 86_400_000).toISOString());
  if (error) throw error;
  const n = count ?? 0;
  const notified: number[] = [];
  for (const t of deps.thresholds ?? playCapacityThresholds()) {
    if (n < t) continue;
    const result = await notifyOperatorOnce(admin, `play_capacity:${t}`, 30, playCapacityMail(n, t), deps.notify);
    if (result === "sent" || result === "logged") notified.push(t);
  }
  return { count: n, notified };
}

// 本文に利用者の情報は入れない（数と、確かめる場所だけ）
export function playCapacityMail(count: number, threshold: number) {
  const full = count >= PLAY_CAPACITY_LIMIT;
  return {
    subject: full ? `Google Play のつなぎが上限（${PLAY_CAPACITY_LIMIT}）に達しました` : `Google Play のつなぎが ${threshold} に達しました（上限 ${PLAY_CAPACITY_LIMIT}）`,
    text: [
      "yabumi の運営者へのお知らせです（自動で送っています）。",
      "",
      `Google Play の読み取り用アカウントを直近 30 日に作った数: ${count}`,
      `全員を合わせた上限: ${PLAY_CAPACITY_LIMIT}（Google Cloud のサービスアカウントは既定 100 個）`,
      full
        ? "上限に達しました。新しく Google Play をつなごうとした利用者には、つなげないと出ます。30 日のうちにつなげる、という目安も出ます。つないである人の取り込みは続きます。"
        : `このしきい値（${threshold}）を超えました。上限に達すると、新しくつなげなくなります。`,
      "",
      "確認すること（docs/deploy.md の 15 の「運営者の見方」）:",
      "1. Supabase の SQL Editor で、作った数の多い利用者がいないかを見る:",
      "   select owner_id, count(*) from play_account_creations where created_at > now() - interval '30 days' group by 1 order by 2 desc limit 10;",
      "2. 1 人が何度も作っている・登録し直しを繰り返しているなら、悪用として止める",
      "3. 普通に使う人が増えたのなら、Google Cloud の「IAM と管理」→「割り当て」でサービスアカウントの上限を引き上げてから、migration で上限（80）を上げる",
      "",
      "同じお知らせは 30 日に 1 回だけ送ります。",
    ].join("\n"),
  };
}

type PlayRow = Database["public"]["Tables"]["play_connections"]["Row"];

async function playToken(row: Pick<PlayRow, "service_account_email">, deps: GoogleDeps): Promise<string> {
  const key = requireKey(deps);
  const manager = await managerAccessToken(key, deps.fetch, deps.now?.());
  return impersonate(manager, row.service_account_email, deps.fetch);
}

// 招待と入力のあとに確かめる。読めたら保存して、すぐ取り込む
export async function verifyPlay(admin: Admin, ownerId: string, projectId: string, bucket: string, pkg: string, deps: GoogleDeps = {}): Promise<string> {
  const { data: row } = await admin.from("play_connections").select("*").eq("project_id", projectId).eq("owner_id", ownerId).maybeSingle();
  if (!row) throw new StoreApiError("先に「Google Play をつなぐ」を押してください。", 400);
  const token = await playToken(row, deps);
  const files = await listObjects(token, bucket, `stats/installs/installs_${pkg}_`, deps.fetch);
  const now = deps.now?.() ?? new Date();
  const { error } = await admin
    .from("play_connections")
    .update({ bucket, package_name: pkg, status: "ok", last_error: null, last_checked_at: now.toISOString() })
    .eq("project_id", projectId);
  if (error) throw error;
  await importPlay(admin, { ...row, bucket, package_name: pkg }, deps).catch((e) => console.error("[play] 最初の取り込みに失敗しました", e instanceof Error ? e.message : e));
  return files.length
    ? `読めました。${files.length} か月分のインストールのレポートがあります。`
    : "読めました。まだレポートがありません。新しいアプリや招待した直後は、数日かかります。";
}

function months(now: Date): string[] {
  const ym = (d: Date) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15));
  return [ym(prev), ym(now)];
}

export type PlayOutcome = { projectId: string; result: "imported" | "skipped" | "failed"; days?: number; message?: string };

// 今月と先月のファイルを読み、直近 60 日の日ごとの数字を上書きする（Play のレポートは 3〜7 日遅れ、あとから直るので毎日読み直す）
export async function importPlay(admin: Admin, row: PlayRow, deps: GoogleDeps = {}): Promise<PlayOutcome> {
  const now = deps.now?.() ?? new Date();
  if (!row.bucket || !row.package_name) return { projectId: row.project_id, result: "skipped" };
  try {
    const token = await playToken(row, deps);
    const installs: Record<string, string>[] = [];
    const perf: Record<string, string>[] = [];
    // 流入元（yabumi の短縮リンクの UTM ごと。数字の段 3）。ない月はとばし、形が違えばその月の日に「読めなかった」の印を付ける
    const utmDays: Record<string, PlayUtmDay> = {};
    const trafficDays: Record<string, SourceCounts> = {};
    const trafficMonths: string[] = [];
    const unreadableMonths: string[] = [];
    for (const m of months(now)) {
      const a = await downloadObject(token, row.bucket, installsObject(row.package_name, m), deps.fetch);
      if (a) installs.push(...parseCsv(decodeCsv(a)));
      const b = await downloadObject(token, row.bucket, storePerformanceObject(row.package_name, m), deps.fetch);
      if (b) perf.push(...parseCsv(decodeCsv(b)));
      const c = await downloadObject(token, row.bucket, trafficSourceObject(row.package_name, m), deps.fetch);
      if (c) {
        const { header, rows } = parseCsvWithHeader(decodeCsv(c));
        const utm = summarizePlayUtm(rows, header, UTM_SOURCES);
        if (utm.readable) Object.assign(utmDays, utm.days);
        else unreadableMonths.push(`${m.slice(0, 4)}-${m.slice(4)}`);
        // 流入元（検索・おすすめ・外のリンク）ごとの内訳。読めない月は内訳を置かない（画面は「まだ届いていない」と同じ扱い）
        const traffic = summarizePlayTraffic(rows, header);
        if (traffic.readable) {
          Object.assign(trafficDays, traffic.days);
          trafficMonths.push(`${m.slice(0, 4)}-${m.slice(4)}`);
        }
      }
    }
    const since = new Date(now.getTime() - 60 * 86_400_000).toISOString().slice(0, 10);
    const summary = summarizePlay(installs, perf);
    for (const [d, utm] of Object.entries(utmDays)) (summary[d] ??= { downloads: 0, uninstalls: 0, page_views: 0, store_acquisitions: 0 }).utm = utm;
    for (const [d, traffic] of Object.entries(trafficDays)) (summary[d] ??= { downloads: 0, uninstalls: 0, page_views: 0, store_acquisitions: 0 }).traffic = traffic;
    // 流入元のレポートを読めた月の、獲得が 0 の日にも空の内訳を置く（届いた日と、まだ届いていない日を分けるため）
    for (const [d, v] of Object.entries(summary)) if (!v.traffic && trafficMonths.includes(d.slice(0, 7))) v.traffic = {};
    for (const [d, v] of Object.entries(summary)) if (unreadableMonths.includes(d.slice(0, 7))) v.utm_unreadable = true;
    const days = Object.entries(summary).filter(([d]) => d >= since);
    if (days.length) {
      const { error } = await admin.from("store_daily").upsert(
        days.map(([day, values]) => ({ project_id: row.project_id, owner_id: row.owner_id, source: "google_play", day, values: values as unknown as Json })),
        { onConflict: "project_id,source,day" },
      );
      if (error) throw error;
    }
    await admin.from("play_connections").update({ status: "ok", last_error: null, last_checked_at: now.toISOString() }).eq("project_id", row.project_id);
    return { projectId: row.project_id, result: "imported", days: days.length };
  } catch (e) {
    const message = e instanceof StoreApiError ? e.userMessage : "取り込みに失敗しました。時間をおいて読み直します。";
    if (!(e instanceof StoreApiError)) console.error("[play] 取り込みに失敗しました", e instanceof Error ? e.message : e);
    await admin.from("play_connections").update({ status: "error", last_error: message, last_checked_at: now.toISOString() }).eq("project_id", row.project_id);
    return { projectId: row.project_id, result: "failed", message };
  }
}

// 外す: yabumi の側のサービスアカウントを消し（Play Console の招待も効かなくなる）、つなぎを消す。取り込んだ数字は残る
export async function removePlay(admin: Admin, ownerId: string, projectId: string, deps: GoogleDeps = {}): Promise<void> {
  const { data: row } = await admin.from("play_connections").select("service_account_email").eq("project_id", projectId).eq("owner_id", ownerId).maybeSingle();
  if (!row) return;
  try {
    const key = requireKey(deps);
    await deleteServiceAccount(await managerAccessToken(key, deps.fetch, deps.now?.()), row.service_account_email, deps.fetch);
  } catch (e) {
    // 消せなくても、つなぎは消す（アカウントは鍵がなく、yabumi からしか使えない）
    console.error("[play] サービスアカウントを消せませんでした", e instanceof Error ? e.message : e);
  }
  await admin.from("play_connections").delete().eq("project_id", projectId).eq("owner_id", ownerId);
}

// ===== App Store のストアのページの閲覧数 =====

// Admin のキーで依頼を作る（キーは保存しない）
export async function startAppStoreViews(admin: Admin, ownerId: string, projectId: string, adminCred: AscCredential, deps: GoogleDeps = {}): Promise<void> {
  const { data: project } = await admin.from("projects").select("app_store_url").eq("id", projectId).eq("owner_id", ownerId).maybeSingle();
  const appleId = appleIdFromUrl(project?.app_store_url ?? null);
  if (!appleId) throw new StoreApiError("プロジェクトに App Store の URL（id の数字が入ったもの）を入れてください。", 400);
  const requestId = await ensureOngoingRequest(adminCred, appleId, deps.fetch, deps.now?.());
  const { error } = await admin
    .from("app_store_report_requests")
    .upsert({ project_id: projectId, owner_id: ownerId, request_id: requestId, app_apple_id: appleId, status: "ok", last_error: null });
  if (error) throw error;
}

type ViewsRow = Database["public"]["Tables"]["app_store_report_requests"]["Row"];

// 預かっている Sales and Reports のキーで、まだ読んでいない日ごとの回を 1 回に 5 つまで読む
export async function importAppStoreViews(admin: Admin, row: ViewsRow, deps: GoogleDeps = {}): Promise<PlayOutcome> {
  const now = deps.now?.() ?? new Date();
  try {
    const { data: credRow } = await admin.from("store_credentials").select("*").eq("project_id", row.project_id).eq("provider", "app_store_connect").maybeSingle();
    if (!credRow) throw new StoreApiError("App Store の売上のキーを、先に入れてください。役割が「Sales and Reports」のキーです。", 400);
    const cred = await openStoredCredential(admin, credRow as typeof credRow & { provider: "app_store_connect" }, { keys: deps.keys, now: deps.now });
    const instances = (await listDailyInstances(cred, row.request_id, row.last_imported_day, deps.fetch, now)).slice(0, 5);
    let last = row.last_imported_day;
    for (const inst of instances) {
      const days = Object.entries(await readInstance(cred, inst.id, deps.fetch, now));
      if (days.length) {
        const { error } = await admin.from("store_daily").upsert(
          days.map(([day, values]) => ({ project_id: row.project_id, owner_id: row.owner_id, source: "app_store_views", day, values: values as unknown as Json })),
          { onConflict: "project_id,source,day" },
        );
        if (error) throw error;
      }
      last = inst.processingDate;
    }
    // キャンペーンごとのはじめてのダウンロード（数字の段 5）。失敗してもページの閲覧の取り込みは止めない
    await importAppStoreCampaigns(admin, row, cred, deps).catch((e) =>
      console.error("[app-store-campaigns] 取り込みに失敗しました", e instanceof Error ? e.message : e),
    );
    await admin
      .from("app_store_report_requests")
      .update({ status: "ok", last_error: null, last_checked_at: now.toISOString(), last_imported_day: last })
      .eq("project_id", row.project_id);
    return { projectId: row.project_id, result: instances.length ? "imported" : "skipped", days: instances.length };
  } catch (e) {
    const message = e instanceof StoreApiError ? e.userMessage : "取り込みに失敗しました。時間をおいて読み直します。";
    if (!(e instanceof StoreApiError)) console.error("[app-store-views] 取り込みに失敗しました", e instanceof Error ? e.message : e);
    await admin.from("app_store_report_requests").update({ status: "error", last_error: message, last_checked_at: now.toISOString() }).eq("project_id", row.project_id);
    return { projectId: row.project_id, result: "failed", message };
  }
}

// Apple が数えた、yabumi のキャンペーンリンク（ct）ごとのはじめてのダウンロード（数字の段 5。App Store Downloads の Detailed）と、
// 流入元（Source Type）ごとのはじめてのダウンロード（by_source_type。App Store Downloads の Standard。2026-12-16 オーナーの依頼）。
// どちらも store_daily の app_store_campaigns の日ごとの行に置き、自分の持ち分のキーだけを書き換える（相手のキーは残す）。
// Detailed は 5 人未満の値を省くので、流入元は Standard から読む（2026-12-27。Detailed だと DL の少ないアプリでは何も残らなかった）。
// どちらも遅れて届き、あとの回で直ることがあるので、直近 14 日の回のうち新しい 7 つを毎日読み直し、古い順に上書きする。
// Detailed の形が違う回は、その回の日（processingDate）に unreadable: true を入れて、画面で「読めませんでした」と出す。
// 流入元のさかのぼり: 直近 14 日より前、60 日までの Standard の回を、1 回の取り込みで新しい順に BACKFILL_PER_RUN まで読む。どこまで読んだかは
// app_store_report_requests.standard_backfilled_before に残す（回の日とデータの日はずれ、数が 0 の日は行が残らないため）。
// Apple がエラーや上限で返したら、その日のさかのぼりはやめて次の取り込みで続ける（直近の分の取り込みは止めない）。
// 前の Detailed のさかのぼりの記録（sources_backfilled_before）は使わない
export const BACKFILL_DAYS = 60;
export const BACKFILL_PER_RUN = 5;

export async function importAppStoreCampaigns(admin: Admin, row: ViewsRow, cred: AscCredential, deps: GoogleDeps = {}): Promise<number> {
  const now = deps.now?.() ?? new Date();
  const ymd = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const reports = await findDownloadReports(cred, row.request_id, deps.fetch, now);
  let read = 0;
  let failure: unknown = null;
  // キャンペーン（Detailed）と流入元（Standard）は、片方が失敗してももう片方を読む。失敗は最後に投げる（呼ぶ側がログに残す）
  if (reports.detailed) {
    try {
      const recent = await listDownloadInstances(cred, reports.detailed, ymd(14), 7, deps.fetch, now);
      for (const inst of [...recent].reverse()) await importCampaignInstance(admin, row, cred, inst, deps, now);
      read += recent.length;
    } catch (e) {
      failure = e;
    }
  }
  if (reports.standard) {
    try {
      read += await importSourceTypes(admin, row, cred, reports.standard, deps, now);
    } catch (e) {
      failure ??= e;
    }
  }
  if (failure) throw failure;
  return read;
}

async function importSourceTypes(admin: Admin, row: ViewsRow, cred: AscCredential, reportId: string, deps: GoogleDeps, now: Date): Promise<number> {
  const ymd = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const all = await listDownloadInstances(cred, reportId, ymd(BACKFILL_DAYS), BACKFILL_DAYS + 1, deps.fetch, now);
  const recent = all.filter((i) => i.processingDate >= ymd(14)).slice(0, 7);
  for (const inst of [...recent].reverse()) await importSourceTypeInstance(admin, row, cred, inst, deps, now);

  // 直近の分より前で、まだ読んでいない回（新しい順）
  const oldestRecent = recent.length ? recent[recent.length - 1].processingDate : ymd(14);
  const before = row.standard_backfilled_before && row.standard_backfilled_before < oldestRecent ? row.standard_backfilled_before : oldestRecent;
  const todo = all.filter((i) => i.processingDate < before).slice(0, BACKFILL_PER_RUN);
  let read = 0;
  try {
    for (const inst of todo) {
      await importSourceTypeInstance(admin, row, cred, inst, deps, now);
      const { error } = await admin.from("app_store_report_requests").update({ standard_backfilled_before: inst.processingDate }).eq("project_id", row.project_id);
      if (error) throw error;
      read++;
    }
  } catch (e) {
    console.error("[app-store-campaigns] さかのぼりを次の取り込みに回します", e instanceof Error ? e.message : e);
  }
  return recent.length + read;
}

type CampaignValues = Record<string, unknown>;

// app_store_campaigns の日ごとの行を、今の値に edit をかけて書き直す（キャンペーンと流入元が、互いのキーを消さないように）
async function patchCampaignDays(admin: Admin, row: ViewsRow, edits: Record<string, (old: CampaignValues) => CampaignValues>): Promise<void> {
  const days = Object.keys(edits);
  if (!days.length) return;
  const { data, error: readError } = await admin.from("store_daily").select("day, values").eq("project_id", row.project_id).eq("source", "app_store_campaigns").in("day", days);
  if (readError) throw readError;
  const current = new Map((data ?? []).map((r) => [r.day, r.values && typeof r.values === "object" && !Array.isArray(r.values) ? (r.values as CampaignValues) : {}]));
  const { error } = await admin.from("store_daily").upsert(
    days.map((d) => ({ project_id: row.project_id, owner_id: row.owner_id, source: "app_store_campaigns", day: d, values: edits[d]({ ...(current.get(d) ?? {}) }) as unknown as Json })),
    { onConflict: "project_id,source,day" },
  );
  if (error) throw error;
}

// Detailed の 1 回分: キャンペーンごとの数（by_source・by_campaign）だけを書き換える。回に出てきた日は、数がなくても空にする（読み終えて 0 件）
async function importCampaignInstance(admin: Admin, row: ViewsRow, cred: AscCredential, inst: { id: string; processingDate: string }, deps: GoogleDeps, now: Date): Promise<void> {
  const { header, rows } = await readInstanceTsv(cred, inst.id, deps.fetch, now);
  const campaigns = header.length ? summarizeCampaigns(rows, header, UTM_SOURCES) : { readable: true, days: {} };
  const edits: Record<string, (old: CampaignValues) => CampaignValues> = {};
  if (campaigns.readable) {
    const seen = new Set(rows.map((r) => (r["Date"] ?? "").trim()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
    for (const d of new Set([...seen, ...Object.keys(campaigns.days)])) {
      const v = campaigns.days[d] ?? { by_source: {}, by_campaign: {} };
      edits[d] = (old) => {
        delete old.unreadable;
        return { ...old, by_source: v.by_source, by_campaign: v.by_campaign };
      };
    }
    // 回に行が 1 つもない（Apple が 5 人未満の値をすべて省いた）ときは、回の前の日を空にする（読み終えて 0 件。すでに数があれば変えない）
    if (!Object.keys(edits).length) edits[shiftDay(inst.processingDate, -1)] = (old) => (old.by_source ? old : { ...old, by_source: {}, by_campaign: {} });
  } else {
    edits[inst.processingDate] = (old) => ({ ...old, unreadable: true });
  }
  await patchCampaignDays(admin, row, edits);
}

// Standard の 1 回分: 流入元ごとの数（by_source_type）だけを書き換える。
// 回に行が 1 つもなければ（その日は DL も更新もない）、回の前の日に空の内訳を置く（読み終えて 0 件。すでに数があれば変えない）
async function importSourceTypeInstance(admin: Admin, row: ViewsRow, cred: AscCredential, inst: { id: string; processingDate: string }, deps: GoogleDeps, now: Date): Promise<void> {
  const { header, rows } = await readInstanceTsv(cred, inst.id, deps.fetch, now);
  const edits: Record<string, (old: CampaignValues) => CampaignValues> = {};
  if (header.length) {
    const types = summarizeSourceTypes(rows, header);
    if (!types.readable) {
      console.error("[app-store-campaigns] 流入元の列が読めませんでした", header.length);
      return;
    }
    for (const [d, v] of Object.entries(types.days)) edits[d] = (old) => ({ ...old, by_source_type: v });
  }
  if (!Object.keys(edits).length) edits[shiftDay(inst.processingDate, -1)] = (old) => ({ ...old, by_source_type: old.by_source_type ?? {} });
  await patchCampaignDays(admin, row, edits);
}

export async function removeAppStoreViews(admin: Admin, ownerId: string, projectId: string): Promise<void> {
  await admin.from("app_store_report_requests").delete().eq("project_id", projectId).eq("owner_id", ownerId);
}

// 記録のない利用者ごとのアカウントを Google の側で消す（退会やプロジェクトの削除で記録だけが消えたもの）。
// つないだ直後の記録の書き込みと重ならないよう、記録のないアカウントは作られて 1 時間以上たったものだけ…ではなく、
// 作成の時刻が一覧に出ないので、2 回続けて（前の日も）記録がなかったものだけを消す
export async function cleanupOrphanServiceAccounts(admin: Admin, deps: GoogleDeps & { seenBefore?: Set<string> } = {}): Promise<string[]> {
  const key = requireKey(deps);
  const token = await managerAccessToken(key, deps.fetch, deps.now?.());
  const all = await listUserServiceAccounts(key, token, deps.fetch);
  if (!all.length) return [];
  const { data, error } = await admin.from("play_connections").select("service_account_email").in("service_account_email", all);
  if (error) throw error;
  const known = new Set((data ?? []).map((r) => r.service_account_email));
  const removed: string[] = [];
  for (const email of all.filter((e) => !known.has(e))) {
    await deleteServiceAccount(token, email, deps.fetch).catch((e) => console.error("[play] 記録のないアカウントを消せませんでした", e instanceof Error ? e.message : e));
    removed.push(email);
  }
  return removed;
}

// 毎日のジョブ（import-stores から）。ownerId を渡すとその利用者の分だけ（結合テスト用）
export async function runPlayAndViewsImports(admin: Admin, deps: GoogleDeps & { ownerId?: string; limit?: number; deadlineMs?: number } = {}): Promise<PlayOutcome[]> {
  const outcomes: PlayOutcome[] = [];
  const late = () => Boolean(deps.deadlineMs && Date.now() > deps.deadlineMs);
  // 宣伝するものがアプリのプロジェクトだけ（決定 D34。runStoreImports と同じく、問い合わせの段で絞る）
  let pq = admin
    .from("play_connections")
    .select("*, projects!inner(product_type)")
    .eq("projects.product_type", "app")
    .not("bucket", "is", null)
    .order("last_checked_at", { ascending: true, nullsFirst: true })
    .limit(deps.limit ?? 20);
  if (deps.ownerId) pq = pq.eq("owner_id", deps.ownerId);
  const { data: plays, error: playsError } = await pq;
  // 読めなければ、取り込みが黙って止まらないように投げる（ジョブのログに残り、運営者が気づける。store.ts の runStoreImports と同じ）
  if (playsError) throw playsError;
  for (const row of (plays ?? []).map(withoutProjectJoin)) {
    if (late()) break;
    outcomes.push(await importPlay(admin, row, deps));
  }
  let vq = admin
    .from("app_store_report_requests")
    .select("*, projects!inner(product_type)")
    .eq("projects.product_type", "app")
    .order("last_checked_at", { ascending: true, nullsFirst: true })
    .limit(deps.limit ?? 20);
  if (deps.ownerId) vq = vq.eq("owner_id", deps.ownerId);
  const { data: views, error: viewsError } = await vq;
  if (viewsError) throw viewsError;
  for (const row of (views ?? []).map(withoutProjectJoin)) {
    if (late()) break;
    outcomes.push(await importAppStoreViews(admin, row, deps));
  }
  return outcomes;
}
