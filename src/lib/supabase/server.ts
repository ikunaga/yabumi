import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { MFA_VERIFY_PATH } from "@/lib/auth/mfa";
import { mfaStatusForRequest } from "@/lib/auth/mfa-guard";
import type { Database } from "./database.types";
import { supabasePublishableKey, supabaseUrl } from "./env";

// Server Component / Server Action / Route Handler 用。リクエストごとに作る。
// Server Action のときは、2 段階認証（4.84）を確かめてから返す。Server Action は、どの URL に送られても同じ処理が動くので、
// proxy の確かめに頼らず、ここで止める（6 桁を入れていなければ /login/mfa へ送る）。
// 6 桁の前でも動かす処理（ログイン・6 桁を入れる・ログアウトなど）だけ、beforeMfa: true で呼ぶ
export async function createClient(opts: { beforeMfa?: boolean } = {}) {
  if (!opts.beforeMfa && (await headers()).has("next-action")) await guardServerAction();
  return createRawClient();
}

async function createRawClient() {
  const cookieStore = await cookies();

  return createServerClient<Database>(supabaseUrl, supabasePublishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Component からは cookie を書けない。セッション更新は proxy.ts が担うので無視してよい。
        }
      },
    },
  });
}

// 1 回の Server Action では 1 回だけ確かめる。ログインしていなければ、ここでは止めない（それぞれの処理が断る）
const guardServerAction = cache(async () => {
  const supabase = await createRawClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) return;
  const status = await mfaStatusForRequest(supabase, data.claims);
  if (status !== "ok") redirect(MFA_VERIFY_PATH);
});
