// DL の流入元の内訳（2026-12-16 オーナーの依頼）: Apple の Source Type・Google Play の Traffic source の読み方と、期間で足す決まり
import { describe, expect, it } from "vitest";
import { readSourceCounts, sourcesEnd, sumDownloadSources, type DownloadSourceRow } from "@/lib/metrics/download-sources";
import { summarizeSourceTypes } from "@/lib/stores/app-store-analytics";
import { summarizePlayTraffic } from "@/lib/stores/google";

const table = (header: string[], rows: string[][]) => rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));

describe("Apple の Source Type", () => {
  const header = ["Date", "App Name", "Download Type", "Source Type", "Source Info", "Campaign", "Territory", "Counts"];

  it("はじめてのダウンロードだけを、検索・おすすめ・リンク・ほかのアプリ・わからないに分ける。乱数で 0 より下は数えない", () => {
    const rows = table(header, [
      ["2026-12-01", "a", "First-time Download", "App Store search", "", "", "JP", "12"],
      ["2026-12-01", "a", "First-time Download", "App Store search", "", "", "US", "3"],
      ["2026-12-01", "a", "First-time Download", "App Store browse", "", "", "JP", "5"],
      ["2026-12-01", "a", "First-time Download", "Web referrer", "example.com", "x-abc", "JP", "6"],
      ["2026-12-01", "a", "First-time Download", "App referrer", "com.google.chrome", "", "JP", "4"],
      ["2026-12-01", "a", "First-time Download", "App Clip", "", "", "JP", "1"],
      ["2026-12-01", "a", "First-time Download", "Unavailable", "", "", "JP", "2"],
      ["2026-12-01", "a", "First-time Download", "Institutional purchase", "", "", "JP", "1"],
      ["2026-12-01", "a", "First-time Download", "Something new", "", "", "JP", "1"],
      ["2026-12-01", "a", "First-time Download", "App Store search", "", "", "GB", "-2"],
      ["2026-12-01", "a", "Redownload", "App Store search", "", "", "JP", "30"],
      ["2026-12-01", "a", "Auto-update", "Unavailable", "", "", "JP", "50"],
      ["2026-12-02", "a", "First-time Download", "App Store search", "", "", "JP", "7"],
      ["2026-12-03", "a", "Auto-update", "Unavailable", "", "", "JP", "4"],
    ]);
    expect(summarizeSourceTypes(rows, header)).toEqual({
      readable: true,
      days: {
        "2026-12-01": { search: 15, browse: 5, link: 6, app: 5, unknown: 4 },
        "2026-12-02": { search: 7 },
        // 更新だけの日は、読み終えて 0 件
        "2026-12-03": {},
      },
    });
  });

  it("Source Type の列が無ければ読めない", () => {
    expect(summarizeSourceTypes([], ["Date", "Download Type", "Campaign", "Counts"]).readable).toBe(false);
  });
});

describe("Google Play の Traffic source", () => {
  const header = ["Date", "Package name", "Traffic source", "Search term", "UTM source", "UTM campaign", "Store listing acquisitions", "Store listing visitors", "Store listing conversion rate"];

  it("獲得を、検索・おすすめ・外のリンク・わからないに分ける。合計の行は足さない。検索語は使わない", () => {
    const rows = table(header, [
      ["2026-12-01", "com.ex", "Google Play search", "kakeibo", "", "", "9", "90", "10%"],
      ["2026-12-01", "com.ex", "Google Play explore", "", "", "", "4", "40", "10%"],
      ["2026-12-01", "com.ex", "Third-party referrals", "", "x", "abc", "3", "30", "10%"],
      ["2026-12-01", "com.ex", "Third-party referrals", "", "Other", "Other", "2", "9", "22%"],
      ["2026-12-01", "com.ex", "Ads and referrals", "", "", "", "1", "5", "20%"],
      ["2026-12-01", "com.ex", "Other", "", "", "", "1", "3", "33%"],
      ["2026-12-01", "com.ex", "All traffic sources", "", "", "", "20", "177", "11%"],
      ["2026-12-01", "com.ex", "Google Play search", "", "", "", "0", "8", "0%"],
      ["2026-12-02", "com.ex", "Google Play search", "", "", "", "1,200", "8", "0%"],
    ]);
    const out = summarizePlayTraffic(rows, header);
    expect(out).toEqual({
      readable: true,
      days: {
        "2026-12-01": { search: 9, browse: 4, link: 6, unknown: 1 },
        "2026-12-02": { search: 1200 },
      },
    });
    expect(JSON.stringify(out)).not.toContain("kakeibo");
  });

  it("Traffic source の列が無ければ読めない", () => {
    expect(summarizePlayTraffic([], ["Date", "UTM source", "Store listing acquisitions"]).readable).toBe(false);
  });
});

describe("期間で足す", () => {
  const rows: DownloadSourceRow[] = [
    { day: "2026-12-01", store: "app_store", counts: { search: 10, link: 2, app: 3 } },
    { day: "2026-12-02", store: "app_store", counts: { browse: 4, unknown: 1 } },
    { day: "2026-12-02", store: "google_play", counts: { search: 5, link: 6 } },
    { day: "2026-11-20", store: "google_play", counts: { search: 99 } },
  ];

  it("リンクとほかのアプリは 1 つの行にまとめ、ストアごとの数も残す。期間の外は足さない", () => {
    expect(sumDownloadSources(rows, "2026-11-26", "2026-12-02")).toEqual({
      all: { search: 15, browse: 4, referral: 11, unknown: 1, total: 31 },
      byStore: {
        app_store: { search: 10, browse: 4, referral: 5, unknown: 1, total: 20 },
        google_play: { search: 5, browse: 0, referral: 6, unknown: 0, total: 11 },
      },
    });
  });

  it("期間の終わりは、届いているストアのうち遅いほうの最新の日。止まったストアは待たない。今日より後にはしない", () => {
    const more: DownloadSourceRow[] = [...rows, { day: "2026-12-05", store: "app_store", counts: {} }];
    expect(sourcesEnd(more, "2026-12-08", "2026-11-24")).toBe("2026-12-02");
    expect(sourcesEnd([{ day: "2026-12-05", store: "app_store", counts: {} }, { day: "2026-11-01", store: "google_play", counts: {} }], "2026-12-08", "2026-11-24")).toBe("2026-12-05");
    expect(sourcesEnd([{ day: "2026-12-09", store: "app_store", counts: {} }], "2026-12-08", "2026-11-24")).toBe("2026-12-08");
    expect(sourcesEnd([], "2026-12-08", "2026-11-24")).toBeNull();
  });

  it("保存された内訳の形が違っても落ちない（数でない・負の値は 0）", () => {
    expect(readSourceCounts({ search: 3, browse: "x", link: -2, foo: 9 })).toEqual({ search: 3 });
    expect(readSourceCounts(null)).toBeNull();
    expect(readSourceCounts([1])).toBeNull();
  });
});
