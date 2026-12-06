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

export const MAX_BALLS = 24;

// ボールの数（件数そのものではなく、見た目の量。件数の 0.35 乗の 2 倍で縮める。0 は 0 個、1 で 2 個、10 で 4 個、60 で 8 個、280 で 14 個、最大 24 個）。
// 対数だと 60 と 14 がほぼ同じ数になり、段の差が見えなかった（2026-12-06 ja-copy-reviewer の指摘）
export function ballScale(n: number): number {
  if (n <= 0) return 0;
  return Math.min(MAX_BALLS, Math.max(1, Math.round(2 * Math.pow(n, 0.35))));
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
