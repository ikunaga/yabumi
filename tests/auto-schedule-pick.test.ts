import { describe, expect, it } from "vitest";
import { pickSchedule, sameSchedule, scheduleAfterChange } from "@/lib/auto-post/schedule-pick";
import type { AutoSchedule } from "@/lib/auto-post/types";

// 自動投稿の「どのくらい」（2026-12-06 本番: 新しく作るときに 09:00 を選んだあと、送り先を押し直すと 18:00 に戻っていた）
const s = (weekdays: number[], time: string, every_weeks: AutoSchedule["every_weeks"] = 1): AutoSchedule => ({ weekdays, time, every_weeks, start: "2026-12-07" });
const evening = s([1, 3, 5], "18:00");
const daily = s([0, 1, 2, 3, 4, 5, 6], "19:00");
const mine = s([1, 3, 5], "09:00");

describe("送り先・種類を変えたあと", () => {
  it("選んだあとは、曜日・時刻・何週ごとをそのまま残す", () => {
    const picked = s([2, 4], "09:00", 2);
    expect(scheduleAfterChange(picked, true)).toEqual(picked);
  });
  it("選ぶ前なら空にして、新しい案の 1 つ目を使う", () => {
    expect(scheduleAfterChange(null, false)).toBeNull();
    expect(pickSchedule({ chosen: scheduleAfterChange(null, false), custom: false, options: [daily, evening], saved: null }).effective).toEqual(daily);
  });
});

describe("使う設定と、案の上に出す札", () => {
  it("新しく作る: 自分で決める欄で 09:00 にしたあと、送り先を変えて案が変わっても 09:00 のまま。札は出さない（欄に出ている）", () => {
    const after = scheduleAfterChange(mine, true);
    const r = pickSchedule({ chosen: after, custom: true, options: [daily], saved: null });
    expect(r.effective).toEqual(mine);
    expect(r.pinned).toEqual([]);
  });
  it("新しく作る: 案から選んだものが、送り先を変えて案から消えたら「選んだもの」として上に出し、それを使う", () => {
    const r = pickSchedule({ chosen: evening, custom: false, options: [daily], saved: null });
    expect(r.effective).toEqual(evening);
    expect(r.pinned).toEqual([{ schedule: evening, from: "chosen" }]);
  });
  it("新しく作る: 選んだものが案にあれば札は出さない", () => {
    expect(pickSchedule({ chosen: evening, custom: false, options: [daily, evening], saved: null }).pinned).toEqual([]);
  });
  it("選ぶ前は、案の 1 つ目。案が変われば 1 つ目も変わる", () => {
    expect(pickSchedule({ chosen: null, custom: false, options: [evening, daily], saved: null }).effective).toEqual(evening);
    expect(pickSchedule({ chosen: null, custom: false, options: [daily], saved: null }).effective).toEqual(daily);
    expect(pickSchedule({ chosen: null, custom: false, options: [], saved: null }).effective).toBeNull();
  });
  it("編集: 保存してある設定が案になければ「いまの設定」。送り先を変えても、その設定のまま", () => {
    const after = scheduleAfterChange(mine, true);
    const r = pickSchedule({ chosen: after, custom: false, options: [daily, evening], saved: mine });
    expect(r.effective).toEqual(mine);
    expect(r.pinned).toEqual([{ schedule: mine, from: "saved" }]);
  });
  it("編集: 案から別のものを選び、それが案から消えたら、「いまの設定」と「選んだもの」の両方を出す", () => {
    const r = pickSchedule({ chosen: evening, custom: false, options: [daily], saved: mine });
    expect(r.effective).toEqual(evening);
    expect(r.pinned.map((p) => p.from)).toEqual(["saved", "chosen"]);
  });
  it("同じかどうかは曜日の並びと始める日を見ない", () => {
    expect(sameSchedule(s([5, 1, 3], "09:00"), { ...mine, start: "2027-01-01" })).toBe(true);
    expect(sameSchedule(mine, s([1, 3, 5], "09:00", 2))).toBe(false);
  });
});
