import { formatSlots } from "@/lib/post-formats/schema";

// 【】で囲んだ「利用者が書き換えるところ」が残っていないかの確かめ（投稿をつくるの予約・送ると、自動投稿の確かめで共通）。
// 【】を出すのは: AI のネタ・AI で投稿に整える（材料にないことを【その子の様子】のように空ける。content-rules.ts・tidy-draft.ts）と、
// フォーマットの「本文に入れる」で埋めなかった変数（【変数の名前】。post-formats/schema.ts の fillFormat）。
// 利用者が自分で決めた【…】（フォーマットの決まった文の見出し【連想アーティストクイズ】など）は止めない（2026-12-05 PM の依頼。通しの確認 6-7）

// 【…】のまとまり（入れ子と改行はまたがない）
const BRACKET_SEGMENT = /【[^【】\n]*】/g;
export const bracketSegments = (text: string) => text.match(BRACKET_SEGMENT) ?? [];

export type BracketAllow = ReadonlySet<string> | ((segment: string) => boolean);
const allows = (allow: BracketAllow, seg: string) => (typeof allow === "function" ? allow(seg) : allow.has(seg));

// 通してよい【…】を除いても、【 か 】が残るか（AI が書き加えさせる前提で残した印）
export function hasAddedBrackets(body: string, allow: BracketAllow): boolean {
  return leftBrackets(body, allow).length > 0;
}

// 残った【…】（通してよいものを除く）。対になっていない【 】だけが残ったときは、その 1 文字
export function leftBrackets(body: string, allow: BracketAllow): string[] {
  const segs = bracketSegments(body).filter((s) => !allows(allow, s));
  if (segs.length) return segs;
  const rest = body.replace(BRACKET_SEGMENT, "");
  const stray = rest.match(/[【】]/);
  return stray ? [stray[0]] : [];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// フォーマットの決まった文にある【…】を、通してよいものにする。中に変数があれば（【{作品}】）、変数のところは 1 文字以上の何か
export function formatBracketAllow(formatBody: string): (segment: string) => boolean {
  const patterns = bracketSegments(formatBody).map((seg) => new RegExp(`^${seg.split(/\{[^{}\n]*\}/).map(escapeRe).join("[^【】\\n]+")}$`));
  return (segment) => patterns.some((p) => p.test(segment));
}

// 予約・送る前の確かめ。止めるなら、書き換えてほしい【…】を 1 つと、その理由を返す（なければ null）。
// kind: "slot" は言葉を入れていないフォーマットの変数、"ai" は AI が空けておいたところ
// - フォーマットで埋めなかった変数（【変数の名前】）は、だれが書いた本文でも止める
// - それ以外の【…】は、本文が「AI の文をもとにした」（text_origin = ai）ときだけ止める。フォーマットの決まった文の【…】は通す
// - 「自分で書いた」本文の【新商品】などは止めない（2026-12-05 PM の決定）
export type FillInProblem = { segment: string; kind: "slot" | "ai" };
export function fillInProblem(text: string, opts: { formatBody: string | null; origin: "self" | "ai" | null }): FillInProblem | null {
  const slots = opts.formatBody ? formatSlots(opts.formatBody) : [];
  const unfilled = bracketSegments(text).find((seg) => slots.includes(seg.slice(1, -1).trim()));
  if (unfilled) return { segment: unfilled, kind: "slot" };
  if (opts.origin !== "ai") return null;
  const allow = opts.formatBody ? formatBracketAllow(opts.formatBody) : () => false;
  const left = leftBrackets(text, allow)[0];
  return left ? { segment: left, kind: "ai" } : null;
}

// 止めるときの文（① 書くの本文の欄の下に出す。where は「本文」「Threads 用の文面」など。ja-copy-reviewer: 理由と直し方を書く。2026-12-05）
export function fillInMessage(where: string, p: FillInProblem): string {
  if (p.kind === "slot") return `${where}の${p.segment}は、言葉を入れていない変数です。${p.segment}を、${p.segment.slice(1, -1)}の言葉に書き換えてください。`;
  if (p.segment.length > 1) return `${where}の${p.segment}は、AI が空けておいたところです。【】も消して、自分の言葉に書き換えてください。`;
  return `${where}に【】が残っていると、予約・送信できません。【】の中を書き換えて、【】も消してください。`;
}
