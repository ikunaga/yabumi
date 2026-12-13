"use client";

import { useEffect, useId, useRef, useState } from "react";
import { HelpTip } from "@/components/ui/help";
import { ballsReaching, ballsScaledDown, jitter, packBalls, rateText, type FunnelRate, type FunnelStage } from "@/lib/metrics/funnel";

// 分析のファネルの図（2026-12-06 オーナーの依頼）。じょうごを上から粒が落ち、段ごとに止まる。
// 粒の数は、30 以下の段は件数と同じ。多い段は 30〜40 個に縮め、図の下に注記を出す（ballScale）。件数は右の文字で出す。新しいライブラリは使わず SVG と CSS だけ。
// 色はトークンのクラスだけ（グラフの主の色 info。朱は使わない）。動きを減らす設定のときは、粒を止まる段に並べた止まった図。
// 粒は画面に入ったときに 1 回だけ落ち、全部が止まったらそのまま止めた図になる（最後の形は動きを減らす設定の図と同じ）。
// ループすると、ずっと増えていくように見えた（2026-12-06 オーナーの指摘）。期間を変えて数が変わったときは、もう 1 回落とす。
// スマホは細いじょうごを別に描く（横にはみ出さない）
// 粒は 1 粒ずつ落ちて段の底に積もる（packBalls。2026-12-09 オーナーの指摘「集合体恐怖症になりそう」、2026-12-12「綺麗に揃いすぎている」）。段の中では、計算で止まった順に止まる。
// 落ち切ったあとは、積んだ形が崩れないように、粒がそれぞれずれて上へ 1〜2px ふわっと浮く（2026-12-06 オーナーの依頼「ずっと眺めていたくなる」。
// 前の 6〜8px の揺れは、積んだ形が崩れて見えるので小さくした）。粒の数と止まった段は変えない（新しい粒を足さない・段をまたがない）。点滅させない。
// 動きを減らす設定のときは動かさない。画面の外・タブが裏のときは止める

// 1 段の高さ（px。右の文字の行と同じ）。スマホは文字の列が細く折り返すので高くする
const ROW_PC = 96;
const ROW_SP = 120;
const GAP = 10; // 段と段のすき間
const FALL = 1.1; // 1 粒が落ちて、跳ねて止まるまで（秒）
const SPREAD = 1.3; // 落ち始めを散らす幅（秒）。全部が止まるのは FALL + SPREAD = 2.4 秒
const SETTLED = FALL + SPREAD + 0.4; // 漂い始める時刻（秒）
// 浮く高さの上限（PC の粒の半径 6px のとき。粒が小さいスマホは半径に合わせて縮める）。粒ごとに上限の半分〜上限（PC は 1〜2px）
const LIFT = 2;
const PAD = 3; // 段の枠の内側に空ける幅（px）

// 座標は小数 2 桁にそろえる
const round2 = (n: number) => Math.round(n * 100) / 100;

