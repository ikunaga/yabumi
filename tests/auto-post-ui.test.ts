import { describe, expect, it } from "vitest";
import { scheduleText } from "@/components/auto-post/format";
import { choiceKey, defaultFormatId, formatRows, formatsLink, kindCards } from "@/components/auto-post/kind-picker";
import { projectNavItems, activeNavKey } from "@/components/nav/project-nav-items";
import { firstRunText, isReviewOnlySns, isSampleFailCode, REVIEW_ONLY_SNS, REVIEW_REASON_DETAIL, REVIEW_REASON_SHORT, SAMPLE_FAIL_CODES, sampleFailText } from "@/lib/auto-post/labels";
import { AUTO_SNS_STAGE_A, TARGET_MODES } from "@/lib/auto-post/types";
import { SNS_KEYS } from "@/lib/sns";

// 自動の投稿の画面（feat/auto-post-ui）の、画面の文とメニューの項目
describe("scheduleText", () => {
  const base = { time: "19:00", every_weeks: 1 as const, start: "2026-11-16" };
  it("曜日を ISO の順（月〜日）に並べる", () => {
    expect(scheduleText({ ...base, weekdays: [5, 2] })).toBe("週 2（火・金） 19:00");
  });
  it("7 日すべてで毎週なら「毎日」", () => {
    expect(scheduleText({ ...base, weekdays: [1, 2, 3, 4, 5, 6, 7], time: "12:00" })).toBe("毎日 12:00");
  });
  it("2 週ごと以上は間隔を書く（7 日でも毎日とは言わない）", () => {
    expect(scheduleText({ ...base, weekdays: [3], every_weeks: 2, time: "09:00" })).toBe("2 週ごと 1（水） 09:00");
    expect(scheduleText({ ...base, weekdays: [1, 2, 3, 4, 5, 6, 7], every_weeks: 2 })).toMatch(/^2 週ごと 7/);
  });
});

describe("メニューの「自動の投稿」", () => {
  it("「…」（その他）に出し、/auto 以下で選んでいる印を付ける", () => {
    const item = projectNavItems("p1").find((i) => i.key === "auto");
    expect(item).toMatchObject({ label: "自動投稿", barLabel: "Autopilot", href: "/projects/p1/auto", main: false });
    expect(activeNavKey("auto")).toBe("auto");
  });
});

// 始める画面の「1 何を」のカード（2026-11-18 オーナーの了承した見本）
describe("「何を」のカード", () => {
  const empty = { seriesFormats: [], plainFormats: [], destinations: [], events: 0, pillarNames: [], unusedNotes: 0, unusedPhotoNotes: 0 };
  const f = (id: string, name: string, mode: "ai" | "hand", over: { example?: string; rounds?: number } = {}) => ({
    id,
    name,
    example: over.example ?? "",
    rounds: over.rounds ?? 0,
    hasImage: false,
    hasHeadline: false,
    imageSpec: null,
    fixedBody: false,
    series: { vars: [{ name: "店", mode, instruction: "", unique: false }] },
    bodyVars: ["店"],
    body: "{店}",
    xTags: [],
    sns: [],
  });
  const href = "/projects/p1/formats?back=auto-new";

  it("フォーマットはカード「フォーマットから」1 枚にまとめ、数だけ出す（2026-12-04 オーナーの指示）", () => {
    const cards = kindCards({ ...empty, seriesFormats: [f("a", "AI の形", "ai"), f("h", "自分の形", "hand")], plainFormats: [{ id: "z", name: "毎回同じ" }] }, "p1", href);
    const series = cards.filter((c) => c.choice.kind === "series");
    expect(series).toHaveLength(1);
    expect(series[0]).toMatchObject({ key: "series", title: "フォーマットから", count: "フォーマット 3 つ", off: undefined });
    expect(cards.map((c) => c.key)).toEqual(["series", "notes", "pillars", "events", "product"]);
  });
  it("中の一覧は、名前・変数の形・これまでの本数。変数のない形は編集へ案内する", () => {
    const rows = formatRows({ seriesFormats: [f("a", "映画", "ai", { rounds: 3, example: "連想映画クイズ🎬\nデロリアン・雷\n\nこの映画は？" }), f("h", "限定パン", "hand")], plainFormats: [{ id: "z", name: "定休日" }] }, href);
    expect(rows.map((r) => [r.name, r.mode, r.rounds, r.editHref ?? null])).toEqual([
      ["映画", "ai", 3, null],
      ["限定パン", "hand", 0, null],
      ["定休日", "plain", 0, "/projects/p1/formats?back=auto-new&edit=z"],
    ]);
    expect(rows[0].example).toBe("連想映画クイズ🎬／デロリアン・雷／この映画は？");
    expect(formatsLink("/projects/p1/formats", "new", "choose")).toBe("/projects/p1/formats?new=choose");
  });
  it("はじめから選ぶフォーマット: 1 つだけならそれ、おすすめで始まるときは AI の形の 1 つ目、ほかは選ばない", () => {
    expect(defaultFormatId({ seriesFormats: [f("h", "限定パン", "hand")] }, false)).toBe("h");
    const two = { seriesFormats: [f("h", "限定パン", "hand"), f("a", "映画", "ai")] };
    expect(defaultFormatId(two, true)).toBe("a");
    expect(defaultFormatId(two, false)).toBeUndefined();
    expect(defaultFormatId({ seriesFormats: [] }, true)).toBeUndefined();
  });
  it("材料がなければ選べず、理由と直し方の行き先を出す。お知らせ・季節はいつも選べる", () => {
    const cards = kindCards(empty, "p1", href);
    const off = Object.fromEntries(cards.map((c) => [c.key, c.off?.href ?? null]));
    expect(off).toEqual({
      series: "/projects/p1/formats?back=auto-new&new=choose",
      notes: "/projects/p1/notes",
      pillars: "/projects/p1/plan?open=pillars",
      events: null,
      product: "/projects/p1/edit#destinations",
    });
    expect(cards[0].off?.hrefLabel).toBe("フォーマットをつくる");
  });
  it("メモの数には、使い切ったときの動きを添える", () => {
    const notes = kindCards({ ...empty, unusedNotes: 2, unusedPhotoNotes: 1 }, "p1", "/f").find((c) => c.key === "notes")!;
    expect(notes.count).toBe("まだ使っていないメモ 2 件（写真つき 1）・使い切ったら自動投稿は止まり、お知らせします");
  });
  it("選んだものの鍵は種類だけ（フォーマットはカードの中で選ぶ）", () => {
    expect(choiceKey({ kind: "series", formatId: "f1" })).toBe("series");
    expect(choiceKey({ kind: "notes" })).toBe("notes");
    expect(choiceKey(null)).toBe("");
  });
});

