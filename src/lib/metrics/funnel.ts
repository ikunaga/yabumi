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

// 段と段の間の割合（上の段 → 下の段）。label は「反応に対するクリック」のように、何に対する何かを両方書く（2026-12-06 ja-copy-reviewer の指摘）。
// 下の段のほうが多い（数える元が違う）ときは pct を null にして、そう書く
export type FunnelRate = { from: FunnelStageKey; to: FunnelStageKey; label: string; top: string; bottom: string; pct: number | null };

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

// 隣り合う段（数字のない「興味を持つ」は飛ばす）の割合。続けるの段は数える元が違うので出さない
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
    if (top == null || bottom == null || top <= 0) continue;
    const pct = (bottom / top) * 100;
    const t = by.get(a)!.short;
    const u = by.get(b)!.short;
    out.push({ from: a, to: b, label: `${t}に対する${u}`, top: t, bottom: u, pct: pct > 100 ? null : Math.round(pct * 10) / 10 });
  }
  return out;
}

// 割合の書き方（「反応に対するクリック 21.4%」。下の段のほうが多ければ、そう書いて率は出さない）
export function rateText(r: FunnelRate): string {
  return r.pct === null ? `${r.bottom}が${r.top}より多いので、率は出しません` : `${r.label} ${r.pct.toLocaleString("ja-JP")}%`;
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

// 1 段の中の粒の置き方。段の台形（上の幅 top・下の幅 bottom・高さ h。x は段の真ん中を 0 にする）の中に、
// 粒どうしの距離を一定以上あけて、ばらばらに置く（Poisson disk）。段の真ん中に 1 粒置き、そこに近い粒から順に周りへ広げるので、
// 粒が少ない段は真ん中寄りにまとまり、端に 1 つだけ離れた粒は出ない。入りきらない段だけ、六角形の詰め方（1 行ごとに半分ずらす）にして少し揺らす。
// 前は段の一番細い幅の四角を格子に分けてマスをばらばらに選んでいて、粒が少ないと行と列がそろい、四角の枠のように見えた（2026-12-08 オーナーの指摘「位置が自然じゃない」）。
// 漂う幅も含めて、粒は台形（斜めの辺の内側）から出ず、粒どうしも重ならない。それでも入りきらないときは、漂う幅を狭め、粒を小さくする。
// 乱数は種（段と件数から決める）だけで決まり、毎回同じ図になる。三角関数・対数は使わない（Node と Chrome で小数の末尾が違うことがあり、hydration が合わなくなる）
export type BallSpot = { x: number; y: number; r: number; ax: number; ay: number };
export type FunnelShape = { top: number; bottom: number; h: number };
const BALL_CLEAR = 2; // 漂って一番近づいたときの、粒と粒のすき間の最小（px）
const MIN_R = 1.5;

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

// 粒（半径 r。漂って中心が横に ±ex・縦に ±ey 動く）が、台形の中に収まるか。斜めの辺までの距離で比べる
export function ballInShape(shape: FunnelShape, x: number, y: number, r: number, ex: number, ey: number): boolean {
  const { top, bottom, h } = shape;
  const slope = (top - bottom) / (2 * h);
  const half = top / 2 - slope * (y + ey); // 下ほど細いので、漂って一番下に来たときの幅で比べる
  return y - ey - r >= 0 && y + ey + r <= h && half - Math.abs(x) - ex >= r * Math.sqrt(1 + slope * slope);
}

export function packBalls(count: number, shape: FunnelShape, rMax: number, sway: { x: number; y: number }, seed = 0): BallSpot[] {
  const { top, bottom, h } = shape;
  if (count <= 0 || top <= 0 || bottom <= 0 || h <= 0) return [];
  // 真ん中からの近さ（横と縦を同じに比べる。段が横長でも、粒が少なければ丸くまとまり、多いと上下が詰まって横に広がる）
  const cy = h / 2;
  const near = (p: { x: number; y: number }) => p.x ** 2 + (p.y - cy) ** 2;
  const finish = (pts: { x: number; y: number }[], r: number, ex: number, ey: number) => {
    const rand = seededRandom(seed * 7 + 3);
    return pts.map((p) => {
      const ax = ex * (0.6 + 0.4 * rand()) * (rand() < 0.5 ? -1 : 1);
      const ay = ey * (0.75 + 0.25 * rand());
      return { x: p.x, y: p.y, r, ax, ay };
    });
  };
  // 1) ばらばらに置く。漂う幅 → 粒どうしの間隔の順に、入るまで詰める
  for (const f of [1, 0.75, 0.5, 0.25]) {
    const ex = sway.x * f;
    const ey = sway.y * f;
    const minGap = 2 * rMax + BALL_CLEAR + 2 * Math.sqrt(ex * ex + ey * ey);
    // 間隔は最小の 1.1 倍から詰め、最後は最小の間隔で試す
    const steps = [minGap * 1.1, minGap * 1.05, minGap];
    for (const s of steps) {
      const fits = (x: number, y: number) => ballInShape(shape, x, y, rMax, ex, ey);
      const rand = seededRandom(seed);
      const pts = spreadFromCenter(count, shape, s, fits, near, rand);
      if (pts.length >= count) return finish(gather(pts, s, cy, fits, rand), rMax, ex, ey);
    }
  }
  // 2) 入りきらない段だけ、六角形に詰めて少し揺らす。入らなければ、漂う幅を狭め、それでも入らなければ粒を小さくする
  for (let r = rMax; r >= MIN_R; r -= 0.25) {
    for (const f of [0.25, 0.1]) {
      const ex = sway.x * f;
      const ey = sway.y * f;
      const minGap = 2 * r + BALL_CLEAR + 2 * Math.sqrt(ex * ex + ey * ey);
      const pts = hexPack(count, shape, minGap, (x, y) => ballInShape(shape, x, y, r, ex, ey), near, seededRandom(seed));
      if (pts.length >= count) return finish(pts, r, ex, ey);
    }
  }
  return [];
}

// 真ん中に 1 粒置き、置いた粒のうち真ん中に近いものの周り（間隔 s〜1.4s）に、真ん中に近い場所から足していく（Bridson の方法を、真ん中から広がるようにしたもの）
function spreadFromCenter(
  count: number,
  shape: FunnelShape,
  s: number,
  fits: (x: number, y: number) => boolean,
  near: (p: { x: number; y: number }) => number,
  rand: () => number,
): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  const free = (x: number, y: number) => fits(x, y) && pts.every((p) => (p.x - x) ** 2 + (p.y - y) ** 2 >= s * s);
  // 最初の粒は真ん中の近く（あとで gather が、まとまりごと真ん中に寄せる）
  for (let t = 0; t < 30 && !pts.length; t++) {
    const x = (rand() * 2 - 1) * s * 0.3;
    const y = shape.h / 2 + (rand() * 2 - 1) * s * 0.2;
    if (fits(x, y)) pts.push({ x, y });
  }
  if (!pts.length) return pts;
  const active = [0];
  const R2 = 1.4 * s;
  while (pts.length < count && active.length) {
    // 真ん中に一番近い、まだ周りに置ける粒
    let ai = 0;
    for (let i = 1; i < active.length; i++) if (near(pts[active[i]]) < near(pts[active[ai]])) ai = i;
    const c = pts[active[ai]];
    // 置いた粒の重心にも近い場所を選ぶ（段の真ん中だけに寄せると、真ん中をはさんで一直線に並びやすい）
    const gx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
    const gy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
    const score = (q: { x: number; y: number }) => near(q) + 4 * ((q.x - gx) ** 2 + (q.y - gy) ** 2);
    let best: { x: number; y: number } | null = null;
    for (let t = 0, found = 0; t < 80 && found < 6; t++) {
      const dx = (rand() * 2 - 1) * R2;
      const dy = (rand() * 2 - 1) * R2;
      const d2 = dx * dx + dy * dy;
      if (d2 < s * s || d2 > R2 * R2) continue;
      found++;
      const q = { x: c.x + dx, y: c.y + dy };
      if (free(q.x, q.y) && (!best || score(q) < score(best))) best = q;
    }
    if (best) {
      pts.push(best);
      active.push(pts.length - 1);
    } else active.splice(ai, 1);
  }
  return pts;
}

