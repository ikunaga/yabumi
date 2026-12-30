// 個人のアカウントの画像（docs/architecture.md の 4.88）。ローカルの Supabase Storage に本当に置いて確かめる。
// 片付けは、テストの利用者の分だけに絞って呼ぶ（ローカル DB のほかの人の画像を消さないため）
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACCOUNT_AVATAR_BUCKET, accountAvatarPath } from "@/lib/account/avatar";
import { AccountAvatarError, accountAvatarKey, cleanupAccountAvatars, readAccountAvatar, removeAccountAvatar, removeAccountAvatarFiles, saveAccountAvatar } from "@/lib/account/avatar-store";
import { withdrawUser } from "@/lib/account/withdraw";
import { adminClient, anonClient, deleteUser, signUpNewUser, type TestClient } from "./helpers/supabase";
import { EXIF_GPS_MARK, includesAscii, testJpeg } from "./helpers/jpeg";

const admin = adminClient();
const avatar = () => testJpeg({ width: 256, height: 256 });
const later = () => new Date(Date.now() + 2 * 24 * 3600 * 1000);

let alice: TestClient;
let bob: TestClient;
let aliceId: string;
let bobId: string;

async function exists(path: string) {
  const { data } = await admin.storage.from(ACCOUNT_AVATAR_BUCKET).download(path);
  return Boolean(data);
}
async function keyOf(userId: string) {
  return (await admin.from("account_avatars").select("avatar_key").eq("user_id", userId).maybeSingle()).data?.avatar_key ?? null;
}

beforeAll(async () => {
  ({ client: alice, userId: aliceId } = await signUpNewUser());
  ({ client: bob, userId: bobId } = await signUpNewUser());
});

afterAll(async () => {
  for (const id of [aliceId, bobId]) await removeAccountAvatarFiles(admin, id);
  await deleteUser(aliceId);
  await deleteUser(bobId);
});

describe("個人のアカウントの画像", () => {
  it("置いた画像を本人は読め、位置情報などは消えている", async () => {
    const { avatarKey } = await saveAccountAvatar(alice, admin, avatar());
    expect(await keyOf(aliceId)).toBe(avatarKey);
    expect(await accountAvatarKey(alice, aliceId)).toBe(avatarKey);
    const got = await readAccountAvatar(alice, admin);
    expect(got?.avatarKey).toBe(avatarKey);
    expect(includesAscii(got!.bytes, EXIF_GPS_MARK)).toBe(false);
  });

  it("他人の行は読めず、route は本人の画像しか返さない（画像のない人は 404）", async () => {
    expect(await accountAvatarKey(bob, aliceId)).toBeNull();
    const { data } = await bob.from("account_avatars").select("user_id");
    expect(data ?? []).toHaveLength(0);
    expect(await readAccountAvatar(bob, admin)).toBeNull();
    expect(await readAccountAvatar(anonClient(), admin)).toBeNull();
  });

  it("利用者のキーでは account_avatars に insert・update・delete できない（鍵を書くのはサーバーだけ）", async () => {
    const aliceKey = await keyOf(aliceId);
    const ins = await bob.from("account_avatars").insert({ user_id: bobId, avatar_key: aliceKey! });
    expect(ins.error?.code).toBe("42501");
    const upd = await alice.from("account_avatars").update({ avatar_key: randomUUID() }).eq("user_id", aliceId);
    expect(upd.error?.code).toBe("42501");
    const del = await alice.from("account_avatars").delete().eq("user_id", aliceId);
    expect(del.error?.code).toBe("42501");
    expect(await keyOf(aliceId)).toBe(aliceKey);
    expect(await keyOf(bobId)).toBeNull();
  });

  it("利用者のキーでは、バケットを直接読めず、上げられない", async () => {
    const path = accountAvatarPath(aliceId, (await keyOf(aliceId))!);
    const { data } = await alice.storage.from(ACCOUNT_AVATAR_BUCKET).download(path);
    expect(data).toBeNull();
    const { error } = await alice.storage.from(ACCOUNT_AVATAR_BUCKET).upload(`${aliceId}/${randomUUID()}.jpg`, avatar(), { contentType: "image/jpeg" });
    expect(error).not.toBeNull();
    const { data: list } = await alice.storage.from(ACCOUNT_AVATAR_BUCKET).list(aliceId);
    expect(list ?? []).toHaveLength(0);
  });

  it("JPEG でない・256 四方でない・ログインしていないときは断る", async () => {
    await expect(saveAccountAvatar(alice, admin, new TextEncoder().encode("<svg/>"))).rejects.toBeInstanceOf(AccountAvatarError);
    await expect(saveAccountAvatar(alice, admin, testJpeg({ width: 512, height: 512 }))).rejects.toBeInstanceOf(AccountAvatarError);
    await expect(saveAccountAvatar(anonClient(), admin, avatar())).rejects.toBeInstanceOf(AccountAvatarError);
  });

  it("置き換えると前のファイルを消し、外すといまのファイルも消える", async () => {
    const before = (await keyOf(aliceId))!;
    const { avatarKey } = await saveAccountAvatar(alice, admin, avatar());
    expect(await exists(accountAvatarPath(aliceId, before))).toBe(false);
    expect(await exists(accountAvatarPath(aliceId, avatarKey))).toBe(true);
    await removeAccountAvatar(alice, admin);
    expect(await keyOf(aliceId)).toBeNull();
    expect(await exists(accountAvatarPath(aliceId, avatarKey))).toBe(false);
  });

  it("毎日の片付けは、いまの画像でないファイルだけを 1 日後に消す", async () => {
    const { avatarKey } = await saveAccountAvatar(alice, admin, avatar());
    const stray = accountAvatarPath(aliceId, randomUUID());
    await admin.storage.from(ACCOUNT_AVATAR_BUCKET).upload(stray, avatar(), { contentType: "image/jpeg" });
    expect((await cleanupAccountAvatars(admin, { userId: aliceId })).removed).toBe(0);
    expect((await cleanupAccountAvatars(admin, { userId: aliceId, now: later() })).removed).toBe(1);
    expect(await exists(stray)).toBe(false);
    expect(await exists(accountAvatarPath(aliceId, avatarKey))).toBe(true);
  });

  it("退会すると、画像のファイルも行も消える", async () => {
    const { client, userId } = await signUpNewUser();
    const { avatarKey } = await saveAccountAvatar(client, admin, avatar());
    await withdrawUser(admin, userId, {});
    expect(await exists(accountAvatarPath(userId, avatarKey))).toBe(false);
    expect(await keyOf(userId)).toBeNull();
  });

  it("片付けの関数は利用者のキーでは呼べない", async () => {
    const { error } = await alice.rpc("cleanup_account_avatar_candidates", {});
    expect(error).not.toBeNull();
  });
});
