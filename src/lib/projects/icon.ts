// プロジェクトのアイコン（docs/architecture.md の 4.87）。画面とサーバーの両方から使う、副作用のない部分

export const PROJECT_ICON_BUCKET = "project-icons";
// ブラウザで正方形に切り、この大きさの JPEG にして送る
export const PROJECT_ICON_SIZE = 256;
// 送られてくる JPEG の上限（バケットは 512KB。ふつうは 20〜30KB）
export const MAX_PROJECT_ICON_BYTES = 200 * 1024;
export const PROJECT_ICON_COLOR_COUNT = 6;

// 頭文字の丸の色。番号（projects.icon_color、0〜5）から色を出すのはここだけ。
// 色の値は仮（2026-12-30 PM の指示で、既存のトークンの 4 通りを当てた。4・5 は 0・1 と同じ。surface2 はダークでカードの地と同じに見えるので使わない）。新しいトークンが決まったら、ここだけを差し替える
export const PROJECT_ICON_COLORS: readonly { bg: string; fg: string }[] = [
  { bg: "bg-primary-soft", fg: "text-primary" },
  { bg: "bg-info-soft", fg: "text-info" },
  { bg: "bg-success-soft", fg: "text-success" },
  { bg: "bg-primary", fg: "text-on-primary" },
  { bg: "bg-primary-soft", fg: "text-primary" },
  { bg: "bg-info-soft", fg: "text-info" },
];

export function isProjectIconColor(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v < PROJECT_ICON_COLOR_COUNT;
}

// 色の番号。選んでいなければ、プロジェクトの ID（UUID）の末尾から決める（同じプロジェクトはいつも同じ色）
export function projectIconColor(projectId: string, chosen: number | null | undefined): number {
  if (isProjectIconColor(chosen)) return chosen;
  const n = Number.parseInt(projectId.replace(/-/g, "").slice(-8), 16);
  return Number.isFinite(n) ? n % PROJECT_ICON_COLOR_COUNT : 0;
}

// 名前の頭の 1 文字（絵文字や結合文字も 1 文字として。英字は大文字）
export function projectInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const first = new Intl.Segmenter("ja", { granularity: "grapheme" }).segment(trimmed)[Symbol.iterator]().next().value?.segment ?? trimmed[0];
  return first.toUpperCase();
}

// Storage の場所。本人の owner_id と project_id から組み立てる（場所を列に持たない理由はマイグレーション 20261230100000 の頭）
export function projectIconPath(ownerId: string, projectId: string, iconKey: string): string {
  return `${ownerId}/${projectId}/${iconKey}.jpg`;
}

// 画面の URL。?v= が変わるとブラウザが読み直す（同じ v のあいだは 1 年残す）
export function projectIconUrl(projectId: string, iconKey: string): string {
  return `/projects/${projectId}/icon?v=${iconKey}`;
}
