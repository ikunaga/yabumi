// 自動投稿の「編集」は「1 何を」から始める（2026-12-05 オーナーの指示・fix/auto-edit-start）:
// 入口の「編集」は ?fresh=1 の道・別の画面から戻る道には付けない・ウィザードは確認の段から始めない・上の段の番号で移れる
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { autoEditHref, readAutoBack } from "@/lib/auto-post/back";

const P = "11111111-1111-4111-8111-111111111111";
const ID = "22222222-2222-4222-8222-222222222222";
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("自動投稿の編集の始まり", () => {
  it("入口の道には ?fresh=1、戻る道には付けない", () => {
    expect(autoEditHref(P, ID)).toBe(`/projects/${P}/auto/${ID}/edit?fresh=1`);
    expect(readAutoBack(P, `plan-edit:${ID}`)?.href).toBe(`/projects/${P}/auto/${ID}/edit`);
  });

  it("「編集」の入口は autoEditHref を使う", () => {
    for (const f of ["src/components/auto-post/plan-controls.tsx", "src/app/(app)/projects/[id]/auto/[planId]/page.tsx", "src/components/auto-post/winners-screen.tsx"]) {
      const s = read(f);
      expect(s).toContain("autoEditHref(");
      expect(s).not.toMatch(/auto\/\$\{[^}]+\}\/edit`/);
    }
  });

  it("ウィザードは「何を」から始まり、段の番号で移れる", () => {
    const s = read("src/components/auto-post/plan-wizard.tsx");
    expect(s).toContain('useState<Step>("what")');
    expect(s).not.toContain('editing ? "confirm"');
    expect(s).not.toContain("canGo={() => false}");
    expect(s).toContain("clearWizardSnapshot(p.projectId, planId);\n      url.searchParams.delete(EDIT_FRESH_PARAM)");
  });
});
