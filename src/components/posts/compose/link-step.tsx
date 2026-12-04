"use client";

import { useState, type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { HelpTip } from "@/components/ui/help";
import { LearningTip } from "@/components/learning/learning-tip";
import { SNS, type SnsKey } from "@/lib/sns";
import { xPostYen } from "@/lib/sns/x/pricing";
import { hasUrl } from "@/lib/learning/tips";
import { currentLinkUrl, linkChoices, linkRows, type LinkRow } from "@/lib/posts/link-step";
import { hasProfileLinkLine } from "@/lib/posts/profile-link";
import { projectSettingsHref } from "@/lib/projects/paths";
import { type Composer } from "./use-composer";

// ④ リンク設定（compose-steps.md の 12.。2026-12-04 オーナーの指摘で組み直した）。
// 上の段: どのリンク先を付けるかと、付けるかどうかだけ。下の段: 送り先の SNS ごとに 1 行（費用・ボタンはその行に）。説明は「?」に畳む
export function ComposeLinkStep({ c }: { c: Composer }) {
  const { projectId, profileLink, body, overrides, chosen, toSend, textFor, shortLinks, mode, learnFrom, insertDestination, removeLink, switchLink } = c;
  const destinations = profileLink?.destinations ?? [];
  const linkUrl = currentLinkUrl(body, overrides);
  const choices = linkChoices(destinations, linkUrl);
  const [pick, setPick] = useState<string | null>(null);
  const selectedUrl = linkUrl ?? (pick && choices.some((x) => x.url === pick) ? pick : (choices[0]?.url ?? null));
  const attached = linkUrl !== null;
  const locked = mode === "all_sent";
  const targets = toSend.map((sns) => ({ sns, text: textFor(sns) }));

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="flex items-center gap-1.5 text-[13px] font-bold text-muted">
            リンク先
            <HelpTip label="リンク先">
              <p>リンク先は、見た人に開いてほしいページです。お店の予約や商品、アプリのストアのページなどです。</p>
              <p className="mt-2">よく使うリンク先は、「プロジェクトの設定」で登録できます。</p>
            </HelpTip>
          </span>
          {choices.length === 0 ? (
            <span className="text-[15px] text-muted max-sm:order-last max-sm:basis-full">登録されていません</span>
          ) : choices.length === 1 ? (
            <span className="min-w-0 text-[15px] font-semibold wrap-anywhere max-sm:order-last max-sm:basis-full">{choices[0].label}</span>
          ) : (
            <select
              aria-label="リンク先"
              value={selectedUrl ?? ""}
              disabled={locked}
              onChange={(e) => (linkUrl ? switchLink(linkUrl, e.target.value) : setPick(e.target.value))}
              className="h-9 max-w-full min-w-0 rounded-md border border-input bg-surface px-2.5 text-[15px] font-semibold text-fg max-sm:order-last max-sm:basis-full max-sm:text-[16px]"
            >
              {choices.map((x) => (
                <option key={x.url} value={x.url}>
                  {x.label}
                </option>
              ))}
            </select>
          )}
          {selectedUrl && (
            <label className="ml-auto flex cursor-pointer items-center gap-2 text-[15px] font-semibold">
              付ける
              <input
                type="checkbox"
                role="switch"
                checked={attached}
                disabled={locked}
                onChange={(e) => (e.target.checked ? insertDestination(selectedUrl) : linkUrl && removeLink(linkUrl))}
                className="relative h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full bg-input transition-colors after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-surface after:transition-transform checked:bg-primary checked:after:translate-x-4 disabled:opacity-40"
              />
            </label>
          )}
        </div>
        {selectedUrl && <p className="text-xs text-muted wrap-anywhere">{selectedUrl}</p>}
        {choices.length === 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="text-[13px] text-muted">リンクを付けるには、先にリンク先を登録します。</p>
            <ButtonLink href={`${projectSettingsHref(projectId)}#destinations`} variant="secondary" size="sm">
              リンク先を登録する
            </ButtonLink>
          </div>
        )}
      </div>

      <div className="border-t border-line pt-3.5">
        {!attached ? (
          <p className="text-[13px] text-muted">
            リンクを付けずに送ります。{toSend.includes("x") && `X は 1 本 約 ${xPostYen(false)} 円かかります。`}
          </p>
        ) : chosen.length === 0 ? (
          <p className="text-[13px] text-muted">「送り先」で SNS を選ぶと、リンクの入り方が出ます。</p>
        ) : (
          <ul aria-label="SNS ごとのリンクの扱い" className="flex flex-col divide-y divide-line">
            {linkRows(targets, shortLinks).map((row) => (
              <LinkRowItem key={row.sns} row={row} c={c} text={targets.find((t) => t.sns === row.sns)?.text ?? ""} />
            ))}
          </ul>
        )}
      </div>

      {/* 前に短縮リンクをオフで保存した投稿で、本文に URL があるときの「ひとこと」（短縮リンクのすすめ） */}
      {!locked && <LearningTip trigger="url_in_body" when={!learnFrom.url && !shortLinks && chosen.some((s) => hasUrl(textFor(s)))} />}
    </>
  );
}

