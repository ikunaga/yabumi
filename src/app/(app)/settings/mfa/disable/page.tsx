import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MfaDisableForm } from "@/components/mfa/disable-form";
import { MfaSettingsShell } from "@/components/mfa/settings-shell";
import { verifiedTotpFactors } from "@/lib/auth/mfa";
import { requireUser } from "@/lib/auth/user";
import { currentOperatorEmail } from "@/lib/waitlist/operator-server";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "2 段階認証を止める" };

// 2 段階認証を止める（4.84）。本人か確かめるため、認証アプリの 6 桁を入れてもらう
export default async function MfaDisablePage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (verifiedTotpFactors(data.user?.factors).length === 0) redirect("/settings#mfa");
  const operator = Boolean(await currentOperatorEmail());
  return (
    <MfaSettingsShell email={user.email} title="2 段階認証を止める">
      <p className="text-[14px] leading-7">止めると、ログインはパスワードだけになり、認証アプリの登録もすべて消えます。止めたあとは、スマホの yabumi は使いません。アプリから削除してかまいません。</p>
      {operator && <p className="text-[14px] leading-7 font-semibold">止めると、運営の画面を開けなくなります。</p>}
      <MfaDisableForm />
    </MfaSettingsShell>
  );
}
