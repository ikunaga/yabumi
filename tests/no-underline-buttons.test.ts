// 下線の文字だけのボタン・リンクを作らない（2026-12-04 オーナーの指示「撲滅して」）。
// 押して何かをするもの・別の画面へ移るものは Button / ButtonLink（枠のあるボタン）にする。
// 下線を使ってよいのは、文の途中に埋め込んだ語（src/components/ui/inline-link.tsx の InlineLink）と、下の一覧に理由つきで載せたものだけ。
// 用語の点線（decoration-dotted）は、押すと説明が出るものなので数えない。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// { ファイル: [許す数, 理由] }。数が増えても減っても落ちる（減ったら一覧も直す）
const ALLOW: Record<string, [number, string]> = {
  "src/components/ui/inline-link.tsx": [1, "文中の語のリンクの部品そのもの"],
  "src/components/ui/theme-toggle.tsx": [1, "上の帯のナビの中の切り替え。ナビは hover で下線（2026-12-04 PM の判断 Q4）"],
  "src/app/(app)/projects/new/page.tsx": [1, "パンくずの「プロジェクト ›」（ナビ。Q4）"],
  "src/app/(app)/admin/auto-holds/page.tsx": [1, "運営の画面のパンくず（ナビ。Q4）"],
  "src/app/(app)/admin/waitlist/page.tsx": [1, "運営の画面のパンくず（ナビ。Q4）"],
  "src/app/(app)/admin/legal-notice/page.tsx": [1, "運営の画面のパンくず（ナビ。Q4）"],
  // 一時的な許し。実装担当1 が fix/compose-link-step で組み直している。そちらを取り込むときに、ボタンにしてここから消す
  "src/components/posts/compose/link-notices.tsx": [6, "実装担当1 が組み直し中（fix/compose-link-step）"],
};

// クラスの文字列の中の underline（hover:underline なども）。no-underline・underline-offset-* は数えない
const UNDERLINE = /(?<![\w-])(?:[\w-]+:)*underline(?![\w-])/g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

function count(src: string): number {
  let n = 0;
  for (const m of src.matchAll(UNDERLINE)) {
    // 同じクラスの文字列（前後の引用符まで）に decoration-dotted があれば、用語の点線なので数えない
    const start = Math.max(src.lastIndexOf('"', m.index), src.lastIndexOf("`", m.index));
    const ends = ['"', "`"].map((q) => src.indexOf(q, m.index)).filter((i) => i !== -1);
    const end = ends.length ? Math.min(...ends) : src.length;
    if (src.slice(start, end).includes("decoration-dotted")) continue;
    n++;
  }
  return n;
}

describe("下線の文字だけのボタン・リンクを作らない", () => {
  const found = Object.fromEntries(
    files("src")
      .map((f) => [f, count(readFileSync(f, "utf8"))] as const)
      .filter(([, n]) => n > 0),
  );

  it("許す一覧にない下線が無い（ボタンは Button / ButtonLink、文中の語は InlineLink）", () => {
    const extra = Object.entries(found)
      .filter(([f, n]) => n !== ALLOW[f]?.[0])
      .map(([f, n]) => `${f}: ${n} か所（許す数 ${ALLOW[f]?.[0] ?? 0}）`);
    expect(extra).toEqual([]);
  });

  it("許す一覧に、もう無いものが残っていない", () => {
    expect(Object.keys(ALLOW).filter((f) => !(f in found))).toEqual([]);
  });
});
