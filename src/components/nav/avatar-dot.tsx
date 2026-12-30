import type { ReactNode } from "react";

// メニューの「アカウント設定」の行の、本人の画像の丸（32px。4.88）。頭文字のときも同じ枠に入れる
export function AvatarDot({ children }: { children: ReactNode }) {
  return <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-surface text-fg">{children}</span>;
}
