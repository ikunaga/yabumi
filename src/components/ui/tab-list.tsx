"use client";

import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { tabListClass } from "./tabs";

// 下線のタブの並び（tabListClass）を、狭い幅で横に送れるようにする（2026-12-06 PM の依頼。390 で選んだタブが右で切れて見えなかった）
// - 選んでいるタブ（aria-current="page"・aria-selected="true"・aria-pressed="true"）が、いつも見える位置に来るように横に送る
// - 右や左に続きがあるときは、その端を薄くする（色を使わず mask で薄くするので、どの背景の上でも同じに見える）
// 縦には動かさない（scrollIntoView はページごと動くので使わない）

const SELECTED = '[aria-current="page"],[aria-selected="true"],[aria-pressed="true"]';
const FADE = 32;

// 選んだタブ（並びの左端からの位置と幅）が、薄くした端に掛からずに見える横の位置。もう見えていれば、いまの位置のまま
export function scrollToShow(tab: { left: number; width: number }, box: { scrollLeft: number; clientWidth: number; scrollWidth: number }): number {
  const max = Math.max(0, box.scrollWidth - box.clientWidth);
  const right = tab.left + tab.width;
  if (tab.left < box.scrollLeft + FADE && box.scrollLeft > 0) return Math.min(max, Math.max(0, tab.left - FADE));
  if (right > box.scrollLeft + box.clientWidth - FADE && box.scrollLeft < max) return Math.min(max, right - box.clientWidth + FADE);
  return box.scrollLeft;
}

type Props = { as?: "div" | "nav"; className?: string; children: ReactNode } & Omit<ComponentProps<"div">, "className" | "children">;

export function TabList({ as = "div", className = "", children, ...rest }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  // 選んでいるタブを見える位置に送る（描くたび。選ぶタブが変わったとき・画面を開いたとき）
  useLayoutEffect(() => {
    const box = ref.current;
    const on = box?.querySelector<HTMLElement>(SELECTED);
    if (!box || !on) return;
    const next = scrollToShow({ left: on.offsetLeft - box.offsetLeft, width: on.offsetWidth }, { scrollLeft: box.scrollLeft, clientWidth: box.clientWidth, scrollWidth: box.scrollWidth });
    if (next !== box.scrollLeft) box.scrollLeft = next;
  });

  // 続きがある端を覚える（横に送ったとき・幅が変わったとき）
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const update = () => {
      const left = box.scrollLeft > 1;
      const right = box.scrollLeft + box.clientWidth < box.scrollWidth - 1;
      setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
    };
    update();
    box.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(box);
    for (const c of Array.from(box.children)) ro.observe(c);
    return () => {
      box.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, []);

  const mask =
    edges.left || edges.right
      ? `linear-gradient(to right, ${edges.left ? "transparent" : "#000"} 0, #000 ${edges.left ? FADE : 0}px, #000 calc(100% - ${edges.right ? FADE : 0}px), ${edges.right ? "transparent" : "#000"} 100%)`
      : undefined;
  const Tag = as;
  return (
    <Tag
      ref={ref}
      className={`${tabListClass} ${className}`}
      style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
      data-more-left={edges.left || undefined}
      data-more-right={edges.right || undefined}
      {...rest}
    >
      {children}
    </Tag>
  );
}
