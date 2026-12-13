"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { ErrorBanner } from "@/components/ui/feedback";
import { cancelMfaEnroll, confirmMfaEnroll, startMfaEnroll, type EnrollStart, type MfaFormState } from "@/lib/auth/mfa-actions";
import { callAction, errorState, guardAction } from "@/lib/client-errors";
import { TotpCodeField } from "./code-field";

type Started = Extract<EnrollStart, { ok: true }>;

// 2 段階認証を有効にする流れ（4.84）: QR コードを出す → 認証アプリで読む → 6 桁を入れて確かめる
export function MfaEnrollFlow({ adding = false }: { adding?: boolean }) {
  const [started, setStarted] = useState<Started | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function begin() {
    start(async () => {
      const r = await callAction(() => startMfaEnroll());
      if (!r.ok) return setStartError(r.failure.message);
      if (!r.value.ok) return setStartError(r.value.error);
      setStartError(null);
      setStarted(r.value);
    });
  }

  if (!started) {
    return (
      <div className="flex flex-col gap-4">
        {startError && <ErrorBanner>{startError}</ErrorBanner>}
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-[14px] leading-7">
          <li>スマホに、ログイン用の数字を出す認証アプリを入れます。無料の Google Authenticator などが使えます。</li>
          <li>下のボタンで QR コードを出し、認証アプリで読み取ります</li>
          <li>認証アプリに出た 6 桁を入れて、確認します</li>
        </ol>
        <div className="flex flex-wrap justify-end gap-3">
          <ButtonLink variant="secondary" href="/settings#mfa">
            キャンセル
          </ButtonLink>
          <Button type="button" onClick={begin} disabled={pending}>
            {pending ? "QR コードを作っています…" : "QR コードを出す"}
          </Button>
        </div>
      </div>
    );
  }
  return <ConfirmStep started={started} adding={adding} />;
}

function ConfirmStep({ started, adding }: { started: Started; adding: boolean }) {
  const [state, action, pending] = useActionState<MfaFormState, FormData>(guardAction(confirmMfaEnroll, errorState), {});
  const [cancelling, startCancel] = useTransition();
  useEffect(() => {
    if (state.error) document.getElementById("mfa-error")?.focus();
  }, [state]);
  return (
    <form action={action} noValidate className="flex flex-col gap-5">
      {state.error && <ErrorBanner id="mfa-error">{state.error}</ErrorBanner>}
      <input type="hidden" name="factorId" value={started.factorId} />
      <div className="flex flex-col gap-3">
        <p className="text-[14px] leading-7">認証アプリで、この QR コードを読み取ってください。</p>
        {/* 読み取れるよう、ダークの表示でも QR は白地に黒で出す */}
        <div className="self-start rounded-md border border-line bg-qr p-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- Supabase が返す QR の SVG（data URL） */}
          <img src={started.qr} alt="認証アプリで読み取る QR コード" width={176} height={176} className="size-44" />
        </div>
        <div className="flex flex-col gap-1.5 text-[14px] leading-7">
          <p className="text-muted">スマホで見ているときや、QR コードを読めないときは、下の英字を使います。認証アプリの「セットアップキーを入力」に、下の英字を入れます。</p>
          {adding && <p className="text-muted">英字は、予備にするスマホの認証アプリに入れます。</p>}
          <div className="flex flex-wrap items-center gap-3">
            <code className="num rounded-md bg-subtle px-3 py-1.5 break-all">{started.secret}</code>
            <CopyButton text={started.secret} label="セットアップキーをコピー" />
          </div>
        </div>
      </div>
      <TotpCodeField invalid={Boolean(state.error)} clockHint={state.clockHint} disabled={state.locked} />
      <div className="flex flex-wrap justify-end gap-3">
        <Button type="button" variant="secondary" disabled={cancelling || pending} onClick={() => startCancel(async () => void (await callAction(() => cancelMfaEnroll(started.factorId))))}>
          キャンセル
        </Button>
        <Button type="submit" disabled={pending || cancelling || state.locked}>
          {pending ? "確認しています…" : adding ? "追加" : "有効にする"}
        </Button>
      </div>
    </form>
  );
}
