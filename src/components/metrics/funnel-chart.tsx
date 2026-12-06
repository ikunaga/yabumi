"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ballStops, rateText, type FunnelRate, type FunnelStage } from "@/lib/metrics/funnel";

// 分析のファネルの図（2026-12-06 オーナーの依頼）。じょうごを上から粒が落ち、段ごとに止まる。
// 粒の数は件数を縮めた見た目の量で、件数は右の文字で出す。新しいライブラリは使わず SVG と CSS だけ。
// 色はトークンのクラスだけ（グラフの主の色 info。朱は使わない）。動きを減らす設定のときは、粒を止まる段に並べた止まった図。
// 粒は画面に入ったときに 1 回だけ落ち、全部が止まったらそのまま止めた図になる（最後の形は動きを減らす設定の図と同じ）。
// ループすると、ずっと増えていくように見えた（2026-12-06 オーナーの指摘）。期間を変えて数が変わったときは、もう 1 回落とす。
// スマホは細いじょうごを別に描く（横にはみ出さない）

// 1 段の高さ（px。右の文字の行と同じ）。スマホは文字の列が細く折り返すので高くする
const ROW_PC = 96;
const ROW_SP = 120;
const GAP = 10; // 段と段のすき間
const FALL = 1.1; // 1 粒が落ちて、跳ねて止まるまで（秒）
const SPREAD = 1.3; // 落ち始めを散らす幅（秒）。全部が止まるのは FALL + SPREAD = 2.4 秒

// 決まった並びのゆらぎ（毎回同じ図になるように。0〜1）。整数の計算だけにする
// （Math.sin は Node と Chrome で小数の末尾が違い、サーバーで描いた位置とずれて hydration が合わなくなった）
function jitter(i: number, salt: number): number {
  let h = Math.imul(i + 1, 2654435761) ^ Math.imul(salt + 1, 40503);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h ^= h >>> 13;
  return ((h >>> 0) % 10007) / 10007;
}

// 座標は小数 2 桁にそろえる
const round2 = (n: number) => Math.round(n * 100) / 100;

function Funnel({
  stages,
  width,
  row: ROW,
  r: R,
  className,
}: {
  stages: FunnelStage[];
  width: number;
  // 1 段の高さ（右の文字の行と同じ）
  row: number;
  // 粒の半径
  r: number;
  className: string;
}) {
  const n = stages.length;
  const height = n * ROW;
  const cx = width / 2;
  const top = width - 4;
  const bottom = width * 0.24;
  // 高さ y でのじょうごの幅
  const widthAt = (y: number) => top - ((top - bottom) * y) / height;
  const stops = ballStops(stages);
  // 数字のない段（点線の帯）を通るあいだは粒を薄くする（数えていない段を通ったことがわかるように。2026-12-06 PM の依頼）。
  // マスクは明るさで効くので、色のトークンではなく white・black の濃さで決める
  const maskId = `funnel-fade-${useId().replace(/:/g, "")}`;
  return (
    <svg aria-hidden viewBox={`0 0 ${width} ${height}`} width={width} height={height} className={`shrink-0 overflow-visible ${className}`}>
      {stages.map((s, k) => {
        const y0 = k * ROW + GAP / 2;
        const y1 = (k + 1) * ROW - GAP / 2;
        const w0 = widthAt(y0) / 2;
        const w1 = widthAt(y1) / 2;
        const points = `${cx - w0},${y0} ${cx + w0},${y0} ${cx + w1},${y1} ${cx - w1},${y1}`;
        return s.value == null ? (
          <polygon key={s.key} points={points} className="fill-none stroke-faint/60" strokeWidth={1.5} strokeDasharray="5 4" />
        ) : (
          <polygon key={s.key} points={points} className="fill-info-soft stroke-info/40" strokeWidth={1} />
        );
      })}
      <mask id={maskId} maskUnits="userSpaceOnUse" x={-10} y={-10} width={width + 20} height={height + 20}>
        <rect x={-10} y={-10} width={width + 20} height={height + 20} fill="white" />
        {stages.map((s, k) => (s.value == null ? <rect key={s.key} x={-10} y={k * ROW} width={width + 20} height={ROW} fill="black" fillOpacity={0.7} /> : null))}
      </mask>
      <g mask={`url(#${maskId})`}>
        {stops.map((k, i) => {
          // 止まる段の中の高さ（段の真ん中あたりで少しずらす）と、そこでのじょうごの幅に収まる横の位置
          const y = k * ROW + ROW * (0.32 + 0.36 * jitter(i, 1));
          const half = widthAt(k * ROW + ROW - GAP / 2) / 2 - R - 3;
          const x = cx + (jitter(i, 2) * 2 - 1) * Math.max(0, half);
          return (
            <circle
              key={i}
              cx={round2(x)}
              cy={0}
              r={R}
              className="yb-ball fill-info"
              style={
                {
                  "--y": `${round2(y)}px`,
                  // 段の順に並んでいるので、落ち始めを散らす（上の段の粒ばかりが続けて落ちないように）
                  animationDelay: `${(jitter(i, 3) * SPREAD).toFixed(2)}s`,
                } as React.CSSProperties
              }
            />
          );
        })}
      </g>
    </svg>
  );
}

