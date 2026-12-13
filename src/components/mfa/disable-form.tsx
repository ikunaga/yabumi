"use client";

import { useActionState, useEffect } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { ErrorBanner } from "@/components/ui/feedback";
import { disableMfa, type MfaFormState } from "@/lib/auth/mfa-actions";
import { errorState, guardAction } from "@/lib/client-errors";
import { TotpCodeField } from "./code-field";

// 2 段階認証を止める（4.84）。本人か確かめるため、認証アプリの 6 桁を入れてもらう
export function MfaDisableForm() {
  const [state, action, pending] = useActionState<MfaFormState, FormData>(guardAction(disableMfa, errorState), {});
  useEffect(() => {
    if (state.error) document.getElementById("mfa-error")?.focus();
  }, [state]);
  return (
    <form action={action} noValidate className="flex flex-col gap-5">
      {state.error && <ErrorBanner id="mfa-error">{state.error}</ErrorBanner>}
      <TotpCodeField invalid={Boolean(state.error)} clockHint={state.clockHint} disabled={state.locked} autoFocus />
      <div className="flex flex-wrap justify-end gap-3">
        <ButtonLink variant="secondary" href="/settings#mfa">
          キャンセル
        </ButtonLink>
        <Button type="submit" variant="danger" disabled={pending || state.locked}>
          {pending ? "止めています…" : "2 段階認証を止める"}
        </Button>
      </div>
    </form>
  );
}
