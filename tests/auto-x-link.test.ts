// 自動投稿の X のリンクの字数と、シリーズの変数の字数（2026-11-30。src/lib/auto-post/x-link.ts・series-length.ts・series-round.ts、
// src/lib/ai/format-round-ai.ts の screenRoundProposals・roundLengthText、engine.ts の stripUrls）。AI は呼ばない
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { roundLengthText, screenRoundProposals, type CallFormatRound } from "@/lib/ai/format-round-ai";
import { stripUrls } from "@/lib/auto-post/engine";
import { xLinkNoRoomText, xLinkTargetText } from "@/lib/auto-post/labels";
import { seriesLength } from "@/lib/auto-post/series-length";
import { proposeRound, retryNote } from "@/lib/auto-post/series-round";
import { linkSuffixes, X_LINK_RESERVE, xLinkSuffix } from "@/lib/auto-post/x-link";
import { normalizePlan } from "@/lib/plan/schema";
import { displayLength } from "@/lib/sns";

const LINK = xLinkSuffix("https://pan.example.com/a/very/long/path?with=query");

describe("X のリンクの字数", () => {
  it("改行と URL で 12 字（URL の長さによらない）", () => {
    expect(X_LINK_RESERVE).toBe(12);
    expect(displayLength("x", `あ${LINK}`) - displayLength("x", "あ")).toBe(12);
  });

  it("付けるのは X だけ。リンク先がなければ付けない", () => {
    const t = { url: "https://pan.example.com/", label: "お店", source: "profile" as const };
    expect(linkSuffixes(["x", "threads"], t)).toEqual({ x: "\nhttps://pan.example.com/" });
    expect(linkSuffixes(["threads"], t)).toEqual({});
    expect(linkSuffixes(["x"], null)).toEqual({});
  });

  it("画面に出すリンク先の文", () => {
    expect(xLinkTargetText({ label: "お店のページ", source: "profile" })).toBe("リンク先は「お店のページ」です。「短縮リンク」で X のプロフィール用に作ったものと同じです。");
    expect(xLinkTargetText({ label: "予約", source: "destination" })).toBe("リンク先は「予約」です。「プロジェクトの設定」で入れたリンク先の、いちばん上のものです。");
    expect(xLinkNoRoomText(3)).toContain("あと 3 字以上短く");
  });
});

describe("stripUrls（X の本文から URL を外す）", () => {
  it("URL と、空になった行・重なった空白を詰める", () => {
    expect(stripUrls("お店のページはこちら https://pan.example.com/shop です")).toBe("お店のページはこちら です");
    expect(stripUrls("焼き上がりは 11 時\nhttps://pan.example.com/\n\n\nまたね")).toBe("焼き上がりは 11 時\n\nまたね");
    expect(stripUrls("URL なし")).toBe("URL なし");
  });
});

describe("seriesLength（シリーズの送る文の字数）", () => {
  const body = `${"あ".repeat(100)}\n{キーワード}`;
  it("固定の文・タグの行・リンクで数え、変数を入れたときにこえる字数を出す", () => {
    const len = seriesLength(body, ["x"], () => [], { x: LINK }, {})!;
    expect(len).toMatchObject({ sns: "x", max: 140, link: true });
    // 本文 100 + リンク 12（変数が空だと、その前の改行は末尾の空白として落ちる）
    expect(len.fixedLength).toBe(112);
    expect(len.overBy({ キーワード: "い".repeat(27) })).toBe(0);
    expect(len.overBy({ キーワード: "い".repeat(40) })).toBe(13);
    // リンクがなければ 12 字ぶん余る
    expect(seriesLength(body, ["x"], () => [], {}, {})!.overBy({ キーワード: "い".repeat(39) })).toBe(0);
  });

  it("タグの行と、毎回同じ言葉の変数も数える。いちばん余りの少ない SNS で見る", () => {
    const b = "{答え方}で答えてね\n{キーワード}";
    const len = seriesLength(b, ["threads", "x"], (s) => (s === "x" ? ["映画クイズ"] : []), { x: LINK }, { 答え方: "リプ" })!;
    expect(len.sns).toBe("x");
    expect(len.fixedLength).toBe(displayLength("x", `リプで答えてね\n${LINK}\n\n#映画クイズ`));
  });

  it("上限のない SNS だけなら数えない", () => {
    expect(seriesLength(body, ["facebook"], () => [], {}, {})).toBeUndefined();
  });
});

