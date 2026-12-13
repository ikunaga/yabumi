// 分析のファネルの図（2026-12-06 オーナーの依頼・PM の了承）。段は用語集の marketingFunnel と同じ 5 段。
// 数字は分析の画面が持っている、選んだ期間の値（新しい取り込みはしない）。ここは画面に出す形にするだけの純粋な関数。
// 段の数字がないとき（つないでいない・アプリでない など）は value を null にし、0 と見分ける（missing に「つなぐと出ます」など）
import type { WeekValue } from "@/lib/metrics/queries";
import { shortDay } from "@/lib/overview/numbers";

export type FunnelStageKey = "aware" | "interest" | "consider" | "action" | "retain";

export type FunnelStage = {
  key: FunnelStageKey;
  // 用語集の段の名前（知る・興味を持つ・比べる・行動する・続ける）
  name: string;
  // 件数。数字がなければ null（0 とは別）
  value: number | null;
  // 何を数えたか（「投稿が見られた数」「短縮リンクが押された数」など。短く）
  what: string;
  // 割合の文で使う短い呼び方（「見られた数」「クリック」など）
  short: string;
  // 数字がないときの 1 行（「SNS をつなぐと出ます」など）
  missing?: string;
  // 小さく添える 1 行（「12/5 までの 7 日」「うち課金 3 件」「減りました」）
  notes: string[];
};

// 段と段の間の割合（上の段 → 下の段）。件数も書く（「見られた 3 回に対し、反応は 0 件」）。
// 率だけだと「見られた数に対する反応 0%」が何を言っているのか伝わらなかった（2026-12-13 オーナーの指摘・了承）。
// pct: 率（上の段が RATE_MIN_TOP より少ないときは、数が少なくて率が当てにならないので null）。
// more: 下の段のほうが多い（数える元が違う）。率も件数の文も出さず、数え方が違うことと、なぜ違うか（reason）を出す
export type FunnelRate = { from: FunnelStageKey; to: FunnelStageKey; topShort: string; bottomShort: string; top: number; bottom: number; pct: number | null; more: boolean; reason: string | null };

// 上の段がこれより少ないときは、率を出さずに件数だけ書く（3 回に対し 0 件を 0% と書くと、言い過ぎになる）
export const RATE_MIN_TOP = 10;

export type FunnelInput = {
  days: number;
  isApp: boolean;
  views?: WeekValue;
  // 期間に送った投稿の反応（いいね・返信・リポスト・引用・シェア・保存と、手で入れた反応）。取れなければ null
  reactions: number | null;
  // 短縮リンクを作ったことがあるか（なければクリックの段は「つくると出ます」）
  hasLinks: boolean;
  linkClicks?: WeekValue;
  downloads?: WeekValue;
  // 課金の件数（ダウンロードと同じ期間。App Store を取り込んでいないときは null）
  iapUnits: number | null;
  outcomes?: WeekValue;
  // 成果を受け取る API で届いた、期間の会員登録（signup）と有料の会員になった数（subscribe）。届いたことがない種類は null（docs/design/outcome-api.md の 5.2）
  apiSignups?: number | null;
  apiSubscribes?: number | null;
  // RevenueCat の続いている定期購入（つないでいなければ null）
  activeSubscriptions: number | null;
  followers?: WeekValue;
};

