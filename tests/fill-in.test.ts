// 予約・送る前の【】の確かめ（src/lib/posts/fill-in.ts。2026-12-05 通しの確認 6-7）:
// フォーマットで埋めなかった変数は止める・AI の文の【】は止める・自分で書いた【】とフォーマットの決まった文の【】は通す
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fillFormat } from "@/lib/post-formats/schema";
import { fillInMessage, fillInProblem, formatBracketAllow, hasAddedBrackets, leftBrackets } from "@/lib/posts/fill-in";

const QUIZ = "【連想アーティストクイズ】\nヒント: {ヒント}\n答えは明日！";

describe("【】の確かめ", () => {
  it("フォーマットの決まった文の【見出し】は、AI の文をもとにしていても通す", () => {
    const text = fillFormat(QUIZ, { ヒント: "夏・湘南" });
    expect(fillInProblem(text, { formatBody: QUIZ, origin: "ai" })).toBeNull();
    expect(fillInProblem(text, { formatBody: QUIZ, origin: "self" })).toBeNull();
  });

  it("埋めなかった変数（【ヒント】）は、自分で書いた本文でも止める", () => {
    const text = fillFormat(QUIZ, {});
    expect(text).toContain("【ヒント】");
    expect(fillInProblem(text, { formatBody: QUIZ, origin: "self" })).toEqual({ segment: "【ヒント】", kind: "slot" });
    expect(fillInProblem(text, { formatBody: QUIZ, origin: null })).toEqual({ segment: "【ヒント】", kind: "slot" });
  });

  it("AI の文をもとにした本文の【その子の様子】は止める。自分で書いた【新商品】は止めない", () => {
    expect(fillInProblem("書き上げたときは【その子の様子】でした。", { formatBody: null, origin: "ai" })).toEqual({ segment: "【その子の様子】", kind: "ai" });
    expect(fillInProblem("【新商品】栗のタルト", { formatBody: null, origin: "self" })).toBeNull();
    // 前からある投稿（だれが書いたか記録がない）は、自分で書いたものとして扱う
    expect(fillInProblem("【新商品】栗のタルト", { formatBody: null, origin: null })).toBeNull();
    // フォーマットを使っていても、決まった文にない【】は、AI の文なら止める
    expect(fillInProblem(`${fillFormat(QUIZ, { ヒント: "夏" })}\n【作品名】`, { formatBody: QUIZ, origin: "ai" })).toEqual({ segment: "【作品名】", kind: "ai" });
  });

  it("【】の中に変数があるフォーマット（【{作品}】）は、言葉が入っていれば通す。埋めていなければ止める", () => {
    const body = "【{作品}】の名場面クイズ";
    expect(fillInProblem(fillFormat(body, { 作品: "ローマの休日" }), { formatBody: body, origin: "ai" })).toBeNull();
    expect(fillInProblem(fillFormat(body, {}), { formatBody: body, origin: "ai" })).toEqual({ segment: "【作品】", kind: "slot" });
    const allow = formatBracketAllow(body);
    expect(allow("【ローマの休日】")).toBe(true);
    expect(allow("【】")).toBe(false);
  });

  it("対になっていない【 か 】だけが残っても、AI の文なら止める", () => {
    expect(leftBrackets("ここは【あとで書く", new Set())).toEqual(["【"]);
    expect(hasAddedBrackets("【見出し】だけ", new Set(["【見出し】"]))).toBe(false);
    expect(fillInProblem("ここは【あとで書く", { formatBody: null, origin: "ai" })).toEqual({ segment: "【", kind: "ai" });
  });

  it("止める文は、どこの【】か・理由・直し方を書く（① 書くの本文の欄の下に出す）", () => {
    expect(fillInMessage("本文", { segment: "【ヒント】", kind: "slot" })).toBe("本文の【ヒント】は、言葉を入れていない変数です。【ヒント】を、ヒントの言葉に書き換えてください。");
    expect(fillInMessage("Threads 用の文面", { segment: "【その子の様子】", kind: "ai" })).toBe("Threads 用の文面の【その子の様子】は、AI が空けておいたところです。【】も消して、自分の言葉に書き換えてください。");
    expect(fillInMessage("本文", { segment: "【", kind: "ai" })).toBe("本文に【】が残っていると、予約・送信できません。【】の中を書き換えて、【】も消してください。");
  });

  it("予約・送るの確かめは、この共通の関数を使う（自動投稿の確かめも同じ関数）", () => {
    const actions = readFileSync(new URL("../src/lib/posts/actions.ts", import.meta.url), "utf8");
    expect(actions).toContain("fillInProblem(text, fillIn)");
    expect(actions).not.toContain("needsFillIn(");
    const checks = readFileSync(new URL("../src/lib/auto-post/checks.ts", import.meta.url), "utf8");
    expect(checks).toContain('from "@/lib/posts/fill-in"');
  });
});
