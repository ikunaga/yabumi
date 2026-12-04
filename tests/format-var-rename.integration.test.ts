// フォーマットの変数の名前を変えたときの付け替え（20261204110000_rename_format_vars。2026-12-04 オーナーの指摘）:
// そのフォーマットの記録の言葉のキーと、そのフォーマットを使う本人の回し方の決め方（format_vars・format_var_modes）を付け替える。
// ほかの行（別のフォーマット・ほかの人）には触れない。ほかの人・anon は呼べない。合わない組は断る
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { addFormat, renameFormatVars, updateFormat } from "@/lib/post-formats/store";
import { renameToken, usedRoundKeys, type FormatSeries } from "@/lib/post-formats/series";
import { adminClient, anonClient, deleteUser, signUpNewUser, type TestClient } from "./helpers/supabase";

const admin = adminClient();
let alice: TestClient;
let aliceId: string;
let bob: TestClient;
let bobId: string;
let projectId: string;

const BODY = "連想映画クイズ🎬\n{キーワード}\nこの 5 つから連想する映画は？答えは{答え方}で";
const SERIES: FormatSeries = {
  vars: [
    { name: "映画", mode: "ai", instruction: "だれでも知っている映画を 1 つ", unique: true },
    { name: "キーワード", mode: "ai", instruction: "{映画}を連想できる言葉を 5 つ", unique: false },
    { name: "答え方", mode: "hand", instruction: "", unique: false },
  ],
};
const RENAMES = [
  { from: "映画", to: "作品" },
  { from: "答え方", to: "回答方法" },
];
// 名前を変えたあとのフォーマット（画面と同じく、本文と指示の {古い名前} も置き換える）
const renamed = () => {
  let body = BODY;
  let vars = SERIES.vars;
  for (const r of RENAMES) {
    body = renameToken(body, r.from, r.to);
    vars = vars.map((v) => ({ ...v, name: v.name === r.from ? r.to : v.name, instruction: renameToken(v.instruction, r.from, r.to) }));
  }
  return { name: "連想映画クイズ", body, series: { vars } };
};

async function savePlan(formatId: string, materials: Record<string, unknown>, planId: string | null = null) {
  return alice.rpc("save_auto_plan", {
    p_plan_id: planId as unknown as string,
    p_project_id: projectId,
    p_name: "連想映画クイズ",
    p_kind: "series",
    p_materials: { format_id: formatId, ...materials },
    p_targets: { threads: "auto" },
    p_x_link: "never",
    p_schedule: { weekdays: [1, 2, 3, 4, 5, 6, 7], time: "09:00", every_weeks: 1, start: "2026-11-01" },
    p_instructions: [],
    p_lead_hours: 24,
    p_consent: true,
  });
}
async function addRounds(formatId: string, rows: Record<string, string>[]) {
  const { error } = await admin.from("post_format_rounds").insert(rows.map((values) => ({ format_id: formatId, owner_id: aliceId, values, source: "hand" })));
  if (error) throw error;
}
// 同じ insert で足した記録は created_at が同じになるので、中身で並べる
const roundsOf = async (formatId: string) => ((await admin.from("post_format_rounds").select("values").eq("format_id", formatId)).data ?? []).map((r) => r.values as Record<string, string>).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
const materialsOf = async (planId: string) => (await admin.from("auto_plans").select("materials").eq("id", planId).single()).data!.materials as Record<string, unknown>;

beforeAll(async () => {
  ({ client: alice, userId: aliceId } = await signUpNewUser());
  ({ client: bob, userId: bobId } = await signUpNewUser());
  await admin.from("legal_consents").insert({ user_id: aliceId, version: "2026-11-16", via: "signup" });
  projectId = (await alice.from("projects").insert({ name: "ねむり日和", product_type: "app" }).select("id").single()).data!.id;
});

afterAll(async () => {
  await deleteUser(aliceId);
  await deleteUser(bobId);
});

