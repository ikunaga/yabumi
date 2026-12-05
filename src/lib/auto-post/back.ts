// 自動投稿のウィザードから別の画面へ移ったときの戻り先（?back=。2026-12-04 オーナーの指摘・PM の依頼 fix/auto-back-links）。
// フォーマット・ネタ帳・アカウントの方針・プロジェクトの設定・お知らせ・短縮リンク（2026-12-05）の画面が受け取る。ウィザードの段と選択は sessionStorage にある（wizard-snapshot.ts）。
// 好きな URL は受け取らない（よその場所へ飛ばされないよう、決まった戻り先の種類と自動投稿の id だけ。戻る道はここで組み立てる）
export type AutoBack = { kind: "auto-new" } | { kind: "plan" | "plan-edit"; planId: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const autoBackValue = (back: AutoBack) => (back.kind === "auto-new" ? "auto-new" : `${back.kind}:${back.planId}`);

// 道（/projects/…）に ?back= を足す（もう ? があれば & でつなぐ。#… の前に入れる）
export function withAutoBack(href: string, back: AutoBack): string {
  const [path, hash] = href.split("#", 2);
  const q = `back=${encodeURIComponent(autoBackValue(back))}`;
  return `${path}${path.includes("?") ? "&" : "?"}${q}${hash !== undefined ? `#${hash}` : ""}`;
}

// ?back= の値から、戻る先の道と文を作る。形が違えば null（戻るのボタンを出さない）
export function readAutoBack(projectId: string, raw: unknown): { href: string; label: string } | null {
  if (typeof raw !== "string") return null;
  if (raw === "auto-new") return { href: `/projects/${projectId}/auto/new`, label: "自動投稿を始める画面に戻る" };
  const m = /^(plan|plan-edit):(.+)$/.exec(raw);
  if (!m || !UUID.test(m[2])) return null;
  return m[1] === "plan"
    ? { href: `/projects/${projectId}/auto/${m[2]}`, label: "自動投稿に戻る" }
    : { href: `/projects/${projectId}/auto/${m[2]}/edit`, label: "自動投稿の編集に戻る" };
}

// 一覧・詳しい画面の「編集」の道。?fresh=1 があると、ウィザードは前の途中の状態を使わずに「1 何を」から始める（2026-12-05 オーナーの指示）。
// 別の画面から戻る道（readAutoBack の plan-edit）には付けない（戻ったときは、同じ段・同じ選択に戻す）
export const EDIT_FRESH_PARAM = "fresh";
export const autoEditHref = (projectId: string, planId: string) => `/projects/${projectId}/auto/${planId}/edit?${EDIT_FRESH_PARAM}=1`;
