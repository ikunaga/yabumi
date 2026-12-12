// 使い方のヘルプの版（docs/legal.md の「使い方のヘルプ」。② として扱った。2026-12-06 オーナーが了承）:
// 版の並び・ポリシーの新しい文・作り（src/lib/help/help-chat.ts・src/lib/help/rules.ts）との一致。版は 2026-12-06（本番に出す日。誰も招待していないので noticeWaived）
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HELP_HISTORY_TURNS } from "@/lib/help/rules";
import { LEGAL_VERSIONS, historyProblems } from "@/lib/legal/version";

const VERSION = "2026-12-06";
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("使い方のヘルプの版", () => {
  const rev = LEGAL_VERSIONS.find((r) => r.version === VERSION)!;

  it("同じ日の版で、決まりを守っている（利用規約は、同じ日に書き足した成果を受け取る API の分）", () => {
    expect(rev).toBeDefined();
    expect(rev.docs).toEqual(["terms", "privacy"]);
    expect(rev.adverse).toBe(false);
    expect(rev.noticeFrom).toBeNull();
    expect(rev.noticeWaived).toContain("2026-12-06");
    expect(rev.summary).toHaveLength(3);
    expect(rev.summary[0]).toContain("使い方を AI に聞けるように");
    expect(rev.summary[0]).toContain("質問と答えは yabumi には保存せず");
    expect(rev.summary[0]).toContain("プロジェクトや投稿の中身は送りません");
    expect(historyProblems()).toEqual([]);
    expect(LEGAL_VERSIONS.filter((r) => r.version === VERSION)).toHaveLength(1);
    // 後の版（2026-12-13 の 2 段階認証など）が続いてもよい。この日の版は 1 つだけ

    expect(LEGAL_VERSIONS.findIndex((r) => r.version === VERSION)).toBeGreaterThanOrEqual(0);
  });

  it("プライバシーポリシーに、使い道・送るもの・保存しないこと・利用量の記録を書いた", () => {
    const privacy = read("src/app/privacy/page.tsx");
    expect(privacy).toContain("使い方のマニュアルをもとに AI が答えるため（質問と答えは本サービスには保存しません）");
    expect(privacy).toContain("自動投稿の文を作り確認することと、使い方の質問に答えること");
    expect(privacy).toContain(`「?」で開いた画面で直前に聞いた ${HELP_HISTORY_TURNS} 回分の質問と AI の答え`);
    expect(privacy).toContain("画面のアドレスのうち、プロジェクトなどの番号は送りません");
    expect(privacy).toContain("ただし、利用者が質問に書いたことは、そのまま送ります");
    expect(privacy).toContain("使い方の質問と答えの中身も入りません。使い方の質問の 1 日の回数は、この記録から数えます");
  });

  it("書いたことが作りに合っている（直前の往復だけ・id は [id] に置き換える・保存するのは ai_usage だけ）", () => {
    const help = read("src/lib/help/help-chat.ts");
    expect(help).toContain("HELP_HISTORY_TURNS * 2");
    expect(help).toContain('p.replace(UUID_RE, "[id]")');
    expect(help).toContain('purpose: "help_chat"');
    expect(help).not.toMatch(/\.from\(\s*["'](?!ai_usage)/);
    const route = read("src/app/api/help/ask/route.ts");
    expect(route).not.toMatch(/\.from\(|\.insert\(/);
  });
});
