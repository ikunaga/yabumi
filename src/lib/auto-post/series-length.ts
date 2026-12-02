import { fillFormat, formatSlots } from "@/lib/post-formats/schema";
import { displayLength, SNS, type SnsKey } from "@/lib/sns";
import { splitTagsByText, withHashtags } from "@/lib/sns/hashtags";

// 自動投稿のシリーズの送る文の字数（2026-11-30）。サーバー（materials.ts・series-round.ts）と、設定の画面（plan-wizard.tsx）で同じ数え方をする

// 送る文の字数（materials.ts の seriesLength）。overBy は、案の言葉を入れたときにこえる字数
export type SeriesLength = { sns: SnsKey; max: number; fixedLength: number; link: boolean; overBy: (values: Record<string, string>) => number };

// シリーズの本文の字数（変数を入れて、タグの行と X のリンクを付けた送る文で数える）。いちばん余りの少ない SNS で見る。
// overBy: 案の言葉を入れたときに、上限を何字こえるか（0 なら収まる）。fixedLength: 本文に入る AI の変数を空にしたときの字数
export function seriesLength(
  body: string,
  sns: readonly SnsKey[],
  tagsFor: (s: SnsKey) => string[],
  linkSuffix: Partial<Record<SnsKey, string>>,
  fixed: Record<string, string>,
): SeriesLength | undefined {
  const limited = sns.filter((s) => SNS[s].maxLength !== null);
  if (!limited.length) return undefined;
  const measure = (s: SnsKey, text: string) => displayLength(s, withHashtags(`${text.trimEnd()}${linkSuffix[s] ?? ""}`, splitTagsByText(text, tagsFor(s)).keep));
  // まだ決まっていない変数は空として数える（fillFormat は空の変数を【名前】にするので、目印を入れてから消す）
  const filled = (values: Record<string, string>) => fillFormat(body, { ...Object.fromEntries(formatSlots(body).map((n) => [n, "\u0000"])), ...fixed, ...values }).replaceAll("\u0000", "");
  const empty = filled({});
  // いちばん余りの少ない SNS
  const tight = limited.map((s) => ({ s, max: SNS[s].maxLength!, used: measure(s, empty) })).sort((a, b) => a.max - a.used - (b.max - b.used))[0];
  return {
    sns: tight.s,
    max: tight.max,
    fixedLength: tight.used,
    link: !!linkSuffix[tight.s],
    overBy: (values) => Math.max(0, ...limited.map((s) => measure(s, filled(values)) - SNS[s].maxLength!)),
  };
}

