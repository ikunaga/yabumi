// 2 段階認証の版（docs/legal.md の「2 段階認証」。② として扱い、利用者が運営者だけの間なので、本番に出す日を施行日にした。日付は仮で、取り込むときに PM が合わせる）:
// 版の並び・規約とポリシーの新しい文
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { historyProblems, LEGAL_VERSIONS } from "@/lib/legal/version";

const rev = LEGAL_VERSIONS.find((r) => r.summary.some((s) => s.includes("2 段階認証")));

describe("2 段階認証の版", () => {
  it("新しい情報を預かるので、② の版（不利ではない・知らせの期間を置かない理由がある）", () => {
    expect(rev).toBeDefined();
    expect(LEGAL_VERSIONS.filter((r) => r.summary.some((s) => s.includes("2 段階認証")))).toHaveLength(1);
    expect(rev!.docs).toEqual(["terms", "privacy"]);
    expect(rev!.adverse).toBe(false);
    expect(rev!.noticeFrom).toBeNull();
    expect(rev!.noticeWaived).toContain("運営者だけ");
    expect(rev!.summary.join("")).toContain("秘密のキー");
    expect(rev!.summary.join("")).toContain("IP アドレス");
    expect(historyProblems()).toEqual([]);
  });

  it("ポリシーに、預かる情報・保存期間・消し方・安全のための取り組みを書いている", () => {
    const privacy = readFileSync("src/app/privacy/page.tsx", "utf8");
    expect(privacy).toContain("認証アプリに 6 桁を出させるための秘密のキー");
    expect(privacy).toContain("2 段階認証の秘密のキーと、6 桁を確認した記録");
    expect(privacy).toContain("「2 段階認証を止める」で止められます");
    expect(privacy).toContain("運営者は 2 段階認証が必須です");
    expect(privacy).toContain("メールで送る確認のコード");
  });

  it("規約に、認証アプリをなくしたときの扱いを書いている", () => {
    const terms = readFileSync("src/app/terms/page.tsx", "utf8");
    expect(terms).toContain("運営者が本人と確認できるまでログインできません");
  });
});
