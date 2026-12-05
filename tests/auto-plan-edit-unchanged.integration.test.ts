// 自動投稿の編集を「開いて何も変えずに保存」しても、設定も予定の回も変わらない（2026-12-05 本番: 21:00 の回し方を開いて
// 何も変えずに保存したら、送る時刻が 18:00 になり、その回ができた）。saveAutoPlan は、前と同じ中身なら DB を書かない
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { TestClient } from "./helpers/supabase";
vi.mock("server-only", () => ({}));
let current: TestClient;
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current }));
vi.mock("@/lib/supabase/admin", async () => ({ createAdminClient: (await import("./helpers/supabase")).adminClient }));

const { adminClient, deleteUser, signUpNewUser } = await import("./helpers/supabase");
const { saveAutoPlan } = await import("@/lib/auto-post/actions");
const { getAutoPlan } = await import("@/lib/auto-post/queries");
const { addUpcomingRuns } = await import("@/lib/auto-post/engine");
const { addFormat } = await import("@/lib/post-formats/store");
const { materialsForInput } = await import("@/lib/auto-post/types");
type AutoPlan = NonNullable<Awaited<ReturnType<typeof getAutoPlan>>>;

const admin = adminClient();
let aliceId: string;
let projectId: string;
let formatId: string;
let planId: string;

// 編集画面（plan-wizard の input()）と同じ形
const fromPlan = (plan: AutoPlan, over: Partial<Parameters<typeof saveAutoPlan>[1]> = {}) => ({
  id: plan.id,
  name: plan.name,
  kind: plan.kind,
  materials: materialsForInput(plan.materials),
  targets: plan.targets,
  xLink: plan.xLink,
  schedule: plan.schedule,
  instructions: plan.instructions,
  image: plan.image,
  leadHours: plan.leadHours,
  consent: true as const,
  ...over,
});

const row = async () => (await admin.from("auto_plans").select("*").eq("id", planId).single()).data!;
const runs = async () => ((await admin.from("auto_runs").select("id, due_at, status").eq("plan_id", planId).order("due_at")).data ?? []).map((r) => `${r.id}:${r.due_at}:${r.status}`);

beforeAll(async () => {
  const u = await signUpNewUser();
  current = u.client;
  aliceId = u.userId;
  await admin.from("legal_consents").insert({ user_id: aliceId, version: "2026-11-23", via: "signup" });
  projectId = (await current.from("projects").insert({ name: "映画の店" }).select("id").single()).data!.id;
  formatId = await addFormat(current, projectId, {
    name: "連想映画クイズ",
    body: "【連想映画クイズ】\n{キーワード}\n答えは明日！",
    series: { vars: [{ name: "映画", mode: "ai", instruction: "だれでも知っている映画", unique: true }, { name: "キーワード", mode: "ai", instruction: "{映画}を連想できる言葉を 5 つ", unique: false }] } as never,
  });
  const r = await saveAutoPlan(projectId, {
    name: "連想映画クイズ",
    kind: "series",
    materials: { format_id: formatId },
    // 本番と同じく X は「確認して送る」（最初の回の確認もある）
    targets: { note: "by_hand", threads: "auto", x: "review" },
    xLink: "never",
    schedule: { weekdays: [1, 2, 3, 4, 5, 6, 7], time: "21:00", every_weeks: 1, start: "2026-11-20" },
    instructions: ["絵文字は 1 つまで"],
    image: null,
    leadHours: 3,
    consent: true,
  });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  planId = (r as { data: { id: string } }).data.id;
  // これから 2 週間の回（作る前の回）を足しておく（テストの利用者だけ）
  await addUpcomingRuns(admin, new Date(), { ownerIds: [aliceId] });
  // いちばん近い回は、もう作ってある（最初の回の確認待ち）ことにする（本番は、確認待ちの X がある回し方だった）
  const { data: first } = await admin.from("auto_runs").select("id").eq("plan_id", planId).order("due_at").limit(1).single();
  await admin.from("auto_runs").update({ status: "review" }).eq("id", first!.id);
});

afterAll(async () => {
  await deleteUser(aliceId);
});

describe("自動投稿の編集を、何も変えずに保存する", () => {
  it("設定（時刻・曜日・送り先・フォーマット・指示・画像・リンク）も、予定の回も変わらない", async () => {
    const before = await row();
    const beforeRuns = await runs();
    expect(beforeRuns.length).toBeGreaterThan(0);
    const loaded = (await getAutoPlan(planId))!;
    // 画面と同じく、空の format_vars を付けて送り返しても「変えていない」とみなす
    const r = await saveAutoPlan(projectId, fromPlan(loaded, { materials: { ...materialsForInput(loaded.materials), format_vars: {} } }));
    expect(r, JSON.stringify(r)).toEqual({ ok: true, data: { id: planId } });
    const after = await row();
    expect(after).toEqual(before);
    expect(after.schedule).toMatchObject({ time: "21:00" });
    expect(after.first_review).toBe(true);
    expect(await runs()).toEqual(beforeRuns);
    expect(beforeRuns.some((x) => x.endsWith(":review"))).toBe(true);
  });

  it("時刻を変えて保存したら、設定が変わり、作る前の回は新しい時刻で作り直される", async () => {
    const loaded = (await getAutoPlan(planId))!;
    const r = await saveAutoPlan(projectId, fromPlan(loaded, { schedule: { ...loaded.schedule, time: "18:00" } }));
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect((await row()).schedule).toMatchObject({ time: "18:00" });
    // save_auto_plan は作る前の回を消す（次のジョブが新しい時刻で足す）
    expect((await runs()).filter((x) => x.endsWith(":waiting"))).toEqual([]);
  });
});
