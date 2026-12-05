// 投稿の画面の下のボタンの出し分け（送った投稿で押せない「予約する」を出さない）
import { describe, expect, it } from "vitest";
import { sendLabels, sendMode, sentStateOf, composeHeading, scheduledSentence, dayWithWeekday, isFailedSend, tiktokNoUrlText, failedSendLine, settledNoticeKey } from "@/lib/posts/send-mode";

describe("sendMode", () => {
  it("まだ送っていなければ new、一部だけ送ったら partial、選んだ SNS にすべて送ったら all_sent", () => {
    expect(sendMode({ sentAny: false, toSend: 2 })).toBe("new");
    expect(sendMode({ sentAny: false, toSend: 0 })).toBe("new");
    expect(sendMode({ sentAny: true, toSend: 1 })).toBe("partial");
    expect(sendMode({ sentAny: true, toSend: 0 })).toBe("all_sent");
  });
});

describe("sendLabels", () => {
  it("一部だけ送ったときは、残りの SNS の分だとわかる文言", () => {
    expect(sendLabels("partial", 2)).toMatchObject({ schedule: "残りの 2 つの SNS に予約する", now: "残りを今すぐ送る" });
  });
  it("まだ送っていないときは今までどおり", () => {
    expect(sendLabels("new", 3)).toMatchObject({ schedule: "3 つの SNS に予約する", now: "今すぐ送る" });
    expect(sendLabels("new", 0)).toMatchObject({ schedule: "予約する", now: "今すぐ送る", when: "予約する" });
  });
  it("予約済みの投稿を編集しているときは「予約を変更する」。まだ予約していないように見える文は出さない（2026-11-21 オーナーの指摘）", () => {
    const l = sendLabels("new", 3, true);
    expect(l).toEqual({ schedule: "予約を変更する", now: "今すぐ送る", when: "予約の日時に送る" });
    expect(Object.values(l).join()).not.toMatch(/SNS に予約する|^予約する$/);
    // 一部だけ送った投稿は、今までどおり残りの分
    expect(sendLabels("partial", 2, true).schedule).toBe("残りの 2 つの SNS に予約する");
  });
});

describe("予約済みの投稿の 1 文", () => {
  it("日付・曜日・時刻と SNS をはっきり出す", () => {
    expect(scheduledSentence("2026-11-21T21:00", ["X", "Threads", "Instagram"])).toBe("この投稿は 11/21（土）21:00 に、X・Threads・Instagram に予約済みです。");
    expect(scheduledSentence("2026-11-21T21:00", [])).toBe("この投稿は 11/21（土）21:00 に予約済みです。");
    expect(scheduledSentence("", ["X"])).toBe("この投稿は予約済みです。");
    expect(dayWithWeekday("2026-11-24")).toBe("11/24（火）");
  });
});

describe("sentStateOf（② の送り先と ⑤ のまとめに出す、送った配信先の本当の状態）", () => {
  const r = (status: NonNullable<Parameters<typeof sentStateOf>[0]>["status"], errorMessage: string | null = null) => ({ status, errorMessage });
  it("送っている途中（画像の処理中・送信中）は投稿済みと出さない", () => {
    expect(sentStateOf(r("preparing"))?.plain).toBe("送信中");
    expect(sentStateOf(r("publishing"))?.plain).toBe("送信中");
  });
  it("失敗・投稿済み・取り消し済みは、それぞれの言葉", () => {
    expect(sentStateOf(r("failed", "上限に達しました"))?.plain).toBe("失敗");
    expect(sentStateOf(r("published"))?.plain).toBe("送信済み");
    expect(sentStateOf(r("deleted"))?.plain).toBe("取り消し済み");
  });
  it("送り直しを待っているものは「送り直し待ち」、まだ送っていないものは出さない", () => {
    expect(sentStateOf(r("pending", "一時的なエラー"))?.plain).toBe("送り直し待ち");
    expect(sentStateOf(r("pending"))).toBeNull();
    expect(sentStateOf(undefined)).toBeNull();
  });
});