// 粒を 1 つずつ、段の真ん中の方へ少し寄せてみて、枠から出ず、ほかの粒と s 以上あくときだけ動かす（何回もくり返す）。
// まとまりが片側に寄ったり、外側に 1 つだけ離れた粒が残ったりしないようにする
function gather(pts: { x: number; y: number }[], s: number, cy: number, fits: (x: number, y: number) => boolean, rand: () => number): { x: number; y: number }[] {
  // まず、まとまりごと動かして、重心を段の真ん中に近づける（入らなければ半分ずつ）
  const gx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
  const gy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  let out = pts.map((p) => ({ ...p }));
  for (let f = 1; f > 0.1; f /= 2) {
    const moved = pts.map((p) => ({ x: p.x - gx * f, y: p.y + (cy - gy) * f }));
    if (moved.every((p) => fits(p.x, p.y))) {
      out = moved;
      break;
    }
  }
  for (let round = 0; round < 40; round++) {
    // 遠い粒から順に寄せる
    const order = out.map((p, i) => [p.x * p.x + (p.y - cy) ** 2, i] as const).sort((a, b) => b[0] - a[0]);
    for (const [, i] of order) {
      const dx = -out[i].x;
      const dy = cy - out[i].y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < s * 0.2) continue;
      const k = (s * 0.2 * (0.5 + rand())) / d;
      const x = out[i].x + dx * k + (rand() * 2 - 1) * s * 0.3;
      const y = out[i].y + dy * k + (rand() * 2 - 1) * s * 0.3;
      if (fits(x, y) && out.every((q, j) => j === i || (q.x - x) ** 2 + (q.y - y) ** 2 >= s * s)) out[i] = { x, y };
    }
  }
  return out;
}

