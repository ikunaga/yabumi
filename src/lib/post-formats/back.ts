// フォーマットの画面から戻る先（自動の投稿の「画像」の「フォーマットを編集 →」から来たとき。2026-11-20）。
// 2026-12-04 にほかの画面でも使うので、決まりは src/lib/auto-post/back.ts に移した（ここはフォーマットの画面の道を作るだけ）
import { readAutoBack, withAutoBack, type AutoBack } from "@/lib/auto-post/back";

export type FormatsBack = AutoBack;

export function formatsBackHref(projectId: string, back: FormatsBack): string {
  return withAutoBack(`/projects/${projectId}/formats`, back);
}

export const readFormatsBack = readAutoBack;
