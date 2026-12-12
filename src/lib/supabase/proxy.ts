import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "./database.types";
import { supabasePublishableKey, supabaseUrl } from "./env";
import { MFA_VERIFY_PATH, mfaState } from "@/lib/auth/mfa";
import { MFA_PASSED_HEADER, MFA_PENDING, mfaPassToken } from "@/lib/auth/mfa-pass";
import { isPublicPath } from "./public-paths";

// 毎リクエストでセッションを更新し、未ログインなら /login へ送る。
// 2 段階認証を有効にしている人が、まだ 6 桁を入れていなければ（aal1）、/login/mfa へ送る（4.84）。
// ここは楽観的なチェックで、データの保護は DB の行単位アクセス制御（RLS）が担う。
export async function updateSession(request: NextRequest) {
  // 確かめ終えた印は、ここでしか付けない（ブラウザから送られた同じ名前のヘッダーは消す）
  request.headers.delete(MFA_PASSED_HEADER);
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(supabaseUrl, supabasePublishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        for (const [key, value] of Object.entries(headers ?? {})) {
          response.headers.set(key, value);
        }
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const isLoggedIn = Boolean(data?.claims);
  const { pathname } = request.nextUrl;

  if (!isLoggedIn && !isPublicPath(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    // ?project= などを保ったまま戻れるよう、クエリも含める
    url.searchParams.set("next", pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }

  if (isLoggedIn && (pathname === "/login" || pathname === "/signup")) {
    const url = request.nextUrl.clone();
    url.pathname = "/projects";
    url.search = "";
    return NextResponse.redirect(url);
  }

  if (!isLoggedIn) return response;
  // Server Action は、どの URL に送られても同じ処理が動く（action の番号で決まる）。
  // ログインの前でも開けるパスに送られた Server Action も確かめ、印を付ける（6 桁の前なら MFA_PENDING。createClient が断る）
  const isAction = request.headers.has("next-action");
  if (isPublicPath(pathname) && !isAction) return response;

  const mfa = await mfaState(supabase, data?.claims?.aal);
  if (mfa.status !== "ok") {
    // ログインの前でも開けるパスの Server Action（6 桁を入れる・ログアウトする）は止めず、印だけ付ける
    if (isPublicPath(pathname)) {
      request.headers.set(MFA_PASSED_HEADER, MFA_PENDING);
      return withCookies(NextResponse.next({ request }), response);
    }
    const url = request.nextUrl.clone();
    url.pathname = MFA_VERIFY_PATH;
    url.search = "";
    url.searchParams.set("next", pathname + request.nextUrl.search);
    if (mfa.status === "error") url.searchParams.set("error", "unavailable");
    return withCookies(NextResponse.redirect(url), response);
  }

  // 後ろの画面と処理（requireUser・createClient）に、この session を確かめ終えたことを渡す（同じ問い合わせを 2 回しないため）。
  // 値は、サーバーだけが知る鍵で署名する（proxy を通らない URL で、ブラウザが同じヘッダーを送っても使えない）
  const sessionId = data?.claims?.session_id;
  if (typeof sessionId !== "string" || !sessionId) return response;
  request.headers.set(MFA_PASSED_HEADER, await mfaPassToken(sessionId));
  return withCookies(NextResponse.next({ request }), response);
}

// 更新した session の cookie とヘッダーを、作り直した応答に移す
function withCookies(to: NextResponse, from: NextResponse): NextResponse {
  for (const cookie of from.cookies.getAll()) to.cookies.set(cookie);
  for (const key of ["cache-control", "expires", "pragma"]) {
    const value = from.headers.get(key);
    if (value) to.headers.set(key, value);
  }
  return to;
}
