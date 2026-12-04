// フォーマットの送り先の SNS（docs/design/post-formats.md の 12）: 読み方・編集の欄に出す SNS・使えるものと外したものの分け方
import { describe, expect, it } from "vitest";
import { formatInputSchema, readFormatSns } from "@/lib/post-formats/schema";
import { formatSns, formatSnsChoices, snsNames, snsSummary } from "@/lib/post-formats/targets";

describe("フォーマットの送り先", () => {
  it("知らない名前と重なりを捨て、SNS の順にそろえる。配列でなければ空", () => {
    expect(readFormatSns(["instagram", "x", "x", "line"])).toEqual(["x", "instagram"]);
    expect(readFormatSns(null)).toEqual([]);
    expect(readFormatSns("x")).toEqual([]);
    expect(formatInputSchema.parse({ name: "a", body: "{b}", sns: ["note", "threads"] }).sns).toEqual(["threads", "note"]);
    expect(formatInputSchema.parse({ name: "a", body: "{b}" }).sns).toEqual([]);
  });

  it("編集の欄には、つないだ SNS・note・Substack と、いま選んでいる SNS（あとで外したもの）を出す", () => {
    expect(formatSnsChoices(["threads"], [])).toEqual(["threads", "note", "substack"]);
    expect(formatSnsChoices(["threads"], ["x"])).toEqual(["x", "threads", "note", "substack"]);
  });

  it("使える SNS と、使えないので外した SNS に分ける", () => {
    expect(formatSns(["instagram", "x", "note"], ["threads", "instagram", "note", "substack"])).toEqual({ use: ["instagram", "note"], dropped: ["x"] });
    expect(formatSns([], ["x"])).toEqual({ use: [], dropped: [] });
    expect(snsNames(["threads", "instagram"])).toBe("Threads・Instagram");
    expect(snsSummary(["threads", "instagram"])).toBe("送り先は Threads と Instagram");
    expect(snsSummary(["x", "threads", "instagram"])).toBe("送り先は X、Threads と Instagram");
    expect(snsSummary(["note"])).toBe("送り先は note");
  });
});
