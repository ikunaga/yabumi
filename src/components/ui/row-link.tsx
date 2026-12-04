// 一覧の行・カードがそのまま押せるときの見た目（2026-12-04 PM の判断 Q2）。
// 題名に下線を付けず、行全体に hover の面を付け、右に「›」を置いて押せる行だとわかるようにする
export const rowLinkClass = "-mx-2 rounded-md px-2 transition-colors duration-[120ms] hover:bg-primary-soft";

export function RowChevron({ className = "" }: { className?: string }) {
  return (
    <span aria-hidden="true" className={`shrink-0 text-faint ${className}`}>
      ›
    </span>
  );
}

// 文字の並びの中にある行の題名（右に説明が続くもの）。行全体ではなく題名だけに面を付け、題名の後ろに「›」を添える
export const rowTitleLinkClass = "-mx-1 rounded-sm px-1 transition-colors duration-[120ms] hover:bg-primary-soft";
