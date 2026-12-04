"use client";

import { useState, useTransition } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { ErrorBanner } from "@/components/ui/feedback";
import { HelpTip } from "@/components/ui/help";
import { acknowledgePhoto } from "@/lib/ai/photo-actions";
import { AUTO_PHOTO_LIMITS } from "@/lib/ai/photo";
import type { AutoImage, AutoImageLook, AutoImageSize, AutoKind } from "@/lib/auto-post/types";
import { DEFAULT_BRAND_COLOR, DEFAULT_TEXT_STYLE, PALETTES } from "@/lib/media/templates";
import { loadTemplateStyle, StyleFields } from "@/components/posts/template-fields";

// 自動の回の画像を選ぶ（docs/design/auto-sample-image.md の 2.1。ウィザードの「どこに」）。
// 付けない／AI がつくる（本文から場面を考える）。シリーズでフォーマットに画像の設定があるときは選ばせず、いつもフォーマットのとおりにつくる
// （設定の要約とフォーマットの編集への入口だけ。値はウィザードが fitImageToFormat で決める。2026-11-20 オーナーの指摘）。
// 商品の紹介はイラストだけ（実物と違う商品を、本物の写真のように見せないため）。選んだら、AI の画像の注意を読んでもらう（DB も断る）

type Choice = "none" | "format" | "ai";

const SIZES: { key: AutoImageSize; label: string }[] = [
  { key: "auto", label: "送り先に合わせる" },
  { key: "portrait", label: "縦 4:5" },
  { key: "square", label: "正方形 1:1" },
  { key: "landscape", label: "横 16:9" },
];

