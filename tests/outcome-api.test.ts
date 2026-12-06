// 成果を受け取る API の決まり（docs/design/outcome-api.md。src/lib/outcomes）: 本文の確かめ・キーの形・数え方。DB を使わない
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OUTCOME_API_LIMITS, generateOutcomeKey, hashOutcomeKey, keyFromAuthorization, parseOutcomeRequest } from "@/lib/outcomes/api-rules";
import { mergeOutcomes } from "@/lib/outcomes/merge";

const NOW = new Date("2026-12-06T03:00:00Z");
const ev = (over: Record<string, unknown> = {}) => ({ id: "c0a8012e-5b1f-4c9e-9d2a-7f0e3c1b2a44", type: "signup", occurred_at: "2026-12-06T10:15:00+09:00", ...over });
const sql = readFileSync(new URL("../supabase/migrations/20261206120000_outcome_api.sql", import.meta.url), "utf8");

describe("本文の確かめ", () => {
  it("決まった項目だけを受け、冪等キーはハッシュにして渡す（元の値は渡さない）", () => {
    const r = parseOutcomeRequest({ events: [ev({ count: 3, utm_source: "instagram", utm_campaign: "a1b2c3d4" })] }, NOW);
    expect(r).toEqual({
      ok: true,
      events: [{ id_hash: createHash("sha256").update("c0a8012e-5b1f-4c9e-9d2a-7f0e3c1b2a44").digest("hex"), type: "signup", occurred_at: "2026-12-06T01:15:00.000Z", count: 3, source: "instagram", campaign: "a1b2c3d4" }],
    });
    expect(JSON.stringify(r)).not.toContain("c0a8012e-5b1f");
  });

  it("件数は省くと 1。知らない SNS の名前は unknown として数える", () => {
    const r = parseOutcomeRequest({ events: [ev({ type: "subscribe", utm_source: "mail_magazine" })] }, NOW);
    expect(r.ok && r.events[0]).toMatchObject({ type: "subscribe", count: 1, source: "unknown", campaign: "" });
  });

  it("知らない項目は、黙って捨てずに断る（email・user_id など）", () => {
    expect(parseOutcomeRequest({ events: [ev({ user_id: "u1" })] }, NOW)).toMatchObject({ ok: false, index: 0, field: "user_id" });
    expect(parseOutcomeRequest({ events: [ev()], source: "x" }, NOW)).toMatchObject({ ok: false, field: "source" });
  });

  it("@ を含む値は、どの項目でも断る", () => {
    expect(parseOutcomeRequest({ events: [ev({ id: "someone@example.com" })] }, NOW)).toMatchObject({ ok: false });
    expect(parseOutcomeRequest({ events: [ev({ utm_campaign: "a@b" })] }, NOW)).toMatchObject({ ok: false });
  });

  it("種類は signup と subscribe だけ。ほかの名前は断る", () => {
    expect(parseOutcomeRequest({ events: [ev({ type: "purchase" })] }, NOW)).toMatchObject({ ok: false, index: 0, field: "type" });
    expect(parseOutcomeRequest({ events: [ev({ type: "reservation" })] }, NOW)).toMatchObject({ ok: false, field: "type" });
  });

  it("日時は時差つきで、5 分先から 8 日前まで", () => {
    expect(parseOutcomeRequest({ events: [ev({ occurred_at: "2026-12-06 10:15" })] }, NOW)).toMatchObject({ ok: false, field: "occurred_at" });
    expect(parseOutcomeRequest({ events: [ev({ occurred_at: "2026-12-06T03:06:00Z" })] }, NOW)).toMatchObject({ ok: false, field: "occurred_at" });
    expect(parseOutcomeRequest({ events: [ev({ occurred_at: "2026-12-06T03:04:00Z" })] }, NOW).ok).toBe(true);
    expect(parseOutcomeRequest({ events: [ev({ occurred_at: "2026-11-28T02:59:00Z" })] }, NOW)).toMatchObject({ ok: false, field: "occurred_at" });
    expect(parseOutcomeRequest({ events: [ev({ occurred_at: "2026-11-28T03:01:00Z" })] }, NOW).ok).toBe(true);
  });

  it("件数は 1〜1,000 の整数。1 回に 50 件まで。空は断る", () => {
    expect(parseOutcomeRequest({ events: [ev({ count: 0 })] }, NOW).ok).toBe(false);
    expect(parseOutcomeRequest({ events: [ev({ count: 1001 })] }, NOW).ok).toBe(false);
    expect(parseOutcomeRequest({ events: [ev({ count: 1.5 })] }, NOW).ok).toBe(false);
    expect(parseOutcomeRequest({ events: Array.from({ length: 50 }, (_, i) => ev({ id: `event-id-${i}` })) }, NOW).ok).toBe(true);
    expect(parseOutcomeRequest({ events: Array.from({ length: 51 }, (_, i) => ev({ id: `event-id-${i}` })) }, NOW).ok).toBe(false);
    expect(parseOutcomeRequest({ events: [] }, NOW).ok).toBe(false);
    expect(parseOutcomeRequest([ev()], NOW).ok).toBe(false);
  });

  it("冪等キーと短縮リンクのコードは、決まった形だけ", () => {
    expect(parseOutcomeRequest({ events: [ev({ id: "short" })] }, NOW)).toMatchObject({ ok: false, field: "id" });
    expect(parseOutcomeRequest({ events: [ev({ id: "has space id" })] }, NOW)).toMatchObject({ ok: false, field: "id" });
    expect(parseOutcomeRequest({ events: [ev({ utm_campaign: "abc" })] }, NOW)).toMatchObject({ ok: false, field: "utm_campaign" });
  });
});

