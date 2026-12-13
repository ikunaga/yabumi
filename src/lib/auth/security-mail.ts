import "server-only";
import { LEGAL } from "@/lib/legal/info";
import { sendUserMail, type UserMailResult } from "@/lib/notify/user-mail";
import { formatJaDateTime } from "./format-time";

// アカウントの大事な変更を、本人にメールで知らせる（docs/architecture.md の 4.86）。
// Supabase の security notification は、本番に自前の SMTP が無く、チームのメンバーにしか届かないので使わない。yabumi の送り方（Resend）で送る。
// お知らせの設定（notification_prefs）では止められない（アカウントを守るための知らせなので）

export type SecurityEvent =
  | { kind: "mfa_on" }
  | { kind: "mfa_added" }
  | { kind: "mfa_removed" }
  | { kind: "mfa_off" }
  | { kind: "password_changed" }
  | { kind: "mfa_locked"; until: Date; reason: "streak" | "daily" | "direct" }
  | { kind: "new_device"; device: string };


const ITS_YOU = "ご自分なら、何もしなくてかまいません。";
const CHANGE_PASSWORD = "心当たりが無いときは、すぐにパスワードを変えてください。";
const WHERE_TO_CHANGE = "「アカウント設定」の「パスワードを変える」から変えられます。";

function contactLine(): string {
  return LEGAL.contact ? `そのうえで、yabumi の運営にご連絡ください。宛先は ${LEGAL.contact} です。` : "そのうえで、yabumi の運営にご連絡ください。";
}

// 件名と本文（日本語）。何が起きたか・いつ・本人のとき・心当たりが無いときにすること（2026-12-13 の文の確認で直した）
export function securityMail(event: SecurityEvent, at: Date): { subject: string; text: string } {
  const when = `日時: 日本時間 ${formatJaDateTime(at)}`;
  const unknown = [ITS_YOU, CHANGE_PASSWORD, WHERE_TO_CHANGE, contactLine()];
  switch (event.kind) {
    case "mfa_on":
      return mail("2 段階認証を有効にしました", ["yabumi のアカウントで、2 段階認証を有効にしました。", "これからは、ログインのときに認証アプリの 6 桁も入れます。"], when, unknown);
    case "mfa_added":
      return mail("認証アプリを追加しました", ["yabumi のアカウントに、認証アプリを 1 つ追加しました。", "ログインのときは、どちらのスマホの 6 桁でも入れられます。"], when, unknown);
    case "mfa_removed":
      return mail("認証アプリの登録を削除しました", ["なくしたスマホの認証アプリを、登録から削除しました。"], when, unknown);
    case "mfa_off":
      return mail("2 段階認証を止めました", ["yabumi のアカウントで、2 段階認証を止めました。", "これからは、パスワードだけでログインできます。"], when, unknown);
    case "password_changed":
      return mail("パスワードを変えました", ["yabumi のアカウントのパスワードを変えました。"], when, [ITS_YOU, "心当たりが無いときは、すぐにパスワードを決め直してください。", "ログインの画面の「パスワードを忘れた」から決め直せます。", contactLine()]);
    case "mfa_locked": {
      const until = `日本時間 ${formatJaDateTime(event.until)} まで、6 桁を入れられません。`;
      // yabumi の画面を通さずに当てた（Auth の API を直接呼んだ）ときは、本人ではありえない
      if (event.reason === "direct") {
        return mail("しばらく 6 桁を入れられません", ["ほかの人が、あなたのパスワードでログインしようとしたおそれがあります。", until], when, ["すぐにパスワードを変えてください。", WHERE_TO_CHANGE, contactLine()]);
      }
      return mail("しばらく 6 桁を入れられません", ["2 段階認証の 6 桁の間違いが続きました。", until], when, [
        "ご自分で試したのなら、時刻をすぎてから入れ直してください。",
        "スマホの時計を自動設定にすると、合うことがあります。",
        "ご自分でないなら、パスワードが知られているおそれがあります。",
        "すぐにパスワードを変えてください。",
        WHERE_TO_CHANGE,
        contactLine(),
      ]);
    }
    case "new_device":
      return mail("新しい端末からログインがありました", ["yabumi のアカウントに、いつもと違う端末からログインがありました。", `端末: ${event.device}`], when, unknown);
  }
}

function mail(title: string, lines: string[], when: string, unknown: string[]): { subject: string; text: string } {
  return {
    subject: `【yabumi】${title}`,
    text: [...lines, when, "", ...unknown, "", "このメールは、アカウントを守るための知らせです。お知らせの設定では止められません。", "yabumi"].join("\n"),
  };
}

// 送る。失敗しても、もとの操作は止めない（ログには種類と結果だけ。アドレスは出さない）
export async function sendSecurityMail(to: string | null | undefined, event: SecurityEvent, deps: { send?: typeof sendUserMail; now?: Date } = {}): Promise<UserMailResult> {
  if (!to) return "skipped";
  const { subject, text } = securityMail(event, deps.now ?? new Date());
  const result = await (deps.send ?? sendUserMail)({ to, subject, text });
  if (result !== "sent") console.warn("[security-mail]", event.kind, result);
  return result;
}
