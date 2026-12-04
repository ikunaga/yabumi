// フォーマットの変数の名前を変える・カードで追加する（2026-12-04 オーナーの指摘。docs/design/format-series.md の 1.4）
import { describe, expect, it } from "vitest";
import { addRename, cleanSeries, rekeyValues, renamePairs, renameToken, seriesProblem, varNameProblem, varProblem, type FormatSeries } from "@/lib/post-formats/series";

describe("renameToken（本文・絵の説明・指示の {古い名前} を置き換える）", () => {
  it("{古い名前} だけを置き換え、ほかの変数や、名前を含む別の言葉は変えない", () => {
    expect(renameToken("今日の{音楽}と{音楽家}。{ 音楽 }", "音楽", "曲")).toBe("今日の{曲}と{音楽家}。{曲}");
    expect(renameToken("音楽の話", "音楽", "曲")).toBe("音楽の話");
  });
});

describe("addRename（開いたときの名前 → いまの名前にまとめる）", () => {
  it("a → b → c は a → c。元に戻したら組を消す", () => {
    expect(addRename(addRename({}, "a", "b"), "b", "c")).toEqual({ a: "c" });
    expect(addRename(addRename({}, "a", "b"), "b", "a")).toEqual({});
  });
  it("2 つの名前の入れ替え（a → x、b → a、x → b）は a → b と b → a", () => {
    const r = addRename(addRename(addRename({}, "a", "x"), "b", "a"), "x", "b");
    expect(r).toEqual({ a: "b", b: "a" });
    expect(renamePairs(r)).toEqual([
      { from: "a", to: "b" },
      { from: "b", to: "a" },
    ]);
  });
  it("送るのは、開いたときにあった変数で、保存したあとも残る名前だけ", () => {
    // 足したばかりの「新」を「ヒント」に変えた・「旧」を「消す」に変えてから削除した
    const r = addRename(addRename(addRename({}, "映画", "作品"), "新", "ヒント"), "旧", "消す");
    expect(renamePairs(r, { before: ["映画", "旧"], after: ["作品", "ヒント"] })).toEqual([{ from: "映画", to: "作品" }]);
  });
});

describe("rekeyValues（記録の言葉のキーの付け替え。DB の rekey_format_var_object と同じ）", () => {
  it("入れ替えても、どちらの言葉も失わない", () => {
    expect(rekeyValues({ a: "1", b: "2", c: "3" }, { a: "b", b: "a" })).toEqual({ a: "2", b: "1", c: "3" });
  });
  it("付け替えた先が、付け替えない元のキーと重なったら、付け替えたほうを残す", () => {
    expect(rekeyValues({ a: "古い a", b: "前の b" }, { a: "b" })).toEqual({ b: "古い a" });
  });
});

describe("varNameProblem（カードの名前の欄）", () => {
  it("空・{ }・長すぎ・同じ名前を、それぞれの文で知らせる", () => {
    expect(varNameProblem("", [])).toBe("変数の名前を入れてください。");
    expect(varNameProblem("  ", [])).toBe("変数の名前を入れてください。");
    expect(varNameProblem("{作品}", [])).toBe("名前に { } は入れられません。");
    expect(varNameProblem("あ".repeat(13), [])).toBe("名前は 12 字までです。");
    expect(varNameProblem("映画", ["映画"])).toBe("同じ名前の変数があります。");
    expect(varNameProblem("映画", ["音楽"])).toBeNull();
  });
});

describe("varProblem（そのカードの AI への指示の問題）", () => {
  const s = (vars: FormatSeries["vars"]): FormatSeries => ({ vars });
  it("ない変数・自分自身・おたがいを、そのカードの文で知らせる", () => {
    expect(varProblem(s([{ name: "映画", mode: "ai", instruction: "{作品}に近い映画", unique: false }]), "映画")).toBe("{作品} という変数はありません。変数を追加するか、指示から削除してください。");
    expect(varProblem(s([{ name: "映画", mode: "ai", instruction: "{映画}", unique: false }]), "映画")).toContain("自身は使えません");
    const cyc = s([
      { name: "a", mode: "ai", instruction: "{b}", unique: false },
      { name: "b", mode: "ai", instruction: "{a}", unique: false },
    ]);
    expect(varProblem(cyc, "a")).toContain("おたがいの指示");
    expect(seriesProblem(cyc)).toContain("{a} の変数:");
  });
  it("自分で入れる変数を指示に使うのは、いままでどおり使える", () => {
    const ok = s([
      { name: "答え方", mode: "hand", instruction: "", unique: false },
      { name: "映画", mode: "ai", instruction: "{答え方}に合う映画", unique: false },
    ]);
    expect(varProblem(ok, "映画")).toBeNull();
    expect(seriesProblem(ok)).toBeNull();
  });
});

describe("cleanSeries の keepUnplaced（編集の画面）", () => {
  it("どこにも書いていない「自分で入れる」変数を、編集の画面では残し、保存では捨てる", () => {
    const raw = { vars: [{ name: "作品名", mode: "hand", instruction: "", unique: false }] };
    expect(cleanSeries(raw, { body: "本文" }, { keepUnplaced: true }).vars.map((v) => v.name)).toEqual(["作品名"]);
    expect(cleanSeries(raw, { body: "本文" }).vars).toEqual([]);
  });
});

describe("renameFormatVars（付け替えに失敗したとき）", () => {
  it("DB の関数が失敗したら、保存はできていることと、もう一度押すことを伝える。組がなければ呼ばない。合わない組は送らない", async () => {
    const { renameFormatVars, RENAME_FAILED } = await import("@/lib/post-formats/store");
    const calls: unknown[] = [];
    const db = (error: unknown) => ({ rpc: async (...a: unknown[]) => (calls.push(a), { error }) }) as never;
    await expect(renameFormatVars(db({ code: "XX000", message: "boom" }), "f", [{ from: "映画", to: "作品" }])).rejects.toThrow(RENAME_FAILED);
    expect(RENAME_FAILED).toContain("フォーマットは保存しました");
    await renameFormatVars(db(null), "f", []);
    expect(calls).toHaveLength(1);
    await expect(renameFormatVars(db(null), "f", [{ from: "{映画}", to: "作品" }])).rejects.toThrow("入力の形式");
    await expect(renameFormatVars(db(null), "f", [{ from: " 映画", to: "作品" }])).rejects.toThrow("入力の形式");
    expect(calls).toHaveLength(1);
  });
});