function Funnel({
  stages,
  width,
  row: ROW,
  r: R,
  bottomRatio,
  className,
}: {
  stages: FunnelStage[];
  width: number;
  // 1 段の高さ（右の文字の行と同じ）
  row: number;
  // 粒の半径（入りきらない段では小さくする）
  r: number;
  // じょうごの下の幅（上の幅に対する割合）。スマホは細いので広めにして、一番下の段にも 40 個まで入るようにする
  bottomRatio: number;
  className: string;
}) {
  const n = stages.length;
  const height = n * ROW;
  const cx = width / 2;
  const top = width - 4;
  const bottom = width * bottomRatio;
  // 高さ y でのじょうごの幅
  const widthAt = (y: number) => top - ((top - bottom) * y) / height;
  // 段ごとに、段の台形（枠から PAD だけ内側）の中に粒を置く。乱数の種は段と件数から決める
  const reach = ballsReaching(stages);
  const scale = R / 6;
  const balls = stages.flatMap((_, k) => {
    const y0 = k * ROW + GAP / 2 + PAD;
    const y1 = (k + 1) * ROW - GAP / 2 - PAD;
    const shape = { top: widthAt(y0) - PAD * 2, bottom: widthAt(y1) - PAD * 2, h: y1 - y0 };
    // order: 段の中で止まる順（0〜1。計算で落として止まった順）
    return packBalls(reach[k], shape, R, LIFT * scale, k * 1000 + reach[k]).map((b, j, all) => ({ ...b, x: cx + b.x, y: y0 + b.y, order: j / all.length }));
  });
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
        {balls.map(({ x, y, r, ax, ay, order }, i) => {
          return (
            <g
              key={i}
              className="yb-float"
              style={
                {
                  "--ax": `${round2(ax)}px`,
                  "--ay": `${round2(ay)}px`,
                  // 一周 3.5〜6 秒。始まりもずらす（そろって動くと、ひとかたまりに見える）
                  animationDuration: `${(3.5 + jitter(i, 6) * 2.5).toFixed(2)}s`,
                  animationDelay: `${(SETTLED + jitter(i, 7) * 1.5).toFixed(2)}s`,
                } as React.CSSProperties
              }
            >
            <circle
              key={i}
              cx={round2(x)}
              cy={0}
              r={round2(r)}
              className="yb-ball fill-info"
              style={
                {
                  "--y": `${round2(y)}px`,
                  // 段の中では、計算で止まった順に止まる（積もるように）。少しだけ散らす
                  animationDelay: `${(order * SPREAD * 0.85 + jitter(i, 3) * SPREAD * 0.15).toFixed(2)}s`,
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

export function FunnelChart({ stages, rates }: { stages: FunnelStage[]; rates: FunnelRate[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(false);
  // 見えていて、タブが表のときだけ漂わせる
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
    <div>
    <div ref={ref} data-run={run ? "1" : "0"} data-live={live ? "1" : "0"} className="yb-funnel flex items-start gap-4 max-sm:gap-3">
      <style>{`
        @keyframes yb-funnel-drop {
          0% { transform: translateY(0); opacity: 0; animation-timing-function: cubic-bezier(.45,0,.9,.6); }
          10% { opacity: 1; }
          72% { transform: translateY(var(--y)); opacity: 1; animation-timing-function: ease-out; }
          84% { transform: translateY(calc(var(--y) - 2px)); animation-timing-function: ease-in; }
          100% { transform: translateY(var(--y)); opacity: 1; }
        }
        .yb-funnel .yb-ball { animation: yb-funnel-drop ${FALL}s 1 both; animation-play-state: paused; }
        .yb-funnel[data-run="1"] .yb-ball { animation-play-state: running; }
        @keyframes yb-funnel-float {
          0%, 100% { transform: translate(0, 0); }
          50% { transform: translate(var(--ax), calc(var(--ay) * -1)); }
        }
        .yb-funnel .yb-float { animation-name: yb-funnel-float; animation-timing-function: ease-in-out; animation-iteration-count: infinite; animation-play-state: paused; }
        .yb-funnel[data-run="1"][data-live="1"] .yb-float { animation-play-state: running; }
        @media (prefers-reduced-motion: reduce) {
          .yb-funnel .yb-ball { animation: none; opacity: 1; transform: translateY(var(--y)); }
          .yb-funnel .yb-float { animation: none; }
        }
      `}</style>
      <Funnel key={`pc-${replay}`} stages={stages} width={300} row={ROW_PC} r={6} bottomRatio={0.24} className="max-sm:hidden" />
      <Funnel key={`sp-${replay}`} stages={stages} width={118} row={ROW_SP} r={4.5} bottomRatio={0.4} className="sm:hidden" />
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
                  {/* 下の段のほうが多いときは、なぜ数え方が違うかを「?」で（2026-12-13 オーナーの指摘）。文の続きに置く */}
                  {rate.reason && (
                    <span className="ml-1 inline-block align-middle">
                      <HelpTip label="数え方が違う理由">{rate.reason}</HelpTip>
                    </span>
                  )}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
    {/* 粒を件数より少なく描いた段があるときだけ（2026-12-07 オーナーの指摘「ボールの数と右の数字があっていない」） */}
    {ballsScaledDown(stages) && <p className="mt-2 text-[12px] text-faint">数が多い段の粒は、実際より少なめです。右の数字が正しい数です。</p>}
    </div>
  );
}
