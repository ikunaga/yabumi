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
    expect(buildFunnel({ ...base, isApp: false }).stages[3].missing).toBe("「成果」の欄で記録すると出ます");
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

  // 段の台形。funnel-chart.tsx と同じ計算（PC: 幅 300・段 96px・粒 6px・下の幅 0.24。スマホ: 幅 118・段 120px・粒 4.5px・下の幅 0.4）
  const shapes = (width: number, row: number, bottomRatio: number) => {
    const height = row * 5;
    const top = width - 4;
    const widthAt = (y: number) => top - ((top - width * bottomRatio) * y) / height;
    return [0, 1, 2, 3, 4].map((k) => {
      const y0 = k * row + 5 + 3;
      const y1 = (k + 1) * row - 5 - 3;
      return { top: widthAt(y0) - 6, bottom: widthAt(y1) - 6, h: y1 - y0 };
    });
  };
  const charts = {
    pc: { shapes: shapes(300, 96, 0.24), r: 6, lift: 2 },
    sp: { shapes: shapes(118, 120, 0.4), r: 4.5, lift: 1.5 },
  };
  for (const [name, chart] of Object.entries(charts)) {
    chart.shapes.forEach((shape, k) => {
      for (const count of [1, 3, 9, 17, 30, 40]) {
        it(`${name}: ${k + 1} 段目に ${count} 個。底に積み、浮いても台形から出ず、粒どうしが重ならない。毎回同じ置き方`, () => {
          const balls = packBalls(count, shape, chart.r, chart.lift, k * 1000 + count);
          expect(balls).toHaveLength(count);
          expect(packBalls(count, shape, chart.r, chart.lift, k * 1000 + count)).toEqual(balls);
          const slope = (shape.top - shape.bottom) / (2 * shape.h);
          for (const b of balls) {
            // 一番下の段に 40 個でも、数えられる大きさ
            expect(b.r).toBeGreaterThanOrEqual(3);
            // 横には動かず、上へ 上限の半分〜上限 だけ浮く
            expect(b.ax).toBe(0);
            // 粒を小さくした段では、浮く高さも同じ割合で小さい
            expect(b.ay).toBeGreaterThanOrEqual(((chart.lift / 2) * b.r) / chart.r - 1e-9);
            expect(b.ay).toBeLessThanOrEqual((chart.lift * b.r) / chart.r + 1e-9);
            expect(b.y - b.ay - b.r).toBeGreaterThanOrEqual(0);
            expect(b.y + b.r).toBeLessThanOrEqual(shape.h);
            // 下ほど細いので、浮く前の位置で、斜めの辺までの距離が半径以上
            const half = shape.top / 2 - slope * b.y;
            expect((half - Math.abs(b.x)) / Math.sqrt(1 + slope * slope)).toBeGreaterThanOrEqual(b.r - 1e-9);
          }
          for (let i = 0; i < balls.length; i++)
            for (let j = i + 1; j < balls.length; j++) {
              const a = balls[i];
              const b = balls[j];
              const d = Math.hypot(a.x - b.x, a.y - b.y);
              // どちらも真上に 0〜ay 浮くだけなので、一番近づいても、もとの距離から大きいほうの ay までしか縮まない
              expect(d - Math.max(a.ay, b.ay)).toBeGreaterThanOrEqual(a.r + b.r);
            }
          // 底に積む: 一番下の行は底に着き、上の行の粒は、すぐ下の行の 2 粒に乗るか、行の一番外側なら下の 1 粒と斜めの辺にもたれる。
          // 支える粒とは、ほぼ触れる（すき間は浮く高さとずらす幅の分だけ）。下の行から並ぶ
          const r = balls[0].r;
          const s = 2 * r + 0.5 + (chart.lift * r) / chart.r + 0.2 * r;
          const touching = (a: (typeof balls)[number], b: (typeof balls)[number]) => Math.hypot(a.x - b.x, a.y - b.y) <= s + 0.2 * r * Math.SQRT2 + 1e-9;
          for (const b of balls) {
            if (b.row === 0) {
              expect(shape.h - (b.y + b.r)).toBeLessThan(r * 0.3);
              continue;
            }
            const sup = balls.filter((q) => q.row === b.row - 1 && touching(q, b));
            const sameSide = balls.filter((q) => q.row === b.row && Math.sign(q.x) === Math.sign(b.x));
            if (sup.length < 2) {
              expect(sup).toHaveLength(1);
              expect(Math.abs(b.x)).toBe(Math.max(...sameSide.map((q) => Math.abs(q.x))));
            }
          }
          expect(balls.map((b) => b.row)).toEqual([...balls.map((b) => b.row)].sort((p, q) => p - q));
          // 左右の釣り合い: 行ごとの重心は真ん中に近い（真ん中から埋める）
          for (const row of new Set(balls.map((b) => b.row))) {
            const xs = balls.filter((b) => b.row === row).map((b) => b.x);
            // 半分ずれた行に奇数個のときは、半個分（s / 2）片側に寄る
            expect(Math.abs(xs.reduce((p, q) => p + q, 0) / xs.length)).toBeLessThanOrEqual(s / 2 + 0.2 * r);
          }
        });
      }
    });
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
