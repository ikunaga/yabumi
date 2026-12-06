"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ballStops, rateText, type FunnelIdle, type FunnelRate, type FunnelStage } from "@/lib/metrics/funnel";

// 分析のファネルの図（2026-12-06 オーナーの依頼）。じょうごを上から粒が落ち、段ごとに止まる。
// 粒の数は件数を縮めた見た目の量で、件数は右の文字で出す。新しいライブラリは使わず SVG と CSS だけ。
// 色はトークンのクラスだけ（グラフの主の色 info。朱は使わない）。動きを減らす設定のときは、粒を止まる段に並べた止まった図。
// 粒は画面に入ったときに 1 回だけ落ち、全部が止まったらそのまま止めた図になる（最後の形は動きを減らす設定の図と同じ）。
// ループすると、ずっと増えていくように見えた（2026-12-06 オーナーの指摘）。期間を変えて数が変わったときは、もう 1 回落とす。
// スマホは細いじょうごを別に描く（横にはみ出さない）
// 落ち切ったあとの静かな動き（2026-12-06 オーナーの依頼「ずっと眺めていたくなる」）。案を 3 つ用意し、オーナーが選んだら 1 つに絞る。
// どの案も粒の数と止まった段は変えない（新しい粒を足さない・段をまたがない）。点滅させない。
// 動きを減らす設定のときは動かさない。画面の外・タブが裏のときは止める
// - float: 止まった粒が、水に浮かぶように、それぞれずれてゆっくり揺れる（2〜3px）
// - shine: じょうごの上から下へ、光の帯がゆっくり流れ、少し休む
// - ripple: 粒がときどき 1 つずつ、小さく波紋を出す（輪は線だけで、粒の数に見えない）

// 1 段の高さ（px。右の文字の行と同じ）。スマホは文字の列が細く折り返すので高くする
const ROW_PC = 96;
const ROW_SP = 120;
const GAP = 10; // 段と段のすき間
const FALL = 1.1; // 1 粒が落ちて、跳ねて止まるまで（秒）
const SPREAD = 1.3; // 落ち始めを散らす幅（秒）。全部が止まるのは FALL + SPREAD = 2.4 秒
const SETTLED = FALL + SPREAD + 0.4; // 落ち切ったあとの動きを始める時刻（秒）
const SHINE_BAND = 0.45; // 光の帯の高さ（じょうごの高さに対する割合）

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
  idle,
}: {
  stages: FunnelStage[];
  idle: FunnelIdle;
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
  const uid = useId().replace(/:/g, "");
  const maskId = `funnel-fade-${uid}`;
  const clipId = `funnel-clip-${uid}`;
  const bandId = `funnel-band-${uid}`;
  const band = height * SHINE_BAND;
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
      {idle === "shine" && (
        <>
          <defs>
            <clipPath id={clipId}>
              {stages.map((s, k) => {
                if (s.value == null) return null;
                const y0 = k * ROW + GAP / 2;
                const y1 = (k + 1) * ROW - GAP / 2;
                const w0 = widthAt(y0) / 2;
                const w1 = widthAt(y1) / 2;
                return <polygon key={s.key} points={`${cx - w0},${y0} ${cx + w0},${y0} ${cx + w1},${y1} ${cx - w1},${y1}`} />;
              })}
            </clipPath>
            {/* 帯の上下をぼかす（マスクは明るさで効くので white・black） */}
            <linearGradient id={`${bandId}-g`} x1={0} y1={0} x2={0} y2={1}>
              <stop offset={0} stopColor="black" />
              <stop offset={0.5} stopColor="white" />
              <stop offset={1} stopColor="black" />
            </linearGradient>
            <mask id={bandId} maskContentUnits="objectBoundingBox">
              <rect width={1} height={1} fill={`url(#${bandId}-g)`} />
            </mask>
          </defs>
          <g clipPath={`url(#${clipId})`}>
            <rect
              x={0}
              y={round2(-band)}
              width={width}
              height={round2(band)}
              mask={`url(#${bandId})`}
              className="yb-idle yb-shine fill-info"
              style={{ "--travel": `${round2(height + band)}px`, animationDelay: `${SETTLED}s` } as React.CSSProperties}
            />
          </g>
        </>
      )}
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
            <g
              key={i}
              className={idle === "float" ? "yb-idle yb-float" : undefined}
              style={
                idle === "float"
                  ? ({
                      // 粒ごとに、揺れる幅・速さ・始まりをずらす（そろって動くと、ひとかたまりに見える）
                      "--ax": `${round2((jitter(i, 4) * 2 - 1) * 2.5)}px`,
                      "--ay": `${round2(1.5 + jitter(i, 5) * 1.5)}px`,
                      animationDuration: `${(6 + jitter(i, 6) * 4).toFixed(2)}s`,
                      animationDelay: `${(SETTLED + jitter(i, 7) * 1.5).toFixed(2)}s`,
                    } as React.CSSProperties)
                  : undefined
              }
            >
            {idle === "ripple" && (
              <circle
                cx={round2(x)}
                cy={round2(y)}
                r={R}
                strokeWidth={1.2}
                className="yb-idle yb-ring fill-none stroke-info"
                style={{
                  // 1 つの粒は 12〜20 秒に 1 回。始まりを散らして、同時にいくつも出ないようにする
                  animationDuration: `${(12 + jitter(i, 8) * 8).toFixed(2)}s`,
                  animationDelay: `${(SETTLED + jitter(i, 9) * 14).toFixed(2)}s`,
                }}
              />
            )}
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
            </g>
          );
        })}
      </g>
    </svg>
  );
}

