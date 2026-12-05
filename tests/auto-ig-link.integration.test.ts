// 自動投稿の Instagram の最後の一言「▶︎ 〇〇はプロフィールのリンクから」（2026-12-05 オーナーの決定 B。src/lib/auto-post/ig-link.ts・engine.ts の draftRun）:
// リンク先があれば毎回入れる（設定のスイッチはない）。Instagram の本文の URL は外す。一言の分は AI の字数の枠から引く。二重に入れない。
// 一言を合わせて 2,200 字をこえたら下書きに回す。テストで 1 本つくる → 確認待ち → 送信で同じ本文。
// 偽の AI・偽の画像で通し、本物の AI・本物の SNS は呼ばない。回の取り出しはテストの利用者だけに絞り、最後にテストの行が 0 件になることを確かめる
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import type { CallCheck } from "@/lib/ai/ai-check";
import { setAiBudgetTestScope } from "@/lib/ai/budget";
import type { GenerateImage } from "@/lib/ai/gemini-image";
import type { AutoPostGenerator } from "@/lib/auto-post/ai";
import { adoptSample, makeDueRuns, makeSample, makeSampleImage, NO_PLAN_ID, type EngineDeps } from "@/lib/auto-post/engine";
import { IG_LINK_TOO_LONG } from "@/lib/auto-post/labels";
import { toPlan } from "@/lib/auto-post/plan-row";
import { addFormat } from "@/lib/post-formats/store";
import { saveConnectedAccount } from "@/lib/sns/accounts";
import type { SnsAdapter } from "@/lib/sns/adapters/types";
import { publishDueTargets } from "@/lib/sns/publisher";
import { adminClient, deleteUser, signUpNewUser, type TestClient } from "./helpers/supabase";

const admin = adminClient();
const key = randomBytes(32);
let alice: TestClient;
let aliceId: string;
const accounts: Partial<Record<"threads" | "instagram", string>> = {};
const HOUR = 3_600_000;
const AS_OF = "2100-01-01T00:00:00Z";
const scopeOpts = () => ({ ownerIds: [aliceId] });
const usage = { inputTokens: 100, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 50 };

const BOOKING_URL = "https://pan.example.com/booking";
const PROFILE_URL = "https://pan.example.com/ig-profile";
const LINE = "▶︎ ご予約はプロフィールのリンクから";

