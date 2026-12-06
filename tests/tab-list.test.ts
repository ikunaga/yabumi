// 下線のタブの並び（src/components/ui/tab-list.tsx）: 狭い幅で選んだタブが見える位置に来ること・どの画面も TabList を使うこと（2026-12-06 PM の依頼。390 で選んだタブが右で切れていた）
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scrollToShow } from "@/components/ui/tab-list";

describe("選んだタブを見える位置に送る", () => {
  const box = { scrollLeft: 0, clientWidth: 316, scrollWidth: 588 };
  it("もう見えているタブなら動かさない", () => {
    expect(scrollToShow({ left: 0, width: 66 }, box)).toBe(0);
    expect(scrollToShow({ left: 150, width: 80 }, box)).toBe(0);
  });
  it("右で切れているタブは、薄くした端に掛からない所まで送る", () => {
    expect(scrollToShow({ left: 300, width: 80 }, box)).toBe(300 + 80 - 316 + 32);
  });
  it("いちばん右のタブは、右の端までしか送らない", () => {
    expect(scrollToShow({ left: 520, width: 68 }, box)).toBe(588 - 316);
  });
  it("左で切れているタブは、左へ戻す。0 より左には行かない", () => {
    expect(scrollToShow({ left: 100, width: 80 }, { ...box, scrollLeft: 200 })).toBe(68);
    expect(scrollToShow({ left: 10, width: 60 }, { ...box, scrollLeft: 200 })).toBe(0);
  });
});

describe("下線のタブの並びは、どの画面も TabList を使う", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.tsx?$/.test(f) ? [join(dir, f)] : []));
  it("tabListClass を直接使う画面がない（選んだタブが切れたままになるため）", () => {
    const root = new URL("../src", import.meta.url).pathname;
    const bad = files(root).filter((f) => !/components\/ui\/tabs?(-list)?\.tsx$/.test(f) && readFileSync(f, "utf8").includes("tabListClass"));
    expect(bad).toEqual([]);
  });
});