// 2026-11-13 PMO2 の確かめ: 予約した投稿を開くと、見出しが「下書き・保存済み」のままだった
describe("投稿をつくるの見出し", () => {
  it("新しい投稿・下書き・予約した投稿・一部送った投稿・送った投稿", () => {
    expect(composeHeading({ postId: null, sentAny: false, mode: "new", savedStatus: null })).toBe("投稿をつくる");
    expect(composeHeading({ postId: "p", sentAny: false, mode: "new", savedStatus: "draft" })).toBe("下書き");
    expect(composeHeading({ postId: "p", sentAny: false, mode: "new", savedStatus: "scheduled" })).toBe("予約した投稿");
    expect(composeHeading({ postId: "p", sentAny: true, mode: "partial", savedStatus: "scheduled" })).toBe("一部送信済みの投稿");
    expect(composeHeading({ postId: "p", sentAny: true, mode: "all_sent", savedStatus: "draft" })).toBe("送信済みの投稿");
  });
  it("送ろうとして送れなかった投稿は「予約した投稿」と出さない（2026-12-05 本番の確認）", () => {
    expect(composeHeading({ postId: "p", sentAny: false, mode: "new", savedStatus: "scheduled", failedSend: true })).toBe("送れなかった投稿");
    expect(composeHeading({ postId: "p", sentAny: true, mode: "partial", savedStatus: "scheduled", failedSend: true })).toBe("一部送信済みの投稿");
  });
});

describe("isFailedSend", () => {
  const base = { postId: "p", savedStatus: "scheduled" as const, sentAny: false };
  it("予約（今すぐ送るを含む）の投稿で、送れなかった配信先があれば true", () => {
    expect(isFailedSend({ ...base, results: [{ status: "failed" }] })).toBe(true);
    expect(isFailedSend({ ...base, results: [{ status: "pending" }, { status: "failed" }] })).toBe(true);
  });
  it("まだ送る前の予約・手動で投稿する印・下書き・一部送った投稿・新しい投稿は false", () => {
    expect(isFailedSend({ ...base, results: [{ status: "pending" }, { status: "awaiting_approval" }] })).toBe(false);
    expect(isFailedSend({ ...base, results: [{ status: "failed", byHand: true }] })).toBe(false);
    expect(isFailedSend({ ...base, savedStatus: "draft", results: [{ status: "failed" }] })).toBe(false);
    expect(isFailedSend({ ...base, sentAny: true, results: [{ status: "published" }, { status: "failed" }] })).toBe(false);
    expect(isFailedSend({ ...base, postId: null, results: [{ status: "failed" }] })).toBe(false);
  });
});

describe("failedSendLine", () => {
  it("保存した送る時刻（日本時間）を「M/D HH:MM に送れませんでした」にする", () => {
    expect(failedSendLine("2026-12-05T14:10")).toBe("12/5 14:10 に送れませんでした");
    expect(failedSendLine("")).toBeNull();
    expect(failedSendLine(null)).toBeNull();
  });
});

describe("tiktokNoUrlText", () => {
  const at = "2026-12-05T05:43:00Z";
  it("下書き（受信箱）は、下書きへ送信と受信箱の案内", () => {
    const t = tiktokNoUrlText({ publishedAt: at, draft: true, selfOnly: false });
    expect(t.head).toMatch(/に TikTok の下書きへ送信$/);
    expect(t.note).toContain("受信箱");
  });
  it("直接投稿は、下書きと出さず「TikTok へ投稿」。自分だけのときはそう書く（2026-12-05 本番の確認）", () => {
    const self = tiktokNoUrlText({ publishedAt: at, draft: false, selfOnly: true });
    expect(self.head).toMatch(/に TikTok へ投稿$/);
    expect(self.head).not.toContain("下書き");
    expect(self.note).not.toContain("受信箱");
    expect(self.note).toContain("自分だけに見える投稿です。");
    const pub = tiktokNoUrlText({ publishedAt: null, draft: false, selfOnly: false });
    expect(pub.head).toBe("送信済み");
    expect(pub.note).not.toContain("自分だけ");
    expect(pub.note).not.toContain("受信箱");
  });
});

describe("settledNoticeKey（送信を始めたあとの帯を、結果が出たら結果に合わせる）", () => {
  it("処理中・まだ送っていない配信先があれば、始めたときの帯のまま", () => {
    expect(settledNoticeKey(["preparing"])).toBeNull();
    expect(settledNoticeKey(["published", "publishing"])).toBeNull();
    expect(settledNoticeKey(["pending"])).toBeNull();
    expect(settledNoticeKey([])).toBeNull();
  });
  it("全部送れたら「送信しました」、送れなかったものがあれば「送れなかった SNS があります」", () => {
    expect(settledNoticeKey(["published"])).toBe("sent");
    expect(settledNoticeKey(["published", "failed"])).toBe("send_failed");
  });
});
