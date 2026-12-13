"use client";

import { useActionState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/ui/feedback";
import { verifyMfaLogin, type MfaFormState } from "@/lib/auth/mfa-actions";
import { errorState, guardAction } from "@/lib/client-errors";
import { TotpCodeField } from "./code-field";

// ログインのとき、パスワードのあとに認証アプリの 6 桁を入れる（4.84）
export function MfaLoginForm({ next, initialError, initialLocked }: { next: string; initialError?: string; initialLocked?: boolean }) {
  const [state, action, pending] = useActionState<MfaFormState, FormData>(guardAction(verifyMfaLogin, errorState), { error: initialError, locked: initialLocked });
  useEffect(() => {
    if (state.error) document.getElementById("mfa-error")?.focus();
  }, [state]);
  return (
    <form action={action} noValidate className="flex flex-col gap-5">
      {state.error && <ErrorBanner id="mfa-error">{state.error}</ErrorBanner>}
      <input type="hidden" name="next" value={next} />
      <TotpCodeField invalid={Boolean(state.error)} clockHint={state.clockHint} disabled={state.locked} autoFocus />
      <Button type="submit" className="mt-1 h-12 w-full max-md:h-13" disabled={pending || state.locked}>
        {pending ? "確認しています…" : "ログインする"}
      </Button>
    </form>
  );
}
