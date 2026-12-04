// フォーマットの送り先の SNS（20261204100000_format_sns。docs/design/post-formats.md の 12）:
// 本人は保存して読める・空でも保存できる・送り先の欄のない古い画面から保存しても消えない・
// 知らない SNS の名前・重なり・9 個以上は DB が断る・ほかの人の行には書けない・ほかの人のプロジェクトには足せない
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addFormat, getFormat, listFormats, updateFormat } from "@/lib/post-formats/store";
import { adminClient, deleteUser, signUpNewUser, type TestClient } from "./helpers/supabase";

const admin = adminClient();
let alice: TestClient;
let bob: TestClient;
let aliceId: string;
let bobId: string;
let project: string;
let bobProject: string;

beforeAll(async () => {
  ({ client: alice, userId: aliceId } = await signUpNewUser());
  ({ client: bob, userId: bobId } = await signUpNewUser());
  project = (await alice.from("projects").insert({ name: "こむぎ日和", product_type: "shop" }).select("id").single()).data!.id;
  bobProject = (await bob.from("projects").insert({ name: "ことばの教室" }).select("id").single()).data!.id;
});
afterAll(async () => {
  await deleteUser(aliceId);
  await deleteUser(bobId);
});

describe("フォーマットの送り先", () => {
  let id: string;

  it("本人は送り先を保存して読める。並びは SNS の順にそろえ、知らない名前と重なりは画面とサーバーで捨てる", async () => {
    id = await addFormat(alice, project, { name: "新メニュー", body: "{何が}が出ました", sns: ["instagram", "threads", "threads", "myspace"] });
    expect((await getFormat(alice, project, id))?.sns).toEqual(["threads", "instagram"]);
    expect((await listFormats(alice, project))[0].sns).toEqual(["threads", "instagram"]);
  });

  it("空でも保存できる（決めていない）。送り先を渡さない古い画面から保存しても、送り先は消えない", async () => {
    const empty = await addFormat(alice, project, { name: "今日のお店", body: "{何が}" });
    expect((await getFormat(alice, project, empty))?.sns).toEqual([]);
    await updateFormat(alice, project, id, { name: "新メニューのお知らせ", body: "{何が}が出ました" });
    expect(await getFormat(alice, project, id)).toMatchObject({ name: "新メニューのお知らせ", sns: ["threads", "instagram"] });
    await updateFormat(alice, project, id, { name: "新メニューのお知らせ", body: "{何が}が出ました", sns: [] });
    expect((await getFormat(alice, project, id))?.sns).toEqual([]);
    await updateFormat(alice, project, id, { name: "新メニューのお知らせ", body: "{何が}が出ました", sns: ["note", "x"] });
  });

  it("知らない SNS の名前・重なり・9 個以上・null は DB が断る（直接書いても）", async () => {
    for (const sns of [["myspace"], ["x", "x"], ["x", "threads", "instagram", "facebook", "tiktok", "youtube", "note", "substack", "x"]]) {
      const { error } = await alice.from("post_formats").update({ sns }).eq("id", id);
      expect(error?.code).toBe("23514");
    }
    const { error } = await alice.from("post_formats").update({ sns: null as unknown as string[] }).eq("id", id);
    expect(error).not.toBeNull();
    const { error: e2 } = await alice.from("post_formats").insert({ project_id: project, owner_id: aliceId, name: "だめ", body: "{何が}", sns: ["line"] });
    expect(e2?.code).toBe("23514");
    expect((await getFormat(alice, project, id))?.sns).toEqual(["x", "note"]);
  });

  it("ほかの人は、送り先を読めない・書けない。ほかの人のプロジェクトには、送り先つきでも足せない", async () => {
    const { data: seen } = await bob.from("post_formats").select("sns").eq("id", id);
    expect(seen).toEqual([]);
    const { data: changed } = await bob.from("post_formats").update({ sns: ["tiktok"] }).eq("id", id).select("id");
    expect(changed ?? []).toEqual([]);
    const { error } = await bob.from("post_formats").insert({ project_id: project, owner_id: bobId, name: "のっとり", body: "{何が}", sns: ["x"] });
    expect(error).not.toBeNull();
    await expect(addFormat(bob, project, { name: "のっとり", body: "{何が}", sns: ["x"] })).rejects.toThrow();
    expect((await admin.from("post_formats").select("sns").eq("id", id).single()).data?.sns).toEqual(["x", "note"]);
    // 自分のプロジェクトには足せる
    const mine = await addFormat(bob, bobProject, { name: "教室のお知らせ", body: "{何が}", sns: ["facebook"] });
    expect((await getFormat(bob, bobProject, mine))?.sns).toEqual(["facebook"]);
  });
});
