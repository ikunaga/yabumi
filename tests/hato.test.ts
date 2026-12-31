// キャラクター「伝書鳩」（docs/design/new_design/README.md の「キャラクター」）。
// 体の色（--chara-ink）が、ライトとダークの両方で、画面の地・カード・一段下がった面と 3:1 以上の差があること（形として見えるか）。
// 部品は大きさで形を出し分け、飾りとして読み上げないこと。1 つの画面に出すのは 1 か所まで
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Hato, type HatoMood } from "@/components/ui/hato";
import { HATO_SHAPES } from "@/components/ui/hato-shapes";

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

// 塊（:root・メディアクエリのダーク・data-theme のダーク）ごとに、変数の値を読む（project-icon-colors と同じ読み方）
function block(start: string): Record<string, string> {
  const i = css.indexOf(start);
  const body = css.slice(i, css.indexOf("}", i));
  return Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6}|var\(--[a-z0-9-]+\))/gi)].map((m) => [m[1], m[2].toLowerCase()]));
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

describe("キャラクターの色", () => {
  it("体は藍（ライト #2c4170・ダーク #aab3cf）、目と線は置く面の色", () => {
    expect(themes.light["chara-ink"]).toBe("#2c4170");
    expect(themes["dark（OS）"]["chara-ink"]).toBe("#aab3cf");
    for (const t of Object.values(themes)) expect(t["chara-k"]).toBe("var(--surface)");
  });
  it.each(Object.entries(themes))("%s: 体は地・カード・一段下がった面と 3:1 以上", (_, t) => {
    for (const around of ["bg", "surface", "surface2"]) expect(contrast(t["chara-ink"], t[around]), around).toBeGreaterThanOrEqual(3);
  });
  it("ダークの 2 つの塊は同じ値", () => {
    expect(themes["dark（OS）"]["chara-ink"]).toBe(themes["dark（切り替え）"]["chara-ink"]);
  });
  it("@theme に bg-chara-ink などのクラスを用意する", () => {
    expect(css).toContain("--color-chara-ink: var(--chara-ink);");
  });
});

describe("Hato", () => {
  const html = (props: Parameters<typeof Hato>[0]) => renderToStaticMarkup(createElement(Hato, props));
  const moods: HatoMood[] = ["normal", "happy", "thinking", "trouble", "teaching", "fly", "wait"];

  it("飾りなので読み上げない", () => {
    const h = html({});
    expect(h).toContain('aria-hidden="true"');
    expect(h).toContain('focusable="false"');
  });
  it("大きさで形を出し分ける（48 以上・24・16〜20）", () => {
    for (const [size, box] of [[96, 96], [72, 96], [48, 96], [24, 48], [20, 20], [16, 20]] as const) {
      const h = html({ size });
      expect(h, String(size)).toContain(`viewBox="0 0 ${box} ${box}"`);
      expect(h).toContain(`width="${size}"`);
    }
  });
  it("表情 7 つが、どの大きさにもある", () => {
    for (const tier of ["full", "mid", "tiny"] as const) for (const m of moods) expect(HATO_SHAPES[tier][m], `${tier} ${m}`).toBeTruthy();
  });
  it("24px は、ひも・筒・足と体の外の小物を省く（小さくてもつぶれない）", () => {
    for (const m of moods) {
      expect(HATO_SHAPES.full[m].length, m).toBeGreaterThan(HATO_SHAPES.mid[m].length);
      expect(HATO_SHAPES.mid[m]).not.toContain("<circle cx=\"72\"");
    }
  });
  it("色はトークンだけで塗る（朱や色コードを直に使わない）", () => {
    for (const tier of Object.values(HATO_SHAPES))
      for (const s of Object.values(tier)) for (const fill of s.matchAll(/(?:fill|stroke)="([^"]+)"/g)) expect(fill[1]).toMatch(/^(none|var\(--chara-(ink|k)(, #[0-9a-f]{6})?\))$/);
  });
  it("置く面の色で目を抜く（on）", () => {
    expect(html({})).toContain("--chara-k:var(--surface)");
    expect(html({ on: "bg" })).toContain("--chara-k:var(--bg)");
  });
  it("動きは付けない", () => {
    expect(html({ mood: "fly" })).not.toMatch(/animate|<animate/);
  });
});
