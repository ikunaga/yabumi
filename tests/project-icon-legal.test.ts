// プロジェクトのアイコンの版（docs/legal.md の「プロジェクトのアイコン」。② として扱い、利用者が運営者だけの間なので、本番に出す日を施行日にした。日付は仮で、取り込むときに PM が合わせる）
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { historyProblems, LEGAL_VERSIONS } from "@/lib/legal/version";

const rev = LEGAL_VERSIONS.find((r) => r.summary.some((s) => s.includes("プロジェクトごとにアイコン")));

describe("プロジェクトのアイコンの版", () => {
  it("新しい情報と送り先があるので、② の版（不利ではない・知らせの期間を置かない理由がある）", () => {
    expect(rev).toBeDefined();
    expect(rev!.docs).toEqual(["privacy"]);
    expect(rev!.adverse).toBe(false);
    expect(rev!.noticeFrom).toBeNull();
    expect(rev!.noticeWaived).toContain("運営者だけ");
    expect(rev!.summary.join("")).toContain("アプリの ID と国を Apple に送り");
    expect(historyProblems()).toEqual([]);
  });

  it("ポリシーに、預かる情報・使い道・送り先・保存期間・消し方を書いている", () => {
    const privacy = readFileSync("src/app/privacy/page.tsx", "utf8");
    expect(privacy).toContain('"プロジェクトのアイコン",');
    expect(privacy).toContain("プロジェクトを見分けやすくするため");
    expect(privacy).toContain('"Apple（App Store）",');
    expect(privacy).toContain("アプリの ID と国。利用者の名前やメールアドレスは送りません");
    expect(privacy).toContain('["App Store からアイコンを取り込んだ日時", "1 日で自動で消す"]');
    expect(privacy).toContain("「画像を削除して名前の 1 文字目に戻す」で消せます");
  });
});
