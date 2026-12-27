// 自動投稿の AI の枠で断られた回と、その知らせ（src/lib/auto-post/quota.ts。2026-12-27 本番の ddy の再現）。
// 偽の AI・偽の画像で、サーバーの権限で通す。本物の AI・SNS は呼ばない。最後にテストの行が 0 になることを確かめる
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import type { CallCheck } from "@/lib/ai/ai-check";
import { AiBudgetDenied, setAiBudgetTestScope } from "@/lib/ai/budget";
import type { GenerateImage } from "@/lib/ai/gemini-image";
import { AUTO_PHOTO_LIMITS } from "@/lib/ai/photo";
import type { AutoPostGenerator } from "@/lib/auto-post/ai";
import { makeDueRuns, notifyQuota, reviewPlans, type EngineDeps } from "@/lib/auto-post/engine";
import { collectAutoNotices } from "@/lib/auto-post/mail";
import { collectQuotaNotices, jstMonthKey, quotaDetail } from "@/lib/auto-post/quota";
import { saveConnectedAccount } from "@/lib/sns/accounts";
import { adminClient, deleteUser, signUpNewUser, type TestClient } from "./helpers/supabase";

const admin = adminClient();
const key = randomBytes(32);
let alice: TestClient;
let aliceId: string;
let threadsAccount: string;
let igAccount: string;
const HOUR = 3_600_000;
// 枠の数え方の「いま」（登録して 7 日を過ぎた人として数える）
const AS_OF = "2100-01-01T00:00:00Z";
// 知らせを試す「いま」: 今日の日本時間の 12:00（夜中は鳴らさないので）
const NOON = (() => {
  const j = new Date(Date.now() + 9 * HOUR);
  return new Date(Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate(), 3));
})();

