import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LostAuthenticatorNote } from "@/components/mfa/code-field";
import { MfaEnrollFlow } from "@/components/mfa/enroll-flow";
import { MfaSettingsShell } from "@/components/mfa/settings-shell";
import { MAX_TOTP_FACTORS, verifiedTotpFactors } from "@/lib/auth/mfa";
import { requireUser } from "@/lib/auth/user";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "2 段階認証" };

// 2 段階認証を有効にする（4.84）。QR コードを出す → 認証アプリで読む → 6 桁を入れて確かめる
export default async function MfaEnrollPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const count = verifiedTotpFactors(data.user?.factors).length;
  if (count >= MAX_TOTP_FACTORS) redirect("/settings#mfa");
  // 2 つめは、なくしたときの予備（別のスマホやパソコンに入れる）
  const adding = count > 0;
  return (
    <MfaSettingsShell email={user.email} title={adding ? "認証アプリを追加する" : "2 段階認証を有効にする"}>
      {adding ? (
        <>
          <p className="text-[14px] leading-7">スマホをなくしたときのために、別のスマホにも認証アプリを入れます。ログインのときは、どちらの 6 桁でも入れられます。</p>
          <p className="text-[14px] leading-7">同じスマホで読み取ると、yabumi が 2 つ並びます。別のスマホで読み取ってください。</p>
        </>
      ) : (
        <p className="text-[14px] leading-7">ログインのとき、パスワードのあとに、認証アプリの 6 桁も入れるようにします。パスワードを知られても、ほかの人はログインできません。</p>
      )}
      <MfaEnrollFlow adding={adding} />
      <LostAuthenticatorNote />
    </MfaSettingsShell>
  );
}
