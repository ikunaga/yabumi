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
  it("12 月は年を付けて 2027/1/1、11 月は 12/1。日本時間で月をまたいだら次の月で数える", () => {
    expect(nextMonthStartLabel(DEC27)).toBe("2027/1/1");
    expect(nextMonthStartLabel(new Date("2026-11-30T14:00:00Z"))).toBe("12/1"); // 11/30 23:00
    expect(nextMonthStartLabel(new Date("2026-12-31T15:30:00Z"))).toBe("2/1"); // 1/1 0:30
    expect(jstMonthKey(new Date("2026-12-31T15:30:00Z"))).toBe("2027-01");
    expect(jstMonthStart(DEC27).toISOString()).toBe("2026-11-30T15:00:00.000Z");
  });
});

describe("AI を使える量で断られた理由の文", () => {
  it("1 人の量・みんなの量・1 日の回数・登録して 7 日まで。自動で戻ることを書く。運営者が止めている・知らない理由は null", () => {
    expect(quotaDetail("text", "user_limit", DEC27)).toBe("今月、自動投稿で AI を使える量を使い切りました。2027/1/1 から、また自動でつくって送ります");
    expect(quotaDetail("image", "user_limit", DEC27)).toBe("今月、AI で画像をつくれる量を使い切りました。2027/1/1 から、また画像を付けて送ります");
    expect(quotaDetail("text", "global_limit", DEC27)).toBe("yabumi を使う人みんなで、今月 AI を使える量を使い切りました。2027/1/1 から、また自動でつくって送ります");
    expect(quotaDetail("image", "attempt_limit", DEC27)).toBe("今日、AI で画像をつくれる回数を使い切りました。明日から、また画像を付けて送ります");
    expect(quotaDetail("text", "new_user_limit", DEC27, "2026-12-30")).toBe("登録から 7 日間は、AI を使える量が少なめです。その量を使い切りました。12/30 から、また自動でつくって送ります");
    expect(quotaDetail("text", "auto_post_hold", DEC27)).toBeNull();
    expect(quotaDetail("text", undefined, DEC27)).toBeNull();
  });

  it("画像の量で付けられなかった回は ai_limit にする。確認で止まった回は理由を確認のまま、量のことを続けて書く", () => {
    const q = quotaDetail("image", "user_limit", DEC27)!;
    expect(withImageFailure(null, "今月の自動投稿の AI の画像は上限…", q)).toEqual({ kind: "ai_limit", detail: q });
    expect(withImageFailure(null, "画像をつくれませんでした")).toEqual({ kind: "image_failed", detail: "画像をつくれませんでした" });
    expect(withImageFailure({ kind: "made_up", detail: "材料にない話があります" }, "x", q)).toEqual({ kind: "made_up", detail: `材料にない話があります。画像も付けられませんでした。${q}` });
  });

  it("下書きの理由の文に、戻る日と、すること（画像・動画で追加・送るで予約）を書く", () => {
    const t = heldReasonText("ai_limit", quotaDetail("image", "user_limit", DEC27));
    expect(t).toBe("今月、AI で画像をつくれる量を使い切りました。2027/1/1 から、また画像を付けて送ります。この投稿は、画像なしの下書きに残っています。画像を付けるなら、「画像・動画」で追加してください。画像なしでよければ、「送る」で予約してください。");
  });
});

describe("知らせの文（スマホの通知とメール）", () => {
  it("使い切った: 文は「つくられません」、画像は「予約しないと送られません」。残りわずか: 残りの数と、使い切るとどうなるか", () => {
    expect(quotaPush({ kind: "auto_quota", scope: "text", detail: quotaDetail("text", "user_limit", DEC27)! }, DEC27)).toEqual({
      title: "自動投稿で AI を使える量を使い切りました",
      body: "2027/1/1 から、また自動でつくって送ります。それまで、新しい投稿はつくられません",
    });
    expect(quotaPush({ kind: "auto_quota", scope: "image", detail: quotaDetail("image", "user_limit", DEC27)! }, DEC27)).toEqual({
      title: "AI で画像をつくれる量を使い切りました",
      body: "2027/1/1 から、また画像を付けて送ります。それまでの投稿は、画像なしの下書きに残ります。予約しないと送られません。確認して予約してください",
    });
    // みんなの量に届いたときは、理由をそのまま書く
    expect(quotaPush({ kind: "auto_quota", scope: "text", detail: quotaDetail("text", "global_limit", DEC27)! }, DEC27).body).toContain("yabumi を使う人みんなで");
    expect(quotaPush({ kind: "auto_quota_low", scope: "text", left: 2 }, DEC27)).toEqual({
      title: "自動投稿で AI を使える量が残りわずかです",
      body: "今月 AI でつくれる自動投稿は、あと 2 本ほどです。使い切ると、2027/1/1 まで新しい投稿はつくられません",
    });
    expect(quotaPush({ kind: "auto_quota_low", scope: "image", left: 1 }, DEC27).body).toBe("今月の画像は、あと 1 枚です。使い切ると、2027/1/1 までの投稿は画像なしの下書きに残ります。予約しないと送られません");
    // 残りが 0 なら、使い切った文にする（「あと 0 本」とは書かない）
    expect(quotaPush({ kind: "auto_quota_low", scope: "text", left: 0 }, DEC27).title).toBe("自動投稿で AI を使える量を使い切りました");
  });

  it("メールは「AI を使える量」の見出しの下に 1 行。件名で使い切ったことと、画像だけのことがわかる", () => {
    const m = quotaPush({ kind: "auto_quota", scope: "text", detail: quotaDetail("text", "user_limit", DEC27)! }, DEC27);
    const n: AutoNotice = { kind: "auto_quota", ownerId: "u", projectId: "p", projectName: "ddy", key: "2026-12:text", planName: "", reason: `${m.title}。${m.body}。` };
    const mail = autoMail([n], { appUrl: "https://example.test", unsubscribeToken: "t" });
    expect(mail.subject).toBe("yabumi: 自動投稿で AI を使える量を使い切りました");
    expect(mail.text).toContain("AI を使える量\n・自動投稿で AI を使える量を使い切りました。2027/1/1 から、また自動でつくって送ります。それまで、新しい投稿はつくられません。");
    expect(autoMail([{ ...n, key: "2026-12:image" }], { appUrl: "https://example.test", unsubscribeToken: "t" }).subject).toBe("yabumi: AI で画像をつくれる量を使い切りました");
  });
});

describe("1 回の見込み（残りわずかの判定）", () => {
  it("1 回の予約の下限（文 $0.13）より大きく、1 人の枠より十分小さい", () => {
    expect(AUTO_RUN_TEXT_USD).toBeGreaterThan(0.13);
    expect(AUTO_RUN_TEXT_USD * 10).toBeLessThan(AI_AUTO_USER_MONTHLY_USD);
  });
});
