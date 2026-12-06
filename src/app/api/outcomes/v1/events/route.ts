import { createAdminClient } from "@/lib/supabase/admin";
import { notifyOperatorOnce } from "@/lib/notify/operator";
import { OUTCOME_API_LIMITS, hashOutcomeKey, keyFromAuthorization, parseOutcomeRequest, toBytea } from "@/lib/outcomes/api-rules";

// 成果を受け取る API（docs/design/outcome-api.md）。利用者のサーバーから、会員登録・有料の会員になった数を受け取る。
// - サーバーからだけ受ける。CORS のヘッダーは返さない（ブラウザは Authorization 付きの呼び出しを送らない）
// - キーがない・形が違う・取り消し済みは、どれも同じ 401 と同じ文（中身を漏らさない）
// - キーの照合・上限の確認に失敗したら、通さずに 503（フェイルオープンにしない）
// - 本文・IP・User-Agent はログにも DB にも残さない

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };
const json = (body: unknown, status: number, extra: Record<string, string> = {}) => Response.json(body, { status, headers: { ...headers, ...extra } });
const unauthorized = () => json({ error: "unauthorized" }, 401);
const unavailable = () => json({ error: "unavailable" }, 503);

type RecordResult =
  | { status: "ok"; accepted: number; duplicate: number }
  | { status: "unauthorized" }
  | { status: "rate_limited"; retry_after: number }
  | { status: "global_limit" }
  | { status: "invalid"; index?: number; field?: string };

export async function POST(request: Request): Promise<Response> {
  const key = keyFromAuthorization(request.headers.get("authorization"));
  if (!key) return unauthorized();
  const keyHash = toBytea(hashOutcomeKey(key));

  // 本文を確かめる。形が違うときも、キーが正しければ「断った数」に数える（利用者が画面で気づけるように）
  let reject: { status: number; body: Record<string, unknown> } | null = null;
  let events: unknown = null;
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json(\s*;|$)/i.test(type)) {
    reject = { status: 415, body: { error: "unsupported_media_type", message: "Content-Type は application/json にしてください" } };
  } else {
    const text = await readLimited(request, OUTCOME_API_LIMITS.maxBytes);
    if (text === null) reject = { status: 413, body: { error: "payload_too_large", message: "本文は 16 KB までです" } };
    else {
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        body = undefined;
      }
      if (body === undefined) reject = { status: 400, body: { error: "invalid_json", message: "本文を JSON として読めません" } };
      else {
        const parsed = parseOutcomeRequest(body);
        if (!parsed.ok) reject = { status: 400, body: { error: "invalid_event", ...(parsed.index === undefined ? {} : { index: parsed.index }), field: parsed.field, message: parsed.message } };
        else events = parsed.events;
      }
    }
  }

  let admin: ReturnType<typeof createAdminClient>;
  let result: RecordResult;
  try {
    admin = createAdminClient();
    const { data, error } = await admin.rpc("record_outcome_events", { p_key_hash: keyHash, p_events: (events ?? []) as never, ...(reject ? { p_invalid: "invalid" } : {}) });
    if (error || !data) throw new Error(error?.message ?? "no result");
    result = data as RecordResult;
  } catch (e) {
    console.error("[outcomes] 受け取れませんでした", e instanceof Error ? e.message : "unknown");
    return unavailable();
  }

  switch (result.status) {
    case "unauthorized":
      return unauthorized();
    case "rate_limited":
      return json({ error: "rate_limited" }, 429, { "Retry-After": String(result.retry_after) });
    case "global_limit":
      // 運営者に 1 日 1 回知らせる（利用者の情報は入れない）
      await notifyOperatorOnce(admin, "outcome-api-global-limit", 1, {
        subject: "成果を受け取る API が全体の上限に届きました",
        text: [
          "成果を受け取る API が、今日の全体の上限に届きました。",
          `上限は、イベント ${OUTCOME_API_LIMITS.globalEvents.toLocaleString("ja-JP")} 件・呼び出し ${OUTCOME_API_LIMITS.globalCalls.toLocaleString("ja-JP")} 回です。`,
          "いまは受け取りを止めています。日本時間の 0 時に戻ります。",
        ].join("\n"),
      }).catch(() => undefined);
      return unavailable();
    case "invalid":
      if (reject) return json(reject.body, reject.status);
      return json({ error: "invalid_event", ...(result.index === undefined ? {} : { index: result.index }), field: result.field ?? "events", message: "受け付けられない値です" }, 400);
    case "ok":
      return json({ accepted: result.accepted, duplicate: result.duplicate }, 200);
    default:
      return unavailable();
  }
}

// ほかの方法は 405（CORS の事前の確認 OPTIONS も、許可のヘッダーなしで断る）
const notAllowed = () => json({ error: "method_not_allowed" }, 405, { Allow: "POST" });
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = notAllowed;

// 本文を max バイトまで読む。こえたら null
async function readLimited(request: Request, max: number): Promise<string | null> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > max) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}
