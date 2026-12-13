"use client";

import { useActionState, useEffect } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { ErrorBanner } from "@/components/ui/feedback";
import { removeLostMfaFactor, type MfaFormState } from "@/lib/auth/mfa-actions";
import { errorState, guardAction } from "@/lib/client-errors";
import { TotpCodeField } from "./code-field";

// なくしたスマホの登録を削除する（4.84）。手元に残すスマホの 6 桁で、合ったほうを残す
export function MfaRemoveForm() {
  const [state, action, pending] = useActionState<MfaFormState, FormData>(guardAction(removeLostMfaFactor, errorState), {});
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
          {pending ? "削除しています…" : "削除する"}
        </Button>
      </div>
    </form>
  );
}
