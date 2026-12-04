// 自動投稿のウィザードから別の画面へ移ったときの戻り先（?back=。src/lib/auto-post/back.ts。fix/auto-back-links）:
// 決まった形だけを受け、戻る先は必ずそのプロジェクトの自動投稿の画面（よその場所へ飛ばせない）・ウィザードのリンクに ?back= が付く・4 つの画面が受け取る
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { kindCards } from "@/components/auto-post/kind-picker";
import { readAutoBack, withAutoBack } from "@/lib/auto-post/back";

const P = "11111111-1111-4111-8111-111111111111";
const ID = "22222222-2222-4222-8222-222222222222";
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("?back= の読み方", () => {
  it("決まった 3 つの形だけを受け、戻る先はそのプロジェクトの自動投稿の画面", () => {
    expect(readAutoBack(P, "auto-new")).toEqual({ href: `/projects/${P}/auto/new`, label: "自動投稿を始める画面に戻る" });
    expect(readAutoBack(P, `plan:${ID}`)).toEqual({ href: `/projects/${P}/auto/${ID}`, label: "自動投稿に戻る" });
    expect(readAutoBack(P, `plan-edit:${ID}`)).toEqual({ href: `/projects/${P}/auto/${ID}/edit`, label: "自動投稿の編集に戻る" });
  });

  it("よその場所・ほかの形は受けない（開いたリダイレクトにしない）", () => {
    for (const bad of [
      "https://evil.example.com",
      "//evil.example.com",
      "/projects/x/auto/new",
      "javascript:alert(1)",
      "auto-new/../../evil",
      " auto-new",
      "AUTO-NEW",
      `plan:${ID}/../../x`,
      `plan:${ID}?next=https://evil.example.com`,
      `plan-edit:https://evil.example.com`,
      "plan:not-a-uuid",
      `other:${ID}`,
      "",
      undefined,
      null,
      ["auto-new"],
      { kind: "auto-new" },
    ]) {
      expect(readAutoBack(P, bad)).toBeNull();
    }
  });

  it("道に ?back= を足す（? があれば & で、# の前に）", () => {
    expect(withAutoBack(`/projects/${P}/notes`, { kind: "auto-new" })).toBe(`/projects/${P}/notes?back=auto-new`);
    expect(withAutoBack(`/projects/${P}/plan?open=pillars`, { kind: "plan-edit", planId: ID })).toBe(`/projects/${P}/plan?open=pillars&back=plan-edit%3A${ID}`);
    expect(withAutoBack(`/projects/${P}/edit#sns`, { kind: "auto-new" })).toBe(`/projects/${P}/edit?back=auto-new#sns`);
    // 付けた値を読み直すと、同じ戻り先になる
    const v = new URL(withAutoBack(`/projects/${P}/notes`, { kind: "plan-edit", planId: ID }), "http://x").searchParams.get("back");
    expect(readAutoBack(P, v)?.href).toBe(`/projects/${P}/auto/${ID}/edit`);
  });
});

describe("ウィザードのリンク", () => {
  const empty = { seriesFormats: [], plainFormats: [], destinations: [], events: 0, pillarNames: [], unusedNotes: 0, unusedPhotoNotes: 0 };

  it("材料がないときの「メモを書く」「発信のテーマを決める」「商品のページのリンクを入れる」に ?back= が付く", () => {
    const cards = kindCards(empty, P, `/projects/${P}/formats?back=auto-new`, { kind: "auto-new" });
    const href = (k: string) => cards.find((c) => c.key === k)?.off?.href;
    expect(href("notes")).toBe(`/projects/${P}/notes?back=auto-new`);
    expect(href("pillars")).toBe(`/projects/${P}/plan?open=pillars&back=auto-new`);
    expect(href("product")).toBe(`/projects/${P}/edit?back=auto-new#destinations`);
  });

  it("ウィザードの「つなぐ」「プロジェクトの設定を開く」「お知らせを入れる」も ?back= を付けて開く", () => {
    const src = read("src/components/auto-post/plan-wizard.tsx");
    expect(src.match(/withAutoBack\(`\/projects\/\$\{p\.projectId\}\/edit`, back\)/g)).toHaveLength(2);
    expect(src).toContain("withAutoBack(`/projects/${projectId}/auto/events`, back)");
  });

  it("ネタ帳・アカウントの方針・プロジェクトの設定・お知らせの画面が ?back= を受けて戻るボタンを出す。設定は保存したあとも付ける", () => {
    for (const p of ["notes", "plan", "edit", "auto/events"]) expect(read(`src/app/(app)/projects/[id]/${p}/page.tsx`)).toContain("<AutoBackButton");
    const actions = read("src/lib/projects/actions.ts");
    expect(actions).toContain("readAutoBack(id, back) ? `&back=${encodeURIComponent(back as string)}` : \"\"");
  });
});
