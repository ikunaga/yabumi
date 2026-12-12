import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LostAuthenticatorNote } from "@/components/mfa/code-field";
import { MfaEnrollFlow } from "@/components/mfa/enroll-flow";
import { MfaSettingsShell } from "@/components/mfa/settings-shell";
import { verifiedTotpFactors } from "@/lib/auth/mfa";
import { requireUser } from "@/lib/auth/user";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "2 段階認証を有効にする" };

// 2 段階認証を有効にする（4.84）。QR コードを出す → 認証アプリで読む → 6 桁を入れて確かめる
export default async function MfaEnrollPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (verifiedTotpFactors(data.user?.factors).length > 0) redirect("/settings#mfa");
  return (
    <MfaSettingsShell email={user.email} title="2 段階認証を有効にする">
      <p className="text-[14px] leading-7">ログインのとき、パスワードのあとに、認証アプリの 6 桁も入れるようにします。パスワードを知られても、ほかの人はログインできません。</p>
      <MfaEnrollFlow />
      <LostAuthenticatorNote />
    </MfaSettingsShell>
  );
}
