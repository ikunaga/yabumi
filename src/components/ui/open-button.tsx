import { buttonClass } from "./button";

// 値として見せている URL の横に置く「開く ↗」（2026-12-04 PM の判断 Q3）。値の文字には下線を付けず、開くのはこのボタンにする
export function OpenButton({ href, label = "開く ↗", className = "" }: { href: string; label?: string; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={buttonClass({ variant: "secondary", size: "sm", className: `shrink-0 ${className}` })}>
      {label}
    </a>
  );
}
