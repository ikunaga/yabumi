// PC の上の帯で、英語の名前の下に添える日本語。小さく薄く、太字にしない（2026-12-30 オーナーの指示）。
// 選んでいるものだけ色を濃くする（日本語だけを目で追う人にも、どれを選んでいるか伝わるように。ja-copy-reviewer）
export function BarJa({ children, active = false }: { children: string; active?: boolean }) {
  return <span className={`text-[10px] font-normal ${active ? "text-fg" : "text-muted"}`}>{children}</span>;
}
