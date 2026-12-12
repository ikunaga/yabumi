import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { MFA_PASSED_HEADER, MFA_VERIFY_PATH, mfaState } from "./mfa";

// ログイン中のユーザーを返す。未ログインなら /login へ送る。
// 2 段階認証を有効にしていて、まだ 6 桁を入れていなければ（aal1）、/login/mfa へ送る（4.84。proxy でも止めるが、ここでも確かめる）。
// レイアウトとページの両方から呼ぶので、1 回の表示では 1 回だけ確かめる（getClaims は署名鍵が HS256 だと毎回 Supabase に問い合わせる）
export const requireUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) redirect("/login");
  // proxy が同じ session で確かめ終えていれば、問い合わせ直さない
  const passed = (await headers()).get(MFA_PASSED_HEADER);
  if (!(typeof claims.session_id === "string" && passed === claims.session_id)) {
    const mfa = await mfaState(supabase, claims.aal);
    if (mfa.status !== "ok") redirect(mfa.status === "error" ? `${MFA_VERIFY_PATH}?error=unavailable` : MFA_VERIFY_PATH);
  }
  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : "" };
});
