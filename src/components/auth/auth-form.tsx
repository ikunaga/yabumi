"use client";

import { guardAction } from "@/lib/client-errors";
import { type ReactNode, useActionState, useEffect, useState } from "react";
import type { AuthFormState } from "@/lib/auth/actions";
import { Button, ButtonLink } from "@/components/ui/button";
import { InlineLink } from "@/components/ui/inline-link";
import { ErrorBanner, SuccessBanner } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { ConsentCheck } from "@/components/legal/consent-check";
import { LEGAL } from "@/lib/legal/info";
import { ReauthField } from "./reauth-field";
import { Turnstile } from "./turnstile";

// login: ログイン / signup: 登録 / forgot: パスワードを忘れた（メールを送る） / reset: 新しいパスワードを決める
type Mode = "login" | "signup" | "forgot" | "reset";

const MIN_PASSWORD = 8;

const copy: Record<
  Mode,
  { title: string; lead?: string; submit: string; pending: string; switchText: string; switchLink: string; switchHref: string }
> = {
  login: {
    title: "ログイン",
    submit: "ログイン",
    pending: "ログイン中…",
    switchText: "はじめての方は",
    switchLink: "アカウントを作る",
    switchHref: "/signup",
  },
  signup: {
    title: "アカウントを作る",
    lead: `${LEGAL.minAge} 歳以上の方が登録できます。`,
    submit: "登録する",
    pending: "登録中…",
    switchText: "アカウントをお持ちの方は",
    switchLink: "ログイン",
    switchHref: "/login",
  },
  forgot: {
    title: "パスワードの再設定",
    lead: "登録したメールアドレスに、新しいパスワードを決めるためのリンクを送ります。",
    submit: "再設定のメールを送る",
    pending: "送信中…",
    switchText: "パスワードを思い出した方は",
    switchLink: "ログイン",
    switchHref: "/login",
  },
  reset: {
    title: "新しいパスワード",
    lead: "これから使うパスワードを決めてください。決めると、そのままログインした状態で使い始められます。",
    submit: "パスワードを変える",
    pending: "変更中…",
    switchText: "パスワードを変えないときは",
    switchLink: "プロジェクトの一覧へ",
    switchHref: "/projects",
  },
};

function passwordHint(length: number) {
  if (length === 0) return `${MIN_PASSWORD} 文字以上。`;
  if (length < MIN_PASSWORD) return `${MIN_PASSWORD} 文字以上。あと ${MIN_PASSWORD - length} 文字です。`;
  return `${MIN_PASSWORD} 文字以上。条件を満たしています。`;
}

export function AuthForm({
  mode,
  action,
  next,
  initialError,
  notice,
  consent,
  reauth,
}: {
  mode: Mode;
  action: (prev: AuthFormState, formData: FormData) => Promise<AuthFormState>;
  next?: string;
  initialError?: string;
  // 見出しの下に出す案内（登録を閉じているときの、招待の申し込みへの案内など）
  notice?: ReactNode;
  // 新しいパスワードを決める画面で、いまの版の規約・ポリシーに同意していない方（招待から始める方など）。施行日を渡すと、同意のチェックを出す
  consent?: { effectiveDate: string; invited: boolean } | null;
  // 新しいパスワードを決める画面で、メールの確認のコードが要る（ログインから 24 時間たっている。4.84）
  reauth?: boolean;
}) {
  const [state, formAction, pending] = useActionState(guardAction(action, (m, d) => ({ error: m, email: String(d.get("email") ?? "") })), { error: initialError });
  const [passwordLength, setPasswordLength] = useState(0);
  // メールを送れたら（登録・再設定）フォームを隠し、二度押しを防ぐ。「入れ直す」で、その結果に対してだけフォームを戻す
  const [reopenedFor, setReopenedFor] = useState<AuthFormState | null>(null);
  const sent = (mode === "signup" || mode === "forgot") && Boolean(state.message) && reopenedFor !== state;
  // 招待のメールから来た方には、始めるための言い方にする
  const c = mode === "reset" && consent?.invited ? { ...copy.reset, title: "yabumi をはじめる", lead: "招待ありがとうございます。これから使うパスワードを決めてください。決めると、そのまま使い始められます。", submit: "パスワードを決めて始める", pending: "準備しています…" } : copy[mode];

  // エラーが出たら、読み上げと目視のためにエラー帯へ移る
  useEffect(() => {
    if (state.error) document.getElementById("auth-error")?.focus();
  }, [state]);

  return (
    <div className="flex flex-col gap-5">
      <h1 className="font-heading text-[28px] font-bold max-md:mt-6 max-md:text-[26px]">{c.title}</h1>
      {c.lead && <p className="-mt-2 text-[14px] leading-7 text-muted">{c.lead}</p>}
      {notice}
      {state.error && <ErrorBanner id="auth-error">{state.error}</ErrorBanner>}
      {state.message && <SuccessBanner>{state.message}</SuccessBanner>}
      {sent && (
        <p className="text-[14px] leading-7 text-muted">
          {state.email && <>送り先: {state.email}。</>}
          メールアドレスを間違えたときは{" "}
          <Button type="button" variant="secondary" size="sm" onClick={() => setReopenedFor(state)}>
            入れ直す
          </Button>
        </p>
      )}
      <form action={formAction} noValidate hidden={sent} className="flex flex-col gap-5">
        {next && <input type="hidden" name="next" value={next} />}
        {mode !== "reset" && (
          <Field label="メールアドレス" htmlFor="email">
            <Input
              id="email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              defaultValue={state.email}
              invalid={state.invalidField === "email"}
            />
          </Field>
        )}
        {mode !== "forgot" && (
          <Field
            label={mode === "reset" ? "新しいパスワード" : "パスワード"}
            htmlFor="password"
            hint={mode === "signup" || mode === "reset" ? passwordHint(passwordLength) : undefined}
          >
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              minLength={MIN_PASSWORD}
              required
              invalid={state.invalidField === "password"}
              onChange={(e) => setPasswordLength(e.target.value.length)}
            />
          </Field>
        )}
        {mode === "login" && (
          <ButtonLink variant="secondary" size="sm" href="/forgot-password" className="-mt-3 self-end">
            パスワードを忘れた
          </ButtonLink>
        )}
        {mode === "reset" && (
          <Field label="新しいパスワード（確認）" htmlFor="confirm">
            <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required invalid={state.invalidField === "password"} />
          </Field>
        )}
        {mode === "reset" && (reauth || state.reauth) && <ReauthField invalid={state.invalidField === "nonce"} />}
        {mode !== "reset" && <Turnstile resetKey={state} />}
        {mode === "reset" && consent && <ConsentCheck effectiveDate={consent.effectiveDate} invalid={state.invalidField === "consent"} />}
        {mode === "signup" && (
          <p className="text-[14px] leading-[1.7] text-muted">
            登録すると、{LEGAL.minAge} 歳以上であることと、
            <InlineLink href="/terms" target="_blank">
              利用規約
            </InlineLink>
            と
            <InlineLink href="/privacy" target="_blank">
              プライバシーポリシー
            </InlineLink>
            に同意したものとします。
          </p>
        )}
        <Button type="submit" className="mt-1 h-12 w-full max-md:h-13" disabled={pending}>
          {pending ? c.pending : c.submit}
        </Button>
      </form>
      <p className="text-center text-[14px] text-muted">
        {c.switchText}{" "}
        <ButtonLink variant="secondary" size="sm" href={c.switchHref}>
          {c.switchLink}
        </ButtonLink>
      </p>
    </div>
  );
}
