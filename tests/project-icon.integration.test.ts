// プロジェクトのアイコン（docs/architecture.md の 4.87）。ローカルの Supabase Storage に本当に置いて確かめる。
// 片付けは、テストの利用者の分だけに絞って呼ぶ（ローカル DB のほかの人のアイコンを消さないため）
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withdrawUser } from "@/lib/account/withdraw";
import { PROJECT_ICON_BUCKET, projectIconPath } from "@/lib/projects/icon";
import { ProjectIconError, cleanupProjectIcons, readProjectIcon, removeProjectIcon, removeProjectIconFiles, saveProjectIcon, setProjectIconColor } from "@/lib/projects/icon-store";
import { adminClient, deleteUser, signUpNewUser, type TestClient } from "./helpers/supabase";
import { EXIF_GPS_MARK, includesAscii, testJpeg } from "./helpers/jpeg";

const admin = adminClient();
const icon = () => testJpeg({ width: 256, height: 256 });

let alice: TestClient;
let bob: TestClient;
let aliceId: string;
let bobId: string;
let aliceProject: string;
let bobProject: string;

async function exists(path: string) {
  const { data } = await admin.storage.from(PROJECT_ICON_BUCKET).download(path);
  return Boolean(data);
}
async function keyOf(projectId: string) {
  return (await admin.from("projects").select("icon_key").eq("id", projectId).single()).data!.icon_key;
}

beforeAll(async () => {
  ({ client: alice, userId: aliceId } = await signUpNewUser());
  ({ client: bob, userId: bobId } = await signUpNewUser());
  aliceProject = (await alice.from("projects").insert({ name: "こむぎ日和" }).select("id").single()).data!.id;
  bobProject = (await bob.from("projects").insert({ name: "他人のお店" }).select("id").single()).data!.id;
});

afterAll(async () => {
  for (const [owner, project] of [[aliceId, aliceProject], [bobId, bobProject]]) await removeProjectIconFiles(admin, owner, project);
  await deleteUser(aliceId);
  await deleteUser(bobId);
});

