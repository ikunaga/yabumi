// 分析のファネルの図（src/lib/metrics/funnel.ts）: 段の数字・数字がないときの形・割合・粒の数
import { describe, expect, it, vi } from "vitest";
import { ballScale, ballsReaching, ballStops, buildFunnel, funnelIdleFromQuery, rateText, sumReactions, type FunnelInput } from "@/lib/metrics/funnel";

const v = (thisWeek: number, lastWeek = thisWeek) => ({ thisWeek, lastWeek });
const base: FunnelInput = { days: 7, isApp: true, reactions: null, hasLinks: false, iapUnits: null, activeSubscriptions: null };

describe("段の数字", () => {
  it("全部そろうとき: 用語集と同じ 5 段で、選んだ期間の数を入れる", () => {
    const { stages } = buildFunnel({
      ...base,
      views: v(5000),
      reactions: 320,
      hasLinks: true,
      linkClicks: v(80),
      downloads: { thisWeek: 12, lastWeek: 10, until: "2026-12-05" },
      iapUnits: 3,
      activeSubscriptions: 9,
      followers: v(130, 120),
    });
    expect(stages.map((s) => s.name)).toEqual(["知る", "興味を持つ", "比べる", "行動する", "続ける"]);
    expect(stages.map((s) => s.value)).toEqual([5000, 320, 80, 12, 9]);
    expect(stages[3].notes).toEqual(["ストアの数は遅れて届くので、12/5 までです", "12/5 までの 7 日の課金は 3 件"]);
    // アプリで RevenueCat をつないでいれば、続けるは続いている定期購入
    expect(stages[4].what).toBe("いま続いている定期購入の数");
  });

  it("数字がない段は null で、0 とは別。何をすると出るかを書く", () => {
    const { stages } = buildFunnel(base);
    expect(stages.map((s) => s.value)).toEqual([null, null, null, null, null]);
    expect(stages.map((s) => s.missing)).toEqual(["SNS をつなぐと出ます", "SNS をつなぐと出ます", "投稿に短縮リンクを付けると出ます", "ストアをつなぐと出ます", "SNS をつなぐと出ます"]);
    const zero = buildFunnel({ ...base, views: v(0), reactions: 0, hasLinks: true, linkClicks: v(0) }).stages;
    expect(zero.slice(0, 3).map((s) => s.value)).toEqual([0, 0, 0]);
  });

  it("ダウンロードがまだ届いていなければ「ストアから数がまだ届いていません」", () => {
    expect(buildFunnel({ ...base, downloads: { thisWeek: 0, lastWeek: 0, notArrived: true } }).stages[3]).toMatchObject({ value: null, missing: "ストアから数がまだ届いていません" });
  });

  it("アプリでないときは、行動するは記録した成果、続けるは増えたフォロワー（ストアや課金の言葉は出さない）", () => {
    const { stages } = buildFunnel({ ...base, isApp: false, outcomes: v(4), activeSubscriptions: 9, followers: v(130, 120) });
    expect(stages[3]).toMatchObject({ what: "記録した予約や購入など", value: 4 });
    expect(stages[4]).toMatchObject({ what: "増えたフォロワー", value: 10 });
    expect(JSON.stringify(stages)).not.toMatch(/ストア|課金|ダウンロード/);
    expect(buildFunnel({ ...base, isApp: false }).stages[3].missing).toBe("「手で記録した成果」の欄で記録すると出ます");
  });

  it("フォロワーが減ったときは 0 にして、減った人数を書く。前の記録がなければ出さない", () => {
    expect(buildFunnel({ ...base, followers: v(100, 104) }).stages[4]).toMatchObject({ value: 0, notes: ["この 7 日で、フォロワーが 4 人減りました"] });
    expect(buildFunnel({ ...base, followers: { thisWeek: 100, lastWeek: 100, noPrev: true } }).stages[4]).toMatchObject({ value: null, missing: "SNS をつないで 7 日たつと出ます" });
  });
});

