"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { sendReauthCode } from "@/lib/auth/actions";
import { callAction } from "@/lib/client-errors";

// パスワードを変えるときの、メールで届く確認のコードの欄（secure_password_change。4.84）。
// ログインから 24 時間たっていると、Supabase が本人の確認を求める
export function ReauthField({ invalid }: { invalid?: boolean }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  function send() {
    start(async () => {
      const r = await callAction(() => sendReauthCode());
      setResult(r.ok ? r.value : { ok: false, message: r.failure.message });
    });
  }
  return (
    <div className="flex flex-col gap-3 rounded-md border border-line p-4">
      <p className="text-[14px] leading-7">本人の確認のため、メールに届くコードも入れてください。</p>
      <Button type="button" variant="secondary" size="sm" className="self-start" onClick={send} disabled={pending}>
        {pending ? "送信中…" : "コードをメールで送る"}
      </Button>
      {result && (
        <p role="status" className={`text-[14px] leading-7 ${result.ok ? "text-muted" : "font-semibold text-danger"}`}>
          {result.message}
        </p>
      )}
      <Field label="確認のコード" htmlFor="nonce">
        <Input id="nonce" name="nonce" inputMode="numeric" autoComplete="one-time-code" maxLength={10} required invalid={invalid} />
      </Field>
    </div>
  );
}
