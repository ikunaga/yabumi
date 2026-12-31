import type { ReactNode } from "react";
import { Hato, type HatoMood } from "./hato";

// エラー帯: フォームの先頭に出す
export function ErrorBanner({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <div
      id={id}
      role="alert"
      tabIndex={-1}
      className="rounded-md border border-danger bg-danger-soft px-4 py-3 text-[14px] leading-[1.7] font-semibold text-danger outline-none"
    >
      {children}
    </div>
  );
}

// hato を渡すと、文の左にキャラクター（48px）を出す（予約した・送ったなど、うれしい知らせだけ）
export function SuccessBanner({ children, hato }: { children: ReactNode; hato?: HatoMood }) {
  return (
    <div
      role="status"
      className={`rounded-md border border-success bg-success-soft px-4 py-3 text-[14px] leading-[1.7] font-semibold text-success ${hato ? "flex items-center gap-3 py-2" : ""}`}
    >
      {hato && <Hato mood={hato} size={48} on="success-soft" />}
      {hato ? <div className="min-w-0">{children}</div> : children}
    </div>
  );
}
