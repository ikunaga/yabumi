// 分析のファネルの図（src/lib/metrics/funnel.ts）: 段の数字・数字がないときの形・割合・粒の数
import { describe, expect, it } from "vitest";
import { ballScale, ballsReaching, ballsScaledDown, ballStops, buildFunnel, packBalls, rateText, sumReactions, type FunnelInput } from "@/lib/metrics/funnel";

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
  it("30 以下は件数と同じ数。30 をこえたら 30〜40 個に縮める（2026-12-07 オーナーの指摘: 9 に粒 4 つ・2 に粒 3 つ・1 に粒 2 つ）", () => {
    expect([0, 1, 2, 9, 30].map(ballScale)).toEqual([0, 1, 2, 9, 30]);
    expect([31, 280, 4700, 1e9].map(ballScale)).toEqual([30, 35, 40, 40]);
  });

  it("件数より多くはせず、件数が多いほど粒も多いか同じ（段の間で順番が逆にならない）。最大 40 個", () => {
    let prev = 0;
    for (let n = 1; n <= 20000; n++) {
      const b = ballScale(n);
      expect(b).toBeLessThanOrEqual(n);
      expect(b).toBeGreaterThanOrEqual(prev);
      expect(b).toBeLessThanOrEqual(40);
      prev = b;
    }
  });

  it("縮めた段が 1 つでもあるときだけ、注記を出す", () => {
    expect(ballsScaledDown(buildFunnel({ ...base, views: v(30), hasLinks: true, linkClicks: v(9), activeSubscriptions: 1 }).stages)).toBe(false);
    expect(ballsScaledDown(buildFunnel({ ...base, views: v(31), hasLinks: true, linkClicks: v(9) }).stages)).toBe(true);
    expect(ballsScaledDown(buildFunnel({ ...base, views: v(4700), hasLinks: true, linkClicks: v(9) }).stages)).toBe(true);
    expect(ballsScaledDown(buildFunnel(base).stages)).toBe(false);
  });

  // 一番下の段（いちばん細い）の中の四角。funnel-chart.tsx の PC（幅 300・段 96px・粒 6px）とスマホ（幅 118・段 120px・粒 4.5px・下の幅 0.4）
  const bottomBox = {
    pc: { w: 296 - ((296 - 300 * 0.24) * 475) / 480 - 6, h: 80, r: 6, sway: { x: 5, y: 8 } },
    sp: { w: 114 - ((114 - 118 * 0.4) * 595) / 600 - 6, h: 104, r: 4.5, sway: { x: 3.75, y: 6 } },
  };
  for (const [name, box] of Object.entries(bottomBox)) {
    for (const count of [1, 9, 30, 40]) {
      it(`${name}: 一番下の段に ${count} 個。漂っても枠から出ず、粒どうしが重ならない`, () => {
        const balls = packBalls(count, box.w, box.h, box.r, box.sway, 4000);
        expect(balls).toHaveLength(count);
        for (const b of balls) {
          expect(b.r).toBeGreaterThanOrEqual(3);
          expect(b.x - Math.abs(b.ax) - b.r).toBeGreaterThanOrEqual(0);
          expect(b.x + Math.abs(b.ax) + b.r).toBeLessThanOrEqual(box.w);
          expect(b.y - b.ay - b.r).toBeGreaterThanOrEqual(0);
          expect(b.y + b.ay + b.r).toBeLessThanOrEqual(box.h);
        }
        // 漂って一番近づいても、すき間が残る（横と縦の揺れの分を引いて比べる）
        for (let i = 0; i < balls.length; i++)
          for (let j = i + 1; j < balls.length; j++) {
            const a = balls[i];
            const b = balls[j];
            const gapX = Math.abs(a.x - b.x) - Math.abs(a.ax) - Math.abs(b.ax);
            const gapY = Math.abs(a.y - b.y) - a.ay - b.ay;
            expect(Math.max(gapX, gapY)).toBeGreaterThanOrEqual(a.r + b.r);
          }
      });
    }
  }

  it("段ごとの件数だけから決める。下の段が上の段より多くてもよい。数字のない段は通り抜けて、そこでは止まらない", () => {
    const { stages } = buildFunnel({ ...base, views: v(999), hasLinks: true, linkClicks: v(9), downloads: v(31) });
    // 知る 999 は 38 個・興味を持つ（なし）・比べる 9・行動する 31 は 30 個・続ける（なし）
    expect(ballsReaching(stages)).toEqual([38, 0, 9, 30, 0]);
    const stops = ballStops(stages);
    expect([0, 1, 2, 3, 4].map((k) => stops.filter((x) => x === k).length)).toEqual([38, 0, 9, 30, 0]);
  });

  it("上の段が 0 でも、下の段に数があれば粒が止まる。0 の段は止まらない。1 でも 1 つは止まる（2026-12-06 本番で粒が出なかった形）", () => {
    // 本番: 知る 0・興味を持つ 0・比べる 9・行動する 0・続ける 1
    const { stages } = buildFunnel({ ...base, views: v(0), reactions: 0, hasLinks: true, linkClicks: v(9), downloads: { thisWeek: 0, lastWeek: 0, until: "2026-11-27" }, activeSubscriptions: 1 });
    expect(stages.map((s) => s.value)).toEqual([0, 0, 9, 0, 1]);
    const reach = ballsReaching(stages);
    expect(reach[0]).toBe(0);
    expect(reach[1]).toBe(0);
    expect(reach[2]).toBe(9);
    expect(reach[3]).toBe(0);
    expect(reach[4]).toBe(1);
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
