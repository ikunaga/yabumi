"use client";

import { Button } from "@/components/ui/button";
import { formatDuration } from "@/lib/media/video-rules";
import { HelpTip } from "@/components/ui/help";
import { VoiceInputButton } from "@/components/ui/voice-input";
import { TabList } from "@/components/ui/tab-list";
import { tabClass } from "@/components/ui/tabs";
import { ShortLinkPreviewNote } from "@/components/links/short-link-toggle";
import { SnsPreview } from "../sns-preview";
import { PREVIEW, PREVIEW_DISCLAIMER } from "@/lib/sns/preview";
import { SNS, hasTitleField, titleLimit, instagramRatioOk, ignoresImages, isManualSns } from "@/lib/sns";
import { formatCount, type Composer } from "./use-composer";

// SNS ごとの見え方と文面（タブ。compose-steps.md。PC は右の列）。切り替えはタブだけ（2026-11-21 オーナーの指摘で、下のカードはなくした）
export function ComposePreview({ c }: { c: Composer }) {
  const { projectName, accountNames, shownText, linkPreview, images, video, shortLinks, body, overrideRef, overrides, setOverrides, setFocus, titles, setTitles, markTyped, textFor, checks, isLocked, previewSns, focus, focusLabel, hasOverride, ownText } = c;
  return (
    <>
      <section aria-label="SNS ごとの見え方と文面" className="overflow-hidden rounded-lg border border-border bg-surface">
        <div className="flex items-center gap-2 bg-surface2 pr-3">
          <TabList role="tablist" aria-label="見え方を見る SNS" className="min-w-0 flex-1 px-2">
            {previewSns.map((sns) => (
              <button key={sns} type="button" role="tab" aria-selected={focus === sns} onClick={() => setFocus(sns)} className={tabClass(focus === sns)}>
                {SNS[sns].label}
                {ownText(sns) && (
                  <span className="ml-1">
                    ✎<span className="sr-only">文面を変えています</span>
                  </span>
                )}
              </button>
            ))}
          </TabList>
          <HelpTip label={`${focusLabel} での出方`} align="right">
            {PREVIEW[focus].note}
            <p className="mt-2">{PREVIEW_DISCLAIMER}</p>
          </HelpTip>
        </div>
        <div role="tabpanel" className="flex flex-col gap-3 px-6 py-5 max-sm:px-4 max-sm:py-4">
          {/* SNS ごとの説明（字数・画像の並び）は、選んだタブの見え方の上に 1 行で出す。下のカードでの切り替えはなくした（2026-11-21 オーナーの指摘「タブの切り替えだけでいい」） */}
          <p className="text-[13px] text-muted">
            {SNS[focus].maxLength ? `${formatCount(SNS[focus].maxLength!)} 字まで・` : ""}
            {PREVIEW[focus].short}
          </p>
          {isManualSns(focus) && <p className="text-[13px] text-muted">{focusLabel} には、「投稿」の画面から手動で投稿します。</p>}
          {hasTitleField(focus) && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="target-title" className="text-[13px] font-bold">
                {focusLabel} のタイトル
                {focus === "tiktok" && <span className="ml-1.5 font-normal text-muted">TikTok の写真のタイトル。なくてもよい・90 字まで</span>}
                {focus === "youtube" && <span className="ml-1.5 font-normal text-muted">必須・100 字まで。&lt; と &gt; は使えません</span>}
              </label>
              <input
                id="target-title"
                value={titles[focus] ?? ""}
                maxLength={titleLimit(focus)}
                onChange={(e) => {
                  markTyped();
                  setTitles((t) => ({ ...t, [focus]: e.target.value }));
                }}
                placeholder={focus === "tiktok" || focus === "youtube" ? "例: 日曜の朝だけの食パン" : "例: ひとりでお店を 3 か月続けて気づいたこと"}
                className="w-full rounded-md border border-input bg-surface px-3 py-2 text-sm outline-none focus:border-primary focus:shadow-[0_0_0_1px_var(--primary)] max-sm:text-[16px]"
              />
            </div>
          )}
          <SnsPreview key={focus} sns={focus} text={shownText(focus)} title={titles[focus] ?? null} projectName={projectName} account={accountNames[focus] ?? null} images={images} length={checks[focus].length} />
          <ShortLinkPreviewNote sns={focus} text={textFor(focus)} enabled={shortLinks} preview={linkPreview} />
          {/* 手で投稿する SNS は、利用者が投稿の画面で手で添えるので出さない */}
          {video &&
            !isManualSns(focus) &&
            (SNS[focus].video ? (
              <p className="text-[13px] text-muted">
                ▶ <span className="num">{formatDuration(video.durationMs)}</span> の動画を添えて送ります
              </p>
            ) : (
              <p className="text-[13px] font-semibold text-danger">{focusLabel} には動画を送れません</p>
            ))}
          {images.length > 0 && ignoresImages(focus) && (
            <p className="text-[13px] text-muted">
              {isManualSns(focus) ? `${focusLabel} には、「投稿」の画面で画像を手で添えてください。` : `${focusLabel} は動画だけの SNS です。画像は送りません。`}
            </p>
          )}
          {images.length > SNS[focus].maxImages && !ignoresImages(focus) && (
            <p className="text-[13px] font-semibold text-danger">
              {focusLabel} に添えられる画像は {SNS[focus].maxImages} 枚までです。画像を減らすか、{focusLabel} を送り先から外してください。
            </p>
          )}
          {focus === "instagram" && images.some((i) => !instagramRatioOk(i.width, i.height)) && (
            <p className="text-[13px] font-semibold text-danger">
              Instagram に送れる画像は、縦長 4:5 から横長 1.91:1 までです。
              {images
                .map((i, n) => (instagramRatioOk(i.width, i.height) ? null : `${n + 1} 枚目・${i.width}×${i.height}`))
                .filter(Boolean)
                .join("、")}
              は、この形に入りません。「3 画像・動画」の「縦横を整える」で、切り取るか余白を追加してください。
            </p>
          )}
          {focus === "instagram" && checks.instagram.issues.includes("too_many_hashtags") && (
            <p className="text-[13px] font-semibold text-danger">Instagram のハッシュタグは 5 個までです。2025 年 12 月からの決まりです。</p>
          )}
          {hasOverride ? (
            <div className="flex flex-col gap-1.5 border-t border-line pt-3">
              <label htmlFor="override" className="text-[13px] font-bold">
                {focusLabel} 用の文面
              </label>
              {/* まだ自分で書き換えていない文面は、本文についてくる（6-9） */}
              {!ownText(focus) && <p className="text-xs text-muted">本文を編集すると、この文面も変わります。ここを書き換えると、本文を編集しても、この文面は変わりません。</p>}
              <textarea
                id="override"
                ref={overrideRef}
                rows={SNS[focus].needsTitle ? 12 : 4}
                value={overrides[focus]}
                onChange={(e) => {
                  markTyped();
                  setOverrides((o) => ({ ...o, [focus]: e.target.value }));
                }}
                className="w-full rounded-md border border-input bg-surface px-3 py-2 text-sm outline-none focus:border-primary focus:shadow-[0_0_0_1px_var(--primary)] max-sm:text-[16px]"
              />
              <VoiceInputButton key={focus} target={overrideRef} label={`${focusLabel} 用の文面`} onChange={(v) => {
                  markTyped();
                  setOverrides((o) => ({ ...o, [focus]: v }));
                }}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  setOverrides((o) => {
                    const next = { ...o };
                    delete next[focus];
                    return next;
                  })
                }
                className="self-start"
              >
                共通の文面に戻す
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2 border-t border-line pt-3">
              <Button type="button" variant="secondary" size="sm" disabled={isLocked(focus)} onClick={() => setOverrides((o) => ({ ...o, [focus]: body }))}>
                {focusLabel} だけ文面を変える
              </Button>
              <HelpTip label="SNS ごとの文面">ほかの SNS は共通の文面のままです。</HelpTip>
            </div>
          )}
        </div>
      </section>

    </>
  );
}