export function FunnelChart({ stages, rates }: { stages: FunnelStage[]; rates: FunnelRate[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setRun(true);
      return;
    }
    // 1 回見えたら、それ以降は止めない（落ち切った図のまま。画面の外に出ても戻さない）
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setRun(true);
          io.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const rateAfter = new Map(rates.map((r) => [r.from, r]));
  // 数が変わったら（期間の切り替えなど）粒を描き直して、もう 1 回落とす
  const replay = stages.map((s) => s.value ?? "-").join(",");

  return (
    <div ref={ref} data-run={run ? "1" : "0"} className="yb-funnel flex items-start gap-4 max-sm:gap-3">
      <style>{`
        @keyframes yb-funnel-drop {
          0% { transform: translateY(0); opacity: 0; animation-timing-function: cubic-bezier(.45,0,.9,.6); }
          10% { opacity: 1; }
          72% { transform: translateY(var(--y)); opacity: 1; animation-timing-function: ease-out; }
          84% { transform: translateY(calc(var(--y) - 7px)); animation-timing-function: ease-in; }
          100% { transform: translateY(var(--y)); opacity: 1; }
        }
        .yb-funnel .yb-ball { animation: yb-funnel-drop ${FALL}s 1 both; animation-play-state: paused; }
        .yb-funnel[data-run="1"] .yb-ball { animation-play-state: running; }
        @media (prefers-reduced-motion: reduce) {
          .yb-funnel .yb-ball { animation: none; opacity: 1; transform: translateY(var(--y)); }
        }
      `}</style>
      <Funnel key={`pc-${replay}`} stages={stages} width={300} row={ROW_PC} r={6} className="max-sm:hidden" />
      <Funnel key={`sp-${replay}`} stages={stages} width={118} row={ROW_SP} r={4.5} className="sm:hidden" />
      <ol className="min-w-0 flex-1">
        {stages.map((s) => {
          const rate = rateAfter.get(s.key);
          return (
            <li key={s.key} className="flex h-(--row-pc) flex-col justify-center gap-0.5 max-sm:h-(--row-sp)" style={{ "--row-pc": `${ROW_PC}px`, "--row-sp": `${ROW_SP}px` } as React.CSSProperties}>
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-[15px] font-bold max-sm:text-[14px]">{s.name}</span>
                {s.value == null ? (
                  <span className="text-[13px] text-faint">{s.missing}</span>
                ) : (
                  <span className="num text-[22px] leading-none font-bold max-sm:text-[20px]">{s.value.toLocaleString("ja-JP")}</span>
                )}
              </p>
              <p className="text-[13px] leading-snug text-muted max-sm:text-[12px]">{s.what}</p>
              {s.notes.map((n) => (
                <p key={n} className="num text-[12px] leading-snug text-faint">
                  {n}
                </p>
              ))}
              {rate && (
                <p className="num text-[13px] leading-snug text-info max-sm:text-[12px]">
                  <span aria-hidden>↓ </span>
                  {rateText(rate)}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
