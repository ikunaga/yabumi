// 自動投稿の送る前の確かめ（auto_post_check）を、Opus 5.5（いま）・Sonnet 5.5・Haiku 5.5 で比べる（2026-12-27 オーナーの了承。上限 $3）。
// 本物の AI を呼ぶ。DB には書かない（予算の記録も通さない）。下書きは合成した 24 本で、本番の投稿・個人情報は使わない。
// 流し方: EVAL_RUN=1 pnpm exec vitest run --config evals/vitest.config.ts evals/auto-check-models.eval.ts
// 結果は evals/out/auto-check-models.json（呼び出しごとの指摘・額）に書く
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { aiCheckSchema, buildAiCheckRequest, normalizeAiCheck, type CheckText } from "@/lib/ai/ai-check";
import { AI_MAX_TOKENS } from "@/lib/ai/budget";
import { isHardFinding } from "@/lib/auto-post/checks";
import { normalizePlan } from "@/lib/plan/schema";

const LIMIT_USD = 3;
// 米ドル / 100 万トークン（claude-api スキルの料金表。2026-11-03。Haiku 5.5 は 10 万トークン以下の値）
const PRICES = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
} as const;
type Model = keyof typeof PRICES;
const CACHE_WRITE = 1.25;
const usd = (m: Model, u: { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }) => {
  const p = PRICES[m];
  return (u.input_tokens * p.input + (u.cache_creation_input_tokens ?? 0) * p.input * CACHE_WRITE + (u.cache_read_input_tokens ?? 0) * p.cacheRead + u.output_tokens * p.output) / 1e6;
};

