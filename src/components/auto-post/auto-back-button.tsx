import { ButtonLink } from "@/components/ui/button";
import { readAutoBack } from "@/lib/auto-post/back";

// 自動投稿のウィザードから来たとき（?back=）に、画面のいちばん上に出す戻るボタン（src/lib/auto-post/back.ts）。
// 形の違う ?back= なら何も出さない
export function AutoBackButton({ projectId, back }: { projectId: string; back: unknown }) {
  const b = readAutoBack(projectId, back);
  if (!b) return null;
  return (
    <ButtonLink variant="secondary" size="sm" href={b.href} className="self-start">
      ← {b.label}
    </ButtonLink>
  );
}