describe("キー", () => {
  it("ybm_live_ ＋ 43 字。DB に渡すのは SHA-256 と先頭 12 字だけ", () => {
    const { key, hash, prefix } = generateOutcomeKey();
    expect(key).toMatch(/^ybm_live_[A-Za-z0-9_-]{43}$/);
    expect(prefix).toBe(key.slice(0, 12));
    expect(hash.equals(createHash("sha256").update(key).digest())).toBe(true);
    expect(hashOutcomeKey(key).length).toBe(32);
    expect(generateOutcomeKey().key).not.toBe(key);
  });

  it("Authorization の形が違えば null（どれも同じ 401 にする）", () => {
    const { key } = generateOutcomeKey();
    expect(keyFromAuthorization(`Bearer ${key}`)).toBe(key);
    expect(keyFromAuthorization(key)).toBeNull();
    expect(keyFromAuthorization(`Bearer ${key}x`)).toBeNull();
    expect(keyFromAuthorization("Bearer ybm_test_abc")).toBeNull();
    expect(keyFromAuthorization(null)).toBeNull();
  });
});

describe("上限の値は DB の関数と同じ", () => {
  it.each([
    ["c_minute_calls", OUTCOME_API_LIMITS.minuteCalls],
    ["c_day_calls", OUTCOME_API_LIMITS.dayCalls],
    ["c_day_events", OUTCOME_API_LIMITS.dayEvents],
    ["c_global_events", OUTCOME_API_LIMITS.globalEvents],
    ["c_global_calls", OUTCOME_API_LIMITS.globalCalls],
    ["c_max_batch", OUTCOME_API_LIMITS.batch],
  ])("%s", (name, value) => {
    expect(sql).toContain(`${name} constant integer := ${value};`);
  });
  it("使えるキーは 2 つまで", () => {
    expect(sql).toContain(`>= ${OUTCOME_API_LIMITS.keysPerProject} then\n    return 'too_many';`);
  });
});

describe("goal_metric_total は outcomes の分岐だけを変えた", () => {
  it("20261106150000_goals.sql の定義と、outcomes の分岐のほかは同じ", () => {
    const old = readFileSync(new URL("../supabase/migrations/20261106150000_goals.sql", import.meta.url), "utf8");
    const pick = (s: string, start: string) => s.slice(s.indexOf(start), s.indexOf("grant execute on function public.goal_metric_total", s.indexOf(start)));
    const before = pick(old, "create function public.goal_metric_total(");
    const after = pick(sql, "create or replace function public.goal_metric_total(");
    const dropOutcomes = (s: string) => s.replace(/ {2}elsif p_metric = 'outcomes' then[\s\S]*? {2}elsif p_metric = 'followers' then/, "  elsif p_metric = 'followers' then");
    expect(dropOutcomes(after).replace("create or replace function", "create function")).toBe(dropOutcomes(before));
    expect(after).toContain("from public.outcome_events_daily e");
  });
});

describe("数え方（種類ごとにどちらか一方）", () => {
  const manual = [
    { day: "2026-12-01", action: "signup", count: 4 },
    { day: "2026-12-01", action: "booking", count: 2 },
  ];
  const api = [
    { day: "2026-12-02", event_type: "signup", count: 3 },
    { day: "2026-12-02", event_type: "subscribe", count: 1 },
  ];
  const firstDays = { manual: [{ day: "2026-11-20", action: "signup" }, { day: "2026-11-25", action: "booking" }], api: [{ day: "2026-12-02", event_type: "signup" }, { day: "2026-12-02", event_type: "subscribe" }] };

  it("API の signup が届いていれば、手で入れた signup は数えない。subscribe は合計に入れない", () => {
    const r = mergeOutcomes(manual, api, ["signup", "subscribe"], firstDays);
    expect(r.combined).toEqual([
      { day: "2026-12-01", value: 2 },
      { day: "2026-12-02", value: 3 },
    ]);
    expect(r.api.subscribe).toEqual([{ day: "2026-12-02", value: 1 }]);
    expect(r.firstDay).toBe("2026-11-25");
  });

  it("API の分を削除したら（届いたことがない）、手で入れた分に戻る", () => {
    const r = mergeOutcomes(manual, [], [], { manual: firstDays.manual, api: [] });
    expect(r.combined).toEqual([{ day: "2026-12-01", value: 6 }]);
    expect(r.firstDay).toBe("2026-11-20");
  });
});
