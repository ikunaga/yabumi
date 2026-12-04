// 投稿をつくるの ④ リンク設定の決まり（src/lib/posts/link-step.ts。docs/design/compose-steps.md の 12.）
import { describe, expect, it } from "vitest";
import { currentLinkUrl, initialShortLinks, linkChoices, linkRows, replaceUrl, withoutUrl } from "@/lib/posts/link-step";
import { withDestinationUrl } from "@/lib/posts/profile-link";
import { shortLinkShownText } from "@/lib/links/rules";
import { xMonthYen, xPostYen } from "@/lib/sns/x/pricing";

const SHOP = "https://shop.example.com/item";
const BOOK = "https://book.example.com/";

describe("currentLinkUrl（いま付いているリンク）", () => {
  it("本文の最初の URL。本文になければ SNS ごとの文面から。どこにもなければ null", () => {
    expect(currentLinkUrl(`新作です\n\n${SHOP}`, {})).toBe(SHOP);
    expect(currentLinkUrl("新作です", { threads: `新作\n${BOOK}` })).toBe(BOOK);
    expect(currentLinkUrl("新作です", { x: "新作" })).toBeNull();
  });
});

describe("linkChoices（リンク先を選ぶ欄）", () => {
  const dests = [
    { kind: "shop" as const, url: SHOP, label: "オンラインショップ" },
    { kind: "booking" as const, url: BOOK },
  ];
  it("登録したリンク先を並べる。名前がなければ URL", () => {
    expect(linkChoices(dests, SHOP).map((x) => x.label)).toEqual(["オンラインショップ", BOOK]);
  });
  it("本文に登録していない URL があれば、「本文の URL」として先頭に足す", () => {
    expect(linkChoices(dests, "https://other.example.com/")[0]).toEqual({ url: "https://other.example.com/", label: "本文の URL", registered: false });
    expect(linkChoices([], null)).toEqual([]);
  });
});

describe("withoutUrl・replaceUrl（付ける・選び直す）", () => {
  it("入れたリンクを切ると、入れる前の本文に戻る", () => {
    // ハッシュタグの行の前は、1 行空けたまま残す
    expect(withoutUrl(withDestinationUrl("金曜に焼きます\n#パン", SHOP), SHOP)).toBe("金曜に焼きます\n\n#パン");
    expect(withoutUrl(withDestinationUrl("金曜に焼きます", SHOP), SHOP)).toBe("金曜に焼きます");
  });
  it("「ご予約はこちら：」の行は URL と一緒に消し、文中の URL は語だけを残す。ほかの URL は残す", () => {
    expect(withoutUrl(`金曜に焼きます\nご予約はこちら：\n${BOOK}\n${SHOP}`, BOOK)).toBe(`金曜に焼きます\n${SHOP}`);
    expect(withoutUrl(`詳しくは ${SHOP} を見てください`, SHOP)).toBe("詳しくは を見てください");
  });
  it("選び直すと、URL だけを入れ替える", () => {
    expect(replaceUrl(`新作です\n\n${SHOP}`, SHOP, BOOK)).toBe(`新作です\n\n${BOOK}`);
  });
});

describe("linkRows（SNS ごとの行）", () => {
  const withUrl = `新作です\n\n${SHOP}`;
  it("X は URL の有無とプロフィールへの案内で分ける", () => {
    expect(linkRows([{ sns: "x", text: withUrl }], true)).toEqual([{ sns: "x", kind: "x_url" }]);
    expect(linkRows([{ sns: "x", text: "新作です\n\n▶︎ ご購入はプロフィールのリンクから" }], true)).toEqual([{ sns: "x", kind: "x_profile" }]);
    expect(linkRows([{ sns: "x", text: "新作です" }], true)).toEqual([{ sns: "x", kind: "x_none" }]);
  });
  it("Threads・Facebook は短縮リンク。Instagram は URL を押せない。note は手動", () => {
    const rows = linkRows(
      [
        { sns: "threads", text: withUrl },
        { sns: "facebook", text: withUrl },
        { sns: "instagram", text: withUrl },
        { sns: "note", text: withUrl },
      ],
      true,
    );
    expect(rows.map((r) => r.kind)).toEqual(["short", "short", "ig_url", "manual"]);
    expect(linkRows([{ sns: "instagram", text: "新作です\n▶︎ ご購入はプロフィールのリンクから" }], true)[0].kind).toBe("ig_line");
    expect(linkRows([{ sns: "instagram", text: "新作です" }], true)[0].kind).toBe("ig_none");
    expect(linkRows([{ sns: "threads", text: "新作です" }], true)[0].kind).toBe("none");
  });
  it("前に短縮リンクをオフで保存した投稿は、そのまま URL を入れる行になる", () => {
    expect(linkRows([{ sns: "threads", text: withUrl }], false)[0].kind).toBe("raw");
  });
});

describe("短縮リンクの値（切り替えをなくしたあと）", () => {
  it("新しい投稿はオン。前にオフで保存した投稿はオフのまま", () => {
    expect(initialShortLinks(undefined)).toBe(true);
    expect(initialShortLinks(true)).toBe(true);
    expect(initialShortLinks(false)).toBe(false);
  });
  it("オフのまま送ると、本文の URL を置き換えない", () => {
    const text = `新作です\n\n${SHOP}`;
    expect(shortLinkShownText(text, "threads", { enabled: initialShortLinks(false), base: "https://yabumi.example.com" })).toBe(text);
  });
});

describe("xPostYen（X の 1 本の費用。自動投稿の画面と同じ数）", () => {
  it("URL つきは約 31 円、なしは約 2.3 円", () => {
    expect(xPostYen(true)).toBe("31");
    expect(xPostYen(false)).toBe("2.3");
    // 用語集の例: 1 本の円 × 30 本（読む人の計算と合う）
    expect(xMonthYen(30, true)).toBe(930);
    expect(xMonthYen(30, false)).toBe(70);
  });
});
