// 自動投稿の送る前の確かめだけ Sonnet 5.5 にする（2026-12-27 オーナーの了承。evals/auto-check-models.eval.ts）。手動の AI っぽさチェックは Opus 5.5 のまま
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const sent: { model: string; fallbacks?: string }[] = [];
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    beta = {
      messages: {
        parse: async (p: { model: string; fallbacks?: string }) => {
          sent.push({ model: p.model, fallbacks: p.fallbacks });
          return { stop_reason: "end_turn", parsed_output: { findings: [] }, model: p.model, usage: { input_tokens: 1000, output_tokens: 100 } };
        },
      },
    };
  },
}));
import { AUTO_CHECK_MODEL, callAiCheck, callAutoCheck } from "@/lib/ai/anthropic";
import { estimateCostUsd } from "@/lib/ai/pricing";

describe("送る前の確かめのモデル", () => {
  it("自動投稿は Sonnet 5.5、手動のチェックは Opus 5.5。どちらも fallbacks を付ける", async () => {
    sent.length = 0;
    await callAutoCheck({ system: [], messages: [] });
    await callAiCheck({ system: [], messages: [] });
    expect(AUTO_CHECK_MODEL).toBe("claude-sonnet-5-5");
    expect(sent).toEqual([
      { model: "claude-sonnet-5-5", fallbacks: "default" },
      { model: "claude-opus-5-5", fallbacks: "default" },
    ]);
  });

  it("Sonnet 5.5 の単価は $2 / $10、キャッシュの読み $0.10（Opus 5.5 の半分）", () => {
    const u = { inputTokens: 1_000_000, cacheWriteTokens: 0, cacheReadTokens: 1_000_000, outputTokens: 1_000_000 };
    expect(estimateCostUsd("claude-sonnet-5-5", u)).toBe(2 + 0.1 + 10);
    expect(estimateCostUsd("claude-opus-5-5", u)).toBe(4 + 0.2 + 20);
  });
});