const JPEG = Uint8Array.from(Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==", "base64"));
const generate: GenerateImage = vi.fn(async () => ({ bytes: JPEG, mimeType: "image/jpeg", inputTokens: 100 }));
const callScene = vi.fn(async () => ({
  output: { ideas: [{ title: "店先", scene: "木の机の上に、焼きたてのパンが並んでいる", why: "" }] },
  stopReason: "end_turn" as const,
  model: "claude-opus-5-5",
  usage: { inputTokens: 10, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 5 },
}));

// 偽の AI: 呼ぶたびに少しずつ違う文。Instagram の文を差し替えられる
let n = 0;
let igText: (base: string) => string = (base) => `${base}\nご予約はこちら：\n${BOOKING_URL}`;
const generator = vi.fn<AutoPostGenerator>(async (input) => {
  const base = `今日のパンの話 ${++n} ${"いろはにほへとちりぬるを".slice(n % 5)}`;
  return { ok: true as const, texts: Object.fromEntries(input.sns.map((s) => [s, s === "instagram" ? igText(base) : base])), pillar: "お店の日々", concern: "none" };
});
const callCheck: CallCheck = vi.fn(async () => ({ output: { summary: "よい", findings: [] }, stopReason: "end_turn", model: "claude-opus-5-5", usage }));
const push = vi.fn(async () => ({ sent: 1, removed: 0, failed: 0 }));
const deps = (): EngineDeps => ({ generator, callCheck, push, fakeSeries: true, image: { generate, model: "gemini-nano-banana-2.1", callScene, scopeOwner: aliceId, asOf: new Date(AS_OF) } });

const IMAGE = { source: "ai", style: "illustration", size: "auto", headline: "none" };
const projects: string[] = [];
async function project(opts: { destination?: boolean; profile?: boolean } = {}) {
  const { data, error } = await alice.from("projects").insert({ name: "パン屋", product_type: "shop" }).select("id").single();
  if (error) throw error;
  projects.push(data.id);
  await admin.from("project_social_accounts").insert(Object.values(accounts).map((a) => ({ project_id: data.id, social_account_id: a, owner_id: aliceId })));
  if (opts.destination) await alice.from("project_destinations").insert({ project_id: data.id, kind: "booking", label: "予約", url: BOOKING_URL, position: 0 });
  if (opts.profile)
    await admin.from("short_links").insert({ owner_id: aliceId, project_id: data.id, code: randomBytes(5).toString("hex"), destination_url: PROFILE_URL, sns: "instagram", kind: "profile", label: "Instagram のプロフィール" });
  return data.id as string;
}
const planArgs = (projectId: string, over: Record<string, unknown> = {}) => ({
  p_plan_id: null as unknown as string,
  p_project_id: projectId,
  p_name: "ネタ帳から",
  p_kind: "notes",
  p_materials: { note_order: "old_first" },
  p_targets: { threads: "auto", instagram: "auto" },
  p_x_link: "never",
  p_schedule: { weekdays: [1, 2, 3, 4, 5, 6, 7], time: "09:00", every_weeks: 1, start: "2026-11-01" },
  p_instructions: [] as string[],
  p_lead_hours: 24,
  p_consent: true,
  p_image: IMAGE,
  ...over,
});
async function plan(projectId: string, over: Record<string, unknown> = {}) {
  const { data, error } = await alice.rpc("save_auto_plan", planArgs(projectId, over));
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
const note = (projectId: string, body: string) => alice.from("idea_notes").insert({ project_id: projectId, body });
const runOf = async (id: string) => (await admin.from("auto_runs").select("status, reason, reason_detail, post_id, material_ref").eq("id", id).single()).data!;
async function textsOf(postId: string) {
  const { data: post } = await admin.from("posts").select("body").eq("id", postId).single();
  const { data } = await admin.from("post_targets").select("id, sns, status, body_override").eq("post_id", postId);
  return Object.fromEntries(data!.map((t) => [t.sns, { id: t.id, status: t.status, text: t.body_override ?? post!.body }]));
}
const count = (text: string, part: string) => text.split(part).length - 1;

beforeAll(async () => {
  ({ client: alice, userId: aliceId } = await signUpNewUser());
  await admin.from("legal_consents").insert({ user_id: aliceId, version: "2026-11-16", via: "signup" });
  await admin.from("ai_image_notices").insert({ owner_id: aliceId });
  for (const sns of ["threads", "instagram"] as const)
    accounts[sns] = await saveConnectedAccount(admin, { ownerId: aliceId, sns, externalId: `${sns}-${randomUUID()}`, displayName: "A", handle: "a", accessToken: "t", expiresAt: new Date("2099-01-01"), scopes: [] }, key);
  setAiBudgetTestScope({ scopeSelf: true, asOf: new Date(AS_OF) });
});

afterEach(async () => {
  generator.mockClear();
  igText = (base) => `${base}\nご予約はこちら：\n${BOOKING_URL}`;
  await admin.from("auto_sample_runs").delete().eq("owner_id", aliceId);
  await admin.from("projects").delete().in("id", projects.splice(0));
});

afterAll(async () => {
  setAiBudgetTestScope(null);
  await admin.from("ai_usage").delete().eq("owner_id", aliceId);
  await admin.from("ai_image_jobs").delete().eq("owner_id", aliceId);
  for (const dir of [`${aliceId}/gen`, aliceId]) {
    const { data } = await admin.storage.from("post-media").list(dir, { limit: 1000 });
    const files = (data ?? []).filter((f) => f.id).map((f) => `${dir}/${f.name}`);
    if (files.length) await admin.storage.from("post-media").remove(files);
  }
  await deleteUser(aliceId);
  for (const table of ["auto_plans", "auto_runs", "auto_samples", "auto_sample_runs", "short_links", "post_formats", "posts", "ai_usage", "ai_image_jobs"] as const) {
    const { count: c } = await admin.from(table).select("*", { count: "exact", head: true }).eq("owner_id", aliceId);
    expect(c, table).toBe(0);
  }
});

describe("Instagram の最後の一言", () => {
  it("リンク先があれば、URL を外して最後に一言を入れる。一言の分を引いて書かせる", async () => {
    const p = await project({ destination: true });
    await note(p, "週末だけのあんバターを始めました");
    const run = await dueRun(await plan(p), p);
    await makeDueRuns(admin, deps(), new Date(), scopeOpts());
    const input = generator.mock.calls[0][0];
    expect(input.maxLength.instagram).toBe(2200 - `\n\n${LINE}`.length);

    const r = await runOf(run);
    expect(r.status, JSON.stringify(r)).toBe("scheduled");
    expect(r.material_ref).toMatchObject({ ig_link: "destination" });
    const t = await textsOf(r.post_id!);
    expect(t.instagram.text).not.toContain("https://");
    expect(t.instagram.text).not.toContain("こちら");
    expect(t.instagram.text.endsWith(`\n\n${LINE}`)).toBe(true);
    expect(t.threads.text).not.toContain("プロフィールのリンク");
  });

  it("もう一言が入っていれば、二重に入れない", async () => {
    igText = (base) => `${base}\n\n${LINE}`;
    const p = await project({ destination: true });
    await note(p, "食パンの焼き上がりは 11 時です");
    const run = await dueRun(await plan(p), p);
    await makeDueRuns(admin, deps(), new Date(), scopeOpts());
    const t = await textsOf((await runOf(run)).post_id!);
    expect(count(t.instagram.text, "プロフィールのリンク")).toBe(1);
  });

  it("Instagram のプロフィール用の短縮リンクがあれば、その行き先で決める（記録は profile）", async () => {
    const p = await project({ destination: true, profile: true });
    await note(p, "雨の日は少しだけ早く閉めます");
    const run = await dueRun(await plan(p), p);
    await makeDueRuns(admin, deps(), new Date(), scopeOpts());
    const r = await runOf(run);
    expect(r.material_ref).toMatchObject({ ig_link: "profile" });
    // プロフィールのリンクの行き先は登録したリンク先にないので、宣伝するものの種類（お店）の言い方になる
    expect((await textsOf(r.post_id!)).instagram.text.endsWith("▶︎ ご予約・お店の場所はプロフィールのリンクから")).toBe(true);
  });

  it("リンク先がなければ、URL を外すだけで一言は入れない", async () => {
    const p = await project();
    await note(p, "新しい窯が届きました");
    const run = await dueRun(await plan(p), p);
    await makeDueRuns(admin, deps(), new Date(), scopeOpts());
    const r = await runOf(run);
    expect(r.material_ref).toMatchObject({ ig_link: "none" });
    expect(generator.mock.calls[0][0].maxLength.instagram).toBe(2200);
    const t = await textsOf(r.post_id!);
    expect(t.instagram.text).not.toContain("https://");
    expect(t.instagram.text).not.toContain("プロフィールのリンク");
  });

  it("一言を合わせて 2,200 字をこえたら、送らずに下書きに回す（下書きにも一言は 1 つ）", async () => {
    // 本文だけなら 2,200 字に収まり、一言を足すとこえる長さ
    igText = (base) => `${base}\n${"あ".repeat(2165)}`;
    const p = await project({ destination: true });
    await note(p, "長い話");
    const run = await dueRun(await plan(p), p);
    await makeDueRuns(admin, deps(), new Date(), scopeOpts());
    const r = await runOf(run);
    expect(r.status, JSON.stringify(r)).toBe("held");
    expect(r.reason).toBe("too_long");
    expect(r.reason_detail).toBe(IG_LINK_TOO_LONG);
    expect(count((await textsOf(r.post_id!)).instagram.text, LINE)).toBe(1);
  });

  it("フォーマット（シリーズ）にも入れる。フォーマットの文に書いた URL は外す", async () => {
    const p = await project({ destination: true });
    const body = `今日のパン：{ひとこと}\nご予約はこちら：\n${BOOKING_URL}`;
    const formatId = await addFormat(alice, p, { name: `今日のパン ${randomUUID().slice(0, 4)}`, body, series: { vars: [{ name: "ひとこと", mode: "ai", instruction: "今日のひとこと", unique: false }] } });
    const run = await dueRun(await plan(p, { p_kind: "series", p_materials: { format_id: formatId }, p_targets: { instagram: "auto" } }), p);
    await makeDueRuns(admin, deps(), new Date(), scopeOpts());
    const r = await runOf(run);
    expect(r.status, JSON.stringify(r)).toBe("scheduled");
    const t = await textsOf(r.post_id!);
    expect(t.instagram.text).not.toContain("https://");
    expect(t.instagram.text).not.toContain("こちら");
    expect(t.instagram.text.endsWith(`\n\n${LINE}`)).toBe(true);
  });

  it("テストで 1 本つくる → 確認待ち → 送信で、Instagram に同じ本文が出る", async () => {
    const p = await project({ destination: true });
    await note(p, "クロワッサンの日を始めます");
    const id = await plan(p, { p_targets: { threads: "auto", instagram: "review" } });
    const planRow = toPlan((await admin.from("auto_plans").select("*").eq("id", id).single()).data!);
    const s = await makeSample(admin, deps(), { ownerId: aliceId, projectId: p, plan: { ...planRow, id: NO_PLAN_ID } });
    if (!s.ok || !s.sampleId) throw new Error(`テストの 1 本をつくれませんでした: ${JSON.stringify(s)}`);
    const sampleText = s.texts.instagram!;
    expect(sampleText.endsWith(`\n\n${LINE}`)).toBe(true);
    expect(await makeSampleImage(admin, deps(), { ownerId: aliceId, projectId: p, sampleId: s.sampleId })).toMatchObject({ ok: true });

    const adopted = await adoptSample(admin, { ownerId: aliceId, planId: id, sampleId: s.sampleId });
    expect(adopted, JSON.stringify(adopted)).toMatchObject({ ok: true });
    const { data: runs } = await admin.from("auto_runs").select("post_id").eq("plan_id", id);
    const postId = runs![0].post_id!;
    // 確認待ち: 利用者が見る中身も同じ本文
    const t = await textsOf(postId);
    expect(t.instagram.status).toBe("awaiting_approval");
    const { data: pv, error } = await alice.rpc("auto_target_previews", { p_post_id: postId });
    if (error) throw error;
    const ig = pv!.find((r) => r.sns === "instagram")!;
    expect(ig.body).toBe(sampleText);
    expect((await alice.rpc("approve_auto_target", { p_target_id: ig.target_id, p_fingerprint: ig.fingerprint })).error).toBeNull();

    // 送信: Instagram に出る本文も同じ（画像は偽の読み込みで 0 枚にして、文だけを見る）
    await admin.from("posts").update({ planned_at: new Date(Date.now() - 60_000).toISOString(), status: "scheduled" }).eq("id", postId);
    const sent: string[] = [];
    const igAdapter: SnsAdapter = { sns: "instagram", publishText: vi.fn(async (_a, text: string) => (sent.push(text), { externalPostId: "ig1", url: null })), deletePost: vi.fn() };
    const thAdapter: SnsAdapter = { sns: "threads", publishText: vi.fn(async () => ({ externalPostId: "t1", url: null })), deletePost: vi.fn() };
    const out = await publishDueTargets(admin, { adapters: { instagram: igAdapter, threads: thAdapter }, key, loadImages: async () => [] }, { postId });
    expect(out.map((o) => [o.sns, o.result])).toContainEqual(["instagram", "published"]);
    expect(sent[0]).toBe(sampleText);
  });
});
