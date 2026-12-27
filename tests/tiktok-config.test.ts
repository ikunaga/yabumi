// TikTok の「つなぐ」を誰に出すか（docs/design/tiktok.md の 9.）。審査の前は、テストの利用者だけ
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { scheduledDirectProblem, SCHEDULED_DIRECT_OFF, tiktokConnectableFor, tiktokScheduledDirect, tiktokTestUserIds } = await import("@/lib/sns/tiktok/config");

const OWNER = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-2222-4333-8444-555555555555";
const keys = { TIKTOK_CLIENT_KEY: "ck", TIKTOK_CLIENT_SECRET: "cs", APP_URL: "https://yabumi.app" };

describe("TikTok の「つなぐ」を出す利用者", () => {
  it("鍵がなければ、誰にも出さない", () => {
    expect(tiktokConnectableFor(OWNER, { TIKTOK_TEST_USER_IDS: OWNER, TIKTOK_AUDITED: "true" })).toBe(false);
  });

  it("審査の前は、テストの利用者だけに出す", () => {
    const env = { ...keys, TIKTOK_TEST_USER_IDS: ` ${OWNER.toUpperCase()} , ` };
    expect(tiktokConnectableFor(OWNER, env)).toBe(true);
    expect(tiktokConnectableFor(OTHER, env)).toBe(false);
    expect(tiktokConnectableFor(null, env)).toBe(false);
  });

  it("審査の前でテストの利用者がいなければ、誰にも出さない", () => {
    expect(tiktokConnectableFor(OWNER, keys)).toBe(false);
    expect(tiktokConnectableFor(OWNER, { ...keys, TIKTOK_AUDITED: "false", TIKTOK_TEST_USER_IDS: "" })).toBe(false);
  });

  it("審査が済んだら、全員に出す", () => {
    expect(tiktokConnectableFor(OTHER, { ...keys, TIKTOK_AUDITED: "true" })).toBe(true);
  });

  it("テストの利用者の ID は、カンマで区切り、空白と大文字小文字を無視する", () => {
    expect(tiktokTestUserIds({ TIKTOK_TEST_USER_IDS: `${OWNER}, ,${OTHER.toUpperCase()}` })).toEqual([OWNER, OTHER]);
    expect(tiktokTestUserIds({})).toEqual([]);
  });
});

describe("予約した TikTok を直接投稿で送るか（TIKTOK_SCHEDULED_DIRECT）", () => {
  it("既定は送る。false のときだけ止める", () => {
    expect(tiktokScheduledDirect({})).toBe(true);
    expect(tiktokScheduledDirect({ TIKTOK_SCHEDULED_DIRECT: "true" })).toBe(true);
    expect(tiktokScheduledDirect({ TIKTOK_SCHEDULED_DIRECT: "false" })).toBe(false);
  });

  it("止めているときは、予約の直接投稿だけを保存の前に断る（今すぐ送る・下書きは断らない）", () => {
    const off = { TIKTOK_SCHEDULED_DIRECT: "false" };
    expect(scheduledDirectProblem("DIRECT_POST", true, off)).toBe(SCHEDULED_DIRECT_OFF);
    expect(scheduledDirectProblem("DIRECT_POST", false, off)).toBeNull();
    expect(scheduledDirectProblem("MEDIA_UPLOAD", true, off)).toBeNull();
    expect(scheduledDirectProblem("DIRECT_POST", true, {})).toBeNull();
  });
});
