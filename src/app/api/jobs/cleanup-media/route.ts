import { NextResponse, type NextRequest } from "next/server";
import { isAuthorizedJob } from "@/lib/jobs/auth";
import { cleanupMedia } from "@/lib/media/store";
import { cleanupAccountAvatars } from "@/lib/account/avatar-store";
import { cleanupProjectIcons } from "@/lib/projects/icon-store";
import { cleanupExpiredTickets } from "@/lib/sns/tiktok/media";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

// 画像の片付け（docs/architecture.md の 4.18）。pg_cron から毎日呼ばれる。
// 投稿に添えないまま 1 日たった画像、投稿が消えた画像、送り終えて 30 日たった画像、記録のないファイルを消す。
// 動画（4.73）も消す。送り終えた動画はふだん送信ジョブがその場で消すので、ここは取りこぼしと、送れなかった配信先が残って 7 日たったもの
export async function POST(request: NextRequest) {
  if (!isAuthorizedJob(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const admin = createAdminClient();
  let removed = 0;
  // 1 回で消すのは 200 件まで。多ければ 5 回まで続ける（残りは翌日）
  for (let i = 0; i < 5; i++) {
    const r = await cleanupMedia(admin);
    removed += r.removed;
    if (r.removed < 200) break;
  }
  // TikTok に写真を渡す入口のうち、期限の切れたもの（docs/design/tiktok.md の 2.）
  const tickets = await cleanupExpiredTickets(admin);
  // プロジェクトのアイコンのうち、いまのアイコンでないもの（4.87）
  const icons = (await cleanupProjectIcons(admin)).removed;
  // 個人のアカウントの画像のうち、いまの画像でないもの（4.88）
  const avatars = (await cleanupAccountAvatars(admin)).removed;
  if (removed || tickets || icons || avatars) console.info("[jobs/cleanup-media]", removed, tickets, icons, avatars);
  return NextResponse.json({ removed, tickets, icons, avatars });
}
