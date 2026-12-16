import type { ReactNode } from "react";
import { DisclosureBox } from "@/components/ui/disclosure";
import { Term } from "@/components/ui/term";
import { SOURCE_LINES, type DownloadSourceTotals, type SourceLine, type SourceStore, type SourceTotals } from "@/lib/metrics/download-sources";

// DL の流入元の内訳（2026-12-16 オーナーの依頼。数の取り込みは src/lib/metrics/download-sources.ts）。
// 行は 検索・おすすめ・リンクとほかのアプリ・わからない。リンクの行の下に「うち yabumi のリンク」を置く。
// 2 つのストアの分は合わせて出し、ストアごとの数は開く欄に入れる

const LINE_LABEL: Record<SourceLine, ReactNode> = {
  search: "ストアの検索",
  browse: <Term k="storeBrowse">ストアのおすすめ</Term>,
  referral: "リンク・SNS などのアプリ",
  unknown: "どこからか不明",
};
const LINE_TEXT: Record<SourceLine, string> = { search: "ストアの検索", browse: "ストアのおすすめ", referral: "リンク・SNS などのアプリ", unknown: "どこからか不明" };
const STORE_LABEL: Record<SourceStore, string> = { app_store: "App Store", google_play: "Google Play" };

const fmt = (n: number) => n.toLocaleString("ja-JP");

function Bar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <span className="block h-2.5 overflow-hidden rounded-full bg-subtle" aria-hidden>
      <span className="block h-full rounded-full bg-info" style={{ width: `${pct}%` }} />
    </span>
  );
}

export function DownloadSourcesBox({
  totals,
  yabumiLinks,
  downloads,
  stores,
  missingStores,
}: {
  totals: DownloadSourceTotals;
  // 同じ期間の、yabumi の短縮リンクから来たはじめてのダウンロード（Apple の ct と Google Play の UTM の合計）
  yabumiLinks: number;
  // 同じ期間の DL の全体（ストアの売上と Google Play のインストールの数。内訳と数え方が違う）
  downloads: number;
  // 内訳が届いているストア
  stores: SourceStore[];
  // つないでいるのに、内訳がまだ届いていないストア
  missingStores: SourceStore[];
}) {
  const all = totals.all;
  const max = Math.max(1, ...SOURCE_LINES.map((l) => all[l]));
  return (
    <div className="flex flex-col gap-3">
      {all.total === 0 ? (
        <p className="text-sm text-muted">この期間は、来た道ごとの数がどれも 0 です。</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {SOURCE_LINES.map((l) => (
            <li key={l} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3 text-[15px] max-sm:text-sm">
                <span className="text-muted">{LINE_LABEL[l]}</span>
                <span className="num text-[17px] font-bold max-sm:text-[15px]">{fmt(all[l])}</span>
              </div>
              <Bar value={all[l]} max={max} />
              {l === "referral" && yabumiLinks > 0 && (
                <p className="num flex justify-between gap-3 pl-3 text-sm text-faint">
                  <span>うち yabumi の短縮リンク</span>
                  <span>{fmt(yabumiLinks)}</span>
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-0.5 text-xs text-faint">
        <p className="num">
          内訳の合計 {fmt(all.total)} 件・DL の全体 {fmt(downloads)} 件
        </p>
        {all.total !== downloads && <p>数え方が違うので、合わないことがあります。</p>}
        {stores.length === 1 && <p>どちらも {STORE_LABEL[stores[0]]} の分だけです。</p>}
        {stores.includes("app_store") && <p>App Store の分は、5 人未満だと 0 と出ます。</p>}
        {yabumiLinks > all.referral && <p>「うち yabumi の短縮リンク」のほうが多いのは、数え方が違うためです。</p>}
      </div>
      {missingStores.length > 0 && <p className="text-xs text-faint">{missingStores.map((s) => STORE_LABEL[s]).join(" と ")} の内訳は、まだ届いていません。</p>}
      {stores.length > 1 && (
        <DisclosureBox label="ストアごとの内訳を表示" size="sm">
          <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
            {stores.map((s) => (
              <StoreTotals key={s} store={s} t={totals.byStore[s]} />
            ))}
          </div>
        </DisclosureBox>
      )}
    </div>
  );
}

function StoreTotals({ store, t }: { store: SourceStore; t?: SourceTotals }) {
  return (
    <div>
      <p className="font-bold text-fg">{STORE_LABEL[store]}</p>
      <dl className="mt-1 flex flex-col gap-0.5">
        {SOURCE_LINES.map((l) => (
          <div key={l} className="flex justify-between gap-3">
            <dt>{LINE_TEXT[l]}</dt>
            <dd className="num">{fmt(t?.[l] ?? 0)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 border-t border-border pt-0.5">
          <dt>合計</dt>
          <dd className="num">{fmt(t?.total ?? 0)}</dd>
        </div>
      </dl>
    </div>
  );
}
