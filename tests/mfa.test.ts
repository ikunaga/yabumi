// 2 段階認証（4.84）の決まりごと: 確認の済んだ認証アプリの数え方、6 桁の入力の整え方、パスワードの変更で確認のコードが要るか、テスト用の 6 桁
import { describe, expect, it } from "vitest";
import { needsReauthForPassword, normalizeTotpCode, verifiedTotpFactors } from "@/lib/auth/mfa";
import { totpCode } from "./helpers/totp";

describe("verifiedTotpFactors", () => {
  it("確認の済んだ TOTP だけを数える", () => {
    const f = (status: string, factor_type = "totp") => ({ id: `${status}-${factor_type}`, status, factor_type, created_at: "2026-12-01T00:00:00Z" });
    expect(verifiedTotpFactors([f("verified"), f("unverified"), f("verified", "phone")]).map((x) => x.id)).toEqual(["verified-totp"]);
    expect(verifiedTotpFactors(undefined)).toEqual([]);
    expect(verifiedTotpFactors(null)).toEqual([]);
  });
});

describe("normalizeTotpCode", () => {
  it("半角・全角の数字 6 つと、間の空白・ハイフンを受ける", () => {
    expect(normalizeTotpCode("123456")).toBe("123456");
    expect(normalizeTotpCode("１２３ ４５６")).toBe("123456");
    expect(normalizeTotpCode("123-456")).toBe("123456");
    expect(normalizeTotpCode(" 123456 ")).toBe("123456");
  });
  it("6 桁でないもの・数字でないものは断る", () => {
    for (const bad of ["12345", "1234567", "12a456", "", null, undefined, 123456]) expect(normalizeTotpCode(bad)).toBeNull();
  });
});

describe("needsReauthForPassword（ログインから 24 時間たっていると、メールの確認のコードが要る）", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  const sec = (ms: number) => Math.floor(ms / 1000);
  it("一番古いログインの時刻で決める", () => {
    expect(needsReauthForPassword([{ method: "password", timestamp: sec(now - 60 * 60 * 1000) }], now)).toBe(false);
    expect(needsReauthForPassword([{ method: "password", timestamp: sec(now - 25 * 60 * 60 * 1000) }], now)).toBe(true);
    // 6 桁を入れた時刻が新しくても、session を作ったのは前
    expect(
      needsReauthForPassword(
        [
          { method: "totp", timestamp: sec(now - 60 * 1000) },
          { method: "password", timestamp: sec(now - 30 * 60 * 60 * 1000) },
        ],
        now,
      ),
    ).toBe(true);
  });
  it("わからないときは要る側にする", () => {
    expect(needsReauthForPassword(undefined, now)).toBe(true);
    expect(needsReauthForPassword([], now)).toBe(true);
    expect(needsReauthForPassword([{ method: "password" }], now)).toBe(true);
  });
});

describe("テスト用の TOTP", () => {
  it("RFC 6238 の例（SHA-1）と同じ 6 桁を作る", () => {
    // キー "12345678901234567890" の base32。RFC の例は 8 桁（94287082 など）なので、下 6 桁を比べる
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(totpCode(secret, 59 * 1000)).toBe("287082");
    expect(totpCode(secret, 1111111109 * 1000)).toBe("081804");
    expect(totpCode(secret, 1234567890 * 1000)).toBe("005924");
  });
});
