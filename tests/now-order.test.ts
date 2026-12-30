import { describe, expect, it } from "vitest";
import { isAttentionKind, NOW_ORDER, sortNowItems, type NowKind } from "@/lib/overview/now-order";

describe("ホームの「① 今すること」の並び順", () => {
  it("決まった時刻に送られないもの → 失敗 → 本人の番 → yabumi の遅れ → タスク → コンセプト → コメントの順", () => {
    const given: NowKind[] = ["new_comments", "concept", "carried", "task", "manual_due", "failed", "auto_held_run", "overdue", "auto_review"];
    expect(sortNowItems(given.map((kind) => ({ kind }))).map((i) => i.kind)).toEqual(["auto_held_run", "failed", "auto_review", "manual_due", "overdue", "task", "carried", "concept", "new_comments"]);
  });

  it("同じ種類の中は、渡した順のまま", () => {
    const items = [{ kind: "task" as const, id: "a" }, { kind: "failed" as const, id: "x" }, { kind: "task" as const, id: "b" }];
    expect(sortNowItems(items).map((i) => i.id)).toEqual(["x", "a", "b"]);
  });

  it("朱の ● は要確認だけ（タスク・コンセプト・新しいコメントは付けない）", () => {
    expect(NOW_ORDER.filter(isAttentionKind)).toEqual(["auto_hold", "auto_held_run", "auto_quota", "auto_stopped", "failed", "sns_reconnect", "comments_reconnect", "auto_review", "manual_due", "overdue"]);
  });
});
