"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DisclosureBox } from "@/components/ui/disclosure";
import { ErrorBanner } from "@/components/ui/feedback";
import { SquareImagePicker } from "@/components/ui/square-image-picker";
import { deleteAccountAvatar, uploadAccountAvatar } from "@/lib/account/avatar-actions";
import { AccountAvatar } from "./account-avatar";

// 選んだあと、保存する前の形。削除も、頭文字に戻した形を見せてから「保存する」で決める（プロジェクトのアイコンと同じ）
type Draft = { kind: "image"; blob: Blob; url: string } | { kind: "remove" };

// アカウント設定のいちばん上の「アカウントの画像」（docs/architecture.md の 4.88）。ふだんは画像とメールアドレスだけを出し、
// 「画像を変更」を押すと同じ箱の中に開く。作りはプロジェクトの設定のアイコンの欄（project-icon-card.tsx）にそろえる
export function AccountAvatarCard({ email, avatarKey }: { email: string; avatarKey: string | null }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, start] = useTransition();

  const reset = () => {
    if (draft?.kind === "image") URL.revokeObjectURL(draft.url);
    setDraft(null);
  };
  const begin = () => {
    setError(null);
    setSaved(null);
  };

  function save() {
    if (!draft) return;
    begin();
    setBusy(true);
    start(async () => {
      let r: { error?: string };
      if (draft.kind === "remove") {
        r = await deleteAccountAvatar();
      } else {
        const form = new FormData();
        form.set("avatar", new File([draft.blob], "avatar.jpg", { type: "image/jpeg" }));
        r = await uploadAccountAvatar(form);
      }
      setBusy(false);
      if (r.error) {
        setError(r.error);
        return;
      }
      setSaved(draft.kind === "remove" ? "画像を削除しました。" : "保存しました。");
      reset();
      router.refresh();
    });
  }

  return (
    <Card className="flex flex-col gap-4 px-6 py-5 max-sm:px-4 max-sm:py-4">
      <h2 className="sr-only">アカウントの画像</h2>
      <div className="flex items-center gap-4">
        <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-surface text-fg">
          <AccountAvatar email={email} avatarKey={draft?.kind === "remove" ? null : avatarKey} previewUrl={draft?.kind === "image" ? draft.url : undefined} size={56} />
        </span>
        <div className="min-w-0 leading-[1.6]">
          <p className="truncate text-[16px] font-bold break-all">{email}</p>
          {draft && <p className="text-[13px] text-muted">{draft.kind === "remove" ? "「保存する」を押すと、画像を削除します。メールアドレスの 1 文字目の丸に戻ります。" : "まだ保存していません。"}</p>}
          {saved && !draft && (
            <p role="status" className="text-[13px] font-semibold text-success">
              {saved}
            </p>
          )}
        </div>
      </div>

      <DisclosureBox label="アカウントの画像を変更" size="sm" bodyClassName="mt-4 flex flex-col gap-4">
        {/* スマホは右上に丸がなく、メニューの「アカウント設定」の行に出る（ja-copy-reviewer） */}
        <p className="text-[14px] leading-7 text-muted">
          PC では、画面の右上の丸に出ます。スマホでは、「メニュー」の「アカウント設定」の横に出ます。SNS には出ません。見えるのは、あなただけです。
        </p>
        {error && <ErrorBanner>{error}</ErrorBanner>}
        {!draft && (
          <div className="flex flex-wrap gap-2">
            <SquareImagePicker
              disabled={busy}
              onPicked={(blob) => {
                begin();
                reset();
                setDraft({ kind: "image", blob, url: URL.createObjectURL(blob) });
              }}
              onError={(m) => {
                begin();
                setError(m);
              }}
            />
            {avatarKey && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => {
                  begin();
                  setDraft({ kind: "remove" });
                }}
              >
                画像を削除
              </Button>
            )}
          </div>
        )}

        {/* 選んだあとも、選び直せるように（ja-copy-reviewer） */}
        {draft?.kind === "image" && (
          <div className="flex flex-wrap gap-2">
            <SquareImagePicker
              label="別の画像を選ぶ"
              disabled={busy}
              onPicked={(blob) => {
                begin();
                reset();
                setDraft({ kind: "image", blob, url: URL.createObjectURL(blob) });
              }}
              onError={(m) => {
                begin();
                setError(m);
              }}
            />
          </div>
        )}

        {/* 保存とキャンセルは、欄の右下に（2026-12-04 オーナーの指示） */}
        {draft && (
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" size="sm" variant="text" disabled={busy} onClick={reset}>
              キャンセル
            </Button>
            <Button type="button" size="sm" disabled={busy} onClick={save}>
              {busy ? (draft.kind === "remove" ? "削除しています…" : "保存しています…") : "保存する"}
            </Button>
          </div>
        )}
      </DisclosureBox>
    </Card>
  );
}
