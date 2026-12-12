// 運営者の判定（docs/architecture.md の 4.29）。メールアドレスの確認が済んでいない人は運営者にしない（セキュリティ確認 2026-11-21 の L6）
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const getUser = vi.fn();
const getClaims = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser, getClaims } }) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));

const { isOperatorUser } = await import("@/lib/waitlist/operator");
const { currentOperatorEmail, operatorAccess, requireOperatorPage } = await import("@/lib/waitlist/operator-server");

const LIST = "owner@example.com, ops@example.com";
const totp = { id: "f1", status: "verified", factor_type: "totp", created_at: "2026-12-01T00:00:00Z" };
// 運営者は 2 段階認証が必須（4.84）。確認の済んだ認証アプリがある利用者
const confirmed = { email: "Owner@Example.com", email_confirmed_at: "2026-11-01T00:00:00Z", factors: [totp] };
const aal2 = { data: { claims: { aal: "aal2" } } };
const aal1 = { data: { claims: { aal: "aal1" } } };

describe("isOperatorUser", () => {
  it("一覧にあり、確認が済んでいれば運営者", () => {
    expect(isOperatorUser(confirmed, LIST)).toBe(true);
  });
  it("確認が済んでいなければ、一覧にあっても運営者にしない", () => {
    expect(isOperatorUser({ email: "owner@example.com", email_confirmed_at: null }, LIST)).toBe(false);
    expect(isOperatorUser({ email: "owner@example.com" }, LIST)).toBe(false);
  });
  it("一覧にない・一覧が空・利用者がいないときは運営者にしない", () => {
    expect(isOperatorUser({ ...confirmed, email: "other@example.com" }, LIST)).toBe(false);
    expect(isOperatorUser(confirmed, undefined)).toBe(false);
    expect(isOperatorUser(null, LIST)).toBe(false);
  });
});

describe("currentOperatorEmail（Auth のサーバーに問い合わせた利用者で決める）", () => {
  afterEach(() => {
    getUser.mockReset();
    getClaims.mockReset();
    vi.unstubAllEnvs();
  });
  it("確認が済んだ運営者ならアドレスを返し、確認していなければ null（呼ぶ側は 404）", async () => {
    vi.stubEnv("OPERATOR_ADMIN_EMAILS", LIST);
    getClaims.mockResolvedValue(aal2);
    getUser.mockResolvedValueOnce({ data: { user: confirmed }, error: null });
    expect(await currentOperatorEmail()).toBe("Owner@Example.com");
    getUser.mockResolvedValueOnce({ data: { user: { email: "owner@example.com", email_confirmed_at: null } }, error: null });
    expect(await currentOperatorEmail()).toBeNull();
  });
  it("ログインしていない・問い合わせに失敗したときは null", async () => {
    vi.stubEnv("OPERATOR_ADMIN_EMAILS", LIST);
    getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    expect(await currentOperatorEmail()).toBeNull();
    getUser.mockResolvedValueOnce({ data: { user: null }, error: new Error("invalid JWT") });
    expect(await currentOperatorEmail()).toBeNull();
  });
  it("2 段階認証が無い・6 桁を入れていない運営者は通さない（画面は設定の案内へ）", async () => {
    vi.stubEnv("OPERATOR_ADMIN_EMAILS", LIST);
    // 認証アプリが無い
    getClaims.mockResolvedValue(aal1);
    getUser.mockResolvedValue({ data: { user: { ...confirmed, factors: [] } }, error: null });
    expect(await operatorAccess()).toEqual({ status: "needs_mfa" });
    expect(await currentOperatorEmail()).toBeNull();
    await expect(requireOperatorPage()).rejects.toThrow("REDIRECT:/settings?mfa=admin#mfa");
    // 確認の済んでいない認証アプリだけ
    getUser.mockResolvedValue({ data: { user: { ...confirmed, factors: [{ ...totp, status: "unverified" }] } }, error: null });
    getClaims.mockResolvedValue(aal2);
    expect(await operatorAccess()).toEqual({ status: "needs_mfa" });
    // 認証アプリはあるが、いまの session で 6 桁を入れていない（aal1）
    getUser.mockResolvedValue({ data: { user: confirmed }, error: null });
    getClaims.mockResolvedValue(aal1);
    expect(await operatorAccess()).toEqual({ status: "needs_mfa" });
    expect(await currentOperatorEmail()).toBeNull();
    // 両方そろえば通す
    getClaims.mockResolvedValue(aal2);
    expect(await requireOperatorPage()).toBe("Owner@Example.com");
  });
  it("運営者でない人は、2 段階認証があっても 404", async () => {
    vi.stubEnv("OPERATOR_ADMIN_EMAILS", LIST);
    getClaims.mockResolvedValue(aal2);
    getUser.mockResolvedValue({ data: { user: { ...confirmed, email: "other@example.com" } }, error: null });
    expect(await operatorAccess()).toEqual({ status: "denied" });
    await expect(requireOperatorPage()).rejects.toThrow("NOT_FOUND");
  });
});
