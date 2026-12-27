// 自動投稿の AI の枠（src/lib/auto-post/quota.ts。2026-12-27 本番の ddy: 枠を使い切った回が image_failed・error になり、利用者に知らされなかった）
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { AI_AUTO_USER_MONTHLY_USD } from "@/lib/ai/budget";
import { withImageFailure } from "@/lib/auto-post/engine";
import { heldReasonText } from "@/lib/auto-post/labels";
import { autoMail, type AutoNotice } from "@/lib/auto-post/mail";
import { AUTO_RUN_TEXT_USD, jstMonthKey, jstMonthStart, nextMonthStartLabel, quotaDetail, quotaPush } from "@/lib/auto-post/quota";

// 日本時間の 2026-12-27 18:00
const DEC27 = new Date("2026-12-27T09:00:00Z");

describe("戻る日（来月 1 日。日本時間）", () => {
  it("12 月は 1/1、11 月は 12/1。日本時間で月をまたいだら次の月で数える", () => {
    expect(nextMonthStartLabel(DEC27)).toBe("1/1");
    expect(nextMonthStartLabel(new Date("2026-11-30T14:00:00Z"))).toBe("12/1"); // 11/30 23:00
    expect(nextMonthStartLabel(new Date("2026-12-31T15:30:00Z"))).toBe("2/1"); // 1/1 0:30
    expect(jstMonthKey(new Date("2026-12-31T15:30:00Z"))).toBe("2027-01");
    expect(jstMonthStart(DEC27).toISOString()).toBe("2026-11-30T15:00:00.000Z");
  });
});

describe("枠で断られた理由の文", () => {
  it("1 人の枠・全体の枠・1 日の上限・登録して 7 日まで。運営者が止めている・知らない理由は null", () => {
    expect(quotaDetail("text", "user_limit", DEC27)).toBe("今月の自動投稿で AI を使える量を使い切りました。1/1 から、また自動投稿をつくれます");
    expect(quotaDetail("image", "user_limit", DEC27)).toBe("今月の自動投稿で AI の画像を使える量を使い切りました。1/1 から、また画像を付けられます");
    expect(quotaDetail("text", "global_limit", DEC27)).toBe("yabumi を使う人みんなで、今月の自動投稿の上限に届きました。1/1 から、また自動投稿をつくれます");
    expect(quotaDetail("image", "attempt_limit", DEC27)).toContain("明日から");
    expect(quotaDetail("text", "new_user_limit", DEC27, "2026-12-30")).toContain("12/30 から");
    expect(quotaDetail("text", "auto_post_hold", DEC27)).toBeNull();
    expect(quotaDetail("text", undefined, DEC27)).toBeNull();
  });

  it("画像の枠で付けられなかった回は ai_limit にする。確認で止まった回は理由を確認のまま、枠のことを続けて書く", () => {
    const q = quotaDetail("image", "user_limit", DEC27)!;
    expect(withImageFailure(null, "今月の自動投稿の AI の画像は上限…", q)).toEqual({ kind: "ai_limit", detail: q });
    expect(withImageFailure(null, "画像をつくれませんでした")).toEqual({ kind: "image_failed", detail: "画像をつくれませんでした" });
    expect(withImageFailure({ kind: "made_up", detail: "材料にない話があります" }, "x", q)).toEqual({ kind: "made_up", detail: `材料にない話があります。画像も付けられませんでした。${q}` });
  });

  it("下書きの理由の文に、枠と戻る日と、すること（画像を追加して予約・画像なしで予約）を書く", () => {
    const t = heldReasonText("ai_limit", quotaDetail("image", "user_limit", DEC27));
    expect(t).toBe("今月の自動投稿で AI の画像を使える量を使い切りました。1/1 から、また画像を付けられます。この投稿に、画像を付けられませんでした。画像を追加してから、予約してください。画像なしでよければ、文を確認して予約してください。");
  });
});

describe("知らせの文（スマホの通知とメール）", () => {
  it("使い切った: 文の AI は「つくりません」、画像は「画像なしの下書き」。残りわずか: 残りの数と、使い切るとどうなるか", () => {
    expect(quotaPush({ kind: "auto_quota", scope: "text", detail: quotaDetail("text", "user_limit", DEC27)! }, DEC27)).toEqual({
      title: "自動投稿の AI を使える量を使い切りました",
      body: "1/1 から、また自動投稿をつくれます。それまでは、自動投稿をつくりません",
    });
    expect(quotaPush({ kind: "auto_quota", scope: "image", detail: quotaDetail("image", "user_limit", DEC27)! }, DEC27).body).toContain("画像なしの下書き");
    expect(quotaPush({ kind: "auto_quota_low", scope: "text", left: 2 }, DEC27)).toEqual({
      title: "自動投稿の AI を使える量が残りわずかです",
      body: "今月は、あと 2 本ほどです。使い切ると、1/1 まで自動投稿をつくりません",
    });
    expect(quotaPush({ kind: "auto_quota_low", scope: "image", left: 1 }, DEC27).body).toBe("今月は、あと 1 枚です。使い切ると、1/1 まで画像なしの下書きになります");
    // 残りが 0 なら、使い切った文にする（「あと 0 本」とは書かない）
    expect(quotaPush({ kind: "auto_quota_low", scope: "text", left: 0 }, DEC27).title).toBe("自動投稿の AI を使える量を使い切りました");
  });

  it("メールは「AI の枠」の見出しの下に 1 行。件名で使い切ったことがわかる", () => {
    const m = quotaPush({ kind: "auto_quota", scope: "text", detail: quotaDetail("text", "user_limit", DEC27)! }, DEC27);
    const n: AutoNotice = { kind: "auto_quota", ownerId: "u", projectId: "p", projectName: "ddy", key: "2026-12:text", planName: "", reason: `${m.title}。${m.body}。` };
    const mail = autoMail([n], { appUrl: "https://example.test", unsubscribeToken: "t" });
    expect(mail.subject).toBe("yabumi: 自動投稿の AI を使える量を使い切りました");
    expect(mail.text).toContain("AI を使える量\n・自動投稿の AI を使える量を使い切りました。1/1 から、また自動投稿をつくれます。それまでは、自動投稿をつくりません。");
  });
});

describe("1 回の見込み（残りわずかの判定）", () => {
  it("1 回の予約の下限（文 $0.13）より大きく、1 人の枠より十分小さい", () => {
    expect(AUTO_RUN_TEXT_USD).toBeGreaterThan(0.13);
    expect(AUTO_RUN_TEXT_USD * 10).toBeLessThan(AI_AUTO_USER_MONTHLY_USD);
  });
});
