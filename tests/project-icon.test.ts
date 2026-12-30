// プロジェクトのアイコンの、副作用のない部分（docs/architecture.md の 4.87）
import { describe, expect, it } from "vitest";
import { PROJECT_ICON_COLORS, PROJECT_ICON_COLOR_COUNT, isProjectIconColor, projectIconColor, projectIconPath, projectIconUrl, projectInitial } from "@/lib/projects/icon";

describe("プロジェクトのアイコン", () => {
  it("色は 6 つで、番号から 1 か所で決まる", () => {
    expect(PROJECT_ICON_COLORS).toHaveLength(PROJECT_ICON_COLOR_COUNT);
    for (const c of PROJECT_ICON_COLORS) expect(`${c.bg} ${c.fg}`).not.toMatch(/signal/);
  });
  it("選んだ色の番号を使い、なければ ID から決める（同じ ID はいつも同じ）", () => {
    const id = "524c83f6-0f17-4508-836b-480a05f4d521";
    expect(projectIconColor(id, 3)).toBe(3);
    expect(projectIconColor(id, null)).toBe(projectIconColor(id, null));
    expect(projectIconColor(id, null)).toBe(0x05f4d521 % 6);
    expect(projectIconColor(id, 9)).toBe(projectIconColor(id, null));
    expect(isProjectIconColor(5)).toBe(true);
    expect(isProjectIconColor(6)).toBe(false);
    expect(isProjectIconColor(1.5)).toBe(false);
  });
  it("頭文字は 1 文字（絵文字も 1 つ）。英字は大文字", () => {
    expect(projectInitial("かけいぼ日和")).toBe("か");
    expect(projectInitial("  demo bakery")).toBe("D");
    expect(projectInitial("👨‍🍳 キッチン")).toBe("👨‍🍳");
    expect(projectInitial("")).toBe("?");
  });
  it("場所と URL", () => {
    expect(projectIconPath("u", "p", "k")).toBe("u/p/k.jpg");
    expect(projectIconUrl("p", "k")).toBe("/projects/p/icon?v=k");
  });
});
