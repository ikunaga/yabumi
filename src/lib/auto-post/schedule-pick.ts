import type { AutoSchedule } from "./types";

// 自動投稿の「どのくらい」で、どの曜日・時刻・間隔を使うかを決める（plan-wizard.tsx から出した、画面を持たない部分）。
// 2026-12-06 本番: 新しく作るときに 09:00 を自分で選んだあと、送り先を押し直すと案の 1 つ目（18:00）に戻っていた。
// 利用者が選んだもの（曜日・時刻・何週ごと）は、送り先や種類を変えても残す。選ぶ前なら、新しい案の 1 つ目を使う

// 曜日・時刻・何週ごとが同じか（始める日は見ない）
export function sameSchedule(a: AutoSchedule, b: AutoSchedule): boolean {
  return a.time === b.time && a.every_weeks === b.every_weeks && [...a.weekdays].sort().join() === [...b.weekdays].sort().join();
}

// 送り先・種類・フォーマットを変えたあとの選択。選んだあと（touched）は残し、選ぶ前は空にして案の 1 つ目に任せる
export function scheduleAfterChange(schedule: AutoSchedule | null, touched: boolean): AutoSchedule | null {
  return touched ? schedule : null;
}

// 案の上に出す札。saved: 編集で、保存してある設定（いまの設定）。chosen: 利用者が選んだもの
export type PinnedSchedule = { schedule: AutoSchedule; from: "saved" | "chosen" };

export function pickSchedule(input: {
  // 利用者が選んだもの（選ぶ前は null）
  chosen: AutoSchedule | null;
  // 自分で決める欄で選んだか（そのときは欄に出ているので、上の札は出さない）
  custom: boolean;
  // いまの送り先・種類での案（始める日を入れたもの。並びはおすすめの順）
  options: AutoSchedule[];
  // 編集のときの、保存してある設定（新しく作るときは null）
  saved: AutoSchedule | null;
}): { effective: AutoSchedule | null; pinned: PinnedSchedule[] } {
  const { chosen, custom, options, saved } = input;
  const inOptions = (s: AutoSchedule) => options.some((o) => sameSchedule(o, s));
  const pinned: PinnedSchedule[] = [];
  // 編集: 保存してある設定が案にないときは「いまの設定」として出す（2026-12-05）
  if (saved && !inOptions(saved)) pinned.push({ schedule: saved, from: "saved" });
  // 案から選んだものが、送り先などを変えて案から消えたときは「選んだもの」として出す（選んだ状態のまま）
  if (chosen && !custom && !inOptions(chosen) && !(saved && sameSchedule(chosen, saved))) pinned.push({ schedule: chosen, from: "chosen" });
  return { effective: chosen ?? options[0] ?? null, pinned };
}
