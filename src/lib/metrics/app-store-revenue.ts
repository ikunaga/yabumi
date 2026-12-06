// App Store の課金の受け取り額（Sales and Trends の Developer Proceeds。手数料を引いたあと）を、課金の売上のカードに出す形にする。
// RevenueCat をつないでいないときだけ使う（つないでいれば RevenueCat の直近 28 日。src/lib/metrics/queries.ts）。
// 通貨は換算しない。主な通貨を 1 つ大きく出し、ほかの通貨は「ほかに USD 12.34」と添える（2026-12-06 PM の依頼）
import type { WeekValue } from "@/lib/metrics/queries";
import { storeEnd, storeWeekValue, type StoreSpan } from "@/lib/metrics/store-period";
import { addDays } from "@/lib/time";

export type ProceedsDay = { day: string; proceeds: Record<string, number> };

const round2 = (n: number) => Math.round(n * 100) / 100;

// store_daily の app_store の values から、通貨ごとの受け取り額を取り出す（通貨は 3 文字の大文字だけ。0 は入れない）
export function proceedsOf(values: unknown): Record<string, number> {
  const p = (values as { proceeds?: unknown } | null)?.proceeds;
  if (!p || typeof p !== "object") return {};
  return Object.fromEntries(
    Object.entries(p as Record<string, unknown>).flatMap(([c, n]) => (/^[A-Z]{3}$/.test(c) && Number.isFinite(Number(n)) && Number(n) !== 0 ? [[c, Number(n)]] : [])),
  );
}

// from〜to（両端を含む）の、通貨ごとの合計
export function sumProceeds(rows: ProceedsDay[], from: string, to: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    if (r.day < from || r.day > to) continue;
    for (const [c, n] of Object.entries(r.proceeds)) out[c] = round2((out[c] ?? 0) + n);
  }
  return out;
}

// 大きく出す通貨。円があれば円。なければ、受け取りのあった日がいちばん多い通貨（同じなら通貨の名前の順）。
// 通貨どうしは換算しないと比べられないので、金額の大きさでは決めない。受け取りがなければ円
export function mainCurrency(rows: ProceedsDay[]): string {
  const days = new Map<string, number>();
  for (const r of rows) for (const c of Object.keys(r.proceeds)) days.set(c, (days.get(c) ?? 0) + 1);
  if (days.has("JPY") || !days.size) return "JPY";
  return [...days.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
}

// 届いている日で終わる days 日と、その前の days 日（ダウンロードと同じ決め方）。主な通貨だけを比べ、ほかの通貨は others に入れる（いまの期間の分）
export function appStoreRevenue(rows: ProceedsDay[], span: StoreSpan, today: string, days: number): WeekValue | undefined {
  const end = storeEnd(today, span.until);
  const from = addDays(end, -(days - 1));
  const prevFrom = addDays(end, -(days * 2 - 1));
  const now = sumProceeds(rows, from, end);
  const prev = sumProceeds(rows, prevFrom, addDays(end, -days));
  const unit = mainCurrency(rows.filter((r) => r.day >= prevFrom && r.day <= end));
  const base = storeWeekValue(span, today, days, () => ({ now: now[unit] ?? 0, prev: prev[unit] ?? 0 }));
  if (!base) return undefined;
  const others = Object.fromEntries(Object.entries(now).filter(([c]) => c !== unit));
  return { ...base, unit, source: "app_store", ...(!base.notArrived && Object.keys(others).length ? { others } : {}) };
}

// 金額の書き方（円は「¥1,234」、ほかは「12.34 USD」。カードのいままでの書き方と同じ）
export function formatMoney(n: number, currency: string): string {
  return currency === "JPY" ? `¥${Math.round(n).toLocaleString("ja-JP")}` : `${n.toLocaleString("ja-JP", { maximumFractionDigits: 2 })} ${currency}`;
}

// 数字の下に添える 1 行（「売上」は手数料を引く前に読まれやすいので、引いた額だと書く。2026-12-06 ja-copy-reviewer の指摘）
export const APP_STORE_NET = "Apple の手数料を引いた額";

// ほかの通貨の 1 行（「円以外で売れた分: EUR 5.1・USD 12.34」。通貨の名前の順。入金と取られないよう「受け取った」は使わない。2026-12-06 ja-copy-reviewer）
export function othersLine(others: Record<string, number> | undefined): string | null {
  const list = Object.entries(others ?? {}).sort((a, b) => a[0].localeCompare(b[0]));
  if (!list.length) return null;
  return `円以外で売れた分: ${list.map(([c, n]) => `${c} ${n.toLocaleString("ja-JP", { maximumFractionDigits: 2 })}`).join("・")}`;
}
