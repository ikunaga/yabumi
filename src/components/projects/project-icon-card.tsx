"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DisclosureBox } from "@/components/ui/disclosure";
import { ErrorBanner } from "@/components/ui/feedback";
import { SquareImagePicker } from "@/components/ui/square-image-picker";
import { PROJECT_ICON_COLOR_NAMES, PROJECT_ICON_COLORS, projectIconColor, projectInitial } from "@/lib/projects/icon";
import { appStoreIconCandidate, chooseProjectIconColor, deleteProjectIcon, uploadProjectIcon } from "@/lib/projects/icon-actions";
import { ProjectIcon, type ProjectIconData } from "./project-icon";

// 選んだあと、保存する前の形
// 削除も、頭文字の丸に戻した形を見せてから「保存する」で決める（すぐ消さない。ja-copy-reviewer）
type Draft = { kind: "image"; blob: Blob; url: string; from: "file" | "appstore" } | { kind: "color"; color: number } | { kind: "remove" };

// プロジェクトの設定のいちばん上の「アイコンと名前」（docs/architecture.md の 4.87）。ふだんはアイコンと名前だけを出し、
// 「アイコンを変更」を押すと同じ箱の中に開く（2026-12-30 オーナーの了承）。画像を選ぶ・App Store のアイコンを取り込む・頭文字の丸の色・画像を削除して名前の 1 文字目に戻す。
// どれも（削除も）、選んだ形を上のアイコンで見せてから「保存する」で決める
export function ProjectIconCard({ project, appStore }: { project: ProjectIconData; appStore: boolean }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState<"appstore" | "save" | null>(null);
  const [, start] = useTransition();
  const current = projectIconColor(project.id, project.icon_color);
  const shownColor = draft?.kind === "color" ? draft.color : current;

  const reset = () => {
    if (draft?.kind === "image") URL.revokeObjectURL(draft.url);
    setDraft(null);
  };
  const begin = () => {
    setError(null);
    setSaved(null);
  };
  const pickImage = (blob: Blob, from: "file" | "appstore") => {
    reset();
    setDraft({ kind: "image", blob, url: URL.createObjectURL(blob), from });
  };

  async function fromAppStore() {
    begin();
    setBusy("appstore");
    const r = await appStoreIconCandidate(project.id);
    setBusy(null);
    if (!r.dataUrl) {
      setError(r.error ?? "App Store から読めませんでした。");
      return;
    }
    pickImage(await (await fetch(r.dataUrl)).blob(), "appstore");
  }

  function save() {
    if (!draft) return;
    begin();
    setBusy("save");
    start(async () => {
      let r: { error?: string };
      if (draft.kind === "remove") {
        r = await deleteProjectIcon(project.id);
      } else if (draft.kind === "image") {
        const form = new FormData();
        form.set("icon", new File([draft.blob], "icon.jpg", { type: "image/jpeg" }));
        r = await uploadProjectIcon(project.id, form);
      } else {
        r = await chooseProjectIconColor(project.id, draft.color);
      }
      setBusy(null);
      if (r.error) {
        setError(r.error);
        return;
      }
      setSaved(draft.kind === "remove" ? "画像を削除しました。" : "保存しました。");
      reset();
      router.refresh();
    });
  }

  const preview: ProjectIconData =
    draft?.kind === "color" ? { ...project, icon_key: null, icon_color: draft.color } : draft?.kind === "remove" ? { ...project, icon_key: null } : project;
  const disabled = busy !== null;

  return (
    <div id="icon" className="scroll-mt-20">
      <Card className="flex flex-col gap-4 px-6 py-5 max-sm:px-4 max-sm:py-4">
        <h2 className="sr-only">アイコンと名前</h2>
        <div className="flex items-center gap-4">
          {draft?.kind === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element -- 保存する前の画像（ブラウザの中の blob）
            <img src={draft.url} alt="" width={56} height={56} className="size-14 shrink-0 rounded-full border border-line bg-surface object-cover" />
          ) : (
            <ProjectIcon project={preview} size={56} />
          )}
          <div className="min-w-0 leading-[1.6]">
            <p className="truncate text-[18px] font-bold max-sm:text-[16px]">{project.name}</p>
            {draft && <p className="text-[13px] text-muted">{draft.kind === "image" && draft.from === "appstore" ? "App Store のアイコンです。まだ保存していません。" : draft.kind === "remove" ? "画像を削除して、名前の 1 文字目に戻します。まだ保存していません。" : "まだ保存していません。"}</p>}
            {saved && !draft && (
              <p role="status" className="text-[13px] font-semibold text-success">
                {saved}
              </p>
            )}
          </div>
        </div>

        <DisclosureBox label="アイコンを変更" size="sm" bodyClassName="mt-4 flex flex-col gap-4">
          {error && <ErrorBanner>{error}</ErrorBanner>}
          {(!draft || draft.kind === "color") && (
            <div className="flex flex-wrap gap-2">
              <SquareImagePicker
                disabled={disabled}
                onPicked={(blob) => {
                  begin();
                  pickImage(blob, "file");
                }}
                onError={(m) => {
                  begin();
                  setError(m);
                }}
              />
              {appStore && (
                <Button type="button" variant="secondary" size="sm" disabled={disabled} onClick={fromAppStore}>
                  {busy === "appstore" ? "App Store から取り込んでいます…" : "App Store のアイコンを取り込む"}
                </Button>
              )}
              {project.icon_key && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={disabled}
                  onClick={() => {
                    begin();
                    reset();
                    setDraft({ kind: "remove" });
                  }}
                >
                  画像を削除して名前の 1 文字目に戻す
                </Button>
              )}
            </div>
          )}

          {!project.icon_key && draft?.kind !== "image" && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-[14px] font-semibold">1 文字目の丸の色</legend>
              <div className="flex flex-wrap gap-2">
                {PROJECT_ICON_COLORS.map((c, i) => (
                  <label key={i} className="cursor-pointer rounded-full p-0.5 ring-2 ring-transparent has-checked:ring-fg has-focus-visible:outline-2 has-focus-visible:outline-offset-2">
                    <input
                      type="radio"
                      name="icon-color"
                      className="sr-only"
                      checked={shownColor === i}
                      disabled={disabled}
                      aria-label={PROJECT_ICON_COLOR_NAMES[i]}
                      onChange={() => {
                        begin();
                        setDraft(i === current ? null : { kind: "color", color: i });
                      }}
                    />
                    <span aria-hidden className={`flex size-10 items-center justify-center rounded-full text-[18px] font-bold ${c.bg} ${c.fg}`}>
                      {projectInitial(project.name)}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {/* 保存とキャンセルは、欄の右下に（2026-12-04 オーナーの指示） */}
          {draft && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" size="sm" variant="text" disabled={disabled} onClick={reset}>
                キャンセル
              </Button>
              <Button type="button" size="sm" disabled={disabled} onClick={save}>
                {busy === "save" ? (draft.kind === "remove" ? "削除しています…" : "保存しています…") : "保存する"}
              </Button>
            </div>
          )}
        </DisclosureBox>
      </Card>
    </div>
  );
}
