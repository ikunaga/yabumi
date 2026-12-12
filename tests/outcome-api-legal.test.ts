// 成果を受け取る API の版（docs/legal.md の「成果を受け取る API」。② として扱う。施行日は本番に出す前にオーナーに確かめる）:
// ポリシーと規約の新しい文・作り（20261206120000_outcome_api・src/lib/outcomes）との一致。
// 版は 2026-12-06（本番に出す日）。使い方のヘルプと同じ日の版に書き足した（利用者が運営者だけの間の扱い。2026-12-06 オーナーの指示）
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LEGAL_VERSIONS, historyProblems } from "@/lib/legal/version";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const VERSION = "2026-12-06";
const rev = LEGAL_VERSIONS.find((r) => r.version === VERSION)!;

describe("成果を受け取る API の版", () => {
  it("2026-12-06 の版に書き足し、新しい版の行は足していない。決まりを守っている", () => {
    expect(rev).toBeDefined();
    expect(LEGAL_VERSIONS.filter((r) => r.version === VERSION)).toHaveLength(1);
    // 後の版（2026-12-13 の 2 段階認証など）が続いてもよい。この日の版は 1 つだけ

    expect(LEGAL_VERSIONS.findIndex((r) => r.version === VERSION)).toBeGreaterThanOrEqual(0);
    expect(rev.docs).toEqual(["terms", "privacy"]);
    expect(rev.adverse).toBe(false);
    expect(rev.noticeFrom).toBeNull();
    expect(rev.noticeWaived).toContain("2026-12-06");
    const api = rev.summary.filter((s) => s.includes("API"));
    expect(api).toHaveLength(2);
    expect(api[0]).toContain("会員登録と有料の会員になった数を API で送り");
    expect(api[0]).toContain("顧客の氏名・メールアドレス・会員の ID などは受け取りません");
    expect(api[1]).toContain("個人を特定できる情報を送らない");
    expect(historyProblems()).toEqual([]);
  });

  it("施行日を空けた案の行は残っていない", () => {
    expect(read("src/lib/legal/version.ts")).not.toContain('//   version: "YYYY-MM-DD",');
  });

  it("プライバシーポリシーに、預かる情報・使い道・送り先・保存期間・消し方を書いた", () => {
    const privacy = read("src/app/privacy/page.tsx");
    expect(privacy).toContain("自分のサーバーから送られた成果の数");
    expect(privacy).toContain("日ごとの合計だけを預かり、1 件ずつの記録は持ちません");
    expect(privacy).toContain("利用者の顧客の氏名・メールアドレス・会員の ID などは受け取りません（そうした項目を付けた送信は、まとめて断ります）");
    expect(privacy).toContain("キーそのものは、作ったときに 1 回だけ画面に出し、保存しません");
    expect(privacy).toContain("分析の数字（利用者が入れた成果と、自分のサーバーから送った成果の数を含む。");
    expect(privacy).toContain('["二重に数えないための識別子のハッシュ", "受け取ってから 35 日で自動で消す"]');
    expect(privacy).toContain('["API の受けた数・断った数（キーごと・利用者ごとの 1 日の数）", "90 日で自動で消す"]');
    expect(privacy).toContain("分析の「成果」で、種類ごとに削除できます");
  });

  it("利用規約に、キーの管理と個人を特定できる情報を送らないことを書いた", () => {
    const terms = read("src/app/terms/page.tsx");
    expect(terms).toContain("成果を自動で記録する API のキーは、利用者が自分の責任で管理してください");
    expect(terms).toContain("個人を特定できる情報を送らないでください");
  });

  it("書いたことが作りに合っている（合計だけ・識別子はハッシュ・35 日と 90 日・キーはハッシュだけ）", () => {
    const sql = read("supabase/migrations/20261206120000_outcome_api.sql");
    expect(sql).toContain("delete from public.outcome_event_receipts where received_at < now() - interval '35 days'");
    expect(sql).toContain("delete from public.outcome_api_usage where bucket < now() - interval '90 days'");
    expect(read("supabase/migrations/20261206120100_outcome_api_owner_limits.sql")).toContain("delete from public.outcome_api_owner_daily where day < (now() at time zone 'Asia/Tokyo')::date - 90;");
    expect(sql).toContain("key_hash bytea not null unique check (octet_length(key_hash) = 32)");
    expect(sql).not.toMatch(/create table public\.outcome_events\s*\(/);
    const rules = read("src/lib/outcomes/api-rules.ts");
    expect(rules).toContain('id_hash: createHash("sha256").update(e.id, "utf8").digest("hex")');
    expect(rules).toContain(".strict()");
  });
});
