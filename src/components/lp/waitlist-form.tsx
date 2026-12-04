"use client";

import { guardAction } from "@/lib/client-errors";
import { InlineLink } from "@/components/ui/inline-link";
import { useActionState, useId } from "react";
import { Turnstile } from "@/components/auth/turnstile";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { type ApplyState, applyAction } from "@/lib/waitlist/actions";
import { MAX_NOTE_CHARS } from "@/lib/waitlist/rules";

// 招待の申し込み（F19。docs/architecture.md の 4.29）。メールアドレスと、任意の一言 2 つ
export function WaitlistForm() {
  const [state, action, pending] = useActionState<ApplyState, FormData>(guardAction(applyAction, (m, d) => ({ status: "error", message: m, email: String(d.get("email") ?? ""), appNote: String(d.get("app_note") ?? ""), snsNote: String(d.get("sns_note") ?? "") })), { status: "idle" });
  const id = useId();

  if (state.status === "done") {
    return (
      <div role="status" className="flex flex-col gap-2 self-start rounded-lg border border-success bg-success-soft px-5 py-4 text-[15px] leading-[1.8] text-success">
        <p className="font-bold">申し込みを受け付けました。ありがとうございます。</p>
        <p className="text-fg">
          {state.mailed ? "確認のメールをお送りしました。届かないときは、迷惑メールのフォルダも確認してください。" : ""}
          申し込みの順にご案内します（時期は決まっていません。お断りすることもあります）。招待するときは、件名「yabumi への招待」のメールをお送りします。
        </p>
      </div>
    );
  }

  const values = state.status === "error" ? state : { email: "", appNote: "", snsNote: "" };

  return (
    <form action={action} className="flex flex-col gap-4" noValidate={false}>
      {state.status === "error" && <ErrorBanner>{state.message}</ErrorBanner>}
      <Field label="メールアドレス" htmlFor={`${id}-email`} required hint="招待のメールをここに送ります。">
        <Input id={`${id}-email`} name="email" type="email" required autoComplete="email" inputMode="email" maxLength={254} defaultValue={values.email} placeholder="you@example.com" />
      </Field>
      <Field label="宣伝したいもの" htmlFor={`${id}-app`} optional hint="一言で大丈夫です。招待の順番の参考にします。">
        <Input id={`${id}-app`} name="app_note" maxLength={MAX_NOTE_CHARS} defaultValue={values.appNote} placeholder="例: 駅前の小さなパン教室／手作りアクセサリーのネットショップ／家計簿アプリ" />
      </Field>
      <Field label="使っている SNS" htmlFor={`${id}-sns`} optional>
        <Input id={`${id}-sns`} name="sns_note" maxLength={MAX_NOTE_CHARS} defaultValue={values.snsNote} placeholder="例: X をたまに。Instagram はこれから" />
      </Field>
      {/* ロボット対策: 人には見えない欄（入力があれば受け付けない） */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor={`${id}-website`}>ウェブサイト</label>
        <input id={`${id}-website`} name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>
      <Turnstile resetKey={state} />
      <p className="text-xs leading-[1.7] text-muted">
        申し込むと、<InlineLink href="/privacy">プライバシーポリシー</InlineLink>
        に沿って、メールアドレスと一言をお預かりします。招待・お断り・取り消しのどれかで、すぐに消します（そのままなら 1 年で消します）。
      </p>
      <Button type="submit" disabled={pending} className="w-fit max-sm:h-13 max-sm:w-full">
        {pending ? "送っています…" : "招待を申し込む"}
      </Button>
    </form>
  );
}
