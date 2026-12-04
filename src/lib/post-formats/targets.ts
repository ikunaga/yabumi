import { SNS, SNS_KEYS, isManualSns, type SnsKey } from "@/lib/sns";

// フォーマットの送り先の SNS（docs/design/post-formats.md の 12）。画面とサーバーの両方から読む

// 編集の欄に出す SNS: つないだ SNS と note・Substack（手動で投稿）と、いま選んでいる SNS（あとで外した SNS も残して見せる）
export function formatSnsChoices(connected: readonly SnsKey[], current: readonly SnsKey[]): SnsKey[] {
  return SNS_KEYS.filter((k) => connected.includes(k) || isManualSns(k) || current.includes(k));
}

// フォーマットの送り先のうち、いま使える SNS（use）と、使えないので外した SNS（dropped）。
// available は呼ぶ側が決める: 投稿をつくるは、つないだ SNS と note・Substack。自動投稿は、自動で送れる SNS のうちつないだもの。
// 自動投稿のウィザードの「どこに」の初期値にも、これを使う（2026-12-04 PM の決定 案 A。つなぐのは実装担当2 のウィザードの作り直し）
export function formatSns(sns: readonly SnsKey[], available: readonly SnsKey[]): { use: SnsKey[]; dropped: SnsKey[] } {
  const keys = SNS_KEYS.filter((k) => sns.includes(k));
  return { use: keys.filter((k) => available.includes(k)), dropped: keys.filter((k) => !available.includes(k)) };
}

// SNS の名前を「・」でつなぐ（「Threads・Instagram」）
export const snsNames = (sns: readonly SnsKey[]) => sns.map((k) => SNS[k].label).join("・");

// 一覧のカードの要約（「送り先は Threads と Instagram」「送り先は X、Threads と Instagram」）。
// ほかの要約と「・」で並ぶので、SNS の区切りに「・」を使わない（ja-copy-reviewer）
export function snsSummary(sns: readonly SnsKey[]): string {
  const names = sns.map((k) => SNS[k].label);
  const list = names.length <= 1 ? names.join("") : `${names.slice(0, -1).join("、")} と ${names.at(-1)}`;
  return `送り先は ${list}`;
}
