import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { CODE_PATTERN } from "@/lib/links/rules";

// 成果を受け取る API の決まり（docs/design/outcome-api.md。2026-12-06 オーナーが案 B で了承）。
// - 受ける種類は signup と subscribe だけ（自由な名前は作らない）
// - 個人情報を受け取らない: 知らない項目は 400（strict）、@ を含む値も 400
// - 冪等キー（id）は受け取ったらすぐ SHA-256 にし、元の値は DB に渡さない
// 上限の数は DB の関数 record_outcome_events の中の定数（ここは画面と説明に出す値。テストで DB と揃っているかを確かめる）

export const OUTCOME_API_TYPES = ["signup", "subscribe"] as const;
export type OutcomeApiType = (typeof OUTCOME_API_TYPES)[number];

export const OUTCOME_API_LIMITS = {
  minuteCalls: 60,
  dayCalls: 2000,
  dayEvents: 10000,
  globalEvents: 100000,
  globalCalls: 20000,
  batch: 50,
  maxBytes: 16 * 1024,
  keysPerProject: 2,
  // 1 日に作れるキー（利用者ごと。使えなくしたキーも数える。20261206120100_outcome_api_owner_limits）
  keysPerDay: 5,
} as const;

// 短縮リンクが utm_source に付ける名前（src/lib/links/rules.ts の withTrackingParams）。ほかの値は「わからない」として数える
export const OUTCOME_SOURCES = [
  "x",
  "threads",
  "instagram",
  "facebook",
  "tiktok",
  "youtube",
  "note",
  "substack",
  "link",
] as const;

export const KEY_PREFIX = "ybm_live_";
// ybm_live_ ＋ 32 バイトの base64url（43 字）
const KEY_RE = /^ybm_live_[A-Za-z0-9_-]{43}$/;

export function generateOutcomeKey(): {
  key: string;
  hash: Buffer;
  prefix: string;
} {
  const key = `${KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
  return {
    key,
    hash: hashOutcomeKey(key),
    prefix: key.slice(0, KEY_PREFIX.length + 3),
  };
}

export function hashOutcomeKey(key: string): Buffer {
  return createHash("sha256").update(key, "utf8").digest();
}

// Authorization: Bearer <キー>。形が違えば null（どれも同じ 401 にする）
export function keyFromAuthorization(
  authorization: string | null,
): string | null {
  if (!authorization?.startsWith("Bearer ")) return null;
  const key = authorization.slice("Bearer ".length).trim();
  return KEY_RE.test(key) ? key : null;
}

// DB の bytea に渡す形（PostgREST は \x の 16 進）
export const toBytea = (b: Buffer) => `\\x${b.toString("hex")}`;

const eventSchema = z
  .object({
    id: z
      .string()
      .regex(/^[A-Za-z0-9_-]{8,64}$/, "8〜64 字の英数字・-・_ にしてください"),
    type: z.enum(OUTCOME_API_TYPES, {
      message: "signup か subscribe にしてください",
    }),
    occurred_at: z.iso.datetime({
      offset: true,
      message: "ISO 8601 の時差つきの日時にしてください",
    }),
    count: z.number().int().min(1).max(1000).optional(),
    utm_source: z
      .string()
      .regex(
        /^[a-z0-9_-]{1,32}$/,
        "英小文字・数字・-・_ の 32 字までにしてください",
      )
      .optional(),
    utm_campaign: z
      .string()
      .regex(CODE_PATTERN, "短縮リンクのコードの形にしてください")
      .optional(),
  })
  .strict();

export const outcomeRequestSchema = z
  .object({ events: z.array(eventSchema).min(1).max(OUTCOME_API_LIMITS.batch) })
  .strict();

export type NormalizedEvent = {
  id_hash: string;
  type: OutcomeApiType;
  occurred_at: string;
  count: number;
  source: string;
  campaign: string;
};

export type ParseResult =
  | { ok: true; events: NormalizedEvent[] }
  | { ok: false; index?: number; field: string; message: string };

// 本文（JSON を読んだあとの値）を確かめて、DB に渡す形にする。日時の範囲（5 分先まで・8 日前まで）もここで見る（DB でもう一度見る）
export function parseOutcomeRequest(
  body: unknown,
  now: Date = new Date(),
): ParseResult {
  // @ を含む値は、どの項目でも断る（メールアドレスを送らせない）
  if (JSON.stringify(body ?? null).includes("@"))
    return {
      ok: false,
      field: "events",
      message: "@ を含む値は受け付けません",
    };
  const parsed = outcomeRequestSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue.path;
    const index =
      path[0] === "events" && typeof path[1] === "number" ? path[1] : undefined;
    const field =
      issue.code === "unrecognized_keys"
        ? issue.keys[0]
        : String(path[index === undefined ? 0 : 2] ?? "events");
    const message =
      issue.code === "unrecognized_keys"
        ? "知らない項目は受け付けません"
        : issue.message;
    return {
      ok: false,
      ...(index === undefined ? {} : { index }),
      field,
      message,
    };
  }
  const events: NormalizedEvent[] = [];
  for (const [index, e] of parsed.data.events.entries()) {
    const at = Date.parse(e.occurred_at);
    if (at > now.getTime() + 5 * 60_000)
      return {
        ok: false,
        index,
        field: "occurred_at",
        message: "5 分より先の日時は受け付けません",
      };
    if (at < now.getTime() - 8 * 86_400_000)
      return {
        ok: false,
        index,
        field: "occurred_at",
        message: "8 日より前の日時は受け付けません",
      };
    events.push({
      id_hash: createHash("sha256").update(e.id, "utf8").digest("hex"),
      type: e.type,
      occurred_at: new Date(at).toISOString(),
      count: e.count ?? 1,
      source:
        e.utm_source &&
        (OUTCOME_SOURCES as readonly string[]).includes(e.utm_source)
          ? e.utm_source
          : "unknown",
      campaign: e.utm_campaign ?? "",
    });
  }
  return { ok: true, events };
}
