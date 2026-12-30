import { type NextRequest } from "next/server";
import { readAccountAvatar } from "@/lib/account/avatar-store";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// 個人のアカウントの画像（docs/architecture.md の 4.88）。バケットは非公開で、ここだけが読む。
// 読めるのはログインしている本人の画像だけ（他人の画像を指す引数を持たない）。ないとき・ログインしていないときは 404
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const avatar = await readAccountAvatar(supabase, createAdminClient());
  if (!avatar) return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  // ?v= がいまの画像の鍵と同じなら、ブラウザに 1 年残す（変えると鍵が変わり、URL も変わる）
  const fresh = request.nextUrl.searchParams.get("v") === avatar.avatarKey;
  return new Response(Buffer.from(avatar.bytes), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": fresh ? "private, max-age=31536000, immutable" : "private, no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
