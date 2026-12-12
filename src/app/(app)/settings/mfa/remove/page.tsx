import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MfaRemoveForm } from "@/components/mfa/remove-form";
import { MfaSettingsShell } from "@/components/mfa/settings-shell";
import { verifiedTotpFactors } from "@/lib/auth/mfa";
import { requireUser } from "@/lib/auth/user";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "なくしたスマホの登録を削除する" };

// 2 つ登録した認証アプリのうち、なくしたほうを削除する（4.84）。手元に残すスマホの 6 桁で、合ったほうを残す。
// 最後の 1 つは「2 段階認証を止める」から
export default async function MfaRemovePage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (verifiedTotpFactors(data.user?.factors).length < 2) redirect("/settings#mfa");
  return (
    <MfaSettingsShell email={user.email} title="なくしたスマホの登録を削除する">
      <p className="text-[14px] leading-7">手元のスマホで yabumi の 6 桁を見て、下に入れてください。</p>
      <p className="text-[14px] leading-7">数字が合ったスマホの登録を残し、もう一方を削除します。</p>
      <MfaRemoveForm />
    </MfaSettingsShell>
  );
}
