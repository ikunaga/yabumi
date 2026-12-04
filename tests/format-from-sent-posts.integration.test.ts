// 「新しいフォーマット」の「過去の投稿から」（docs/design/post-formats.md の 11）:
// 一覧は本人のそのプロジェクトの送信済みの投稿だけ（新しい順・X も入る・取り消した投稿と下書きは出ない・30 本ずつ）。
// AI の案は、選んだ送信済みの投稿の本文だけを送り（倍率は送らない）、ほかの人の投稿・下書き・取り消した投稿は AI を呼ばずに断る。本物の AI は呼ばない
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runFormatFromPosts, type CallFormatFromPosts } from "@/lib/ai/format-from-posts";
import { SENT_POSTS_PAGE, listSentPosts, loadSentPosts } from "@/lib/post-formats/sent-posts";
import { scopeAiBudget } from "./helpers/ai-budget";
import { adminClient, deleteUser, signUpNewUser, type TestClient } from "./helpers/supabase";

vi.mock("server-only", () => ({}));

const admin = adminClient();
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
let alice: TestClient;
let bob: TestClient;
let aliceId: string;
let bobId: string;
let projectId: string;
let otherProjectId: string;
let bobProjectId: string;
let newest: string;
let xPost: string;
let draftPost: string;
let removedPost: string;
let bobPost: string;

const usage = { inputTokens: 5000, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 1500 };
const out = {
  fit: "manual",
  fit_reason: "クイズの組み立ては、毎回ちがう問題でくり返せます",
  proposals: [
    { name: "連想クイズ", purpose: "クイズを出すとき", body: "第{回}問\n{ヒント}\n答えは？", example: "", why: "", slots: [] },
    { name: "短いクイズ", purpose: "", body: "Q. {ヒント}", example: "", why: "", slots: [] },
  ],
};
const caller = (): CallFormatFromPosts => vi.fn(async () => ({ output: out, stopReason: "end_turn", model: "claude-opus-5-5", usage }));

// 投稿 1 本と送り先を作る（status: 送り先の状態）
async function post(owner: string, project: string, body: string, targets: { sns: string; at: string; status?: string; removed?: boolean; override?: string }[]) {
  const { data: p, error } = await admin.from("posts").insert({ owner_id: owner, project_id: project, body, status: "scheduled", planned_at: targets[0].at }).select("id").single();
  if (error) throw error;
  const { error: e2 } = await admin.from("post_targets").insert(
    targets.map((t) => ({
      post_id: p.id,
      owner_id: owner,
      sns: t.sns,
      status: t.status ?? "published",
      published_at: (t.status ?? "published") === "published" ? t.at : null,
      sns_removed_at: t.removed ? t.at : null,
      body_override: t.override ?? null,
    })),
  );
  if (e2) throw e2;
  return p.id;
}

scopeAiBudget();

beforeAll(async () => {
  ({ client: alice, userId: aliceId } = await signUpNewUser());
  ({ client: bob, userId: bobId } = await signUpNewUser());
  projectId = (await alice.from("projects").insert({ name: "連想クイズ", product_type: "app" }).select("id").single()).data!.id;
  otherProjectId = (await alice.from("projects").insert({ name: "べつのプロジェクト", product_type: "app" }).select("id").single()).data!.id;
  bobProjectId = (await bob.from("projects").insert({ name: "ぼぶ" }).select("id").single()).data!.id;
  // 古いものから 31 本（1 ページ 30 本をこえる）
  for (let i = 0; i < 31; i++) await post(aliceId, projectId, `古い投稿 ${i}\n2 行目`, [{ sns: "threads", at: minutesAgo(1000 - i) }]);
  xPost = await post(aliceId, projectId, "X だけに送ったクイズ", [{ sns: "x", at: minutesAgo(50) }]);
  // 2 つの SNS に送った投稿。いちばん新しい送った日で並ぶ
  newest = await post(aliceId, projectId, "第12問\nヒント: 夏・海・サンダル\n答えは？", [
    { sns: "threads", at: minutesAgo(40) },
    { sns: "x", at: minutesAgo(10) },
  ]);
  draftPost = await post(aliceId, projectId, "まだ送っていない下書き", [{ sns: "threads", at: minutesAgo(5), status: "pending" }]);
  removedPost = await post(aliceId, projectId, "SNS から取り消した投稿", [{ sns: "threads", at: minutesAgo(5), removed: true }]);
  await post(aliceId, otherProjectId, "べつのプロジェクトの投稿", [{ sns: "threads", at: minutesAgo(3) }]);
  bobPost = await post(bobId, bobProjectId, "ぼぶの投稿", [{ sns: "threads", at: minutesAgo(1) }]);
});
afterAll(async () => {
  for (const id of [aliceId, bobId]) await admin.from("ai_usage").delete().eq("owner_id", id);
  await deleteUser(aliceId);
  await deleteUser(bobId);
});