let n = 0;
let generatorThrows: Error | null = null;
const generator: AutoPostGenerator = vi.fn(async (input) => {
  if (generatorThrows) throw generatorThrows;
  return { ok: true as const, texts: Object.fromEntries(input.sns.map((s: string) => [s, `焙煎の話 ${++n}`])), pillar: "", concern: "none" };
});
const callCheck: CallCheck = vi.fn(async () => ({ output: { summary: "よい", findings: [] }, stopReason: "end_turn", model: "claude-opus-5-5", usage: { inputTokens: 10, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 5 } }));
const JPEG = Uint8Array.from(Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==", "base64"));
const generate: GenerateImage = vi.fn(async () => ({ bytes: JPEG, mimeType: "image/jpeg", inputTokens: 100 }));
const callScene = vi.fn(async () => ({
  output: { ideas: [{ title: "朝の店先", scene: "木の机の上に、焙煎したコーヒー豆が広がっている", why: "" }] },
  stopReason: "end_turn" as const,
  model: "claude-opus-5-5",
  usage: { inputTokens: 10, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 5 },
}));
const push = vi.fn(async () => ({ sent: 1, removed: 0, failed: 0 }));
const operatorFetch = vi.fn(async () => new Response("{}", { status: 200 }));
const deps = (): EngineDeps => ({
  generator,
  callCheck,
  push,
  operator: { fetch: operatorFetch as unknown as typeof fetch, apiKey: "test", to: "ops@example.test" },
  image: { generate, model: "gemini-nano-banana-2.1", callScene, scopeOwner: aliceId, asOf: new Date(AS_OF) },
});

const projects: string[] = [];
async function project() {
  const { data, error } = await alice.from("projects").insert({ name: "パン屋", product_type: "shop" }).select("id").single();
  if (error) throw error;
  projects.push(data.id);
  await admin.from("project_social_accounts").insert([
    { project_id: data.id, social_account_id: threadsAccount, owner_id: aliceId },
    { project_id: data.id, social_account_id: igAccount, owner_id: aliceId },
  ]);
  await alice.from("idea_notes").insert([{ project_id: data.id, body: "メモ 1" }, { project_id: data.id, body: "メモ 2" }]);
  return data.id as string;
}
async function plan(projectId: string, image: boolean) {
  const { data, error } = await alice.rpc("save_auto_plan", {
    p_plan_id: null as unknown as string,
    p_project_id: projectId,
    p_name: "ネタ帳から",
    p_kind: "notes",
    p_materials: { note_order: "old_first" },
    p_targets: image ? { threads: "auto", instagram: "auto" } : { threads: "auto" },
    p_x_link: "never",
    p_schedule: { weekdays: [1, 2, 3, 4, 5, 6, 7], time: "09:00", every_weeks: 1, start: "2026-11-01" },
    p_instructions: [],
    // 画像なしは p_image を渡さない
    ...(image ? { p_image: { source: "ai", style: "illustration", size: "auto", headline: "none" } } : {}),
    p_lead_hours: 24,
    p_consent: true,
  });
  if (error) throw error;
  await admin.from("auto_plans").update({ first_review: false }).eq("id", data);
  return data as string;
}
let day = 0;
async function dueRun(planId: string, projectId: string) {
  const { data, error } = await admin
    .from("auto_runs")
    .insert({ plan_id: planId, owner_id: aliceId, project_id: projectId, due_at: new Date(Date.now() + (20 + 24 * day++) * HOUR).toISOString(), generate_at: new Date(Date.now() - 60_000).toISOString() })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}
const runOf = async (id: string) => (await admin.from("auto_runs").select("status, reason, reason_detail, attempts").eq("id", id).single()).data!;
// 自動投稿の文の AI を、枠の数え方の今月（AS_OF）に usd だけ使ったことにする
const spendAuto = (usd: number, at = AS_OF) => admin.from("ai_usage").insert({ owner_id: aliceId, purpose: "auto_post", model: "test", cost_usd: usd, created_at: at });
const reserveImages = (images: number) =>
  admin.rpc("reserve_ai_images", { p_owner_id: aliceId, p_project_id: null as unknown as string, p_model: "gemini-nano-banana-2.1", p_images: images, p_cost_usd: 0.04 * images, p_scope_owner: aliceId, p_as_of: AS_OF, p_auto: true });

async function removeFiles() {
  for (const dir of [`${aliceId}/gen`, aliceId]) {
    const { data } = await admin.storage.from("post-media").list(dir, { limit: 1000 });
    const files = (data ?? []).filter((o) => o.id).map((o) => `${dir}/${o.name}`);
    if (files.length) await admin.storage.from("post-media").remove(files);
  }
}
const operatorKeys = () => admin.from("operator_notifications").delete().like("key", `auto_quota:${aliceId}:%`);

beforeAll(async () => {
  ({ client: alice, userId: aliceId } = await signUpNewUser());
  await admin.from("legal_consents").insert({ user_id: aliceId, version: "2026-11-16", via: "signup" });
  await admin.from("ai_image_notices").insert({ owner_id: aliceId });
  threadsAccount = await saveConnectedAccount(admin, { ownerId: aliceId, sns: "threads", externalId: `th-${randomUUID()}`, displayName: "A", handle: "a", accessToken: "t", expiresAt: new Date("2099-01-01"), scopes: [] }, key);
  igAccount = await saveConnectedAccount(admin, { ownerId: aliceId, sns: "instagram", externalId: `ig-${randomUUID()}`, displayName: "A", handle: "a", accessToken: "t", expiresAt: new Date("2099-01-01"), scopes: [] }, key);
  setAiBudgetTestScope({ scopeSelf: true, asOf: new Date(AS_OF) });
});

afterEach(async () => {
  generatorThrows = null;
  push.mockClear();
  operatorFetch.mockClear();
  vi.mocked(generate).mockClear();
  await admin.from("notification_log").delete().eq("user_id", aliceId);
  await operatorKeys();
  await admin.from("ai_usage").delete().eq("owner_id", aliceId);
  await admin.from("ai_image_jobs").delete().eq("owner_id", aliceId);
  await admin.from("projects").delete().in("id", projects.splice(0));
  await removeFiles();
});

afterAll(async () => {
  setAiBudgetTestScope(null);
  await removeFiles();
  await deleteUser(aliceId);
  for (const table of ["auto_plans", "auto_runs", "ai_usage", "ai_image_jobs"] as const) {
    const { count } = await admin.from(table).select("*", { count: "exact", head: true }).eq("owner_id", aliceId);
    expect(count).toBe(0);
  }
  expect((await admin.from("notification_log").select("*", { count: "exact", head: true }).eq("user_id", aliceId)).count).toBe(0);
});

describe("枠で断られた回（2026-12-27 本番の再現）", () => {
  it("画像の枠を使い切った回は、画像なしの下書き（理由は ai_limit・戻る日つき）。続けての失敗には数えない", async () => {
    // 1 回に予約できるのは 4 枚まで
    for (let left = AUTO_PHOTO_LIMITS.userMonthlyImages; left > 0; left -= 4) expect((await reserveImages(Math.min(4, left))).data?.[0]?.status).toBe("ok");
    const p = await project();
    const id = await plan(p, true);
    const r1 = await dueRun(id, p);
    const r2 = await dueRun(id, p);
    await makeDueRuns(admin, deps(), new Date(), { ownerIds: [aliceId] });
    const want = quotaDetail("image", "user_limit", new Date(AS_OF));
    for (const r of [r1, r2]) expect(await runOf(r)).toMatchObject({ status: "held", reason: "ai_limit", reason_detail: want });
    expect(generate).not.toHaveBeenCalled();
    await reviewPlans(admin, deps(), new Date(), { ownerIds: [aliceId] });
    expect((await admin.from("auto_plans").select("status").eq("id", id).single()).data?.status).toBe("active");
  });

  it("文の AI の枠を使い切った回は、飛ばす（理由は ai_limit・戻る日つき）。やり直さない", async () => {
    await spendAuto(9);
    const p = await project();
    const id = await plan(p, false);
    const r = await dueRun(id, p);
    await makeDueRuns(admin, deps(), new Date(), { ownerIds: [aliceId] });
    // テストでは全体の枠（$10）も本人の分だけで数え、全体の枠を先に確かめるので、どちらに届いたかは見込みの額で変わる
    const run = await runOf(r);
    expect(run).toMatchObject({ status: "skipped", reason: "ai_limit", attempts: 1 });
    expect([quotaDetail("text", "user_limit", new Date()), quotaDetail("text", "global_limit", new Date())]).toContain(run.reason_detail);
  });

  it("予約つきの呼び出し（シリーズの案など）が枠で断って投げたときも、error にせず 1 回で ai_limit にして飛ばす", async () => {
    generatorThrows = new AiBudgetDenied("今月の AI の利用が上限に達しました", "user_limit");
    const p = await project();
    const id = await plan(p, false);
    const r = await dueRun(id, p);
    await makeDueRuns(admin, deps(), new Date(), { ownerIds: [aliceId] });
    expect(await runOf(r)).toMatchObject({ status: "skipped", reason: "ai_limit", reason_detail: quotaDetail("text", "user_limit", new Date()), attempts: 1 });
    // 作れなかった回の知らせ（auto_failed）には入れない
    expect((await collectAutoNotices(admin, new Date(), { ownerIds: [aliceId] })).filter((x) => x.kind === "auto_failed")).toEqual([]);
  });

  it("運営者が止めているときに投げた断りは、止めた回（canceled・operator_hold）にする", async () => {
    generatorThrows = new AiBudgetDenied("止めています", "auto_post_hold");
    const p = await project();
    const id = await plan(p, false);
    const r = await dueRun(id, p);
    await makeDueRuns(admin, deps(), new Date(), { ownerIds: [aliceId] });
    expect(await runOf(r)).toMatchObject({ status: "canceled", reason: "operator_hold" });
  });
});

describe("知らせ（月に 1 回）", () => {
  it("使い切った: スマホの通知・メール・運営者に 1 回ずつ。次のジョブでは送らない", async () => {
    generatorThrows = new AiBudgetDenied("x", "user_limit");
    const p = await project();
    const id = await plan(p, false);
    await dueRun(id, p);
    await makeDueRuns(admin, deps(), new Date(), { ownerIds: [aliceId] });
    const notices = await collectQuotaNotices(admin, NOON, { ownerIds: [aliceId] });
    expect(notices.filter((x) => x.kind === "auto_quota")).toMatchObject([{ scope: "text", projectId: p, key: `${jstMonthKey(NOON)}:text` }]);

    expect(await notifyQuota(admin, deps(), NOON, { ownerIds: [aliceId] })).toBeGreaterThanOrEqual(1);
    expect(push).toHaveBeenCalledWith(admin, aliceId, expect.objectContaining({ title: "自動投稿で AI を使える量を使い切りました", url: `/projects/${p}/auto` }));
    expect(operatorFetch).toHaveBeenCalledTimes(1);
    push.mockClear();
    operatorFetch.mockClear();
    await notifyQuota(admin, deps(), NOON, { ownerIds: [aliceId] });
    expect(push).not.toHaveBeenCalled();
    expect(operatorFetch).not.toHaveBeenCalled();

    // メールの候補にも入る（送ったかどうかは mailAutoNotices が channel = email で数える）
    const mail = (await collectAutoNotices(admin, NOON, { ownerIds: [aliceId] })).filter((x) => x.kind === "auto_quota");
    expect(mail).toHaveLength(1);
    expect(mail[0].reason).toContain("自動投稿で AI を使える量を使い切りました");
  });

  it("残りわずか: 文の AI が 2 回分以下になったら知らせる。それより多ければ知らせない。画像は画像を付ける回し方だけ", async () => {
    const p = await project();
    await plan(p, false);
    // 登録して 7 日までなので、文の AI の枠は $4.9 の 3 分の 1（$1.63。1 人の枠を $9 に上げても変えていない）
    expect((await collectQuotaNotices(admin, NOON, { ownerIds: [aliceId] })).filter((x) => x.kind === "auto_quota_low")).toEqual([]);
    await spendAuto(1.4, NOON.toISOString());
    const low = (await collectQuotaNotices(admin, NOON, { ownerIds: [aliceId] })).filter((x) => x.kind === "auto_quota_low");
    expect(low).toMatchObject([{ scope: "text", projectId: p, left: 1 }]);
    await notifyQuota(admin, deps(), NOON, { ownerIds: [aliceId] });
    expect(push).toHaveBeenCalledWith(admin, aliceId, expect.objectContaining({ title: "自動投稿で AI を使える量が残りわずかです", body: expect.stringContaining("あと 1 本ほど") }));
    // 残りわずかは運営者に知らせない
    expect(operatorFetch).not.toHaveBeenCalled();
  });
});
