import { type NextRequest } from "next/server";
import { readProjectIcon } from "@/lib/projects/icon-store";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// プロジェクトのアイコンの画像（docs/architecture.md の 4.87）。バケットは非公開で、ここだけが読む。
// 本人のプロジェクトかは、ログインのクライアントで projects を読んで確かめる（RLS）。他人のもの・ないものは 404
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return new Response(null, { status: 404 });
  const icon = await readProjectIcon(supabase, createAdminClient(), id);
  if (!icon) return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  // ?v= がいまのアイコンの鍵と同じなら、ブラウザに 1 年残す（変えると鍵が変わり、URL も変わる）
  const fresh = request.nextUrl.searchParams.get("v") === icon.iconKey;
  return new Response(Buffer.from(icon.bytes), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": fresh ? "private, max-age=31536000, immutable" : "private, no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
