// プロジェクトのアイコン（docs/architecture.md の 4.87）。画面とサーバーの両方から使う、副作用のない部分

export const PROJECT_ICON_BUCKET = "project-icons";
// ブラウザで正方形に切り、この大きさの JPEG にして送る
export const PROJECT_ICON_SIZE = 256;
// 送られてくる JPEG の上限（バケットは 512KB。ふつうは 20〜30KB）
export const MAX_PROJECT_ICON_BYTES = 200 * 1024;
export const PROJECT_ICON_COLOR_COUNT = 6;

// 頭文字の丸の色。番号（projects.icon_color、0〜5）から色を出すのはここだけ。
// トークンは globals.css の --project-1〜6（2026-12-30 オーナーの了承。docs/design/new_design/README.md の「プロジェクトのアイコンの色」）
export const PROJECT_ICON_COLORS: readonly { bg: string; fg: string }[] = [
  { bg: "bg-project-1", fg: "text-on-project-1" },
  { bg: "bg-project-2", fg: "text-on-project-2" },
  { bg: "bg-project-3", fg: "text-on-project-3" },
  { bg: "bg-project-4", fg: "text-on-project-4" },
  { bg: "bg-project-5", fg: "text-on-project-5" },
  { bg: "bg-project-6", fg: "text-on-project-6" },
];

// 色の名前（色を選ぶ丸の読み上げに使う。並びは PROJECT_ICON_COLORS と同じ）
export const PROJECT_ICON_COLOR_NAMES = ["鶯色", "小豆色", "鼠色", "黄土色", "葡萄色", "青磁色"] as const;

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