export function buildFunnel(input: FunnelInput): { stages: FunnelStage[]; rates: FunnelRate[] } {
  const { days, isApp } = input;
  const stages: FunnelStage[] = [];

  stages.push({
    key: "aware",
    name: "知る",
    what: "投稿が見られた数",
    short: "見られた数",
    notes: [],
    ...(input.views ? { value: input.views.thisWeek } : { value: null, missing: "SNS をつなぐと出ます" }),
  });
  stages.push({
    key: "interest",
    name: "興味を持つ",
    what: "いいね・返信などの反応",
    short: "反応",
    notes: [],
    ...(input.reactions != null ? { value: input.reactions } : { value: null, missing: "SNS をつなぐと出ます" }),
  });
  stages.push({
    key: "consider",
    name: "比べる",
    what: "短縮リンクが押された数",
    short: "クリック",
    notes: [],
    ...(input.hasLinks && input.linkClicks ? { value: input.linkClicks.thisWeek } : { value: null, missing: "投稿に短縮リンクを付けると出ます" }),
  });

  if (isApp) {
    const d = input.downloads;
    const notes: string[] = [];
    // ダウンロードは数日遅れて届くので、終わりの日が見出しの「直近 7 日」と違う。理由を添える
    if (d && !d.notArrived && d.until) notes.push(`ストアの数は遅れて届くので、${shortDay(d.until)} までです`);
    // 課金はダウンロードの内訳ではないので「うち」と書かない
    if (d && !d.notArrived && input.iapUnits != null) notes.push(`${d.until ? `${shortDay(d.until)} までの` : "この"} ${days} 日の課金は ${input.iapUnits.toLocaleString("ja-JP")} 件`);
    // API で届いた会員登録・有料の会員（ダウンロードとは数える元が違うので、段の数には入れず添える）
    if (input.apiSignups != null) notes.push(`この ${days} 日の会員登録は ${input.apiSignups.toLocaleString("ja-JP")} 件。ダウンロードとは別です`);
    if (input.apiSubscribes != null) notes.push(`この ${days} 日で有料の会員になったのは ${input.apiSubscribes.toLocaleString("ja-JP")} 件`);
    stages.push({
      key: "action",
      name: "行動する",
      what: "ダウンロード",
      short: "ダウンロード",
      notes,
      ...(d && !d.notArrived ? { value: d.thisWeek } : { value: null, missing: d?.notArrived ? "ストアから数がまだ届いていません" : "ストアをつなぐと出ます" }),
    });
  } else {
    stages.push({
      key: "action",
      name: "行動する",
      what: "記録した予約や購入など",
      short: "予約や購入",
      // 有料の会員は成果の合計に入れない（申し込んだ人が有料になると 2 回数えるため）。添えるだけ
      notes: input.apiSubscribes != null ? [`この ${days} 日で有料の会員になったのは ${input.apiSubscribes.toLocaleString("ja-JP")} 件`] : [],
      ...(input.outcomes ? { value: input.outcomes.thisWeek } : { value: null, missing: "「成果」の欄で記録すると出ます" }),
    });
  }

  if (isApp && input.activeSubscriptions != null) {
    stages.push({ key: "retain", name: "続ける", what: "いま続いている定期購入の数", short: "定期購入", notes: [], value: input.activeSubscriptions });
  } else {
    const f = input.followers;
    const base = { key: "retain" as const, name: "続ける", what: "増えたフォロワー", short: "フォロワー" };
    if (!f) stages.push({ ...base, notes: [], value: null, missing: "SNS をつなぐと出ます" });
    else if (f.noPrev) stages.push({ ...base, notes: [], value: null, missing: `SNS をつないで ${days} 日たつと出ます` });
    else {
      const gained = f.thisWeek - f.lastWeek;
      stages.push({ ...base, notes: gained < 0 ? [`この ${days} 日で、フォロワーが ${(-gained).toLocaleString("ja-JP")} 人減りました`] : [], value: Math.max(0, gained) });
    }
  }

  return { stages, rates: funnelRates(stages) };
}

