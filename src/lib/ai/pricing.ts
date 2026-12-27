// Claude API の料金（米ドル / 100 万トークン。2026-09 時点、claude-api スキルの料金表から）。
// 見積もりと上限の判定に使う。料金が変わったらここと docs/architecture.md の 4.9 を直す
type Price = { input: number; output: number; cacheRead: number };

const PRICES: Record<string, Price> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5 },
  // 自動投稿の送る前の確かめ（auto_post_check）だけが使う（2026-12-27 オーナーの了承。claude-api スキルの models.md: $2 / $10、キャッシュの読み $0.10）
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  // 使い方のヘルプ（src/lib/help/）だけが使う。入力が 10 万トークンをこえる呼び出しは、下の LONG_PROMPT_PRICES の単価になる（2026-12-06 claude-api スキルの料金表）
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
};
// 入力（キャッシュを含む）が長いときに単価が上がるモデル（Haiku 5.5 は 10 万トークンをこえると $0.50 / $2.50）
const LONG_PROMPT_TOKENS = 100_000;
const LONG_PROMPT_PRICES: Record<string, Price> = {
  "claude-haiku-5-5": { input: 0.5, output: 2.5, cacheRead: 0.05 },
};
// 知らないモデル（フォールバック先など）は高めに見積もる
const FALLBACK_PRICE: Price = { input: 5, output: 25, cacheRead: 0.5 };
// キャッシュへの書き込みは入力の 1.25 倍（5 分の TTL）
const CACHE_WRITE_MULTIPLIER = 1.25;

export type TokenUsage = { inputTokens: number; cacheWriteTokens: number; cacheReadTokens: number; outputTokens: number };

function priceOf(model: string, u: TokenUsage): Price {
  const long = LONG_PROMPT_PRICES[model];
  if (long && u.inputTokens + u.cacheWriteTokens + u.cacheReadTokens > LONG_PROMPT_TOKENS) return long;
  return PRICES[model] ?? FALLBACK_PRICE;
}

export function estimateCostUsd(model: string, u: TokenUsage): number {
  const p = priceOf(model, u);
  const cost =
    (u.inputTokens * p.input + u.cacheWriteTokens * p.input * CACHE_WRITE_MULTIPLIER + u.cacheReadTokens * p.cacheRead + u.outputTokens * p.output) /
    1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

// 予約の見込みに使う、いちばん高い単価（表のモデルと知らないモデルのうち。入力はキャッシュへの書き込みの 1.25 倍で数える）。
// 安全のための判定で別のモデルに回ったとき（fallbacks）も、この単価を超えない
// model を渡すと、そのモデルだけのいちばん高い単価（長い入力の単価を含む）。サーバーでモデルを固定し、fallbacks を付けない呼び出し（使い方のヘルプ）だけが渡す
export function maxTextPricePerMillion(model?: string): { input: number; output: number } {
  const all = model && PRICES[model] ? [PRICES[model], ...(LONG_PROMPT_PRICES[model] ? [LONG_PROMPT_PRICES[model]] : [])] : [...Object.values(PRICES), ...Object.values(LONG_PROMPT_PRICES), FALLBACK_PRICE];
  return { input: Math.max(...all.map((p) => p.input)) * CACHE_WRITE_MULTIPLIER, output: Math.max(...all.map((p) => p.output)) };
}

// 画像の AI の料金（米ドル。docs/architecture.md の 4.25。Gemini API の料金表 2026-10-30 更新を 2026-11-02 に確かめた）。
// 1K（約 100 万画素）1 枚の値段と、指示文（入力）の 100 万トークンの値段。モデルは環境変数 IMAGE_GEN_MODEL で差し替える。
// 料金が変わったらここと docs/architecture.md の 4.25 を直す
type ImagePrice = { perImage: number; inputPerMillion: number };

const IMAGE_PRICES: Record<string, ImagePrice> = {
  "gemini-nano-banana-2.1": { perImage: 0.0336, inputPerMillion: 1.5 },
  "gemini-3.1-flash-lite-image": { perImage: 0.0336, inputPerMillion: 0.25 },
  "gemini-3.1-flash-image": { perImage: 0.067, inputPerMillion: 0.5 },
};
// 表にないモデルは高めに見積もる（上限を超えない側に倒す）
const FALLBACK_IMAGE_PRICE: ImagePrice = { perImage: 0.134, inputPerMillion: 2 };
// 予約のときの指示文の見込み（1 枚あたり。実際の値で直す）。指示文は 1 枚ごとに送るので、枚数ぶん見込む
// （予約が実際の値を下回らないように。docs/security/2026-11-03_セキュリティ確認.md の L2）
export const RESERVE_INPUT_TOKENS_PER_IMAGE = 1000;

export function imagePrice(model: string): ImagePrice {
  return IMAGE_PRICES[model] ?? FALLBACK_IMAGE_PRICE;
}

// 1 枚あたりの指示文のトークンの上限の見込み: 指示文の UTF-8 のバイト数（トークンはバイト数を超えない）と、決まった見込みの大きいほう。
// 予約はこれで見込むので、実際に直した額（できた分は実際のトークン、請求されたかわからない分はこの見込み）が予約を超えない（文章の AI の M3 と同じ考え）
export function imageInputTokensBound(prompt: string): number {
  return Math.max(RESERVE_INPUT_TOKENS_PER_IMAGE, new TextEncoder().encode(prompt).length);
}

export function estimateImageCostUsd(model: string, images: number, inputTokens = RESERVE_INPUT_TOKENS_PER_IMAGE * images): number {
  const p = imagePrice(model);
  return Math.round((images * p.perImage + (inputTokens * p.inputPerMillion) / 1_000_000) * 1_000_000) / 1_000_000;
}

// 画面に出す、自動投稿の 1 本の AI・画像の費用の見込み（米ドル。docs/design/auto-post.md の 5.1。ウィザードの「1 か月の目安」と 1 本あたり）。
// 円は src/lib/sns/x/pricing.ts の USD_JPY で換える。
// perRun: 文をつくる＋送る前の確認。perHandVar: 「自分で入れる」変数を AI に考えてもらう 1 つにつき（3 案ぶんの言葉の出力 150 トークンほど × Opus 5.5 の $20/M。2026-11-21）。
// image: 画像 1 枚 約 $0.035、場面を Claude が書くと 約 $0.05（docs/design/auto-sample-image.md の 4.）。多めの $0.05
export const AUTO_POST_ESTIMATE_USD = { perRun: 0.08, perHandVar: 0.003, image: 0.05 } as const;
