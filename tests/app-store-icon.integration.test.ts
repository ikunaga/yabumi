// App Store のアイコンの取り込み（docs/architecture.md の 4.87）。Apple には繋がず、偽の fetch で答える
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APP_STORE_ICON_ERRORS, fetchAppStoreIcon, type IconFetch } from "@/lib/projects/app-store-icon";
import { ProjectIconError } from "@/lib/projects/icon-store";
import { adminClient, deleteUser, signUpNewUser, type TestClient } from "./helpers/supabase";
import { EXIF_GPS_MARK, includesAscii, testJpeg } from "./helpers/jpeg";

const admin = adminClient();
const APP_URL = "https://apps.apple.com/jp/app/kakeibo/id1234567890";
const ART = "https://is1-ssl.mzstatic.com/image/thumb/Purple/v4/ab/AppIcon.png/512x512bb.jpg";

let alice: TestClient;
let bob: TestClient;
let aliceId: string;
let bobId: string;
let aliceProject: string;
let bobProject: string;

// 偽の Apple: Lookup と画像に答え、呼ばれた URL と設定を残す
function fakeApple(artwork: string = ART) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher: IconFetch = async (url, init) => {
    calls.push({ url, init });
    if (url.startsWith("https://itunes.apple.com/lookup")) return Response.json({ resultCount: 1, results: [{ artworkUrl512: artwork }] });
    if (url.includes(".mzstatic.com/")) return new Response(Buffer.from(testJpeg({ width: 256, height: 256 })), { headers: { "content-type": "image/jpeg" } });
    return new Response("no", { status: 404 });
  };
  return { fetcher, calls };
}

async function newUser() {
  const { client, userId } = await signUpNewUser();
  const project = (await client.from("projects").insert({ name: "アプリ", product_type: "app", app_store_url: APP_URL }).select("id").single()).data!.id;
  return { client, userId, project };
}

beforeAll(async () => {
  ({ client: alice, userId: aliceId, project: aliceProject } = await newUser());
  ({ client: bob, userId: bobId, project: bobProject } = await newUser());
});

afterAll(async () => {
  await deleteUser(aliceId);
  await deleteUser(bobId);
});

describe("App Store のアイコンの取り込み", () => {
  it("アプリの ID と国だけを Apple に送り、256 四方の JPEG を返す（メタデータは消す）", async () => {
    const { fetcher, calls } = fakeApple();
    const bytes = await fetchAppStoreIcon(alice, admin, aliceProject, fetcher);
    expect(includesAscii(bytes, EXIF_GPS_MARK)).toBe(false);
    expect(calls.map((c) => c.url)).toEqual(["https://itunes.apple.com/lookup?id=1234567890&country=jp", "https://is1-ssl.mzstatic.com/image/thumb/Purple/v4/ab/AppIcon.png/256x256bb.jpg"]);
    for (const c of calls) {
      expect(c.init.redirect).toBe("error");
      expect(c.init.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("Lookup の答えが Apple の画像のホストでなければ、取りに行かない", async () => {
    const { fetcher, calls } = fakeApple("https://169.254.169.254/latest/meta-data/512x512bb.jpg");
    await expect(fetchAppStoreIcon(alice, admin, aliceProject, fetcher)).rejects.toThrow(APP_STORE_ICON_ERRORS.notFound);
    expect(calls).toHaveLength(1);
  });

  it("他人のプロジェクトでは呼ばない（回数も数えない）", async () => {
    const { fetcher, calls } = fakeApple();
    const before = (await admin.from("project_icon_fetches").select("id", { count: "exact", head: true }).eq("owner_id", bobId)).count;
    await expect(fetchAppStoreIcon(alice, admin, bobProject, fetcher)).rejects.toBeInstanceOf(ProjectIconError);
    expect(calls).toHaveLength(0);
    expect((await admin.from("project_icon_fetches").select("id", { count: "exact", head: true }).eq("owner_id", bobId)).count).toBe(before);
  });

  it("App Store の URL がなければ呼ばない", async () => {
    const other = (await alice.from("projects").insert({ name: "URL なし", product_type: "app" }).select("id").single()).data!.id;
    const { fetcher, calls } = fakeApple();
    await expect(fetchAppStoreIcon(alice, admin, other, fetcher)).rejects.toThrow(APP_STORE_ICON_ERRORS.noUrl);
    expect(calls).toHaveLength(0);
  });

  it("本人の上限（1 時間 10 回）を超えると断り、1 人の連打でほかの人は止まらない", async () => {
    const { client, userId, project } = await newUser();
    try {
      const { fetcher, calls } = fakeApple();
      for (let i = 0; i < 10; i++) await fetchAppStoreIcon(client, admin, project, fetcher);
      for (let i = 0; i < 8; i++) await expect(fetchAppStoreIcon(client, admin, project, fetcher)).rejects.toThrow(APP_STORE_ICON_ERRORS.limitHour);
      expect(calls).toHaveLength(20);
      // 断った 8 回は数えていない
      expect((await admin.from("project_icon_fetches").select("id", { count: "exact", head: true }).eq("owner_id", userId)).count).toBe(10);
      // 全体の上限（1 分 15 回）は、通った呼び出しだけを数えるので、ほかの人は通る
      await expect(fetchAppStoreIcon(bob, admin, bobProject, fakeApple().fetcher)).resolves.toBeInstanceOf(Uint8Array);
    } finally {
      await deleteUser(userId);
    }
  });

  it("回数の記録は、本人も他人も利用者のキーでは読めず、書けない。数える関数も呼べない", async () => {
    expect((await alice.from("project_icon_fetches").select("id")).error).not.toBeNull();
    expect((await alice.from("project_icon_fetches").insert({ owner_id: aliceId })).error).not.toBeNull();
    expect((await bob.from("project_icon_fetches").select("id").eq("owner_id", aliceId)).error).not.toBeNull();
    expect((await alice.rpc("reserve_project_icon_fetch", { p_owner_id: aliceId })).error).not.toBeNull();
  });
});
