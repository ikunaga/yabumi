import { Hato } from "./hato";

// 会話の画面で、AI の返事に付ける名前（docs/design/new_design/README.md の「キャラクター」）。
// 名前はキャラクターの「ふみ」。AI が書いた返事だとわかるよう、横に小さく「AI」の札を添える（札は消さない）。
// hato: いちばん新しい返事だけ、名前の左にキャラクター（24px）を出す（1 つの画面に 1 か所）
export const AI_NAME = "ふみ";

export function AiName({ hato = false, className = "mb-1" }: { hato?: boolean; className?: string }) {
  return (
    <p className={`flex items-center gap-1.5 text-xs font-bold text-primary ${className}`}>
      {hato && <Hato size={24} />}
      {AI_NAME}
      <span className="rounded-sm border border-input px-1 text-[11px] leading-4 font-bold text-fg">AI</span>
    </p>
  );
}