// SNS ごとの 1 行: SNS の名前・扱い・その行のボタン
function LinkRowItem({ row, c, text }: { row: LinkRow; c: Composer; text: string }) {
  const { projectId, profileLink, body, setOverrides, editOverride, removeXUrl, applyProfileLink } = c;
  const sns = row.sns;
  // その SNS 用の文面を作って（なければ本文から写して）、その欄へ行く
  const edit = (s: SnsKey) => {
    setOverrides((o) => (o[s] !== undefined ? o : { ...o, [s]: body }));
    editOverride(s);
  };
  const editButton = (
    <Button type="button" variant="secondary" size="sm" onClick={() => edit(sns)}>
      編集
    </Button>
  );
  const line = text.split("\n").find(hasProfileLinkLine)?.trim();
  const needLink = profileLink !== null && !profileLink.hasInstagramLink && (row.kind === "ig_url" || row.kind === "ig_line");

  let note: ReactNode;
  let actions: ReactNode = null;
  switch (row.kind) {
    case "x_url":
      note = (
        <>
          URL 付き・1 本 約 {xPostYen(true)} 円かかります{" "}
          <XCostHelp />
        </>
      );
      actions = (
        <>
          <Button type="button" variant="secondary" size="sm" onClick={removeXUrl}>
            X は URL なしにする
          </Button>
          {editButton}
        </>
      );
      break;
    case "x_profile":
      note = (
        <>
          X には URL を入れず、「{line}」と入れます。1 本 約 {xPostYen(false)} 円かかります。
        </>
      );
      actions = editButton;
      break;
    case "x_none":
      note = <>URL なし・1 本 約 {xPostYen(false)} 円かかります</>;
      actions = editButton;
      break;
    case "short":
      note = (
        <>
          URL を短いリンクに変えて、押された回数を数えます{" "}
          <HelpTip label="短縮リンク">
            <p>送るときに、本文の URL を SNS ごとに別の短いリンクに置き換えます。どの SNS から何人来たかを、「短縮リンク」の画面で見られます。</p>
            <p className="mt-2">この投稿のリンクは、「短縮リンク」の画面に並びます。</p>
          </HelpTip>
        </>
      );
      break;
    case "raw":
      note = "URL をそのまま入れます";
      break;
    case "none":
      note = "この SNS の文面には URL がないので、リンクなしで送ります";
      actions = editButton;
      break;
    case "ig_url":
      note = (
        <>
          <span className="mr-2 font-bold text-signal">● 要確認</span>Instagram では、本文の URL を押せません
        </>
      );
      actions = (
        <Button type="button" variant="secondary" size="sm" onClick={applyProfileLink}>
          URL を「プロフィールのリンクから」に変える
        </Button>
      );
      break;
    case "ig_line":
      note = <>URL の代わりに、「{line}」と入れます</>;
      actions = editButton;
      break;
    case "ig_none":
      note = "URL は押せません。プロフィールへの案内も、まだありません";
      actions = (
        <Button type="button" variant="secondary" size="sm" onClick={applyProfileLink}>
          「プロフィールのリンクから」と入れる
        </Button>
      );
      break;
    case "manual":
      note = "手動で投稿する SNS です。文面の URL は、そのまま残ります";
      break;
  }

  return (
    <li className="flex flex-col gap-2 py-2.5 first:pt-0 last:pb-0">
      {/* 名前の列と、説明・ボタンの列。説明は縮めすぎず、ボタンが並ばない幅ではボタンを説明の下に回す */}
      <div className="flex items-start gap-x-3 gap-y-2 max-sm:flex-col">
        <span className="w-24 shrink-0 pt-1 text-[15px] font-semibold max-sm:w-full max-sm:pt-0">{SNS[sns].label}</span>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2 max-sm:w-full">
          <span className="min-w-[15rem] flex-1 text-[13px] leading-[1.7] wrap-anywhere max-sm:min-w-0">{note}</span>
          {actions && <span className="flex shrink-0 flex-wrap gap-2">{actions}</span>}
        </div>
      </div>
      {needLink && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:pl-[108px]">
          <p className="text-[13px] text-muted">Instagram のプロフィールに貼る短縮リンクを、まだつくっていません。</p>
          <ButtonLink href={`/projects/${projectId}/links#profile-instagram`} variant="secondary" size="sm">
            Instagram のプロフィール用のリンクをつくる
          </ButtonLink>
        </div>
      )}
    </li>
  );
}

// X の URL の費用の説明（決定 D16）。行には 1 本の円だけを出し、代わりの案はここに畳む
function XCostHelp() {
  return (
    <HelpTip label="X の URL の費用">
      <ul className="list-disc pl-4">
        <li>
          X は、本文に URL があると 1 本 約 {xPostYen(true)} 円かかります。URL がなければ、約 {xPostYen(false)} 円です。
        </li>
        <li>「X は URL なしにする」を押すと、X の文面から URL を除きます。代わりに、「プロフィールのリンクから」と入れます。</li>
        <li>ほかの SNS の文面には、URL が残ります。</li>
        <li>X は、https:// を付けずに書いたアドレスも URL と数えます。</li>
        <li>短縮リンクも URL なので、X では 1 本 約 {xPostYen(true)} 円です。</li>
        <li>X で押された回数を知りたいときは、X のプロフィールに短縮リンクを貼ります。そのリンクは、「短縮リンク」の画面でつくれます。</li>
      </ul>
    </HelpTip>
  );
}
