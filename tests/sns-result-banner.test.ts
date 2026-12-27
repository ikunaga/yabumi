// SNS をつないだ結果の帯（2026-12-27 本番で TikTok の失敗が「Threads とつなげませんでした」と出た不具合）
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SnsResultBanner } from "@/components/projects/sns-result-banner";
import { describeError, tiktokDenyReason } from "@/lib/sns/tiktok/log";
import { TikTokApiError } from "@/lib/sns/tiktok/api";

const render = (props: Parameters<typeof SnsResultBanner>[0]) => renderToStaticMarkup(createElement(SnsResultBanner, props));

describe("SNS をつないだ結果の帯", () => {
  it("TikTok の失敗は TikTok の文で出す", () => {
    expect(render({ error: "failed", sns: "tiktok" })).toContain("TikTok とつなげませんでした。");
    expect(render({ error: "denied", sns: "tiktok" })).toContain("TikTok の画面でキャンセルされた");
    expect(render({ error: "not_configured", sns: "tiktok" })).toContain("TikTok は、まだ yabumi とつなぐことができません。");
    expect(render({ error: "failed", sns: "tiktok" })).not.toContain("Threads");
  });
  it("TikTok をつないだら、つないだ帯を出す", () => {
    expect(render({ connected: "tiktok" })).toContain("TikTok をつなぎました。");
  });
  it("どの SNS の失敗も、その SNS の名前で出す", () => {
    for (const [sns, name] of [["threads", "Threads"], ["x", "X"], ["instagram", "Instagram"], ["facebook", "Facebook"], ["youtube", "YouTube"], ["tiktok", "TikTok"]]) {
      expect(render({ error: "failed", sns })).toContain(`${name} とつなげませんでした。`);
    }
  });
  it("知らない SNS・prototype の名前でも落ちない", () => {
    expect(render({ error: "failed", sns: "toString" })).toContain("Threads とつなげませんでした。");
    expect(render({ connected: "toString" })).toBe("");
  });
});

describe("受け口と connect の route は、どれも sns= を付ける", () => {
  const root = join(process.cwd(), "src/app/sns");
  const routes = readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== "deletion")
    .flatMap((d) => ["connect", "callback"].map((kind) => ({ sns: d.name, kind, path: join(root, d.name, kind, "route.ts") })));
  it.each(routes)("$sns/$kind", ({ sns, path }) => {
    const src = readFileSync(path, "utf8");
    if (!src.includes("back.searchParams.set(\"sns_error\"")) return;
    expect(src).toContain(`back.searchParams.set("sns", "${sns}");`);
  });
});

describe("TikTok の接続の失敗のログ", () => {
  it("断られた理由を出し、state と code は出さない", () => {
    const line = tiktokDenyReason(new URLSearchParams({ error: "invalid_scope", error_description: "scope not authorized", state: "SECRET_STATE", code: "SECRET_CODE" }));
    expect(line).toBe("error=invalid_scope error_description=scope not authorized");
    expect(tiktokDenyReason(new URLSearchParams())).toBe("error=(なし) error_description=(なし)");
  });
  it("TikTok の答えの状態とコードを出す", () => {
    expect(describeError(new TikTokApiError(400, "invalid_grant", "Authorization code is expired."))).toBe("TikTokApiError status=400 code=invalid_grant message=Authorization code is expired.");
    expect(describeError(new Error("x\ny"))).toBe("Error: x y");
  });
});