// 隣り合う段（数字のない「興味を持つ」は飛ばす）の割合。続けるの段は数える元が違うので出さない。
// 上の段も下の段も 0 なら出さない。上の段が 0 で下の段に数があるときは、下の段のほうが多いときと同じに扱う（0 で割らない）
export function funnelRates(stages: FunnelStage[]): FunnelRate[] {
  const by = new Map(stages.map((s) => [s.key, s]));
  const pairs: [FunnelStageKey, FunnelStageKey][] =
    by.get("interest")?.value != null
      ? [
          ["aware", "interest"],
          ["interest", "consider"],
          ["consider", "action"],
        ]
      : [
          ["aware", "consider"],
          ["consider", "action"],
        ];
  const out: FunnelRate[] = [];
  for (const [a, b] of pairs) {
    const top = by.get(a)?.value;
    const bottom = by.get(b)?.value;
    if (top == null || bottom == null || (top <= 0 && bottom <= 0)) continue;
    const more = bottom > top;
    const pct = more || top < RATE_MIN_TOP ? null : Math.round((bottom / top) * 1000) / 10;
    const f = by.get(a)!;
    const t = by.get(b)!;
    out.push({ from: a, to: b, topShort: f.short, bottomShort: t.short, top, bottom, pct, more, reason: more ? rateReason(f, t) : null });
  }
  return out;
}

// 割合の文の数の単位（見られた・押されたは「回」、反応・ダウンロード・予約や購入は「件」）
const RATE_UNIT: Record<FunnelStageKey, string> = { aware: "回", interest: "件", consider: "回", action: "件", retain: "人" };
const num = (v: number) => v.toLocaleString("ja-JP");
// 上の段としての言い方（「見られた 3 回」「リンクが押された 50 回」）と、下の段としての言い方（「反応は 0 件」「リンクが押されたのは 50 回」）。
// クリックは段の見出し（短縮リンクが押された数）と結びつくよう「リンクが押された」と書く（2026-12-13 ja-copy-reviewer の指摘）
const rateTop = (key: FunnelStageKey, short: string, v: number) => `${key === "aware" ? "見られた" : key === "consider" ? "リンクが押された" : short} ${num(v)} ${RATE_UNIT[key]}`;
const rateBottom = (key: FunnelStageKey, short: string, v: number) => `${key === "consider" ? "リンクが押されたの" : short}は ${num(v)} ${RATE_UNIT[key]}`;

// 割合の書き方。「見られた 3 回に対し、反応は 0 件」「反応 250 件に対し、リンクが押されたのは 50 回。20% です」。
// 下の段は上の段の一部とは限らない（リンクを通らずに来た人のダウンロードなど）ので「のうち」ではなく「に対し」（2026-12-13 ja-copy-reviewer の指摘）。
// 1 文が 40 字をこえないよう、率は別の文にする。下の段のほうが多いときは、そう書く（なぜ違うかは reason を「?」で出す）
export function rateText(r: FunnelRate): string {
  if (r.more) return "下の数のほうが多いのは、数え方が違うためです";
  const base = `${rateTop(r.from, r.topShort, r.top)}に対し、${rateBottom(r.to, r.bottomShort, r.bottom)}`;
  return r.pct === null ? base : `${base}。${r.pct.toLocaleString("ja-JP")}% です`;
}

// 下の段のほうが多い理由（「?」の中に出す）。見られた数と反応は、その期間に送信した投稿の分だけ。
// クリック・ダウンロード・成果は、いつの投稿か・どこから来たかに関わらず、その期間に起きた分を数える
function rateReason(from: FunnelStage, to: FunnelStage): string {
  if (to.key === "interest") return "見られた数が取れない SNS もあります。反応は、その SNS の分も数えます。";
  if (to.key === "consider")
    return `${from.short}は、この期間に送信した投稿の分だけです。リンクが押された数には、もっと前の投稿の分も入ります。プロフィールに載せたリンクの分も入ります。`;
  return `${to.short}には、短縮リンクを通らずに来た人の分も入ります。`;
}

export const MAX_BALLS = 40;
// 件数がこれ以下の段は、粒を件数と同じ数だけ描く
export const EXACT_BALLS = 30;
// これ以上の件数は、粒を MAX_BALLS 個にする
const FULL_AT = 3000;

