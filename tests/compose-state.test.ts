// 投稿をつくるで、前の段で選んだもの・自分で編集していない文面が、本文を直したときにどうなるか（2026-12-05 PM の依頼。通しの確認の 6-8・6-9・7-3）
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { followBody, followBodyAll, followsBody, linkDropped } from "@/lib/posts/link-step";
import { profileLinkLine, withProfileLink } from "@/lib/posts/profile-link";

const line = profileLinkLine({ productType: "shop", url: "https://harunooto.example.com" });
const before = "【連想アーティストクイズ】\n次の 5 つから連想するアーティストは？\n\nhttps://harunooto.example.com";
const after = "連想アーティストクイズ！\n次の 5 つから連想するアーティストは？\n\nhttps://harunooto.example.com";

describe("本文を直すと、自分で編集していない SNS ごとの文面もついてくる（6-9）", () => {
  it("④ の「付ける」で一言を足しただけの Instagram の文面は、本文の直しが入り、一言は残る", () => {
    const ig = withProfileLink(before, line);
    expect(ig).toContain("【連想アーティストクイズ】");
    const next = followBody(ig, before, after);
    expect(next).toBe(withProfileLink(after, line));
    expect(next).toContain("連想アーティストクイズ！");
    expect(next).not.toContain("【");
    expect(next).toContain(line);
    expect(next).not.toContain("https://");
  });

  it("本文をそのまま写しただけの文面（「X だけ文面を変える」を押しただけ）も、本文についてくる", () => {
    expect(followBody(before, before, after)).toBe(after);
  });

  it("利用者が自分で書き換えた文面は、本文とは別のまま（null）", () => {
    const own = withProfileLink(before, line).replace("連想するアーティストは？", "誰でしょう？");
    expect(followBody(own, before, after)).toBeNull();
    expect(followsBody(own, before)).toBe(false);
    expect(followsBody(withProfileLink(before, line), before)).toBe(true);
    expect(followsBody(before, before)).toBe(true);
  });

  it("まとめて直すときは、送り終えた SNS（skip）は変えない。変わらなければ同じものを返す", () => {
    const ig = withProfileLink(before, line);
    const own = "手で書いた X の文面";
    const out = followBodyAll({ instagram: ig, threads: ig, x: own }, before, after, (k) => k === "threads");
    expect(out.instagram).toBe(withProfileLink(after, line));
    expect(out.threads).toBe(ig);
    expect(out.x).toBe(own);
    const same = { x: own };
    expect(followBodyAll(same, before, after)).toBe(same);
  });

  it("本文を全部消してから打ち直しても、一言だけの文面は本文についてくる", () => {
    const ig = withProfileLink(before, line);
    const empty = followBody(ig, before, "")!;
    expect(empty).toBe(line);
    expect(followBody(empty, "", after)).toBe(withProfileLink(after, line));
  });
});

describe("④ で付けた URL が本文の直しで消えたか（① に「リンクを付け直す」を出す。6-8）", () => {
  it("付けた URL が本文にも文面にもなければ消えた。付けていなければ出さない。末尾の / の違いは同じ URL", () => {
    const url = "https://harunooto.example.com";
    expect(linkDropped(url, after, {})).toBe(false);
    expect(linkDropped(url, "連想アーティストクイズ！", {})).toBe(true);
    expect(linkDropped(url, "連想アーティストクイズ！", { threads: `本文\n${url}/` })).toBe(false);
    expect(linkDropped(null, "連想アーティストクイズ！", {})).toBe(false);
  });
});

describe("② で外した送り先は、本文や文面を直しても戻らない（6-8）", () => {
  const src = readFileSync("src/components/posts/compose/use-composer.tsx", "utf8");
  // 関数の中身（次の 2 つ空けた「function」まで）
  const fn = (name: string) => {
    const at = src.indexOf(`function ${name}(`);
    expect(at).toBeGreaterThan(-1);
    const end = src.indexOf("\n  function ", at + 10);
    return src.slice(at, end === -1 ? undefined : end);
  };
  it("送り先を選び直すのは、② のチェック・フォーマットの送り先・「書いた内容を消す」だけ", () => {
    const calls = src.split("setSelected(").length - 1;
    expect(calls).toBe(3);
    expect(fn("toggle")).toContain("setSelected(");
    expect(fn("applyTargets")).toContain("setSelected(");
    expect(fn("resetAll")).toContain("setSelected(");
    expect(src.split("applyTargets(").length - 1).toBe(3);
  });
  it("本文・文面・リンクを変える操作は、送り先を変えない", () => {
    for (const name of ["insertDestination", "removeLink", "switchLink", "removeXUrl", "reattachLink", "applyProfileLink", "pickNote", "applyCheckFix", "restoreDraft"]) {
      const body = fn(name);
      expect(body, name).not.toContain("setSelected");
      expect(body, name).not.toContain("applyTargets");
      expect(body, name).not.toContain("toggle(");
    }
  });
  it("フォーマットを選び直しても、自分で選び直した送り先は上書きしない（ボタンで選べるようにするだけ）", () => {
    expect(fn("pickFormatTargets")).toMatch(/if \(targetsTouched\.current\) return setFormatTargets\(\{[^}]*applied: false \}\);\n\s+applyTargets\(use\);/);
    expect(fn("toggle")).toContain("targetsTouched.current = true;");
  });
});

describe("予約・保存を押したら、書きかけの控えを消す（7-3）", () => {
  const src = readFileSync("src/components/posts/compose/use-composer.tsx", "utf8");
  it("押したときに消し、結果が返るまで控えない。失敗したら控え直す", () => {
    const submit = src.slice(src.indexOf("function submit("), src.indexOf("// 書きかけがあるあいだ"));
    expect(submit.indexOf("clearFormDraft(draftKey)")).toBeGreaterThan(-1);
    expect(submit.indexOf("clearFormDraft(draftKey)")).toBeLessThan(submit.indexOf("savePost("));
    expect(submit).toMatch(/saving\.current = false;\s+setDraftRound/);
    expect(src).toContain("if (!found || found.draft || saving.current) return;");
  });
});
