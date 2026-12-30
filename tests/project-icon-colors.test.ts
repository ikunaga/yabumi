// プロジェクトのアイコンの色（--project-1〜6）が、ライトとダークの両方で読めること（docs/architecture.md の 4.87）。
// 字との差は WCAG AA の 4.5:1 以上、丸と画面の地・カード・一段下がった面との差は 3:1 以上（形として見えるか）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROJECT_ICON_COLORS } from "@/lib/projects/icon";

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

// 塊（:root・メディアクエリのダーク・data-theme のダーク）ごとに、変数の値を読む
function block(start: string): Record<string, string> {
  const i = css.indexOf(start);
  const body = css.slice(i, css.indexOf("}", i));
  return Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2].toLowerCase()]));
}
const themes = { light: block(":root {"), "dark（OS）": block(':root:not([data-theme="light"]) {'), "dark（切り替え）": block(':root[data-theme="dark"] {') };

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe("プロジェクトのアイコンの色", () => {
  it("番号の 6 つが、新しいトークンを指す", () => {
    expect(PROJECT_ICON_COLORS.map((c) => c.bg)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `bg-project-${n}`));
    expect(PROJECT_ICON_COLORS.map((c) => c.fg)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `text-on-project-${n}`));
  });
  it.each(Object.entries(themes))("%s: 字は 4.5:1 以上、丸は地・カード・一段下がった面と 3:1 以上", (_, t) => {
    for (let n = 1; n <= 6; n++) {
      const bg = t[`project-${n}`];
      const fg = t[`on-project-${n}`];
      expect(bg, `project-${n}`).toBeTruthy();
      expect(contrast(bg, fg), `project-${n} の字`).toBeGreaterThanOrEqual(4.5);
      for (const around of ["bg", "surface", "surface2"]) expect(contrast(bg, t[around]), `project-${n} と ${around}`).toBeGreaterThanOrEqual(3);
    }
  });
  it("ダークの 2 つの塊は同じ値", () => {
    for (let n = 1; n <= 6; n++) {
      expect(themes["dark（OS）"][`project-${n}`]).toBe(themes["dark（切り替え）"][`project-${n}`]);
      expect(themes["dark（OS）"][`on-project-${n}`]).toBe(themes["dark（切り替え）"][`on-project-${n}`]);
    }
  });
});
