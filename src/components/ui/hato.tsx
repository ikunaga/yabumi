import type { CSSProperties } from "react";
import { HATO_SHAPES, HATO_VIEWBOX } from "./hato-shapes";

// yabumi のキャラクター「伝書鳩」（docs/design/new_design/README.md の「キャラクター」）。飾りなので読み上げない（aria-hidden）。
// 大きさで形を出し分ける: 48px 以上はひも・筒・足のある形、24px は部品を減らした形、16〜20px は顔だけ。
// 体は --chara-ink（藍）、目と線は置く面の色で抜く。カードの上なら on は surface のまま、地や色の付いた面に置くときはその面を渡す。
// 1 つの画面に出すのは 1 か所まで。動きは付けない
export type HatoMood = "normal" | "happy" | "thinking" | "trouble" | "teaching" | "fly" | "wait";
export type HatoSize = 16 | 20 | 24 | 48 | 72 | 96;
type HatoOn = "surface" | "bg" | "surface2" | "success-soft" | "primary-soft";

export function Hato({ mood = "normal", size = 48, on = "surface", className = "" }: { mood?: HatoMood; size?: HatoSize; on?: HatoOn; className?: string }) {
  const tier = size >= 48 ? "full" : size >= 24 ? "mid" : "tiny";
  const box = HATO_VIEWBOX[tier];
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-hato={mood}
      viewBox={`0 0 ${box} ${box}`}
      width={size}
      height={size}
      className={`shrink-0 ${className}`}
      style={{ "--chara-k": `var(--${on})` } as CSSProperties}
      // 形は gen-hato.py が書き出した固定の文字列だけ（利用者の入力は入らない）
      dangerouslySetInnerHTML={{ __html: HATO_SHAPES[tier][mood] }}
    />
  );
}
