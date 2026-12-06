"use client";

import { useActionState, useState, useTransition } from "react";
import { guardAction } from "@/lib/client-errors";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CopyButton } from "@/components/ui/copy-button";
import { issueOutcomeKey, revokeOutcomeKey, type IssueKeyState } from "@/lib/outcomes/actions";

// キーを作る。全文は作った直後に 1 回だけ出す（DB にはハッシュだけ。docs/design/outcome-api.md の 2）
export function IssueKeyForm({ projectId, full }: { projectId: string; full: boolean }) {
  const [state, action, pending] = useActionState<IssueKeyState, FormData>(guardAction(issueOutcomeKey.bind(null, projectId), (m) => ({ error: m })), {});
  return (
    <div className="flex flex-col gap-3">
      {state.key && (
        <div className="flex flex-col gap-2 rounded-md border border-border bg-surface2 px-4 py-3 text-sm" role="status">
          <p className="font-bold">キーを作りました。</p>
          <p>このキーは、もう一度は表示できません。いまコピーしてください。</p>
          <p>コピーしたら、サーバーの環境変数に保存してください。</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded-sm bg-surface px-2 py-1 font-mono text-[13px] break-all">{state.key}</code>
            <CopyButton text={state.key} />
          </div>
        </div>
      )}
      {full ? (
        <p className="text-sm text-muted">使えるキーは 2 つまでです。新しく作るには、使っていないキーを使えなくしてください。</p>
      ) : (
        <form action={action} className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs text-muted">
            キーの名前
            <input name="label" maxLength={40} placeholder="例: お店のサイト" className="h-10 w-56 rounded-md border border-input bg-surface px-2 text-sm text-fg placeholder:text-faint" />
          </label>
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? "作っています…" : "キーを作る"}
          </Button>
        </form>
      )}
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
    </div>
  );
}

// キーを使えなくする（DB では revoked_at を入れる）。すぐに送れなくなる
export function RevokeKeyButton({ projectId, keyId, name }: { projectId: string; keyId: string; name: string | null }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => setOpen(true)}>
        {pending ? "使えなくしています…" : "使えなくする"}
      </Button>
      <ConfirmDialog
        open={open}
        title={name ? `キー「${name}」を使えなくしますか？` : "名前のないキーを使えなくしますか？"}
        confirmLabel="使えなくする"
        onClose={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          start(() => revokeOutcomeKey(projectId, keyId));
        }}
      >
        <p>使えなくすると、このキーでは送れなくなります。</p>
        <p>これまでに届いた数は残ります。使えなくしたキーは、元に戻せません。</p>
      </ConfirmDialog>
    </>
  );
}
