"use server";

import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { consentVia, hasConsented, recordConsent } from "@/lib/legal/consent";
import { currentLegalVersion } from "@/lib/legal/version";
import { LAST_PROJECT_COOKIE } from "@/lib/projects/last-project";
import { forgetPushDevice } from "@/lib/push/cookie";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { noteLogin } from "./devices";
import { MFA_VERIFY_PATH, verifiedTotpFactors } from "./mfa";
import { safeNextPath } from "./redirect";
import { sendSecurityMail } from "./security-mail";
import { isSignupAllowed } from "./signup-policy";

export type AuthFormState = {
  error?: string;
  // エラーを示す欄（枠を赤くする）
  invalidField?: "email" | "password" | "consent" | "nonce";
  // パスワードを変えるときに、メールの確認のコードが要る（secure_password_change。ログインから 24 時間たっているとき）
  reauth?: boolean;
  message?: string;
  email?: string;
};

const credentialsSchema = z.object({
  email: z.email("メールアドレスの形式が正しくありません。もう一度ご確認ください。"),
  password: z.string().min(8, "パスワードは 8 文字以上にしてください。").max(72, "パスワードは 72 文字以内にしてください。"),
});

function readCredentials(formData: FormData) {
  return credentialsSchema.safeParse({
    email: String(formData.get("email") ?? "").trim(),
    password: String(formData.get("password") ?? ""),
  });
}

// Supabase のエラーを利用者向けの日本語に置き換える
function toJapaneseAuthError(code: string | undefined, fallback: string): string {
  switch (code) {
    case "invalid_credentials":
      return "メールアドレスかパスワードが違います。もう一度お試しください。";
    case "email_not_confirmed":
      return "メールアドレスの確認が完了していません。届いた確認メールのリンクを開いてください";
    case "user_already_exists":
    case "email_exists":
      return "このメールアドレスはすでに登録されています。ログインしてください";
    case "weak_password":
      return "パスワードが弱すぎます。より長く、推測されにくいものにしてください";
    case "over_request_rate_limit":
    case "over_email_send_rate_limit":
      return "試行回数が多すぎます。しばらく待ってからやり直してください";
    case "captcha_failed":
      return "ロボットでないことの確認が完了していません。チェックが終わってから、もう一度押してください";
    case "same_password":
      return "いまと同じパスワードです。別のパスワードにしてください";
    case "otp_expired":
      return "リンクの期限が切れています。もう一度メールを送ってください";
    case "reauthentication_needed":
      return "本人の確認のため、メールで届く確認のコードが要ります。「コードをメールで送る」を押してください。";
    case "reauthentication_not_valid":
      return "確認のコードが違うか、期限が切れています。「コードをメールで送る」を押して、新しいコードを入れてください。";
    case "insufficient_aal":
      return "2 段階認証の 6 桁を入れてから、もう一度お試しください。";
    default:
      return fallback;
  }
}

// ロボットによる大量の登録・ログインを防ぐ確認（Cloudflare Turnstile）。NEXT_PUBLIC_TURNSTILE_SITE_KEY があるときだけ画面に出し、
// 確認の結果（トークン）を Supabase に渡す。確かめるのは Supabase 側（Bot and Abuse Protection に Turnstile の Secret Key を入れる）
function captchaToken(formData: FormData): string | undefined {
  const token = formData.get("cf-turnstile-response");
  return typeof token === "string" && token ? token : undefined;
}

// メールのリンクの戻り先。メールのテンプレートは Supabase の Site URL を使うが、既定のテンプレートのときのために渡しておく
async function requestOrigin(): Promise<string> {
  return (process.env.APP_URL || (await headers()).get("origin") || "").replace(/\/$/, "");
}

function invalidCredentials(error: z.ZodError, email: string): AuthFormState {
  const issue = error.issues[0];
  return { error: issue?.message, invalidField: issue?.path[0] === "email" ? "email" : "password", email };
}