describe("rename_format_vars", () => {
  it("名前を変えると、記録のキーと、そのフォーマットを使う回し方 2 つの決め方を付け替える。値は変わらない。別のフォーマットには触れない", async () => {
    const formatId = await addFormat(alice, projectId, { name: "連想映画クイズ", body: BODY, series: SERIES });
    const otherId = await addFormat(alice, projectId, { name: "連想映画クイズ（別）", body: BODY, series: SERIES });
    await addRounds(formatId, [
      { 映画: "千と千尋の神隠し", キーワード: "湯屋・名前", 答え方: "リプ" },
      { 映画: "となりのトトロ", キーワード: "森・バス", 答え方: "リプ" },
    ]);
    await addRounds(otherId, [{ 映画: "風の谷のナウシカ", キーワード: "腐海", 答え方: "リプ" }]);
    const plan1 = (await savePlan(formatId, { format_vars: { 答え方: { value: "リプ" } } })).data!;
    const plan2 = (await savePlan(formatId, { format_vars: { 答え方: { instruction: "答え方を 1 つ" } } })).data!;
    const plan3 = (await savePlan(otherId, { format_vars: { 答え方: { value: "リプ" } } })).data!;
    expect([plan1, plan2, plan3].every(Boolean)).toBe(true);
    const otherBefore = { rounds: await roundsOf(otherId), plan: await materialsOf(plan3) };

    await updateFormat(alice, projectId, formatId, renamed());
    await renameFormatVars(alice, formatId, RENAMES);

    expect(await roundsOf(formatId)).toEqual(
      [
        { 作品: "千と千尋の神隠し", キーワード: "湯屋・名前", 回答方法: "リプ" },
        { 作品: "となりのトトロ", キーワード: "森・バス", 回答方法: "リプ" },
      ].sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y))),
    );
    expect(await materialsOf(plan1)).toEqual({ format_id: formatId, format_vars: { 回答方法: { value: "リプ" } }, format_var_modes: { 作品: "ai", キーワード: "ai", 回答方法: "hand" } });
    expect(((await materialsOf(plan2)) as { format_vars: unknown }).format_vars).toEqual({ 回答方法: { instruction: "答え方を 1 つ" } });
    // 別のフォーマットの記録と回し方は、そのまま
    expect({ rounds: await roundsOf(otherId), plan: await materialsOf(plan3) }).toEqual(otherBefore);

    // 「前の投稿と同じ言葉にならないようにする」は、新しい名前でも前の回の言葉を見る
    const series = renamed().series;
    expect(usedRoundKeys(series, (await roundsOf(formatId)).map((values) => ({ values }))).has("作品:千と千尋の神隠し")).toBe(true);

    // 付け替えたあとの決め方は、save_auto_plan の決まりにそのまま通る（保存し直しても断られない）
    const m = (await materialsOf(plan1)) as { format_vars: unknown };
    expect((await savePlan(formatId, { format_vars: m.format_vars }, plan1)).error).toBeNull();
  });

  it("2 つの名前を入れ替えると、言葉も入れ替わり、どちらも失われない", async () => {
    const series: FormatSeries = {
      vars: [
        { name: "上", mode: "ai", instruction: "上の句", unique: false },
        { name: "下", mode: "ai", instruction: "下の句", unique: false },
      ],
    };
    const formatId = await addFormat(alice, projectId, { name: "入れ替え", body: "{上}\n{下}", series });
    await addRounds(formatId, [{ 上: "いち", 下: "に" }]);
    await updateFormat(alice, projectId, formatId, { name: "入れ替え", body: "{下}\n{上}", series: { vars: [{ ...series.vars[0], name: "下" }, { ...series.vars[1], name: "上" }] } });
    await renameFormatVars(alice, formatId, [
      { from: "上", to: "下" },
      { from: "下", to: "上" },
    ]);
    expect(await roundsOf(formatId)).toEqual([{ 下: "いち", 上: "に" }]);
  });

  it("ほかの人のフォーマットと anon は断る。行は変わらない", async () => {
    const formatId = await addFormat(alice, projectId, { name: "ほかの人", body: BODY, series: SERIES });
    await addRounds(formatId, [{ 映画: "もののけ姫", キーワード: "森", 答え方: "リプ" }]);
    const before = await roundsOf(formatId);
    const byBob = await bob.rpc("rename_format_vars", { p_format_id: formatId, p_renames: [{ from: "映画", to: "答え方" }] });
    expect(byBob.error?.code).toBe("42501");
    const byAnon = await anonClient().rpc("rename_format_vars", { p_format_id: formatId, p_renames: [{ from: "映画", to: "答え方" }] });
    expect(byAnon.error).not.toBeNull();
    expect(await roundsOf(formatId)).toEqual(before);
  });

  it("合わない組（13 組・{ } 入り・空白・新しい名前が変数にない・新しい名前の重なり・同じ名前）は断る", async () => {
    const formatId = await addFormat(alice, projectId, { name: "合わない組", body: BODY, series: SERIES });
    await addRounds(formatId, [{ 映画: "紅の豚", キーワード: "空", 答え方: "リプ" }]);
    const before = await roundsOf(formatId);
    const bad: unknown[] = [
      [],
      Array.from({ length: 13 }, (_, i) => ({ from: `x${i}`, to: "映画" })),
      [{ from: "{映画}", to: "映画" }],
      [{ from: " 映画", to: "キーワード" }],
      [{ from: "作品", to: "ない名前" }],
      [
        { from: "a", to: "映画" },
        { from: "b", to: "映画" },
      ],
      [{ from: "映画", to: "映画" }],
      [{ from: "映画", to: "キーワード", extra: 1 }],
      { from: "映画", to: "キーワード" },
    ];
    for (const p of bad) {
      const { error } = await alice.rpc("rename_format_vars", { p_format_id: formatId, p_renames: p as never });
      expect(error?.code, JSON.stringify(p)).toBe("22023");
    }
    expect(await roundsOf(formatId)).toEqual(before);
  });
});
