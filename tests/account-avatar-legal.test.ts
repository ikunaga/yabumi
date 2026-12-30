// アカウントの画像の版（docs/legal.md の「アカウントの画像」。② として扱い、プロジェクトのアイコンと同じ 2026-12-30 の版に書き足した）
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { historyProblems, LEGAL_VERSIONS } from "@/lib/legal/version";

const rev = LEGAL_VERSIONS.find((r) => r.summary.some((s) => s.includes("アカウントに画像を設定できる")));

describe("アカウントの画像の版", () => {
  it("新しく預かる情報なので、② の版（不利ではない・知らせの期間を置かない理由がある）", () => {
    expect(rev).toBeDefined();
    expect(rev!.version).toBe("2026-12-30");
    expect(rev!.docs).toEqual(["privacy"]);
    expect(rev!.adverse).toBe(false);
    expect(rev!.noticeFrom).toBeNull();
    expect(rev!.noticeWaived).toContain("アカウントの画像");
    expect(historyProblems()).toEqual([]);
  });

  it("ポリシーに、預かる情報・使い道・保存期間・消し方を書いている", () => {
    const privacy = readFileSync("src/app/privacy/page.tsx", "utf8");
    expect(privacy).toContain('"アカウントの画像",');
    expect(privacy).toContain("見えるのは利用者本人だけです");
    expect(privacy).toContain('["アカウントの画像", "利用者が変えるか外すか、退会まで。変えたり外したりした前の画像は、1 日以内に消す"]');
    expect(privacy).toContain("「アカウント設定」の「アカウントの画像を変更」を開き、「画像を削除」を押してから「保存する」を押すと削除できます");
  });
});