export async function login(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "");
  const parsed = readCredentials(formData);
  if (!parsed.success) {
    return invalidCredentials(parsed.error, email);
  }

  const supabase = await createClient({ beforeMfa: true });
  const { data, error } = await supabase.auth.signInWithPassword({ ...parsed.data, options: { captchaToken: captchaToken(formData) } });
  if (error) {
    return {
      error: toJapaneseAuthError(error.code, "ログインできませんでした。時間をおいてもう一度お試しください。"),
      invalidField: error.code === "invalid_credentials" ? "password" : undefined,
      email,
    };
  }

  // 新しい端末からなら、本人にメールで知らせる（4.86。パスワードが通った時点で送る。6 桁の前でも、パスワードが知られたことは分かる）
  if (data.user) {
    try {
      await noteLogin(data.user, (await headers()).get("user-agent"));
    } catch (e) {
      console.error("[auth] 端末を確かめられませんでした", e instanceof Error ? e.message : e);
    }
  }

  const next = safeNextPath(formData.get("next"));
  // 2 段階認証を有効にしている人は、続けて 6 桁を入れる画面へ（4.84。入れるまでは proxy がほかの画面に入れない）
  if (verifiedTotpFactors(data.user?.factors).length > 0) redirect(`${MFA_VERIFY_PATH}?next=${encodeURIComponent(next)}`);
  redirect(next);
}

export async function signup(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "");
  const parsed = readCredentials(formData);
  if (!parsed.success) {
    return invalidCredentials(parsed.error, email);
  }
  // 本番はオーナーだけが登録できる（docs/deploy.md）。Supabase 側でも新規登録を閉じる
  if (!isSignupAllowed(parsed.data.email)) {
    return { error: "いまは招待した方だけが登録できます。トップの「招待を申し込む」からお申し込みください。", invalidField: "email", email };
  }

  const origin = await requestOrigin();
  const supabase = await createClient({ beforeMfa: true });
  const { data, error } = await supabase.auth.signUp({
    ...parsed.data,
    options: { emailRedirectTo: `${origin}/auth/confirm?next=/projects`, captchaToken: captchaToken(formData) },
  });
  if (error) {
    return {
      error: toJapaneseAuthError(error.code, "登録できませんでした。時間をおいてもう一度お試しください。"),
      invalidField: error.code === "weak_password" ? "password" : undefined,
      email,
    };
  }

  // 登録の画面の「登録すると…同意したものとします」への同意を記録する（決定 D31）。メールの確認の前でまだログインしていないので、サーバーが書く。
  // すでに登録済みのアドレスのときは、Supabase が中身のない利用者（identities が空）を返すので記録しない
  if (data.user && (data.user.identities?.length ?? 0) > 0) {
    const { error: consentError } = await createAdminClient().from("legal_consents").insert({ user_id: data.user.id, version: currentLegalVersion(), via: "signup" });
    if (consentError && consentError.code !== "23505") console.error("[auth] 登録の同意を記録できませんでした", consentError.code ?? consentError.message);
  }

  // メール確認が有効な環境ではセッションがまだ無い。
  // すでに登録済みのアドレスでも Supabase は同じ応答を返す（登録の有無を他人に知られないため）ので、文面もどちらにも合うようにする
  if (!data.session) {
    return {
      message: "確認メールを送りました。メール内のリンクを開くと登録が完了します。届かないときは、迷惑メールのフォルダも確認してください。",
      email,
    };
  }

  redirect("/projects");
}

export async function logout() {
  const supabase = await createClient({ beforeMfa: true });
  // この端末への通知を止める（同じ端末をほかの人が使っても、前の人への通知が出ないように。4.28）
  const { data } = await supabase.auth.getClaims();
  await forgetPushDevice(data?.claims?.sub ?? null);
  await supabase.auth.signOut();
  // 直前に開いていたプロジェクト（4.48）も消す
  (await cookies()).delete(LAST_PROJECT_COOKIE);
  redirect("/login");
}

const emailSchema = z.email("メールアドレスの形式が正しくありません。もう一度ご確認ください。");

