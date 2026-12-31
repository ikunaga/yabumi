// 2 段階認証を DB でも求める（docs/architecture.md の 4.85。supabase/migrations/20261212130000_mfa_required.sql）。
// ローカルの Supabase に本物の利用者と session を作り、PostgREST と Storage を直接呼んで確かめる。
// - 確認の済んだ認証アプリがあるのに aal1 の authenticated は、テーブル・rpc（security definer の関数も）が 401、Storage の上げるのも断られる
// - aal2 なら通る。2 段階認証の無い人・anon・service_role は今までどおり
// - 付け忘れ（RLS のテーブル・storage.objects のポリシー、db_pre_request）が無い
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MEDIA_BUCKET } from "@/lib/media/rules";
import { issueUpload } from "@/lib/media/store";
import type { Database } from "@/lib/supabase/database.types";
import { testEnv } from "./helpers/env";
import { testJpeg } from "./helpers/jpeg";
import { adminClient, anonClient, clientOf, deleteUser, signUpNewUser, url, type TestClient } from "./helpers/supabase";
import { registerFactor, verifyLikeYabumi } from "./helpers/mfa";
import { totpCode } from "./helpers/totp";

const admin = adminClient();
const users: string[] = [];
let plain: { id: string; client: TestClient };
let aal2: { id: string; client: TestClient };
let aal1: TestClient;

// 同じ利用者で、パスワードのあとの状態（aal1）の session を作る
async function aal1Client(email: string): Promise<TestClient> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  const c = anonClient();
  const { error: verifyError } = await c.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: "magiclink" });
  if (verifyError) throw verifyError;
  return c;
}

function expectMfaRequired(res: { error: { message: string } | null; status: number }, label: string) {
  expect(res.status, label).toBe(401);
  expect(res.error?.message, label).toBe("mfa_required");
}

// 引換券を発行し、利用者のログインのまま上げる（画面と同じ流れ）。終わったら片付ける
async function uploadAs(client: TestClient, ownerId: string): Promise<boolean> {
  const ticket = await issueUpload(admin, ownerId);
  const { error } = await client.storage.from(MEDIA_BUCKET).upload(ticket.path, Buffer.from(testJpeg()), { contentType: "image/jpeg" });
  await admin.storage.from(MEDIA_BUCKET).remove([ticket.path]);
  await admin.from("media_upload_tickets").delete().eq("storage_path", ticket.path);
  return !error;
}

beforeAll(async () => {
  const a = await signUpNewUser();
  users.push(a.userId);
  plain = { id: a.userId, client: a.client };

  const b = await signUpNewUser();
  users.push(b.userId);
  const client = clientOf(b.userId);
  const { data: enrolled, error } = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "テスト" });
  if (error) throw error;
  await registerFactor(b.userId, enrolled.id);
  const { error: verifyError } = await verifyLikeYabumi(client, b.userId, enrolled.id, totpCode(enrolled.totp.secret));
  if (verifyError) throw verifyError;
  aal2 = { id: b.userId, client };
  // 6 桁を入れると Supabase は同じ人の aal1 の session を切るので、aal1 はそのあとに作る
  const email = (await client.auth.getUser()).data.user!.email!;
  aal1 = await aal1Client(email);
}, 60_000);

afterAll(async () => {
  for (const id of users) await deleteUser(id);
});

describe("付け忘れ", () => {
  it("RLS のある全テーブルと storage.objects に mfa_required があり、db_pre_request も設定されている", async () => {
    const { data, error } = await admin.rpc("mfa_guard_gaps");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });
  it("確認の関数は、利用者と anon からは呼べない", async () => {
    expect((await plain.client.rpc("mfa_guard_gaps")).error).not.toBeNull();
    expect((await anonClient().rpc("mfa_guard_gaps")).error).not.toBeNull();
  });
});

describe("2 段階認証の無い人は、今までどおり", () => {
  it("テーブルの読み書き・rpc・Storage が通る", async () => {
    const created = await plain.client.from("projects").insert({ name: "2 段階認証なし" }).select("id").single();
    expect(created.error).toBeNull();
    const id = created.data!.id;
    expect((await plain.client.from("projects").select("id").eq("id", id)).data).toHaveLength(1);
    expect((await plain.client.from("projects").update({ name: "名前を変える" }).eq("id", id)).error).toBeNull();
    const budget = await plain.client.rpc("ai_budget_status", { p_purpose: "consult" });
    expect(budget.error).toBeNull();
    expect(await uploadAs(plain.client, plain.id)).toBe(true);
    expect((await plain.client.from("projects").delete().eq("id", id)).error).toBeNull();
  });
});

describe("認証アプリがあるのに aal1（パスワードだけを知った人）", () => {
  it("テーブルの読み書きは 401", async () => {
    expectMfaRequired(await aal1.from("projects").select("id"), "select");
    expectMfaRequired(await aal1.from("projects").insert({ name: "aal1" }), "insert");
    expectMfaRequired(await aal1.from("notification_prefs").select("*"), "select 2");
  });
  it("rpc（security definer の関数も）は 401", async () => {
    expectMfaRequired(await aal1.rpc("ai_budget_status", { p_purpose: "consult" }), "ai_budget_status");
    expectMfaRequired(await aal1.rpc("learning_today_term", { p_term_key: "persona" }), "learning_today_term");
  });
  it("Storage にも上げられない（restrictive のポリシー）", async () => {
    expect(await uploadAs(aal1, aal2.id)).toBe(false);
  });
});

describe("aal2（6 桁を入れたあと）", () => {
  it("テーブルの読み書き・rpc・Storage が通る", async () => {
    const created = await aal2.client.from("projects").insert({ name: "aal2" }).select("id").single();
    expect(created.error).toBeNull();
    expect((await aal2.client.from("projects").select("id").eq("id", created.data!.id)).data).toHaveLength(1);
    expect((await aal2.client.rpc("ai_budget_status", { p_purpose: "consult" })).error).toBeNull();
    expect(await uploadAs(aal2.client, aal2.id)).toBe(true);
    expect((await aal2.client.from("projects").delete().eq("id", created.data!.id)).error).toBeNull();
  });
});

describe("anon と service_role は止めない", () => {
  it("anon の問い合わせは mfa_required にならない", async () => {
    // anon は projects に権限が無いので、もともと断られる（PostgREST は anon の権限なしを 401 にする）。断る理由が 2 段階認証でないことを見る
    const res = await anonClient().from("projects").select("id");
    expect(res.error?.message).not.toBe("mfa_required");
    expect(res.error?.code).toBe("42501");
  });
  it("service_role は 2 段階認証の人の行も読める", async () => {
    const { error } = await admin.from("projects").select("id").eq("owner_id", aal2.id);
    expect(error).toBeNull();
  });
  it("壊れた JWT は、PostgREST が 401 で断る（DB の判定まで行かない）", async () => {
    const key = testEnv("SUPABASE_TEST_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    const broken = createClient<Database>(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${randomUUID()}` } } });
    expect((await broken.from("projects").select("id")).status).toBe(401);
  });
});
