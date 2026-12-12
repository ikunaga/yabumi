import { DisclosureBox } from "@/components/ui/disclosure";
import { HelpTip } from "@/components/ui/help";
import { Field, Input } from "@/components/ui/field";
import { LEGAL } from "@/lib/legal/info";

// 認証アプリの 6 桁を入れる欄（2 段階認証。4.84）。スマホでは数字のキーボードを出し、SMS などの自動入力も受ける
export function TotpCodeField({ invalid, autoFocus }: { invalid?: boolean; autoFocus?: boolean }) {
  return (
    <Field label="認証アプリの 6 桁" htmlFor="code" hint="30 秒ごとに変わります。いま出ている数字を入れてください。">
      <Input
        id="code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9０-９ ]*"
        maxLength={8}
        required
        autoFocus={autoFocus}
        invalid={invalid}
        className="num max-w-[12rem] text-[20px] tracking-[0.2em]"
      />
    </Field>
  );
}

// 認証アプリをなくしたときにどうなるか（正直に書く。予備の手段はまだ無い。4.84）
export function LostAuthenticatorNote() {
  return (
    <DisclosureBox label="認証アプリをなくしたとき" size="sm">
      <p>6 桁を入れられないと、ログインできません。</p>
      <p>
        yabumi に登録したメールアドレスから、yabumi の運営にご連絡ください。{LEGAL.contact && <>宛先は {LEGAL.contact} です。</>}yabumi の運営が本人だと確認してから、2 段階認証を止めます。数日かかることがあります。
      </p>
    </DisclosureBox>
  );
}

// 「2 段階認証」の見出し。初めて出るところに「?」で短く説明する（2026-12-12 PM の依頼）
export function MfaTitle({ text = "2 段階認証" }: { text?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {text}
      <HelpTip label="2 段階認証の説明">パスワードのあとに、認証アプリに出る 6 桁の数字も入れます。パスワードを知られても、ほかの人はログインできません。</HelpTip>
    </span>
  );
}
