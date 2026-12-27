// ダウンロードの流入元の内訳（どこから来たか。2026-12-16 オーナーの依頼）。
// 取り込みは src/lib/stores/app-store-analytics.ts の summarizeSourceTypes（App Store Downloads の Standard の Source Type）と
// src/lib/stores/google.ts の summarizePlayTraffic（Google Play の traffic_source の Traffic source）。ここは期間で足すだけ（DB を触らない）

// 置き場所の名前（store_daily の values の by_source_type・traffic）。
// search: ストアの検索。browse: ストアのおすすめ（Apple の App Store browse・Google Play の explore）。
// link: 外のリンク（Apple の Web referrer・Google Play の Third-party referrals）。app: ほかのアプリ（Apple の App referrer・App Clip。Google Play にはない）。
// unknown: わからない（Apple の Unavailable・Institutional purchase・知らない値。Google Play の知らない値）
export const SOURCE_KINDS = ["search", "browse", "link", "app", "unknown"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export type SourceCounts = Partial<Record<SourceKind, number>>;

export type SourceStore = "app_store" | "google_play";
export type DownloadSourceRow = { day: string; store: SourceStore; counts: SourceCounts };

// 画面の行（リンクとほかのアプリは 1 行にまとめ、その下に「うち yabumi のリンク」を置く。
// Apple は Safari 以外のブラウザから来た人をほかのアプリに数えるので、分けると yabumi のリンクのほうが多く見えることがある）
export const SOURCE_LINES = ["search", "browse", "referral", "unknown"] as const;
export type SourceLine = (typeof SOURCE_LINES)[number];
export const SOURCE_LINE_OF: Record<SourceKind, SourceLine> = { search: "search", browse: "browse", link: "referral", app: "referral", unknown: "unknown" };

export type SourceTotals = Record<SourceLine, number> & { total: number };
export type DownloadSourceTotals = { all: SourceTotals; byStore: Partial<Record<SourceStore, SourceTotals>> };

function emptyTotals(): SourceTotals {
  return { search: 0, browse: 0, referral: 0, unknown: 0, total: 0 };
}

// 値は 0 より下にしない（前に Detailed から読んだ分は Apple の乱数で小さくなることがあった）。数でないものは 0
function count(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// store_daily の values の中の内訳を読む（形が違えば null）
export function readSourceCounts(v: unknown): SourceCounts | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: SourceCounts = {};
  for (const k of SOURCE_KINDS) {
    const n = count((v as Record<string, unknown>)[k]);
    if (n) out[k] = n;
  }
  return out;
}

// from〜to（両端を含む）の内訳を、ストアごとと合わせた分で足す
export function sumDownloadSources(rows: DownloadSourceRow[], from: string, to: string): DownloadSourceTotals {
  const all = emptyTotals();
  const byStore: Partial<Record<SourceStore, SourceTotals>> = {};
  for (const r of rows) {
    if (r.day < from || r.day > to) continue;
    const s = (byStore[r.store] ??= emptyTotals());
    for (const k of SOURCE_KINDS) {
      const n = count(r.counts[k]);
      if (!n) continue;
      const line = SOURCE_LINE_OF[k];
      s[line] += n;
      s.total += n;
      all[line] += n;
      all.total += n;
    }
  }
  return { all, byStore };
}

// 数える期間の終わり: 内訳が届いているストアのうち、いちばん遅れているストアの最新の日（両方がそろった日まで。今日より後にはしない）。
// staleBefore より前で止まっているストア（外した・読めなくなった）は待たない。どれも届いていなければ null
export function sourcesEnd(rows: DownloadSourceRow[], today: string, staleBefore: string): string | null {
  const last = new Map<SourceStore, string>();
  for (const r of rows) if ((last.get(r.store) ?? "") < r.day) last.set(r.store, r.day);
  if (!last.size) return null;
  const days = [...last.values()].sort();
  const fresh = days.filter((d) => d >= staleBefore);
  const end = fresh.length ? fresh[0] : days[days.length - 1];
  return end < today ? end : today;
}
