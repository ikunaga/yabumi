// 自動投稿の編集で「何も変えずに保存」を見分ける（src/lib/auto-post/edit-same.ts）と、編集のウィザードが保存してある時刻を空にしないこと（2026-12-05 本番）
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { samePlanFields, sameScheduleExact, type PlanFields } from "@/lib/auto-post/edit-same";

const base: PlanFields = {
  name: "連想映画クイズ",
  kind: "series",
  materials: { format_id: "f1", format_var_modes: { 映画: "ai" } } as never,
  targets: { threads: "auto", x: "review" },
  xLink: "never",
  schedule: { weekdays: [5, 1], time: "21:00", every_weeks: 1, start: "2026-11-20" },
  instructions: ["絵文字は 1 つまで"],
  image: null,
  leadHours: 3,
};

describe("何も変えずに保存したか", () => {
  it("サーバーが決める控え・空の format_vars・キーと曜日の並び・空の画像は、違いとみなさない", () => {
    expect(samePlanFields(base, { ...base, materials: { format_id: "f1", format_vars: {} } as never, targets: { x: "review", threads: "auto" }, schedule: { ...base.schedule, weekdays: [1, 5] }, image: {} as never })).toBe(true);
  });

  it("時刻・曜日・開始日・間隔・送り先・送り方・フォーマット・変数の値・指示・画像・リンク・名前・文を作る時刻が違えば、違う", () => {
    const changes: Partial<PlanFields>[] = [
      { schedule: { ...base.schedule, time: "18:00" } },
      { schedule: { ...base.schedule, weekdays: [1] } },
      { schedule: { ...base.schedule, start: "2026-12-05" } },
      { schedule: { ...base.schedule, every_weeks: 2 } },
      { targets: { threads: "auto" } },
      { targets: { threads: "review", x: "review" } },
      { materials: { format_id: "f2" } as never },
      { materials: { format_id: "f1", format_vars: { 答え方: { value: "リプで" } } } as never },
      { instructions: [] },
      { image: { source: "ai", style: "photo", size: "auto", headline: "none" } },
      { xLink: "always" },
      { name: "別の名前" },
      { leadHours: 24 },
    ];
    for (const c of changes) expect(samePlanFields(base, { ...base, ...c }), JSON.stringify(c)).toBe(false);
    expect(sameScheduleExact(base.schedule, { ...base.schedule, start: "2026-11-21" })).toBe(false);
  });

  it("編集のウィザードは、送り先の切り替え・選び直しで、保存してある時刻を空にしない。「どのくらい」に「いまの設定」を出す", () => {
    const s = readFileSync(new URL("../src/components/auto-post/plan-wizard.tsx", import.meta.url), "utf8");
    // 空にするのは「どのくらい」を選ぶ前だけ（scheduleAfterChange。編集は保存してある設定を選んだものとして始める。2026-12-06 に新しく作るときも同じにした）
    expect(s).not.toMatch(/setSchedule\(null\)/);
    expect(s.match(/scheduleAfterChange\(/g)).toHaveLength(2);
    expect(s).toContain("useState(!!p.plan)");
    expect(s).toContain("いまの設定です");
    const actions = readFileSync(new URL("../src/lib/auto-post/actions.ts", import.meta.url), "utf8");
    expect(actions).toContain("samePlanFields(");
  });
});