// ボールの数。30 以下は件数と同じ（1 なら 1 個、9 なら 9 個）。30 をこえたら、30〜40 個の間で件数の対数に沿って増やす
// （31 で 30 個、280 で 35 個、3,000 以上で 40 個）。件数より多くはせず、件数が多いほど粒も多いか同じ。
// 前は件数の 0.35 乗の 2 倍で、1 で 2 個・9 で 4 個になり、「ボールの数と右の数字があっていない」と言われた（2026-12-07 オーナーの指摘・決定）
export function ballScale(n: number): number {
  if (n <= 0) return 0;
  if (n <= EXACT_BALLS) return Math.floor(n);
  const t = Math.log(n / EXACT_BALLS) / Math.log(FULL_AT / EXACT_BALLS);
  return Math.min(MAX_BALLS, n, EXACT_BALLS + Math.round((MAX_BALLS - EXACT_BALLS) * Math.min(1, t)));
}

// 粒を件数より少なく描いた段があるか（あるときだけ、図の下に注記を出す）
export const ballsScaledDown = (stages: FunnelStage[]) => stages.some((s) => s.value != null && s.value > 0 && ballScale(s.value) < s.value);

// 決まった並びのゆらぎ（毎回同じ図になるように。0〜1）。整数の計算だけにする
// （Math.sin は Node と Chrome で小数の末尾が違い、サーバーで描いた位置とずれて hydration が合わなくなった）
export function jitter(i: number, salt: number): number {
  let h = Math.imul(i + 1, 2654435761) ^ Math.imul(salt + 1, 40503);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h ^= h >>> 13;
  return ((h >>> 0) % 10007) / 10007;
}

// 1 段の中の粒の置き方。粒を 1 粒ずつ上から落とし、段の底に積もらせる（段の台形は上の幅 top・下の幅 bottom・高さ h。x は段の真ん中を 0 にする）。
// 落とす横の位置は真ん中寄りが多く、端にも少し落ちる。床か斜めの辺かほかの粒に当たったら、低い側へ転がり、
// 床に着く・2 粒に支えられる・1 粒と斜めの辺にもたれる、のどれかで止まる。行はでこぼこになり、上の面はゆるい山や傾きになって、ところどころすき間ができる。
// 前は六角形の決まった並びで、「落ちた後、綺麗に揃いすぎている」と言われた（2026-12-12 オーナーの指摘）。その前は段の中に間隔をあけて散らしていて、
// ぶつぶつして見えた（2026-12-09 オーナーの指摘「集合体恐怖症になりそう」）。物理のライブラリは使わず、描く前に 1 回だけ計算する。
// 漂う動きは、積んだ形が崩れないように、上へ 1〜2px ふわっと浮くだけにする（ax は 0、ay が浮く高さ）。
// 乱数は種（段と件数から決める）だけで決まり、毎回同じ図になる。三角関数・対数は使わない（Node と Chrome で小数の末尾が違うことがあり、
// hydration が合わなくなる。平方根と四則演算は、どちらでも同じ値になる）。並びは止まった順（落ちる動きもこの順に止める）
export type BallSpot = { x: number; y: number; r: number; ax: number; ay: number };
export type FunnelShape = { top: number; bottom: number; h: number };
const BALL_CLEAR = 0.5; // 浮いて一番近づいたときの、粒と粒のすき間の最小（px）
const MIN_R = 1.5;
const EPS = 1e-6;

// 決まった種から決まる乱数（mulberry32。0〜1）
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 粒（半径 r。上へ lift だけ浮く）が、台形の中に収まるか。下ほど細いので、浮く前の一番下の位置の幅で、斜めの辺までの距離を比べる
export function ballInShape(shape: FunnelShape, x: number, y: number, r: number, lift: number): boolean {
  const { top, bottom, h } = shape;
  const slope = (top - bottom) / (2 * h);
  const half = top / 2 - slope * y;
  return y - lift - r >= 0 && y + r <= h && half - Math.abs(x) >= r * Math.sqrt(1 + slope * slope);
}

