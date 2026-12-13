// 短縮リンクの転送（src/app/go/[code]/[host]/route.ts）。プレビュー・ボット・先読み・HEAD でも転送はするが、数えない（2026-12-13 PM の依頼）。
// DB には触らない（リンクの読み込みと記録を差し替える）
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const recordClick = vi.fn<(admin: unknown, input: Record<string, unknown>) => Promise<string>>(async () => "counted");
vi.mock("@/lib/links/store", () => ({
  resolveLink: async () => ({ id: "link-1", projectId: "p-1", disabled: false, target: "https://example.com/app" }),
  recordClick: (admin: unknown, input: Record<string, unknown>) => recordClick(admin, input),
}));
vi.mock("@/lib/links/domains", () => ({ linkAllowedOnDomain: async () => true }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
// after は、応答のあとではなくその場で走らせる
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => fn() }));

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const ctx = { params: Promise.resolve({ code: "abc123", host: "_" }) };
const req = (method: string, headers: Record<string, string>) => new NextRequest("https://yabumi.app/go/abc123/_", { method, headers });

beforeEach(() => recordClick.mockClear());

describe("短縮リンクの転送は、人が押したものだけを数える", () => {
  it("人が押したら、転送して数える", async () => {
    const { GET } = await import("@/app/go/[code]/[host]/route");
    const res = await GET(req("GET", { "user-agent": IPHONE }), ctx as never);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://example.com/app");
    expect(recordClick).toHaveBeenCalledTimes(1);
    expect(recordClick.mock.calls[0][1]).toMatchObject({ linkId: "link-1", excluded: null });
  });

  it("プレビューのクローラーと先読みも転送はするが、数えない印を付けて記録する", async () => {
    const { GET } = await import("@/app/go/[code]/[host]/route");
    const cases: [Record<string, string>, string][] = [
      [{ "user-agent": "facebookexternalhit/1.1;line-poker/1.0" }, "bot"],
      [{ "user-agent": "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)" }, "bot"],
      [{ "user-agent": "Mozilla/5.0 (compatible; Bluesky Cardyb/1.1; +mailto:support@bsky.app)" }, "bot"],
      [{ "user-agent": IPHONE, "sec-purpose": "prefetch;prerender" }, "prefetch"],
      [{ "user-agent": IPHONE, "x-purpose": "preview" }, "prefetch"],
      [{ "user-agent": IPHONE, "x-moz": "prefetch" }, "prefetch"],
    ];
    for (const [headers, excluded] of cases) {
      recordClick.mockClear();
      const res = await GET(req("GET", headers), ctx as never);
      expect(res.status, JSON.stringify(headers)).toBe(302);
      expect(recordClick.mock.calls[0][1], JSON.stringify(headers)).toMatchObject({ excluded });
    }
  });

  it("HEAD は転送の応答だけ返し、記録しない", async () => {
    const { HEAD } = await import("@/app/go/[code]/[host]/route");
    const res = await HEAD(req("HEAD", { "user-agent": IPHONE }), ctx as never);
    expect(res.status).toBe(302);
    expect(recordClick).not.toHaveBeenCalled();
  });
});
