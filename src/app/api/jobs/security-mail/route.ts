import { NextResponse, type NextRequest } from "next/server";
import { runSecurityJob } from "@/lib/auth/security-job";
import { isAuthorizedJob } from "@/lib/jobs/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

// 2 段階認証の見張り（docs/architecture.md の 4.86）。pg_cron から 5 分ごとに呼ばれる。ログには件数だけを出す
export async function POST(request: NextRequest) {
  if (!isAuthorizedJob(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const result = await runSecurityJob(createAdminClient());
  if (result.mailed || result.failed || result.sessions || result.factors || result.unreadable || result.errors.length) {
    console.info("[jobs/security-mail]", JSON.stringify(result));
  }
  // 1 つでも失敗したら 500（cron の記録と net._http_response で見える。件数だけを返す）
  return NextResponse.json(result, { status: result.errors.length ? 500 : 200 });
}