// lift: 浮く高さの上限（px）。入りきらないときは、粒を 0.25px ずつ小さくして落とし直す
export function packBalls(count: number, shape: FunnelShape, rMax: number, lift: number, seed = 0): BallSpot[] {
  const { top, bottom, h } = shape;
  if (count <= 0 || top <= 0 || bottom <= 0 || h <= 0) return [];
  for (let r = rMax; r >= MIN_R; r -= 0.25) {
    const spots = dropBalls(count, shape, r, (lift * r) / rMax, seededRandom(seed));
    if (spots) return spots;
  }
  return [];
}

// 半径 r の粒を count 個落として積む。入りきらなければ null
function dropBalls(count: number, shape: FunnelShape, r: number, lift: number, rand: () => number): BallSpot[] | null {
  const { top, bottom, h } = shape;
  const slope = (top - bottom) / (2 * h);
  const wallK = r * Math.sqrt(1 + slope * slope);
  // 粒の中心どうしの近づける距離。どちらも上へ 0〜lift 浮くだけなので、近づくのは多くて lift
  const D = 2 * r + BALL_CLEAR + lift;
  const D2 = D * D;
  const floorY = h - r;
  const startY = r + lift;
  // 高さ y で、粒の中心を置ける横の幅の半分（斜めの辺まで）
  const room = (y: number) => top / 2 - slope * y - wallK;
  const placed: { x: number; y: number }[] = [];
  // 何に当たるか（-1: 当たらない、-2: 斜めの辺、-3: 床、0 以上: その粒）
  const hit = (x: number, y: number, skip: number): number => {
    if (Math.abs(x) > room(y)) return -2;
    if (y > floorY) return -3;
    for (let i = 0; i < placed.length; i++) {
      if (i === skip) continue;
      const dx = placed[i].x - x;
      const dy = placed[i].y - y;
      if (dx * dx + dy * dy < D2 - EPS) return i;
    }
    return -1;
  };
  // 道筋 path(0〜1) を進み、当たる手前で止まる。止まった位置と当たったもの
  const advance = (path: (t: number) => [number, number], length: number, skip: number) => {
    const steps = Math.max(4, Math.ceil(length / (0.05 * r)));
    let lo = 0;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const [x, y] = path(t);
      const what = hit(x, y, skip);
      if (what === -1) {
        lo = t;
        continue;
      }
      let a = lo;
      let b = t;
      for (let m = 0; m < 24; m++) {
        const c = (a + b) / 2;
        const [cx, cy] = path(c);
        if (hit(cx, cy, skip) === -1) a = c;
        else b = c;
      }
      const [bx, by] = path(b);
      return { at: path(a), what: hit(bx, by, skip) };
    }
    return { at: path(1), what: -1 };
  };

  for (let n = 0; n < count; n++) {
    // 落とす横の位置: 2 つの乱数の平均で、ふだんは幅の真ん中の半分ほどに落とし、8 回に 1 回ほど端の近くまで落とす
    // （どこにでも落とすと、少ない段で粒が離れて散らばって見える）。上が詰まっていたら別の位置で落とし直す
    const span = room(startY);
    if (span < 0) return null;
    let x = 0;
    let found = false;
    for (let tries = 0; tries < 12 && !found; tries++) {
      x = (rand() + rand() - 1) * span * (rand() < 0.125 ? 0.9 : 0.5);
      found = hit(x, startY, -1) === -1;
    }
    if (!found) return null;
    let y = startY;
    let stopped = false;
    for (let guard = 0; guard < 200 && !stopped; guard++) {
      // まっすぐ落ちる: 床・斜めの辺・ほかの粒のうち、先に当たるもの
      let yHit = floorY;
      let what = -3;
      if (slope > EPS) {
        const yw = (top / 2 - Math.abs(x) - wallK) / slope;
        if (yw < yHit) {
          yHit = Math.max(y, yw);
          what = -2;
        }
      }
      for (let i = 0; i < placed.length; i++) {
        const dx = x - placed[i].x;
        if (Math.abs(dx) >= D - EPS || placed[i].y <= y) continue;
        const yc = placed[i].y - Math.sqrt(D2 - dx * dx);
        if (yc >= y - EPS && yc < yHit) {
          yHit = yc;
          what = i;
        }
      }
      y = yHit;
      if (what === -3) break; // 床に着いた
      if (what === -2) {
        // 斜めの辺に沿って、真ん中へすべり落ちる。粒に当たるか床に着いたら止まる
        const side = x < 0 ? -1 : 1;
        const y1 = y;
        const r1 = advance((t) => {
          const yy = y1 + t * (floorY - y1);
          return [side * room(yy), yy];
        }, floorY - y1, -1);
        [x, y] = r1.at;
        break;
      }
      // 粒 what に当たった: 低い側へ、その粒のまわりを転がる。横まで来たら、また落ちる
      let pivot = what;
      let dir = x > placed[pivot].x ? 1 : x < placed[pivot].x ? -1 : rand() < 0.5 ? -1 : 1;
      for (let roll = 0; roll < 50; roll++) {
        const p = placed[pivot];
        const d0 = Math.min(D, Math.abs(x - p.x));
        const r1 = advance((t) => {
          const dx = d0 + t * (D - d0);
          return [p.x + dir * dx, p.y - Math.sqrt(Math.max(0, D2 - dx * dx))];
        }, D - d0 + EPS, pivot);
        [x, y] = r1.at;
        if (r1.what === -1) break; // 横まで転がった。また落ちる
        if (r1.what < 0) {
          stopped = true; // 斜めの辺か床にもたれて止まる
          break;
        }
        const q = placed[r1.what];
        // 転がる先の粒に当たった: 2 粒にはさまれて止まる。後ろの粒なら（まれ）、そちらを軸に同じ向きへ転がり続ける
        if ((q.x - x) * dir > 0 || q.y <= y) {
          stopped = true;
          break;
        }
        pivot = r1.what;
        dir = x > q.x ? 1 : -1;
      }
    }
    if (hit(x, y, -1) !== -1 || y - lift - r < 0) return null;
    placed.push({ x, y });
  }
  return placed.map((p) => ({ x: p.x, y: p.y, r, ax: 0, ay: lift * (0.5 + 0.5 * rand()) }));
}

