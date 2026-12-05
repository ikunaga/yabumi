// 「今すぐ送る」を押せる過ぎた配信先の判定（isSendableExpired）。DB の send_expired_auto_target と同じ条件（2026-12-05 本番の不具合）
import { describe, expect, it } from "vitest";
import { EXPIRED_MESSAGE, isSendableExpired } from "@/lib/auto-post/remind";

const HOUR = 3_600_000;
const now = new Date("2026-12-05T09:09:00Z");
const at = (h: number) => new Date(now.getTime() - h * HOUR).toISOString();
const x = { sns: "x", status: "failed", error_message: EXPIRED_MESSAGE };
const post = { status: "scheduled", planned_at: at(0.15), auto_created: true };

describe("isSendableExpired", () => {
  it("予約の自動の投稿で、過ぎた印が付き、過ぎてから 24 時間のうちなら押せる", () => {
    expect(isSendableExpired(x, post, now)).toBe(true);
    expect(isSendableExpired(x, { ...post, planned_at: at(24) }, now)).toBe(true);
  });
  it("下書きの投稿（最初の回の確認のまま過ぎた・飛ばした・止めた）は押せない", () => {
    expect(isSendableExpired(x, { ...post, status: "draft" }, now)).toBe(false);
  });
  it("自動でない投稿・確認して送る SNS でない・印がない・24 時間を過ぎた・時刻の前は押せない", () => {
    expect(isSendableExpired(x, { ...post, auto_created: false }, now)).toBe(false);
    expect(isSendableExpired({ ...x, sns: "threads" }, post, now)).toBe(false);
    expect(isSendableExpired({ ...x, error_message: "送れませんでした" }, post, now)).toBe(false);
    expect(isSendableExpired({ ...x, status: "pending" }, post, now)).toBe(false);
    expect(isSendableExpired(x, { ...post, planned_at: at(24.01) }, now)).toBe(false);
    expect(isSendableExpired(x, { ...post, planned_at: at(-0.1) }, now)).toBe(false);
  });
});
