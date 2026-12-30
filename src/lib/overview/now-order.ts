// ホームの「① 今すること」の並び順（2026-12-30 オーナーの依頼。要確認とタスクを 1 つの箱に、急ぐ順で 1 行ずつ）。
// 決め方: 放っておくと、決まった時刻に何かが起きない（送られない）ものを先に、すでに起きた失敗、本人が出す番、
// yabumi の側の遅れ、期限を過ぎたタスク、今週のタスク、コンセプト、新しいコメントの順。同じ種類の中は、時刻の早い順（呼ぶ側で並べる）
export const NOW_ORDER = [
  // 1. このままだと、決まった時刻に送られない（自動投稿）
  "auto_hold", // 運営者が止めている
  "auto_held_run", // 送る時刻の前に、下書きで止まった回
  "auto_quota", // AI を使える量を使い切った
  "auto_stopped", // yabumi が止めた回し方
  // 2. もう起きた失敗・つながっていない
  "failed", // 送れなかった投稿
  "sns_reconnect", // つなぎ直しが要る SNS
  "comments_reconnect", // コメントを読むのに、つなぎ直しが要る SNS
  // 3. 本人が出す番・確認する番
  "auto_review", // 確認待ちの自動投稿
  "manual_due", // 手動で投稿する番
  // 4. yabumi の側の遅れ（本人がすることは少ない。知らせるだけ）
  "overdue",
  // 5. タスク
  "overdue_todos", // 予定日を過ぎたタスク
  "task", // いまのタスク（最初のステップ・目標の振り返り・1 か月の区切り・今週のタスク）
  "carried", // 前の週から残っているタスク
  "concept", // アカウント設計のコンセプトがまだ（決めれば消える。2026-12-30 オーナーの了承で、下の帯から行に）
  // 6. 急がないもの
  "new_comments",
] as const;

export type NowKind = (typeof NOW_ORDER)[number];

// 1 つの箱にそのまま出す行の数。こえたら「ほか ○ 件」で畳む
export const NOW_VISIBLE = 4;

// 要確認（朱の ● を付ける）か。タスクと新しいコメントは付けない
export function isAttentionKind(kind: NowKind): boolean {
  return NOW_ORDER.indexOf(kind) < NOW_ORDER.indexOf("overdue_todos");
}

// 種類の順に並べる（同じ種類の中は、渡した順のまま）
export function sortNowItems<T extends { kind: NowKind }>(items: T[]): T[] {
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => NOW_ORDER.indexOf(a.item.kind) - NOW_ORDER.indexOf(b.item.kind) || a.i - b.i)
    .map(({ item }) => item);
}