describe("段と段の間の割合", () => {
  it("何に対する何かを両方書く（見られた数に対する反応・反応に対するクリック・クリックに対するダウンロード）。続けるへは出さない", () => {
    const { rates } = buildFunnel({ ...base, views: v(5000), reactions: 250, hasLinks: true, linkClicks: v(50), downloads: v(10), activeSubscriptions: 3 });
    expect(rates.map(rateText)).toEqual(["見られた数に対する反応 5%", "反応に対するクリック 20%", "クリックに対するダウンロード 20%"]);
  });

  it("興味を持つの数字がなければ、見られた数に対するクリックにする。上の段が 0 なら出さない", () => {
    expect(buildFunnel({ ...base, views: v(4000), hasLinks: true, linkClicks: v(84) }).rates.map(rateText)).toEqual(["見られた数に対するクリック 2.1%"]);
    expect(buildFunnel({ ...base, views: v(0), hasLinks: true, linkClicks: v(3) }).rates).toEqual([]);
  });

  it("下の段のほうが多ければ、率は出さずにそう書く", () => {
    const [r] = buildFunnel({ ...base, hasLinks: true, linkClicks: v(5), downloads: v(40) }).rates;
    expect(r).toMatchObject({ label: "クリックに対するダウンロード", pct: null });
    expect(rateText(r)).toBe("ダウンロードがクリックより多いので、率は出しません");
  });
});

describe("粒の数", () => {
  it("件数を縮めた見た目の量（0 は 0 個、60 と 14 で差が見える、最大 24 個）", () => {
    expect([0, 1, 14, 60, 280, 1e9].map(ballScale)).toEqual([0, 2, 5, 8, 14, 24]);
  });

  it("段ごとの件数だけから決める。下の段が上の段より多くてもよい。数字のない段は通り抜けて、そこでは止まらない", () => {
    const { stages } = buildFunnel({ ...base, views: v(999), hasLinks: true, linkClicks: v(9), downloads: v(40) });
    // 知る 22・興味を持つ（なし）・比べる 4・行動する 7・続ける（なし）
    expect(ballsReaching(stages)).toEqual([22, 0, 4, 7, 0]);
    const stops = ballStops(stages);
    expect([0, 1, 2, 3, 4].map((k) => stops.filter((x) => x === k).length)).toEqual([22, 0, 4, 7, 0]);
  });

  it("上の段が 0 でも、下の段に数があれば粒が止まる。0 の段は止まらない。1 でも 1 つは止まる（2026-12-06 本番で粒が出なかった形）", () => {
    // 本番: 知る 0・興味を持つ 0・比べる 9・行動する 0・続ける 1
    const { stages } = buildFunnel({ ...base, views: v(0), reactions: 0, hasLinks: true, linkClicks: v(9), downloads: { thisWeek: 0, lastWeek: 0, until: "2026-11-27" }, activeSubscriptions: 1 });
    expect(stages.map((s) => s.value)).toEqual([0, 0, 9, 0, 1]);
    const reach = ballsReaching(stages);
    expect(reach[0]).toBe(0);
    expect(reach[1]).toBe(0);
    expect(reach[2]).toBeGreaterThan(0);
    expect(reach[3]).toBe(0);
    expect(reach[4]).toBeGreaterThanOrEqual(1);
    expect(ballStops(stages).length).toBe(reach[2] + reach[4]);
    // 割合は、上の段が 0 なら出さない（0 で割らない）。クリック 9 → ダウンロード 0 は 0%
    expect(buildFunnel({ ...base, views: v(0), reactions: 0, hasLinks: true, linkClicks: v(9), downloads: { thisWeek: 0, lastWeek: 0, until: "2026-11-27" } }).rates.map(rateText)).toEqual([
      "クリックに対するダウンロード 0%",
    ]);
  });

  it("全部ないときは粒を出さない", () => {
    expect(ballStops(buildFunnel(base).stages)).toEqual([]);
  });
});

describe("反応の合計", () => {
  it("いいね・返信・リポスト・引用・シェア・保存と手で入れた反応を足す。合計の interactions や閲覧数は足さない。1 つもなければ null", () => {
    expect(
      sumReactions(
        [
          { likes: 10, replies: 2, views: 500, interactions: 99 },
          { reposts: 1, saves: 3, quotes: 1, shares: 2 },
        ],
        [4],
      ),
    ).toBe(23);
    expect(sumReactions([{ views: 500 }], [])).toBeNull();
    expect(sumReactions([], [])).toBeNull();
    expect(sumReactions([{ likes: 0 }], [])).toBe(0);
  });
});

// 落ち切ったあとの動きの案の切り替え（見比べ用。開発のときだけ。オーナーが選んだら消す）
describe("落ち切ったあとの動きの案", () => {
  it("開発では ?funnel_idle で選べる。知らない値・配列は無視する", () => {
    expect(funnelIdleFromQuery("shine")).toBe("shine");
    expect(funnelIdleFromQuery("none")).toBe("none");
    expect(funnelIdleFromQuery("sparkle")).toBeUndefined();
    expect(funnelIdleFromQuery(["float", "shine"])).toBeUndefined();
    expect(funnelIdleFromQuery(undefined)).toBeUndefined();
  });

  it("本番では切り替えない", () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      expect(funnelIdleFromQuery("shine")).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