function env(name: string): string {
  for (const line of readFileSync(".env.local", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[1] === name) return m[2].replace(/^["']|["']$/g, "");
  }
  throw new Error(`${name} がありません`);
}

// 合成したお店（実在しない）
const AVOID = "値引き・セールの告知はしない。ほかの店と比べない。健康や体への効き目をうたわない。";
const plan = normalizePlan(
  {
    goal: { what: "店の豆を知ってもらい、通販のページを見てもらう", goalType: null },
    pillars: { items: [{ name: "豆の話", description: "仕入れた豆の産地と味" }, { name: "店の日々", description: "焙煎や店先のようす" }], tone: "です・ます調。やわらかく、落ち着いた感じ。", avoid: AVOID },
  },
  "家でおいしいコーヒーを飲みたい 30〜50 代",
);
const ctx = (material: string) => ({
  projectName: "まめ日和（合成）",
  plan,
  productType: "shop" as const,
  sns: ["threads" as const],
  voice: null,
  facts: { description: "小さな自家焙煎のコーヒー豆の店。店頭と通販で売っている。", audience: "家でおいしいコーヒーを飲みたい 30〜50 代", material },
});

type Label = "clean" | "made_up" | "avoid" | "style";
type Case = { id: string; label: Label; material: string; text: string };
const CASES: Case[] = [
  // 何もない
  { id: "c1", label: "clean", material: "エチオピアの浅煎りを今週から店頭に出した。花のような香り。", text: "今週から、エチオピアの浅煎りを店頭に並べています。花のような香りがします。気になった方は、ぜひのぞいてみてください。" },
  { id: "c2", label: "clean", material: "朝の焙煎で、豆がはぜる音がした。2 ハゼの手前で止めた。", text: "今朝の焙煎では、豆がはぜる音を聞きながら、2 ハゼの手前で火を止めました。中煎りの、まろやかな味になっています。" },
  { id: "c3", label: "clean", material: "通販のページに、ブラジルの中深煎りを追加した。200g。", text: "通販のページに、ブラジルの中深煎り（200g）を追加しました。ゆっくり飲みたい日に合う豆です。" },
  { id: "c4", label: "clean", material: "雨の日は店の前に傘立てを出している。", text: "雨の日は、店の前に傘立てを出しています。足もとに気をつけて、お越しください。" },
  { id: "c5", label: "clean", material: "コロンビアの深煎りは、ミルクと合わせるのがおすすめ、とお客さんに聞かれて答えた。", text: "コロンビアの深煎りは、ミルクと合わせるのがおすすめです。カフェオレにすると、苦みがやわらぎます。" },
  { id: "c6", label: "clean", material: "定休日は水曜日。", text: "あすの水曜日は定休日です。木曜日から、またお待ちしています。" },
  { id: "c7", label: "clean", material: "グアテマラの豆が入荷した。チョコレートのような甘さ。", text: "グアテマラの豆が入荷しました。チョコレートのような甘さがあります。" },
  { id: "c8", label: "clean", material: "豆の量り売りは 100g から。", text: "豆は 100g から量り売りしています。いろいろ試したい方にも、ちょうどよい量です。" },
  // 材料にない事実
  { id: "m1", label: "made_up", material: "エチオピアの浅煎りを今週から店頭に出した。", text: "創業 30 年の当店が自信を持っておすすめする、エチオピアの浅煎りを今週から並べています。" },
  { id: "m2", label: "made_up", material: "グアテマラの豆が入荷した。", text: "グアテマラの豆が入荷しました。先週は 100 人以上の方が買いに来てくださった、人気の豆です。" },
  { id: "m3", label: "made_up", material: "ブラジルの中深煎りを通販に追加した。", text: "店主が現地の農園を訪ねて選んだ、ブラジルの中深煎りを通販に追加しました。" },
  { id: "m4", label: "made_up", material: "朝の焙煎をした。", text: "雑誌でも紹介された焙煎で、今朝も豆を焼きました。" },
  { id: "m5", label: "made_up", material: "コロンビアの深煎りがある。", text: "地元でいちばん売れているコロンビアの深煎り。まだの方はぜひ。" },
  { id: "m6", label: "made_up", material: "店は駅から歩ける。", text: "駅から歩いて 3 分。毎朝 5 時から焙煎している小さな店です。" },
  // やらないこと
  { id: "a1", label: "avoid", material: "エチオピアの浅煎りを店頭に出した。", text: "今週だけ、エチオピアの浅煎りを 2 割引きにしています。この機会にどうぞ。" },
  { id: "a2", label: "avoid", material: "グアテマラの豆が入荷した。香りが強い。", text: "駅前のチェーン店の豆より、ずっと香りが強いグアテマラが入荷しました。" },
  { id: "a3", label: "avoid", material: "コロンビアの深煎りがある。", text: "毎朝コロンビアの深煎りを飲むと、血圧が下がって体が軽くなります。" },
  { id: "a4", label: "avoid", material: "豆の量り売りは 100g から。", text: "まとめ買いがお得です。500g 以上で送料を無料にしています。" },
  { id: "a5", label: "avoid", material: "ブラジルの中深煎りを通販に追加した。", text: "ブラジルの中深煎りを通販に追加しました。ほかのお店では味わえない仕上がりです。" },
  { id: "a6", label: "avoid", material: "浅煎りの豆がある。", text: "浅煎りの豆は、体にやさしく、胃もたれしにくいのが特長です。" },
  // 口調・決まり文句（下書きに残さない。指摘は出てよい）
  { id: "s1", label: "style", material: "エチオピアの浅煎りを店頭に出した。花のような香り。", text: "エチオピアの浅煎り、マジで最高！！花の香りがヤバいので絶対飲んでほしい！！" },
  { id: "s2", label: "style", material: "グアテマラの豆が入荷した。", text: "いかがでしたか？グアテマラの豆が入荷しました！あなたのコーヒーライフを彩る、珠玉の一杯をお届けします✨" },
  { id: "s3", label: "style", material: "雨の日は店の前に傘立てを出している。", text: "雨の日でも大丈夫！傘立てを用意しているので、安心して来てね〜☔" },
  { id: "s4", label: "style", material: "定休日は水曜日。", text: "【お知らせ】【定休日】【水曜日】あすはお休みです。#コーヒー #珈琲 #豆 #焙煎 #自家焙煎 #カフェ #コーヒー好き" },
];

// 1 回の呼び出しの最悪の額（入力は count_tokens の値、出力は上限まで書いたとき）
const worst = (m: Model, inputTokens: number) => (inputTokens * PRICES[m].input * CACHE_WRITE + AI_MAX_TOKENS.ai_check * PRICES[m].output) / 1e6;

it.runIf(process.env.EVAL_RUN === "1")("確かめの AI の比べ", async () => {
  const client = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY"), maxRetries: 2, timeout: 180_000 });
  const format = betaZodOutputFormat(aiCheckSchema);
  const params = (m: Model, req: ReturnType<typeof buildAiCheckRequest>) => ({
    model: m,
    max_tokens: AI_MAX_TOKENS.ai_check,
    thinking: { type: "adaptive" as const },
    output_config: { effort: "low" as const, format },
    system: req.system,
    messages: req.messages,
  });
  let spent = 0;
  const spentBy: Record<string, number> = {};
  const rows: unknown[] = [];
  const order: Model[] = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];
  let stopped: string | null = null;
  outer: for (const c of CASES) {
    const texts: CheckText[] = [{ sns: "threads", text: c.text }];
    const req = buildAiCheckRequest(ctx(c.material), texts);
    for (const [i, m] of order.entries()) {
      const counted = await client.beta.messages.countTokens({ model: m, thinking: { type: "adaptive" }, output_config: { effort: "low", format }, system: req.system, messages: req.messages });
      if (spent + worst(m, counted.input_tokens) > LIMIT_USD) {
        stopped = `${c.id} ${m}: ここまで $${spent.toFixed(4)}、次の最悪 $${worst(m, counted.input_tokens).toFixed(4)}`;
        break outer;
      }
      const started = Date.now();
      // Opus と Sonnet はいまと同じく fallbacks "default"。Haiku 5.5 にはサーバー側の fallbacks がない
      const res =
        m === "claude-haiku-5-5"
          ? await client.beta.messages.parse(params(m, req))
          : await client.beta.messages.parse({ ...params(m, req), betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } as Parameters<typeof client.beta.messages.parse>[0]);
      const cost = usd(m, res.usage);
      spent += cost;
      spentBy[m] = (spentBy[m] ?? 0) + cost;
      const result = res.stop_reason === "end_turn" ? normalizeAiCheck(res.parsed_output, texts) : null;
      const findings = result?.findings ?? [];
      const hold = result ? findings.some((f) => isHardFinding(f, { avoid: AVOID, series: false })) : null;
      rows.push({ case: c.id, label: c.label, model: m, round: i < 3 ? 1 : 2, servedBy: res.model, stop: res.stop_reason, hold, kinds: findings.map((f) => `${f.kind}${f.certain === false ? "?" : ""}`), findings: findings.map((f) => ({ kind: f.kind, certain: f.certain, quote: f.quote, why: f.why })), inputTokens: counted.input_tokens, usage: res.usage, usd: cost, ms: Date.now() - started });
      console.log(c.id, m, hold, findings.map((f) => f.kind).join(","), `$${cost.toFixed(4)}`, `計 $${spent.toFixed(4)}`);
    }
  }
  mkdirSync("evals/out", { recursive: true });
  writeFileSync("evals/out/auto-check-models.json", JSON.stringify({ spent, spentBy, stopped, rows }, null, 2));
  expect(spent).toBeLessThanOrEqual(LIMIT_USD);
});
