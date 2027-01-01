// SNS が理由を返さずに断ったとき（混雑・障害など）の、利用者に出す文（2026-12-31 PM の指示）。
// 前は「X に送れませんでした（X API の呼び出しに失敗しました（503））」。何が起きたか＋どうすればよいかだけを出す
import { describe, expect, it } from "vitest";
import { toXPublishError } from "@/lib/sns/adapters/x";
import { toPublishError as toThreadsPublishError } from "@/lib/sns/adapters/threads";
import { XApiError } from "@/lib/sns/x/api";
import { ThreadsApiError } from "@/lib/sns/threads/api";
import { isSendUnreachable, sendUnreachableMessage, unreachableMessage } from "@/lib/sns/unreachable";

describe("SNS につながらなかったときの文", () => {
  it("何が起きたか＋どうすればよいか。「つながりませんでした」とは書かない（アカウントが外れたと読まれる）", () => {
    expect(unreachableMessage("X")).toBe("X 側の都合で、うまくいきませんでした。しばらくしてから、もう一度試してください。");
    expect(sendUnreachableMessage("X")).toBe("X 側の都合で、送れませんでした。投稿の中身は関係ありません。しばらくしてから、もう一度送ってください。");
  });

  it("X が理由を返さなかったときは、かっこ書きで包まずにそのまま出す", () => {
    const e = toXPublishError(new XApiError(unreachableMessage("X"), 404), "publish");
    expect(e.message).toBe(sendUnreachableMessage("X"));
  });

  it("X が理由を返したときは、今までどおり理由を添える", () => {
    const e = toXPublishError(new XApiError("Invalid media", 400), "publish");
    expect(e.message).toBe("X に送れませんでした（Invalid media）");
  });

  it("Threads も同じ", () => {
    const e = toThreadsPublishError(new ThreadsApiError(unreachableMessage("Threads"), 500), "publish");
    expect(e.message).toBe(sendUnreachableMessage("Threads"));
  });

  it("送信の結果で、SNS 側の都合のときを見分ける（「編集」を勧めないため）", () => {
    expect(isSendUnreachable(sendUnreachableMessage("Instagram"))).toBe(true);
    expect(isSendUnreachable("X に送れませんでした（Invalid media）")).toBe(false);
    expect(isSendUnreachable(null)).toBe(false);
  });
});