// 六角形の詰め方（1 行ごとに半分ずらす）。真ん中に近い場所から count 個を選び、揺らして行と列のそろいを崩す
function hexPack(
  count: number,
  shape: FunnelShape,
  minGap: number,
  fits: (x: number, y: number) => boolean,
  near: (p: { x: number; y: number }) => number,
  rand: () => number,
): { x: number; y: number }[] {
  const lattice = (s: number, ox: number, oy: number) => {
    const pitch = (s * Math.sqrt(3)) / 2;
    const out: { x: number; y: number }[] = [];
    for (let row = 0, y = oy; y <= shape.h; row++, y += pitch)
      for (let x = -shape.top / 2 + ox + (row % 2 ? s / 2 : 0); x <= shape.top / 2; x += s) if (fits(x, y)) out.push({ x, y });
    return out;
  };
  const ox = rand();
  const oy = rand();
  for (let s = minGap * 1.15; ; s = Math.max(minGap, s * 0.97)) {
    const pts = lattice(s, ox * s, oy * s);
    if (pts.length >= count) return shake(pts.sort((a, b) => near(a) - near(b)).slice(0, count), minGap, fits, rand);
    if (s === minGap) return pts;
  }
}

// 粒を 1 つずつ少し動かしてみて、枠から出ず、ほかの粒と minGap 以上あくときだけ動かす（何回もくり返す）。
// 六角形に詰めたままだと行と列がそろって見えるので、すき間のある分だけ崩す
function shake(
  pts: { x: number; y: number }[],
  minGap: number,
  fits: (x: number, y: number) => boolean,
  rand: () => number,
): { x: number; y: number }[] {
  const out = pts.map((p) => ({ ...p }));
  const step = minGap * 0.35;
  for (let round = 0; round < 40; round++)
    for (let i = 0; i < out.length; i++) {
      const x = out[i].x + (rand() * 2 - 1) * step;
      const y = out[i].y + (rand() * 2 - 1) * step;
      if (fits(x, y) && out.every((q, j) => j === i || (q.x - x) ** 2 + (q.y - y) ** 2 >= minGap * minGap)) out[i] = { x, y };
    }
  return out;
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