describe("送信済みの投稿の一覧", () => {
  it("本人のそのプロジェクトの送信済みの投稿だけを、新しい順に 30 本ずつ出す（X も入る。下書き・取り消した投稿・別のプロジェクトは出ない）", async () => {
    const first = await listSentPosts(alice, aliceId, projectId, 0);
    expect(first.posts).toHaveLength(SENT_POSTS_PAGE);
    expect(first.more).toBe(true);
    expect(first.posts[0]).toMatchObject({ postId: newest, title: "第12問", sns: ["x", "threads"] });
    expect(first.posts[1]).toMatchObject({ postId: xPost, sns: ["x"] });
    const next = await listSentPosts(alice, aliceId, projectId, SENT_POSTS_PAGE);
    expect(next.more).toBe(false);
    const ids = [...first.posts, ...next.posts].map((p) => p.postId);
    expect(ids).toHaveLength(33);
    expect(new Set(ids).size).toBe(33);
    expect(ids).not.toContain(draftPost);
    expect(ids).not.toContain(removedPost);
    expect(next.posts.at(-1)?.title).toBe("古い投稿 0");
  });

  it("ほかの人には、プロジェクトの id や本人の id を渡しても何も見えない（RLS）", async () => {
    expect(await listSentPosts(bob, bobId, projectId, 0)).toEqual({ posts: [], more: false });
    expect(await listSentPosts(bob, aliceId, projectId, 0)).toEqual({ posts: [], more: false });
    expect(await loadSentPosts(bob, aliceId, projectId, [newest])).toEqual([]);
    // 自分の投稿でも、owner_id が違えば読まない
    expect(await loadSentPosts(alice, bobId, projectId, [newest])).toEqual([]);
  });
});

describe("過去の投稿からフォーマットの案", () => {
  it("選んだ送信済みの投稿の本文だけを送り（倍率は送らない。X の投稿も送れる）、案を返す。利用量は post_format、案は保存しない", async () => {
    const call = caller();
    const r = await runFormatFromPosts(alice, admin, { callFormatFromPosts: call }, { userId: aliceId, projectId, postIds: [newest, xPost], source: "sent" });
    expect(r).toMatchObject({ ok: true, fit: "manual" });
    const sent = JSON.stringify(vi.mocked(call).mock.calls[0][0]);
    expect(sent).toContain("ヒント: 夏・海・サンダル");
    expect(sent).toContain("X だけに送ったクイズ");
    expect(sent).toContain("# 選んだ自分の投稿");
    expect(sent).not.toContain("いつもの");
    expect(sent).not.toContain("古い投稿");
    const { data } = await admin.from("ai_usage").select("purpose").eq("owner_id", aliceId);
    expect(data).toEqual([{ purpose: "post_format" }]);
    expect((await admin.from("post_formats").select("id", { count: "exact", head: true }).eq("project_id", projectId)).count).toBe(0);
  });

  it("下書き・取り消した投稿・別のプロジェクトの投稿・ほかの人の投稿は、AI を呼ばずに断る", async () => {
    const call = caller();
    const run = (client: TestClient, userId: string, project: string, postIds: unknown) => runFormatFromPosts(client, admin, { callFormatFromPosts: call }, { userId, projectId: project, postIds, source: "sent" });
    expect(await run(alice, aliceId, projectId, [draftPost])).toMatchObject({ ok: false });
    expect(await run(alice, aliceId, projectId, [removedPost])).toMatchObject({ ok: false });
    expect(await run(alice, aliceId, projectId, [newest, bobPost])).toMatchObject({ ok: false });
    expect(await run(alice, aliceId, otherProjectId, [newest])).toMatchObject({ ok: false });
    expect(await run(bob, bobId, bobProjectId, [newest])).toMatchObject({ ok: false });
    expect(await run(bob, bobId, projectId, [newest])).toMatchObject({ ok: false, message: "プロジェクトが見つかりません。" });
    expect(await run(alice, aliceId, projectId, [])).toMatchObject({ ok: false });
    expect(await run(alice, aliceId, projectId, Array(6).fill(newest))).toMatchObject({ ok: false });
    expect(call).not.toHaveBeenCalled();
  });
});