describe("「確かめて送る」だけの SNS の理由", () => {
  it("理由を出す SNS は、送り方が「確かめて送る」だけの SNS と同じ（DB の is_review_sns も X・TikTok・YouTube）", () => {
    for (const s of SNS_KEYS) expect(isReviewOnlySns(s), s).toBe(TARGET_MODES[s].length === 1 && TARGET_MODES[s][0] === "review");
    expect([...REVIEW_ONLY_SNS].sort()).toEqual(["tiktok", "x", "youtube"]);
  });
  it("どの SNS にも 1 行と「?」の説明がある", () => {
    for (const s of REVIEW_ONLY_SNS) {
      expect(REVIEW_REASON_SHORT[s].length).toBeGreaterThan(0);
      expect(REVIEW_REASON_DETAIL[s].length).toBeGreaterThan(REVIEW_REASON_SHORT[s].length);
    }
  });
  it("段階 A で選べないのは TikTok・YouTube（画面の「準備中」の行と合わせる）", () => {
    expect(SNS_KEYS.filter((s) => !AUTO_SNS_STAGE_A.includes(s)).sort()).toEqual(["tiktok", "youtube"]);
  });
});

describe("スマホのメニューと PC の More（2026-11-21 オーナーの指摘「メニューが多すぎて探しづらい」）", () => {
  it("下のタブ・上の帯の 5 つは main。メニューと More は、それ以外をよく使う順に", async () => {
    const { projectNavItems } = await import("@/components/nav/project-nav-items");
    const items = projectNavItems("p1");
    expect(items.filter((i) => i.main).map((i) => i.label)).toEqual(["ホーム", "投稿", "カレンダー", "分析", "AI と相談"]);
    expect(items.filter((i) => i.main).map((i) => i.barLabel)).toEqual(["Home", "Compose", "Calendar", "Analytics", "Ask AI"]);
    expect(items.filter((i) => !i.main).map((i) => i.label)).toEqual(["自動投稿", "下書き", "ネタ帳", "フォーマット", "コメント", "アカウントの方針", "ロードマップ", "短縮リンク", "プロジェクトの設定"]);
  });

  it("スマホのメニューは、タブの 5 つを出さない", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/components/nav/project-mobile-menu.tsx", "utf8")).toContain("projectNavItems(projectId).filter((i) => !i.main)");
  });
});

describe("テストの投稿を 1 回目に使えなかったときの帯（2026-12-04 オーナーの指摘）", () => {
  it("理由の種類だけを URL で受け、知らない値は使わない", () => {
    expect(SAMPLE_FAIL_CODES.every(isSampleFailCode)).toBe(true);
    expect(isSampleFailCode("failed")).toBe(false);
    expect(isSampleFailCode(["changed"])).toBe(false);
  });
  it("なぜ使わなかったかを 1 文で添える", () => {
    expect(sampleFailText("changed")).toBe("テストでつくった投稿は送りません。1 回目は新しくつくります。テストでつくったあとに、設定を変えたためです。");
    expect(sampleFailText("other")).toBe("テストでつくった投稿は送りません。1 回目は新しくつくります。");
    expect(sampleFailText("held")).toContain("再開すると");
  });
  it("1 回目の流れは、確認して送る SNS があるかで変わる", () => {
    expect(firstRunText({ leadHours: 24, review: true })).toBe("1 回目は、送る 24 時間前につくります。「確認待ち」で確認すると送ります。");
    expect(firstRunText({ leadHours: 24, review: false })).toBe("1 回目は、送る 24 時間前につくり、通知でお知らせします。");
  });
});