describe("プロジェクトのアイコン", () => {
  it("置いた画像を本人は読め、位置情報などは消えている", async () => {
    const { iconKey } = await saveProjectIcon(alice, admin, aliceProject, icon());
    expect(await keyOf(aliceProject)).toBe(iconKey);
    const got = await readProjectIcon(alice, admin, aliceProject);
    expect(got?.iconKey).toBe(iconKey);
    expect(includesAscii(got!.bytes, EXIF_GPS_MARK)).toBe(false);
  });

  it("他人のプロジェクトのアイコンは読めない（route は 404）・置けない・外せない", async () => {
    expect(await readProjectIcon(bob, admin, aliceProject)).toBeNull();
    await expect(saveProjectIcon(bob, admin, aliceProject, icon())).rejects.toBeInstanceOf(ProjectIconError);
    await expect(removeProjectIcon(bob, admin, aliceProject)).rejects.toBeInstanceOf(ProjectIconError);
    await expect(setProjectIconColor(bob, aliceProject, 2)).rejects.toBeInstanceOf(ProjectIconError);
    expect(await readProjectIcon(alice, admin, aliceProject)).not.toBeNull();
  });

  it("自分の icon_key に他人の鍵を書いても、他人の画像は読めない（場所は本人のフォルダから組み立てる）", async () => {
    const aliceKey = await keyOf(aliceProject);
    const { error } = await bob.from("projects").update({ icon_key: aliceKey }).eq("id", bobProject);
    expect(error).toBeNull();
    expect(await readProjectIcon(bob, admin, bobProject)).toBeNull();
    await bob.from("projects").update({ icon_key: null }).eq("id", bobProject);
  });

  it("利用者のキーでは、バケットを直接読めず、上げられない", async () => {
    const path = projectIconPath(aliceId, aliceProject, (await keyOf(aliceProject))!);
    const { data } = await alice.storage.from(PROJECT_ICON_BUCKET).download(path);
    expect(data).toBeNull();
    const { error } = await alice.storage.from(PROJECT_ICON_BUCKET).upload(`${aliceId}/${aliceProject}/${randomUUID()}.jpg`, icon(), { contentType: "image/jpeg" });
    expect(error).not.toBeNull();
    const { data: list } = await alice.storage.from(PROJECT_ICON_BUCKET).list(`${aliceId}/${aliceProject}`);
    expect(list ?? []).toHaveLength(0);
  });

  it("JPEG でない・256 四方でない画像は断る", async () => {
    await expect(saveProjectIcon(alice, admin, aliceProject, new TextEncoder().encode("<svg/>"))).rejects.toBeInstanceOf(ProjectIconError);
    await expect(saveProjectIcon(alice, admin, aliceProject, testJpeg({ width: 512, height: 512 }))).rejects.toBeInstanceOf(ProjectIconError);
  });

  it("置き換えると前のファイルを消し、外すといまのファイルも消える", async () => {
    const before = (await keyOf(aliceProject))!;
    const { iconKey } = await saveProjectIcon(alice, admin, aliceProject, icon());
    expect(await exists(projectIconPath(aliceId, aliceProject, before))).toBe(false);
    expect(await exists(projectIconPath(aliceId, aliceProject, iconKey))).toBe(true);
    await removeProjectIcon(alice, admin, aliceProject);
    expect(await keyOf(aliceProject)).toBeNull();
    expect(await exists(projectIconPath(aliceId, aliceProject, iconKey))).toBe(false);
  });

  it("色は 0〜5 だけ（DB の check でも守る）", async () => {
    await setProjectIconColor(alice, aliceProject, 4);
    await expect(setProjectIconColor(alice, aliceProject, 6)).rejects.toBeInstanceOf(ProjectIconError);
    const { error } = await alice.from("projects").update({ icon_color: 6 }).eq("id", aliceProject);
    expect(error?.code).toBe("23514");
    await setProjectIconColor(alice, aliceProject, null);
  });

  it("毎日の片付けは、いまのアイコンでないファイルだけを 1 日後に消す", async () => {
    const { iconKey } = await saveProjectIcon(alice, admin, aliceProject, icon());
    const stray = projectIconPath(aliceId, aliceProject, randomUUID());
    await admin.storage.from(PROJECT_ICON_BUCKET).upload(stray, icon(), { contentType: "image/jpeg" });
    expect((await cleanupProjectIcons(admin, { ownerId: aliceId })).removed).toBe(0);
    const later = new Date(Date.now() + 2 * 24 * 3600 * 1000);
    expect((await cleanupProjectIcons(admin, { ownerId: aliceId, now: later })).removed).toBe(1);
    expect(await exists(stray)).toBe(false);
    expect(await exists(projectIconPath(aliceId, aliceProject, iconKey))).toBe(true);
  });

  it("プロジェクトを削除すると、片付けで消える（削除の画面はその場で消す）", async () => {
    const gone = (await alice.from("projects").insert({ name: "消すもの" }).select("id").single()).data!.id;
    const { iconKey } = await saveProjectIcon(alice, admin, gone, icon());
    await alice.from("projects").delete().eq("id", gone);
    const later = new Date(Date.now() + 2 * 24 * 3600 * 1000);
    await cleanupProjectIcons(admin, { ownerId: aliceId, now: later });
    expect(await exists(projectIconPath(aliceId, gone, iconKey))).toBe(false);
  });

  it("退会すると、アイコンのファイルも消える", async () => {
    const { client, userId } = await signUpNewUser();
    const project = (await client.from("projects").insert({ name: "退会する人" }).select("id").single()).data!.id;
    const { iconKey } = await saveProjectIcon(client, admin, project, icon());
    await withdrawUser(admin, userId, {});
    expect(await exists(projectIconPath(userId, project, iconKey))).toBe(false);
  });

  it("片付けの関数は利用者のキーでは呼べない", async () => {
    const { error } = await alice.rpc("cleanup_project_icon_candidates", {});
    expect(error).not.toBeNull();
  });
});
