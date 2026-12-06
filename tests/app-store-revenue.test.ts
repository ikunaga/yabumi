// App Store の課金の受け取り額を、課金の売上のカードの形にする（src/lib/metrics/app-store-revenue.ts）
import { describe, expect, it } from "vitest";
import { appStoreRevenue, formatMoney, mainCurrency, othersLine, proceedsOf, sumProceeds } from "@/lib/metrics/app-store-revenue";

const day = (d: string, proceeds: Record<string, number>) => ({ day: d, proceeds });

describe("App Store の受け取り額", () => {
  it("values から通貨ごとの額を取り出す（3 文字の通貨だけ・0 は入れない）", () => {
    expect(proceedsOf({ downloads: 3, proceeds: { JPY: 160, USD: 0, bad: 3, EUR: "1.5" } })).toEqual({ JPY: 160, EUR: 1.5 });
    expect(proceedsOf(null)).toEqual({});
    expect(proceedsOf({ proceeds: "x" })).toEqual({});
  });

  it("期間の合計は通貨ごと（換算しない）", () => {
    const rows = [day("2026-12-01", { JPY: 100, USD: 1.1 }), day("2026-12-02", { JPY: 60, USD: 2.2 }), day("2026-12-09", { JPY: 999 })];
    expect(sumProceeds(rows, "2026-12-01", "2026-12-07")).toEqual({ JPY: 160, USD: 3.3 });
  });

  it("主な通貨: 円があれば円、なければ受け取りのあった日の多い通貨、なければ円", () => {
    expect(mainCurrency([day("a", { USD: 9 }), day("b", { JPY: 1 })])).toBe("JPY");
    expect(mainCurrency([day("a", { USD: 9, EUR: 1 }), day("b", { EUR: 1 })])).toBe("EUR");
    expect(mainCurrency([day("a", { USD: 1, EUR: 1 })])).toBe("EUR");
    expect(mainCurrency([])).toBe("JPY");
  });

  it("届いている日で終わる 7 日とその前の 7 日。主な通貨だけ比べ、ほかの通貨は添える", () => {
    const rows = [
      day("2026-11-20", { JPY: 300 }),
      day("2026-11-27", { JPY: 200 }),
      day("2026-12-01", { JPY: 100, USD: 1.5 }),
      day("2026-12-03", { JPY: 60 }),
    ];
    const v = appStoreRevenue(rows, { since: "2026-11-01", until: "2026-12-03" }, "2026-12-06", 7);
    expect(v).toEqual({ thisWeek: 360, lastWeek: 300, unit: "JPY", source: "app_store", until: "2026-12-03", others: { USD: 1.5 } });
  });

  it("取り込んだことがなければ出さない。数え始めて間もなければ比べない。どこからも届いていなければ届いていない印", () => {
    expect(appStoreRevenue([], { since: null, until: null }, "2026-12-06", 7)).toBeUndefined();
    expect(appStoreRevenue([day("2026-12-05", { JPY: 10 })], { since: "2026-12-04", until: "2026-12-05" }, "2026-12-06", 7)).toMatchObject({ thisWeek: 10, noPrev: true, source: "app_store" });
    expect(appStoreRevenue([], { since: "2026-12-04", until: null }, "2026-12-06", 7)).toMatchObject({ notArrived: true, source: "app_store" });
  });

  it("書き方", () => {
    expect(formatMoney(1234.4, "JPY")).toBe("¥1,234");
    expect(formatMoney(12.345, "USD")).toBe("12.35 USD");
    expect(othersLine({ USD: 12.34, EUR: 5.1 })).toBe("円以外で売れた分: EUR 5.1・USD 12.34");
    expect(othersLine({})).toBeNull();
    expect(othersLine(undefined)).toBeNull();
  });
});