export function FunnelChart({ stages, rates, idle = "float" }: { stages: FunnelStage[]; rates: FunnelRate[]; idle?: FunnelIdle }) {
  const ref = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(false);
  // 見えていて、タブが表のときだけ、落ち切ったあとの動きを進める
  const [live, setLive] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let visible = false;
    const update = () => setLive(visible && document.visibilityState === "visible");
    const io = new IntersectionObserver((entries) => {
      visible = entries.some((e) => e.isIntersecting);
      update();
    });
    io.observe(el);
    document.addEventListener("visibilitychange", update);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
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
    <div ref={ref} data-run={run ? "1" : "0"} data-live={live ? "1" : "0"} className="yb-funnel flex items-start gap-4 max-sm:gap-3">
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
        @keyframes yb-funnel-float {
          0%, 100% { transform: translate(0, 0); }
          30% { transform: translate(var(--ax), calc(var(--ay) * -1)); }
          65% { transform: translate(calc(var(--ax) * -0.6), calc(var(--ay) * 0.5)); }
        }
        @keyframes yb-funnel-shine {
          0% { transform: translateY(0); }
          65%, 100% { transform: translateY(var(--travel)); }
        }
        @keyframes yb-funnel-ring {
          0% { transform: scale(1); opacity: 0; }
          2% { transform: scale(1); opacity: .5; }
          16%, 100% { transform: scale(2.6); opacity: 0; }
        }
        .yb-funnel .yb-idle { animation-play-state: paused; }
        .yb-funnel .yb-float { animation-name: yb-funnel-float; animation-timing-function: ease-in-out; animation-iteration-count: infinite; }
        .yb-funnel .yb-shine { opacity: .22; animation: yb-funnel-shine 9s ease-in-out infinite; animation-play-state: paused; }
        .yb-funnel .yb-ring { opacity: 0; transform-box: fill-box; transform-origin: center; animation-name: yb-funnel-ring; animation-timing-function: ease-out; animation-iteration-count: infinite; animation-fill-mode: both; }
        .yb-funnel[data-run="1"][data-live="1"] .yb-idle { animation-play-state: running; }
        @media (prefers-reduced-motion: reduce) {
          .yb-funnel .yb-ball { animation: none; opacity: 1; transform: translateY(var(--y)); }
          .yb-funnel .yb-idle { animation: none; }
          .yb-funnel .yb-shine, .yb-funnel .yb-ring { display: none; }
        }
      `}</style>
      <Funnel key={`pc-${replay}`} stages={stages} width={300} row={ROW_PC} r={6} className="max-sm:hidden" idle={idle} />
      <Funnel key={`sp-${replay}`} stages={stages} width={118} row={ROW_SP} r={4.5} className="sm:hidden" idle={idle} />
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
