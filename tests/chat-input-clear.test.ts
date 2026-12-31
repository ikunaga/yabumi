// 会話の画面の入力欄: 送ったらすぐ空にし（返事を待つ間に、送った文が入力欄に残らない）、送れなかったら文を戻す（2026-12-31 オーナーの報告）。
// 3 つの会話の画面（方針の相談・AI と相談・使い方の質問）の作りを読んで確かめる
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { draftAfterFailure } from "@/lib/chat/draft";

const read = (p: string) => readFileSync(p, "utf8");
// 関数 name の中身（次の、同じ深さの "\n  function " まで）
function body(src: string, name: string) {
  const i = src.indexOf(`function ${name}(`);
  expect(i, `${name} がない`).toBeGreaterThan(-1);
  const rest = src.slice(i + 1);
  const j = rest.search(/\n {2}(async )?function |\n {2}\/\/ |\n {2}useEffect\(|\n {2}return \(/);
  return rest.slice(0, j === -1 ? undefined : j);
}

describe("送れなかったときに入力欄へ戻す文", () => {
  it("入力欄が空なら送った文を戻し、待つ間に新しく書いた文があれば、そちらを残す", () => {
    expect(draftAfterFailure("月曜の投稿は？", "")).toBe("月曜の投稿は？");
    expect(draftAfterFailure("月曜の投稿は？", "  \n")).toBe("月曜の投稿は？");
    expect(draftAfterFailure("月曜の投稿は？", "火曜は？")).toBe("火曜は？");
  });
});

describe.each([
  ["方針の相談", "src/components/plan/plan-coach-chat.tsx"],
  ["AI と相談", "src/components/ai/consult-chat.tsx"],
])("%s の入力欄", (_, path) => {
  const src = read(path);
  const send = body(src, "send");

  it("送ったらすぐ空にする（返事を待つ前）", () => {
    const clear = send.indexOf('setText("")');
    const wait = send.indexOf("await callAction");
    expect(clear, "送ったときに入力欄を空にしていない").toBeGreaterThan(-1);
    expect(clear).toBeLessThan(wait);
  });

  it("返事のあとに、もう一度空にしない（待つ間に書いた続きを消さない）", () => {
    expect(send.slice(send.indexOf("await callAction")).includes('setText("")')).toBe(false);
  });

  it("送れなかったら（通信の失敗・断られたとき）、送った文を入力欄へ戻す", () => {
    expect(send).toMatch(/draftAfterFailure\(input\.text, cur\)/);
    // 通信の失敗（!r.ok）と、断られたとき（!res.ok）の 2 か所で戻す
    expect(send.match(/restore\(\);/g)?.length ?? 0).toBe(2);
  });

  it("日本語の変換中の ⌘ / Ctrl + Enter では送らない（変換の確定と区別する）", () => {
    expect(src).toMatch(/isComposing/);
  });
});

describe("使い方の質問の入力欄", () => {
  const src = read("src/components/help/help-chat.tsx");
  const ask = body(src, "ask");
  it("送ったらすぐ空にし、送れなかったら質問を戻す", () => {
    expect(ask.indexOf('setQuestion("")')).toBeGreaterThan(-1);
    expect(ask.indexOf('setQuestion("")')).toBeLessThan(ask.indexOf("await fetch"));
    expect(ask.match(/draftAfterFailure\(/g)?.length ?? 0).toBeGreaterThanOrEqual(1);
  });
});
