import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { appDescriptionSchema, filePickSchema, type CallDescriber, type CallPicker } from "./app-description";
import { envReady } from "@/lib/env-check";
import { coachTurnSchema } from "./plan-coach-schema";
import { consultTurnSchema } from "./consult-schema";
import { postIdeasSchema, type CallIdeas } from "./post-ideas";
import { aiCheckSchema, type CallCheck } from "./ai-check";
import { imageBriefSchema, type CallBrief } from "./image-brief";
import { photoIdeasSchema } from "./photo";
import type { CallPhotoIdeas } from "./photo-gen";
import { shortenSchema, type CallShorten } from "./shorten";
import { tidyDraftSchema, type CallTidy } from "./tidy-draft";
import { voiceMemoSchema, type CallVoiceMemo } from "./voice-memo";
import { postFormatProposalsSchema, type CallPostFormat } from "./post-format-ai";
import { roundProposalsSchema, type CallFormatRound } from "./format-round-ai";
import { formatFromPostsSchema, type CallFormatFromPosts } from "./format-from-posts";
import { autoPostDraftSchema } from "@/lib/auto-post/ai-schema";
import { helpAnswerSchema, type CallHelp } from "@/lib/help/help-chat";
import { PLAN_COACH_MODEL, type CallModel } from "./plan-coach";
import { AI_CALL_MODEL, AI_MAX_TOKENS, countable, type CountTokens } from "./budget";
import { AiRequestRejected, AiUnavailableError, isRejectedStatus, isUnavailableResponse } from "./provider-failure";
import { reportAiUnavailable } from "./provider-failure-report";

// Claude API のキー（ANTHROPIC_API_KEY）があるときだけ AI を使える。ないときは画面で「準備中」と出す
export function aiConfigured(): boolean {
  return envReady("AI（Claude API）", ["ANTHROPIC_API_KEY"]);
}

// SDK の自動のやり直しは使わない（タイムアウト・5xx のあとにやり直すと、請求された分が予約の見込みの何倍にもなりうる。
// セキュリティ確認 2026-11-03 の M3）。やり直すのは、処理の前に断られる 429（回数の制限）だけ（下の guardUnavailable）
let client: Anthropic | null = null;
function anthropicClient() {
  client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0, timeout: 120_000 });
  return client;
}

const RATE_LIMIT_RETRIES = 2;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 支払い・鍵の問題（401・402・403、残高が足りないときの 400）は、時間をおいても直らない。運営者に知らせて AiUnavailableError にする。
// ほかの 4xx（408 を除く）は処理されずに断られたので AiRequestRejected にする（上限の予約を消す。budget.ts）。429 は 2 回までやり直す。
// それ以外の失敗（5xx・タイムアウト・接続が切れた）は、そのまま投げる（請求されたかわからないので、予約は見込みの額のまま数える。呼ぶ側で「時間をおいて」と出す）
export async function guardUnavailable<T>(call: () => Promise<T>, report = reportAiUnavailable, wait = sleep): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (e) {
      if (!(e instanceof Anthropic.APIError) || typeof e.status !== "number") throw e;
      if (isUnavailableResponse("anthropic", e.status, e.message)) {
        const err = new AiUnavailableError("anthropic", e.status);
        await report(err);
        throw err;
      }
      if (e.status === 429 && attempt < RATE_LIMIT_RETRIES) {
        const after = Number(e.headers?.get?.("retry-after"));
        await wait(Number.isFinite(after) && after > 0 ? Math.min(after, 20) * 1000 : 1000 * 2 ** attempt);
        continue;
      }
      if (isRejectedStatus(e.status)) throw new AiRequestRejected(e.status, e.message);
      throw e;
    }
  }
}

function anthropic() {
  const c = anthropicClient();
  return { beta: { messages: { parse: ((params: Parameters<typeof c.beta.messages.parse>[0]) => guardUnavailable(() => c.beta.messages.parse(params))) as typeof c.beta.messages.parse } } };
}

// 送る前に入力のトークン数を数える（count_tokens。無料。予約の見込みに使う。budget.ts）。返事の形（スキーマ）と思考の設定も同じものを渡す。
// 429 は呼び出しと同じく 2 回までやり直す（guardUnavailable）
type Wire = Pick<Anthropic.Beta.Messages.MessageCountTokensParams, "system" | "messages">;
function tokenCounter(schema: z.ZodType, effort: "low" | "medium", model: string = PLAN_COACH_MODEL): CountTokens<Wire> {
  return async ({ system, messages }) => {
    const c = anthropicClient();
    const r = await guardUnavailable(() =>
      c.beta.messages.countTokens({ model, thinking: { type: "adaptive" }, output_config: { effort, format: betaZodOutputFormat(schema) }, system, messages }),
    );
    return r.input_tokens;
  };
}

