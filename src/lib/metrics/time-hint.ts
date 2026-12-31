import type { TimeBand, TimeTrends, TrendSide } from "./time-bands";

// 投稿をつくるの日時の欄に出す時間帯: よく見られる帯があればそれ、なければよくクリックされる帯。どちらも比べられなければ出さない。
// 見られた数がどの帯も 0 回（丸めて）なら、比べられないとみなす（カレンダーの時間帯の傾向も、棒を出さずに「見られた数が入ると、時間帯ごとに出ます」にする。2026-12-31 オーナーのスクショ）
export function timeHintOf(trends: TimeTrends): { band: TimeBand; kind: "views" | "clicks" } | null {
  if (trends.views.ready && hasNumbers(trends.views)) return { band: trends.views.best, kind: "views" };
  if (trends.clicks.ready && hasNumbers(trends.clicks)) return { band: trends.clicks.best, kind: "clicks" };
  return null;
}

// 比べられる帯のどれかに、出す数字（丸めたあと）で 1 以上があるか
export function hasNumbers(side: TrendSide): boolean {
  return side.ready && side.bands.some((b) => Math.round(b.value) > 0);
}