// 段ごとに止まる粒の数。段ごとの件数だけから決める（上の段を上限にしない）。
// SNS とストアは数える元が違うので、上の段が 0 や少なくても下の段に数があることは普通に起きる。上の段を上限にしていたため、
// 本番で「知る 0」のときに下の段にも粒が 1 つも出なかった（2026-12-06 オーナーの指摘「ボールどこ」）。
// 数字のない段・0 の段は止まらない（粒は通り抜ける）。1 以上なら少なくとも 1 つ止まる
export function ballsReaching(stages: FunnelStage[]): number[] {
  return stages.map((s) => (s.value == null || s.value <= 0 ? 0 : Math.max(1, ballScale(s.value))));
}

// 粒 1 個ずつの止まる段。数のある段 k に、ballsReaching の数だけ止まる。上の段に止まる粒から順に並べる
export function ballStops(stages: FunnelStage[]): number[] {
  const reach = ballsReaching(stages);
  return stages.flatMap((_, k) => Array.from({ length: reach[k] }, () => k));
}

// SNS から取り込んだ数字のうち、反応として足すもの（src/lib/sns/insights の名前）。
// Instagram の interactions は合計なので足さない（二重に数えない）。views・reach・clicks・followers は反応ではない
export const REACTION_KEYS = ["likes", "replies", "reposts", "quotes", "shares", "saves"] as const;

// 反応の合計（数字が 1 つもなければ null）
export function sumReactions(snsValues: Record<string, unknown>[], manual: number[]): number | null {
  const nums: number[] = [...manual];
  for (const v of snsValues) {
    for (const k of REACTION_KEYS) {
      const n = v[k];
      if (typeof n === "number" && Number.isFinite(n) && n >= 0) nums.push(n);
    }
  }
  return nums.length ? nums.reduce((a, b) => a + b, 0) : null;
}