// アカウント設計の相棒を呼ぶ。返事は構造化出力で coachTurnSchema の形に固定する。
// - effort は medium（このモデルの既定）。会話の質と費用のつり合いをとる
// - 安全のための判定で断られたときは、fallbacks: "default" で Anthropic がすすめるモデルに自動で回す
export const callPlanCoach: CallModel = countable<CallModel>(async ({ system, messages }) => {
  const res = await anthropic().beta.messages.parse({
    model: PLAN_COACH_MODEL,
    max_tokens: AI_MAX_TOKENS.plan_coach,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: betaZodOutputFormat(coachTurnSchema) },
    system,
    messages,
  });
  const u = res.usage;
  return {
    turn: res.stop_reason === "refusal" ? null : res.parsed_output,
    stopReason: res.stop_reason,
    model: res.model,
    usage: {
      inputTokens: u.input_tokens ?? 0,
      cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
      cacheReadTokens: u.cache_read_input_tokens ?? 0,
      outputTokens: u.output_tokens ?? 0,
    },
  };
}, tokenCounter(coachTurnSchema, "medium"));

// AI と相談（docs/architecture.md の 4.23）。設計の相棒と同じく、相手の状況をくみ取って次の一手を出すので effort は medium
export const callConsult: CallModel = countable<CallModel>(async ({ system, messages }) => {
  const res = await anthropic().beta.messages.parse({
    model: PLAN_COACH_MODEL,
    max_tokens: AI_MAX_TOKENS.consult,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: betaZodOutputFormat(consultTurnSchema) },
    system,
    messages,
  });
  const u = res.usage;
  return {
    turn: res.stop_reason === "refusal" ? null : res.parsed_output,
    stopReason: res.stop_reason,
    model: res.model,
    usage: {
      inputTokens: u.input_tokens ?? 0,
      cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
      cacheReadTokens: u.cache_read_input_tokens ?? 0,
      outputTokens: u.output_tokens ?? 0,
    },
  };
}, tokenCounter(consultTurnSchema, "medium"));

// 構造化出力で 1 回呼ぶ。effort は用途ごとに決める。model は、ふだんは Opus 5.5（PLAN_COACH_MODEL）
function structuredCaller<T extends z.ZodType>(schema: T, maxTokens: number, effort: "low" | "medium" = "low", model: string = PLAN_COACH_MODEL): CallDescriber {
  return countable<CallDescriber>(async ({ system, messages }) => {
    const res = await anthropic().beta.messages.parse({
      model,
      max_tokens: maxTokens,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort, format: betaZodOutputFormat(schema) },
      system,
      messages,
    });
    const u = res.usage;
    return {
      output: res.stop_reason === "refusal" ? null : res.parsed_output,
      stopReason: res.stop_reason,
      model: res.model,
      usage: {
        inputTokens: u.input_tokens ?? 0,
        cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
        cacheReadTokens: u.cache_read_input_tokens ?? 0,
        outputTokens: u.output_tokens ?? 0,
      },
    };
  }, tokenCounter(schema, effort, model));
}

