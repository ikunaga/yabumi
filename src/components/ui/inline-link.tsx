import Link from "next/link";
import type { ComponentProps } from "react";

// 文の途中に埋め込んだ語のリンク（規約の中の「プライバシーポリシー」など）。下線のリンクはこれだけに使う。
// 押して何かをするもの・別の画面へ移るもの（文のあとに置いた「〜を見る →」も）は、Button / ButtonLink にする
// （2026-12-04 オーナーの指示「下線の文字だけのボタンを撲滅して」。tests/no-underline-buttons.test.ts が見張る）
const look = "underline underline-offset-2";

export function InlineLink({ className = "", ...props }: ComponentProps<typeof Link>) {
  return <Link className={`${look} ${className}`} {...props} />;
}

// 外のサイトへの文中のリンク（新しいタブで開く）
export function InlineExternalLink({ className = "", ...props }: Omit<ComponentProps<"a">, "target" | "rel">) {
  return <a target="_blank" rel="noopener noreferrer" className={`${look} ${className}`} {...props} />;
}