// 「パスワードを忘れた」: 再設定のメールを送る。登録されていないアドレスでも同じ文面を返す（登録の有無を他人に知られないため）
export async function requestPasswordReset(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "").trim();
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message, invalidField: "email", email };

  const supabase = await createClient({ beforeMfa: true });
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, {
    redirectTo: `${await requestOrigin()}/auth/confirm?next=/reset-password`,
    captchaToken: captchaToken(formData),
  });
  if (error && ["over_email_send_rate_limit", "over_request_rate_limit", "captcha_failed"].includes(error.code ?? "")) {
    return { error: toJapaneseAuthError(error.code, ""), email };
  }
  if (error) console.error("[auth] 再設定のメールを送れませんでした", error.code ?? error.message);
  return {
    message: "このメールアドレスで登録があれば、パスワードを再設定するメールを送りました。届かないときは、迷惑メールのフォルダも確認してください。",
    email,
  };
}

const newPasswordSchema = z
  .object({
    password: credentialsSchema.shape.password,
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { message: "確認のパスワードが一致しません。", path: ["confirm"] });

// 再設定のメールのリンクから来た人が、新しいパスワードを決める（リンクを開いた時点でログインした状態になっている）
export async function updatePassword(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const parsed = newPasswordSchema.safeParse({
    password: String(formData.get("password") ?? ""),
    confirm: String(formData.get("confirm") ?? ""),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message, invalidField: "password" };

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) return { error: "リンクの期限が切れたか、ログインが外れています。もう一度、再設定のメールを送ってください。" };

  // いまの版の規約・ポリシーに同意していなければ（招待のメールから始める方など）、印を付けてもらって記録する（決定 D31）
  const version = currentLegalVersion();
  let needsConsent = false;
  try {
    needsConsent = !(await hasConsented(supabase, version));
  } catch (e) {
    console.error("[auth] 同意の記録を読めませんでした", e instanceof Error ? e.message : e);
  }
  if (needsConsent && formData.get("consent") !== "on") {
    return { error: "利用規約とプライバシーポリシーへの同意の欄に印を付けてください。", invalidField: "consent" };
  }

  // ログインから 24 時間たっていると、Supabase がメールの確認のコードを求める（secure_password_change。4.84）
  const nonce = String(formData.get("nonce") ?? "").replace(/\s/g, "");
  const { error } = await supabase.auth.updateUser(nonce ? { password: parsed.data.password, nonce } : { password: parsed.data.password });
  if (error) {
    const reauth = error.code === "reauthentication_needed" || error.code === "reauthentication_not_valid";
    return {
      error: toJapaneseAuthError(error.code, "パスワードを変えられませんでした。時間をおいてもう一度お試しください。"),
      invalidField: reauth ? "nonce" : "password",
      reauth: reauth || Boolean(nonce),
    };
  }
  await sendSecurityMail(typeof data.claims.email === "string" ? data.claims.email : null, { kind: "password_changed" });
  if (needsConsent) {
    try {
      const { data: user } = await supabase.auth.getUser();
      await recordConsent(supabase, version, await consentVia(supabase, Boolean(user.user?.invited_at)));
    } catch (e) {
      // パスワードは変わっている。同意はログインしたあとの帯でもう一度求める
      console.error("[auth] 同意を記録できませんでした", e instanceof Error ? e.message : e);
    }
  }
  redirect("/projects?done=password_updated");
}

// パスワードを変えるときの、本人の確認のコードをメールで送る（secure_password_change。4.84）
export async function sendReauthCode(): Promise<{ ok: boolean; message: string }> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) return { ok: false, message: "ログインが切れました。もう一度ログインしてください。" };
  const { error } = await supabase.auth.reauthenticate();
  if (error) {
    console.error("[auth] 確認のコードを送れませんでした", error.code ?? error.message);
    return { ok: false, message: toJapaneseAuthError(error.code, "確認のコードを送れませんでした。時間をおいてもう一度お試しください。") };
  }
  return { ok: true, message: "確認のコードをメールで送りました。届かないときは、迷惑メールのフォルダも確認してください。" };
}
