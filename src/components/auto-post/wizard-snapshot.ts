// 自動投稿のウィザードの途中の状態（段と選んだもの）を、タブの sessionStorage に持つ（2026-12-04 オーナーの指摘）。
// 「フォーマットを編集 →」「メモを書く →」などで別の画面へ移り、ブラウザの戻る・その画面の戻るリンクで帰ってきたときに、同じ段・同じ選択に戻す。
// 新規は /auto/new、編集は自動投稿ごとに分ける。「やめる」と保存で消す。古いもの（30 分より前）は使わない。
// 預かるのは画面の選択だけで、サーバーには送らない（保存のときは今までどおりサーバーで確かめる）

const MAX_AGE_MS = 30 * 60 * 1000;

const keyOf = (projectId: string, planId: string | null) => `yabumi:auto-wizard:${projectId}:${planId ?? "new"}`;

export function readWizardSnapshot<T>(projectId: string, planId: string | null): T | null {
  try {
    const raw = sessionStorage.getItem(keyOf(projectId, planId));
    if (!raw) return null;
    const v = JSON.parse(raw) as { at?: unknown; state?: unknown };
    if (typeof v.at !== "number" || Date.now() - v.at > MAX_AGE_MS || !v.state || typeof v.state !== "object") return null;
    return v.state as T;
  } catch {
    return null;
  }
}

export function writeWizardSnapshot(projectId: string, planId: string | null, state: unknown) {
  try {
    sessionStorage.setItem(keyOf(projectId, planId), JSON.stringify({ at: Date.now(), state }));
  } catch {
    // 使えない（プライベートの窓など）ときは、戻ったときに最初からになるだけ
  }
}

export function clearWizardSnapshot(projectId: string, planId: string | null) {
  try {
    sessionStorage.removeItem(keyOf(projectId, planId));
  } catch {
    // 同上
  }
}