describe("案の選別と作り直し（字数）", () => {
  const series = { vars: [{ name: "キーワード", mode: "ai" as const, instruction: "短い言葉", unique: true }] };
  const out = (...texts: string[]) => ({ proposals: texts.map((text) => ({ values: [{ name: "キーワード", text }], checks: [] })) });
  const overBy = (v: Record<string, string>) => Math.max(0, [...v.キーワード].length - 10);

  it("こえる案は too_long で捨て、long に残す", () => {
    const r = screenRoundProposals(out("あ".repeat(15), "みじかい"), { series }, new Set(), {}, overBy);
    expect(r.proposals.map((p) => p.values.キーワード)).toEqual(["みじかい"]);
    expect(r.dropped).toEqual([{ reason: "too_long", title: "あ".repeat(15), got: 5 }]);
    expect(r.long).toHaveLength(1);
    // overBy がなければ数えない（投稿をつくるの「次の回」は今までどおり）
    expect(screenRoundProposals(out("あ".repeat(15)), { series }, new Set()).proposals).toHaveLength(1);
  });

  it("作り直しの文と、字数の段", () => {
    expect(retryNote("end_turn", [{ reason: "too_long", title: "長い案", got: 5 }])).toBe("- 「長い案」は、変数を入れると字数の上限を 5 字こえます。もっと短い言葉にしてください");
    const text = roundLengthText({ label: "X", max: 140, fixedLength: 113, link: true, x: true });
    expect(text).toContain("上限 140 字");
    expect(text).toContain("最後の行に付くリンクとタグの行を含む");
    expect(text).toContain("合わせて 27 字まで");
    expect(text).toContain("半角の英数字");
  });

  const usage = { inputTokens: 100, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 50 };
  const reply = (...texts: string[]) => ({ output: out(...texts), stopReason: "end_turn", model: "claude-opus-5-5", usage }) as Awaited<ReturnType<CallFormatRound>>;
  const input = {
    project: { name: "映画の話", description: null, targetAudience: null, productType: null },
    plan: normalizePlan(undefined, ""),
    format: { name: "クイズ", body: "{キーワード}", series, image: null },
    rounds: [],
    fixed: {},
    used: new Set<string>(),
    length: { sns: "x" as const, max: 140, fixedLength: 130, link: true, overBy },
  };

  it("字数を AI に伝え、こえたら作り直す", async () => {
    const call = vi.fn<CallFormatRound>().mockResolvedValueOnce(reply("あ".repeat(15))).mockResolvedValueOnce(reply("みじかい"));
    const r = await proposeRound(input, call);
    expect(r).toMatchObject({ ok: true, proposal: { values: { キーワード: "みじかい" } } });
    expect(r.ok && r.overBy).toBeFalsy();
    expect(JSON.stringify(call.mock.calls[0][0].messages)).toContain("合わせて 10 字まで");
    expect(JSON.stringify(call.mock.calls[1][0].messages)).toContain("5 字こえます");
  });

  it("最後まで収まらなければ、いちばん短い案と、こえた字数を返す", async () => {
    const call = vi.fn<CallFormatRound>().mockResolvedValueOnce(reply("あ".repeat(15))).mockResolvedValueOnce(reply("い".repeat(12))).mockResolvedValueOnce(reply("う".repeat(20)));
    const r = await proposeRound(input, call);
    expect(call).toHaveBeenCalledTimes(3);
    expect(r).toMatchObject({ ok: true, proposal: { values: { キーワード: "い".repeat(12) } }, overBy: 2 });
  });
});
