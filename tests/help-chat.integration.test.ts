// 使い方のヘルプ（docs/design/help-chat.md。20261206100000_help_chat_budget）: AI の枠に乗せ、1 人 1 日 30 回まで。
// ふだんの往復 60 回には数えず、60 回に届いていても断らない。質問と答えは保存しない（記録は ai_usage の利用量だけ）。
// 偽の AI で、サーバーの権限で通す。本物の AI は呼ばない。最後にテストの行が 0 件になることを確かめる
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { limitMessage, reserveAi, setAiBudgetTestScope } from "@/lib/ai/budget";
import { runHelpChat, type CallHelp } from "@/lib/help/help-chat";
import { parseManual } from "@/lib/help/manual";
import { HELP_CHAT_DAILY_RUNS } from "@/lib/help/rules";
import { adminClient, deleteUser, signUpNewUser } from "./helpers/supabase";

const admin = adminClient();
let aliceId: string;
const PID = "0b5b4f53-6a35-4d3c-9a43-1d2b0d7c9e11";
const manual = [parseManual("compose.md", "---\ntitle: 投稿をつくる\npath: /projects/[id]/compose\n---\n投稿をつくる画面で本文を書きます。")];
const callHelp = vi.fn<CallHelp>(async () => ({
  output: { kind: "answer", answer: "1. 投稿をつくる画面を開きます。", paths: ["/projects/[id]/compose"] },
  stopReason: "end_turn",
  model: "claude-haiku-5-5",
  usage: { inputTokens: 300, cacheWriteTokens: 0, cacheReadTokens: 20_000, outputTokens: 200 },
}));
const ask = (question = "投稿はどこでつくりますか？") => runHelpChat(admin, { callHelp, loadManual: async () => manual }, { userId: aliceId, pathname: `/projects/${PID}/calendar`, history: [], question });
const usage = async () => (await admin.from("ai_usage").select("purpose, status, cost_usd, model").eq("owner_id", aliceId)).data ?? [];

beforeAll(async () => {
  ({ userId: aliceId } = await signUpNewUser());
  setAiBudgetTestScope({ scopeSelf: true, asOf: new Date("2100-01-01T00:00:00Z") });
});

afterEach(async () => {
  callHelp.mockClear();
  await admin.from("ai_usage").delete().eq("owner_id", aliceId);
});

afterAll(async () => {
  setAiBudgetTestScope(null);
  await admin.from("ai_usage").delete().eq("owner_id", aliceId);
  await deleteUser(aliceId);
  const { count } = await admin.from("ai_usage").select("*", { count: "exact", head: true }).eq("owner_id", aliceId);
  expect(count).toBe(0);
});

describe("使い方のヘルプの AI の枠", () => {
  it("答えと画面へのボタンを返し、利用量だけを Haiku の実際の額で記録する（会話は保存しない）", async () => {
    const r = await ask();
    expect(r).toEqual({ ok: true, reply: { kind: "answer", answer: "1. 投稿をつくる画面を開きます。", links: [{ href: `/projects/${PID}/compose`, label: "投稿をつくる" }] } });
    const rows = await usage();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ purpose: "help_chat", status: "done", model: "claude-haiku-5-5" });
    // 300 × $0.10 + 20,000 × $0.01 + 200 × $0.50（100 万トークンあたり）= $0.00033
    expect(Number(rows[0].cost_usd)).toBeCloseTo(0.00033, 6);
    expect((await admin.from("ai_threads").select("id", { count: "exact", head: true }).eq("owner_id", aliceId)).count).toBe(0);
  });

  it("1 日 30 回まで。31 回目は AI を呼ばずに断る", async () => {
    for (let i = 0; i < HELP_CHAT_DAILY_RUNS; i++) expect((await ask()).ok, `${i + 1} 回目`).toBe(true);
    expect(callHelp).toHaveBeenCalledTimes(HELP_CHAT_DAILY_RUNS);
    expect(await ask()).toEqual({ ok: false, message: limitMessage("help_chat_limit", null), limited: true });
    expect(callHelp).toHaveBeenCalledTimes(HELP_CHAT_DAILY_RUNS);
    expect(await usage()).toHaveLength(HELP_CHAT_DAILY_RUNS);
  });

  it("ふだんの往復 60 回には数えない: 30 回使っても相談は予約でき、相談が 60 回に届いていても使い方は聞ける", async () => {
    for (let i = 0; i < HELP_CHAT_DAILY_RUNS; i++) await ask();
    const consult = await reserveAi(admin, { userId: aliceId, purpose: "consult", call: "consult", request: { system: [], messages: [] } });
    expect(consult.ok).toBe(true);
    if (consult.ok) await consult.cancel();

    await admin.from("ai_usage").delete().eq("owner_id", aliceId);
    const { error } = await admin.from("ai_usage").insert(Array.from({ length: 60 }, () => ({ owner_id: aliceId, purpose: "consult", model: "test", cost_usd: 0.001, status: "done" })));
    expect(error).toBeNull();
    const blocked = await reserveAi(admin, { userId: aliceId, purpose: "consult", call: "consult", request: { system: [], messages: [] } });
    expect(blocked).toEqual({ ok: false, message: limitMessage("daily_limit", null), status: "daily_limit" });
    expect((await ask()).ok).toBe(true);
  });

  it("空の質問・300 字をこえる質問は、AI を呼ばずに断る（予約もしない）", async () => {
    expect(await ask("   ")).toEqual({ ok: false, message: "質問を入力してください。" });
    expect(await ask("あ".repeat(301))).toEqual({ ok: false, message: "質問は 300 字までです。" });
    expect(callHelp).not.toHaveBeenCalled();
    expect(await usage()).toHaveLength(0);
  });

  it("AI が断った（refusal）・形が違う返事は、利用量を記録して「うまく答えられませんでした」", async () => {
    callHelp.mockResolvedValueOnce({ output: null, stopReason: "refusal", model: "claude-haiku-5-5", usage: { inputTokens: 300, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 10 } });
    expect(await ask()).toEqual({ ok: false, message: "うまく答えられませんでした。聞き方を変えて、もう一度お試しください。" });
    expect(await usage()).toHaveLength(1);
  });
});
