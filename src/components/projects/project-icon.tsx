import { PROJECT_ICON_COLORS, projectIconColor, projectIconUrl, projectInitial } from "@/lib/projects/icon";

export type ProjectIconData = { id: string; name: string; icon_key: string | null; icon_color: number | null };

// プロジェクトのアイコン（docs/architecture.md の 4.87）。画像があれば画像、なければ名前の頭文字の丸。
// 名前と並べて出すので、読み上げでは飛ばす（alt は空）
export function ProjectIcon({ project, size = 24, className = "" }: { project: ProjectIconData; size?: number; className?: string }) {
  const box = `inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ${className}`;
  if (project.icon_key) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- ログインが要る route の画像なので、next/image の最適化を通さない
      <img src={projectIconUrl(project.id, project.icon_key)} alt="" width={size} height={size} className={`${box} border border-line bg-surface object-cover`} style={{ width: size, height: size }} />
    );
  }
  const color = PROJECT_ICON_COLORS[projectIconColor(project.id, project.icon_color)];
  return (
    <span aria-hidden className={`${box} ${color.bg} ${color.fg} font-bold leading-none select-none`} style={{ width: size, height: size, fontSize: Math.round(size * 0.5) }}>
      {projectInitial(project.name)}
    </span>
  );
}