export function ImagePicker(p: {
  projectId: string;
  kind: AutoKind;
  formatHasImage: boolean;
  formatHasHeadline: boolean;
  // シリーズのフォーマットの名前と、画像の設定の要約（「写真・縦 4:5・文字入り」）
  formatName?: string;
  formatImageSpec?: string | null;
  // フォーマットの画面へ（戻ってこられるように back を付けたもの）
  formatsHref: string;
  // 選んだフォーマットの編集の画面（一覧ではなく。2026-12-04 オーナーの指摘）
  formatEditHref?: string;
  value: AutoImage | null;
  onChange: (v: AutoImage | null) => void;
  photo: { enabled: boolean; acknowledged: boolean };
  onAcknowledged: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [acking, startAck] = useTransition();
  const choice: Choice = p.value?.source ?? "none";
  const product = p.kind === "product";
  // シリーズで、フォーマットに画像の設定がある: 選ばせない（フォーマットのとおり）
  const byFormat = p.kind === "series" && p.formatHasImage;
  const pick = (c: Choice) => {
    if (c === "none") return p.onChange(null);
    // フォーマットの画像は、写真かイラスト・縦横もフォーマットのものを使う（ここの値は使わない）
    p.onChange({ source: c, style: product ? "illustration" : (p.value?.style ?? "illustration"), size: p.value?.size ?? "auto", headline: "none" });
  };
  // 見出しを重ねる（なし・フォーマットの見出し・AI が書く）。重ねるときは見た目も持つ（初めはこの端末で前に使った見た目）
  const setHeadline = (h: AutoImage["headline"]) => {
    if (!p.value) return;
    if (h === "none") {
      const { look: _drop, ...rest } = p.value;
      void _drop;
      return p.onChange({ ...rest, headline: "none" });
    }
    p.onChange({ ...p.value, headline: h, look: p.value.look ?? defaultLook(p.projectId) });
  };

  if (!p.photo.enabled) {
    return (
      <Card className="px-6 py-5 max-sm:px-4 max-sm:py-4">
        <p className="text-sm text-muted">画像を自動でつくる機能は、まだ使えません。写真つきのメモからつくった投稿には、その写真を添えます。</p>
      </Card>
    );
  }

  return (
    <Card className="flex flex-col gap-3 px-6 py-5 max-sm:px-4 max-sm:py-4">
      <div className="flex items-center gap-2">
        <h2 className="text-[16px] font-bold">画像</h2>
        <HelpTip label="画像について">
          画像を付けると、毎回 AI が 1 枚つくって添えます。画像 1 枚で、約 5 円かかります。投稿の文から AI が絵を考えるときは、約 7〜8 円です。画像は、1 か月に {AUTO_PHOTO_LIMITS.userMonthlyImages} 枚までつくれます。画像をつくれなかったときは、その投稿は送りません。下書きに残ります。
        </HelpTip>
      </div>
      {byFormat && (
        <div className="flex flex-col gap-1">
          <p className="text-sm">
            画像{p.formatHasHeadline ? "と、画像に重ねる文字" : ""}は、フォーマット「{p.formatName}」で決めたとおりにつくります。
          </p>
          {p.formatImageSpec && <p className="num text-sm text-muted">{p.formatImageSpec}</p>}
          <ButtonLink variant="secondary" size="sm" href={p.formatEditHref ?? p.formatsHref} className="self-start">
            フォーマットを編集 →
          </ButtonLink>
        </div>
      )}
      {p.kind === "series" && !p.formatHasImage && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-muted">フォーマットでは、画像を決めていません。下から選んでください。</p>
          <ButtonLink variant="secondary" size="sm" href={p.formatEditHref ?? p.formatsHref}>
            フォーマットで画像を決める →
          </ButtonLink>
        </div>
      )}
      {!byFormat && (
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="画像">
        <Chip on={choice === "none"} role="radio" aria-checked={choice === "none"} onClick={() => pick("none")}>
          画像なしで送る
        </Chip>
        <Chip on={choice === "ai"} role="radio" aria-checked={choice === "ai"} onClick={() => pick("ai")}>
          投稿に合う画像を AI がつくる
        </Chip>
      </div>
      )}
      {choice === "none" && <p className="text-sm text-muted">{p.kind === "notes" ? "文だけで送ります。写真つきのメモからつくった投稿には、その写真を添えます。" : "文だけで送ります。"}</p>}
      {choice === "ai" && p.value && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted">毎回、投稿の文に合う画像を AI が考えてつくります。</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-sm text-muted">描き方</span>
            <div className="flex gap-1.5" role="radiogroup" aria-label="描き方">
              <Chip on={p.value.style === "photo"} role="radio" aria-checked={p.value.style === "photo"} disabled={product} onClick={() => p.onChange({ ...p.value!, style: "photo" })}>
                写真のように
              </Chip>
              <Chip on={p.value.style === "illustration"} role="radio" aria-checked={p.value.style === "illustration"} onClick={() => p.onChange({ ...p.value!, style: "illustration" })}>
                イラストで
              </Chip>
            </div>
          </div>
          {product && <p className="text-sm text-muted">商品・サービスの紹介では、イラストだけです（実物と違う商品を、本物の写真のように見せないため）。</p>}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-sm text-muted">縦横</span>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="縦横">
              {SIZES.map((s) => (
                <Chip key={s.key} on={p.value!.size === s.key} role="radio" aria-checked={p.value!.size === s.key} onClick={() => p.onChange({ ...p.value!, size: s.key })}>
                  {s.label}
                </Chip>
              ))}
            </div>
          </div>
        </div>
      )}
      {choice === "ai" && p.value && (
        <div className="flex flex-col gap-3 border-t border-line pt-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-sm text-muted">見出し</span>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="見出しを重ねる">
              <Chip on={p.value.headline === "none"} role="radio" aria-checked={p.value.headline === "none"} onClick={() => setHeadline("none")}>
                重ねない
              </Chip>
              <Chip on={p.value.headline === "ai"} role="radio" aria-checked={p.value.headline === "ai"} onClick={() => setHeadline("ai")}>
                AI が書く
              </Chip>
            </div>
          </div>
          {p.value.headline !== "none" && (
            <>
              <p className="text-sm text-muted">
                投稿の文に合う見出しを AI が書いて、画像に重ねます。見出しは 20 字ほどです。
                絵文字は画像に入れられないので、除きます。
              </p>
              <StyleFields style={p.value.look ?? defaultLook(p.projectId)} onStyle={(patch) => p.onChange({ ...p.value!, look: { ...(p.value!.look ?? defaultLook(p.projectId)), ...patch } })} showTextStyle />
            </>
          )}
        </div>
      )}
      {choice !== "none" && !p.photo.acknowledged && (
        <div className="flex flex-col gap-3 rounded-md border border-line bg-surface2 px-4 py-3.5 text-sm leading-[1.8]">
          <p className="font-bold">AI でつくる画像について（はじめの 1 回だけ出します）</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>作った画像には「AI で作った画像」の印を付けます。Threads・Instagram・X には、送るときに「AI で作った」ことの印も付けます（Facebook は付ける欄がありません）。</li>
            <li>実在の人に似せたり、自分の商品・お店・顧客を本物の写真のように見せたりすると、見た人の誤解を招いたり、景品表示法（実際よりよく見せる表示）の問題になったりすることがあります。</li>
            <li>絵の説明は、画像をつくる Google に送ります（学習には使われません）。自動投稿では、あなたがその場で押していないときにも送ります。</li>
          </ul>
          {error && <ErrorBanner>{error}</ErrorBanner>}
          <Button
            type="button"
            size="sm"
            className="self-start"
            disabled={acking}
            onClick={() =>
              startAck(async () => {
                const r = await acknowledgePhoto();
                if (r.error) setError(r.error);
                else p.onAcknowledged();
              })
            }
          >
            わかりました
          </Button>
        </div>
      )}
    </Card>
  );
}

// 見出しの見た目の初め: この端末で前に「文字を入れる」で使った見た目（なければ 藍・すっきり・左に控えめ）
function defaultLook(projectId: string): AutoImageLook {
  const s = typeof window === "undefined" ? null : loadTemplateStyle(projectId);
  const palette = s && [...PALETTES.map((p) => p.key), "brand"].includes(s.palette) ? s.palette : PALETTES[0].key;
  return { palette, brand: s?.brand && /^#[0-9a-fA-F]{6}$/.test(s.brand) ? s.brand : DEFAULT_BRAND_COLOR, font: s?.font ?? "gothic", textStyle: s?.textStyle ?? DEFAULT_TEXT_STYLE };
}