// アプリの紹介文の下書き（① 読むファイルを選ぶ、② ③ 紹介文を書く）。要約に近い作業なので effort は low にして費用を抑える
export const callFilePicker: CallPicker = structuredCaller(filePickSchema, AI_MAX_TOKENS.file_pick);
export const callAppDescriber: CallDescriber = structuredCaller(appDescriptionSchema, AI_MAX_TOKENS.app_description);
// 投稿のネタ（docs/architecture.md の 4.15）。口調に合わせて書き分け、苦労話を作らないなどの判断が要るので effort は medium
export const callPostIdeas: CallIdeas = structuredCaller(postIdeasSchema, AI_MAX_TOKENS.post_ideas, "medium");
// AI っぽさチェック（docs/architecture.md の 4.20）。文面を読んで指摘するだけの軽い作業なので effort は low
export const callAiCheck: CallCheck = structuredCaller(aiCheckSchema, AI_MAX_TOKENS.ai_check, "low");
// 自動投稿の送る前の確かめ（auto_post_check）。プロンプトと返事の形は手動の AI っぽさチェックと同じで、モデルだけ Sonnet 5.5 にする。
// 合成の 24 本で比べ、下書きに残すかの判断が Opus 5.5 と 48 回とも同じで、1 回の額が約半分（$0.035 → $0.017）だった（2026-12-27 オーナーの了承。evals/auto-check-models.eval.ts）。
// 手動のチェックは Opus 5.5 のまま。安全のための判定で断られたときは、ほかと同じく fallbacks: "default" で回す（予約の見込みは表のいちばん高い単価のまま）
export const AUTO_CHECK_MODEL = "claude-sonnet-5-5";
export const callAutoCheck: CallCheck = structuredCaller(aiCheckSchema, AI_MAX_TOKENS.ai_check, "low", AUTO_CHECK_MODEL);
// 画像の文字の案（docs/architecture.md の 4.25）。投稿から短い文字を拾う軽い作業なので effort は low
export const callImageBrief: CallBrief = structuredCaller(imageBriefSchema, AI_MAX_TOKENS.image_brief, "low");
// AI で写真・絵をつくるときの、場面の説明の案（docs/architecture.md の 4.25 の ②）。本文から場面を 2〜3 考える軽い作業なので effort は low
export const callPhotoIdeas: CallPhotoIdeas = structuredCaller(photoIdeasSchema, AI_MAX_TOKENS.photo_ideas, "low");
// 上限を超えた下書きを縮める（docs/architecture.md の 4.15「文字数の上限」）。超えたときだけ呼ぶ。削るだけの軽い作業なので effort は low
export const callShortenDrafts: CallShorten = structuredCaller(shortenSchema, AI_MAX_TOKENS.shorten, "low");
// AI で投稿に整える（docs/architecture.md の 4.34）。話し言葉を絞って書き分け、誇張や作り話をしない判断が要るので effort は medium
export const callTidyDraft: CallTidy = structuredCaller(tidyDraftSchema, AI_MAX_TOKENS.tidy_draft, "medium");
// 書き方（文調のメモ）を、本人の投稿から読み取る（docs/design/voice-from-posts.md の 4）。数えた値を渡して観察を書くだけなので effort は low
export const callVoiceMemo: CallVoiceMemo = structuredCaller(voiceMemoSchema, AI_MAX_TOKENS.voice_memo, "low");
// 投稿のフォーマットの案（docs/design/post-formats.md の 3）。組み立ての違う型を 3 つ考え、作り話をさせない穴にする判断が要るので effort は medium
export const callPostFormat: CallPostFormat = structuredCaller(postFormatProposalsSchema, AI_MAX_TOKENS.post_format, "medium");
// シリーズの次の回の案（docs/design/format-series.md の 3）。作品の要素を選ぶので effort は medium
export const callFormatRound: CallFormatRound = structuredCaller(roundProposalsSchema, AI_MAX_TOKENS.post_format_round, "medium");
// 自動投稿のシリーズの次の回の案（max_tokens だけ多め。AI_MAX_TOKENS.auto_series_round）
export const callAutoSeriesRound: CallFormatRound = structuredCaller(roundProposalsSchema, AI_MAX_TOKENS.auto_series_round, "medium");
// 伸びた投稿からフォーマットの案（docs/design/winning-posts.md の 4.1）。型にできるか・AI が毎回埋められるかの判断が要るので effort は medium
export const callFormatFromPosts: CallFormatFromPosts = structuredCaller(formatFromPostsSchema, AI_MAX_TOKENS.format_from_posts, "medium");

// 自動の投稿の文を作る（docs/design/auto-post.md の 2.4）。呼ぶのは feat/auto-post-engine のジョブ（src/lib/auto-post/ai.ts の入口から）
export const callAutoPost = structuredCaller(autoPostDraftSchema, AI_MAX_TOKENS.auto_post, "medium");

// 使い方のヘルプ（src/lib/help/help-chat.ts）。モデルはサーバーで Haiku 5.5 に固定する（画面からは選べない）。
// Haiku 5.5 にはサーバー側の fallbacks がないので付けない（断られたら stop_reason が refusal になり、画面で「うまく答えられませんでした」と出す）。
// 見込みは Haiku の単価で数える（budget.ts の AI_CALL_MODEL）。思考は短い答えなので effort low
const HELP_CHAT_MODEL = AI_CALL_MODEL.help_chat!;
export const callHelpChat: CallHelp = countable<CallHelp>(
  async ({ system, messages }) => {
    const res = await anthropic().beta.messages.parse({
      model: HELP_CHAT_MODEL,
      max_tokens: AI_MAX_TOKENS.help_chat,
      thinking: { type: "adaptive" },
      output_config: { effort: "low", format: betaZodOutputFormat(helpAnswerSchema) },
      system,
      messages,
    });
    const u = res.usage;
    return {
      output: res.stop_reason === "refusal" ? null : res.parsed_output,
      stopReason: res.stop_reason,
      model: res.model,
      usage: {
        inputTokens: u.input_tokens ?? 0,
        cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
        cacheReadTokens: u.cache_read_input_tokens ?? 0,
        outputTokens: u.output_tokens ?? 0,
      },
    };
  },
  async ({ system, messages }) => {
    const c = anthropicClient();
    const r = await guardUnavailable(() =>
      c.beta.messages.countTokens({ model: HELP_CHAT_MODEL, thinking: { type: "adaptive" }, output_config: { effort: "low", format: betaZodOutputFormat(helpAnswerSchema) }, system, messages }),
    );
    return r.input_tokens;
  },
);
