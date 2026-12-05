import type { AutoImage, AutoMaterials, AutoSchedule, AutoTargets } from "./types";

// 自動投稿の編集で「何も変えずに保存」したかを見分ける（2026-12-05 本番: 21:00 の回し方を開いて何も変えずに保存したら、18:00 の回ができた）。
// 同じなら saveAutoPlan は DB を書かない（save_auto_plan は、まだ作っていない回を消して作り直すため）

export type PlanFields = {
  name: string;
  kind: string;
  materials: AutoMaterials;
  targets: AutoTargets;
  xLink: string;
  schedule: AutoSchedule;
  instructions: readonly string[];
  image: AutoImage | null;
  leadHours: number;
};

// 曜日の並び・開始日まで含めて同じ時刻の決まりか
export function sameScheduleExact(a: AutoSchedule, b: AutoSchedule): boolean {
  return a.time === b.time && a.every_weeks === b.every_weeks && a.start === b.start && [...a.weekdays].sort().join() === [...b.weekdays].sort().join();
}

// キーの順に関係なく同じ値か（JSON で表せる値だけ）
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((x, i) => sameJson(x, (b as unknown[])[i]));
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined).sort();
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined).sort();
  return ka.join() === kb.join() && ka.every((k) => sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

// 材料は、サーバーが決める作り方の控え（format_var_modes）を除き、空の format_vars はないものとして比べる
function cleanMaterials(m: AutoMaterials): Record<string, unknown> {
  const { format_var_modes: _server, ...rest } = m;
  void _server;
  const out: Record<string, unknown> = { ...rest };
  if (out.format_vars && typeof out.format_vars === "object" && Object.keys(out.format_vars).length === 0) delete out.format_vars;
  return out;
}

const cleanImage = (i: AutoImage | null | undefined) => (i && Object.keys(i).length ? i : null);

export function samePlanFields(saved: PlanFields, next: PlanFields): boolean {
  return (
    saved.name === next.name &&
    saved.kind === next.kind &&
    sameJson(cleanMaterials(saved.materials), cleanMaterials(next.materials)) &&
    sameJson(saved.targets, next.targets) &&
    saved.xLink === next.xLink &&
    sameScheduleExact(saved.schedule, next.schedule) &&
    sameJson([...saved.instructions], [...next.instructions]) &&
    sameJson(cleanImage(saved.image), cleanImage(next.image)) &&
    saved.leadHours === next.leadHours
  );
}
