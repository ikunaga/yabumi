"use client";

import Link from "next/link";
import { withAutoBack, type AutoBack } from "@/lib/auto-post/back";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/chip";
import { KIND_DESCRIPTIONS, KIND_LABELS } from "@/lib/auto-post/labels";
import type { AutoKind } from "@/lib/auto-post/types";
import type { SeriesFormatCard } from "@/lib/auto-post/ui-queries";
import { isSeries } from "@/lib/post-formats/series";
import { Term } from "@/components/ui/term";

// 自動の投稿の「1 何を」（docs/design/auto-post.md の 1.4。2026-11-18 オーナーの了承した見本 auto-post-step1-mock）。
// 投稿のネタの出どころを 1 つ選ぶ（radio）。おすすめは印だけで、初めから選んでおく。
// 選べないカードは点線で薄くし、理由と直し方のボタンを出す。まだ作っていない使い道（段階 B）は画面に出さない（2026-12-04 オーナーの指示）。
// フォーマットはカード「フォーマットから」1 枚にまとめ、選ぶとカードが横いっぱいに広がって、中でどのフォーマットかを選ぶ
// （2026-12-04 オーナーの指示「フォーマットが増えるたびに画面の形が変わらないように」）。
// 変数を自分で入れる形も選べる（選ぶと、その行の下に入れ方を決める欄が出る）。変数のない形は毎回同じ投稿になるので、押せない状態で並べて編集へ案内する

export type KindChoice = { kind: AutoKind; formatId?: string };

export type PickerMaterials = {
  seriesFormats: SeriesFormatCard[];
  plainFormats: { id: string; name: string }[];
  destinations: { id: string; label: string }[];
  events: number;
  pillarNames: string[];
  unusedNotes: number;
  unusedPhotoNotes: number;
};

// 伸びた投稿から（docs/design/winning-posts.md の 3. の A）。選ぶカードではなく、伸びた投稿の画面へのリンク。
// text は「Threads でいつもの 2.4 倍見られた投稿が 2 本あります」、off は「あと 3 本送ると、伸びた投稿がわかります」
export type WinnersCard = { text: string; off: boolean };

// カードの鍵（フォーマットは 1 枚なので、どのフォーマットかは含めない）
export const choiceKey = (c: KindChoice | null) => (c ? c.kind : "");

export type Card = {
  key: string;
  choice: KindChoice;
  title: string;
  description?: ReactNode;
  example?: string;
  count?: string;
  off?: { reason: ReactNode; href: string; hrefLabel: string };
};

// 投稿の例は 1 行にまとめる（改行は「／」）。長ければ切る
function exampleLine(text: string): string | undefined {
  const s = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join("／");
  if (!s) return undefined;
  return s.length > 90 ? `${s.slice(0, 90)}…` : s;
}

// フォーマットの画面の道に、?edit=・?new= を足す（formatsHref は自動投稿に戻る ?back= を持っていることがある）
export const formatsLink = (formatsHref: string, key: "edit" | "new", value: string) =>
  `${formatsHref}${formatsHref.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(value)}`;

// カード「フォーマットから」の中の一覧の行。ai: AI が考える変数がある / hand: 変数を自分で入れるだけ / plain: 変数がない（選べない）
export type FormatRow = { id: string; name: string; mode: "ai" | "hand" | "plain"; rounds: number; example?: string; editHref?: string };

export function formatRows(m: Pick<PickerMaterials, "seriesFormats" | "plainFormats">, formatsHref: string): FormatRow[] {
  return [
    ...m.seriesFormats.map((f): FormatRow => ({ id: f.id, name: f.name, mode: isSeries(f.series) ? "ai" : "hand", rounds: f.rounds, example: exampleLine(f.example) })),
    ...m.plainFormats.map((f): FormatRow => ({ id: f.id, name: f.name, mode: "plain", rounds: 0, editHref: formatsLink(formatsHref, "edit", f.id) })),
  ];
}

// 「フォーマットから」を選んだときに、はじめから選んでおくフォーマット。
// 選べるものが 1 つだけならそれ。おすすめで選ばれて始まるときは、AI が考える形の 1 つ目（2026-12-04 PM の決定）。ほかは選ばない
export function defaultFormatId(m: Pick<PickerMaterials, "seriesFormats">, suggested: boolean): string | undefined {
  if (m.seriesFormats.length === 1) return m.seriesFormats[0].id;
  return suggested ? m.seriesFormats.find((f) => isSeries(f.series))?.id : undefined;
}

// back: ほかの画面へのリンクに付ける戻り先（?back=。その画面にウィザードへ戻るボタンが出る。src/lib/auto-post/back.ts）
export function kindCards(m: PickerMaterials, projectId: string, formatsHref: string, back?: AutoBack): Card[] {
  const base = `/projects/${projectId}`;
  const to = (href: string) => (back ? withAutoBack(href, back) : href);
  const cards: Card[] = [];
  const formats = m.seriesFormats.length + m.plainFormats.length;
  cards.push({
    key: "series",
    choice: { kind: "series" },
    title: "フォーマットから",
    description: "ひな形を 1 つ選びます。毎回変わる部分を入れて送ります。",
    count: formats ? `フォーマット ${formats} つ` : undefined,
    off: formats ? undefined : { reason: "フォーマットがまだありません", href: formatsLink(formatsHref, "new", "choose"), hrefLabel: "フォーマットをつくる" },
  });
  cards.push({
    key: "notes",
    choice: { kind: "notes" },
    title: KIND_LABELS.notes,
    description: KIND_DESCRIPTIONS.notes,
    count: m.unusedNotes
      ? `まだ使っていないメモ ${m.unusedNotes} 件${m.unusedPhotoNotes ? `（写真つき ${m.unusedPhotoNotes}）` : ""}・使い切ったら自動投稿は止まり、お知らせします`
      : undefined,
    off: m.unusedNotes ? undefined : { reason: "まだ使っていないメモがありません", href: to(`${base}/notes`), hrefLabel: "メモを書く" },
  });
  cards.push({
    key: "pillars",
    choice: { kind: "pillars" },
    title: KIND_LABELS.pillars,
    description: (
      <>
        決めておいた発信のテーマごとに、AI が投稿を書きます。テーマは 1 つずつ順番に使います。
      </>
    ),
    example: m.pillarNames[0] ? `「${m.pillarNames[0]}」の柱から、1 つ取り上げた投稿` : undefined,
    count: m.pillarNames.length ? `柱 ${m.pillarNames.length} つ` : undefined,
    off: m.pillarNames.length ? undefined : { reason: "発信のテーマがまだありません", href: to(`${base}/plan?open=pillars`), hrefLabel: "発信のテーマを決める" },
  });
  cards.push({
    key: "events",
    choice: { kind: "events" },
    title: KIND_LABELS.events,
    description: KIND_DESCRIPTIONS.events,
    count: m.events ? `登録したお知らせ ${m.events} 件` : "登録したお知らせはまだありません（季節のあいさつだけ）",
  });
  cards.push({
    key: "product",
    choice: { kind: "product" },
    title: KIND_LABELS.product,
    description: KIND_DESCRIPTIONS.product,
    count: m.destinations.length ? `リンク先 ${m.destinations.length} 件` : undefined,
    off: m.destinations.length ? undefined : { reason: "商品のページのリンクがまだありません", href: to(`${base}/edit#destinations`), hrefLabel: "商品のページのリンクを入れる" },
  });
  return cards;
}

const MODE_TEXT: Record<FormatRow["mode"], string> = { ai: "変数は AI が考える", hand: "変数の入れ方を選ぶ", plain: "毎回同じ文" };

// カード「フォーマットから」の中の一覧（どのフォーマットか）。選んだ行の下に例と、自分で入れる形なら入れ方の欄（detail）を出す
function FormatList({ rows, value, detail, newFormatHref, onPick }: { rows: FormatRow[]; value?: string; detail?: ReactNode; newFormatHref: string; onPick: (id: string) => void }) {
  return (
    <div data-format-list className="mt-2 flex flex-col gap-3 border-t border-line pt-3">
      <p className="text-[14px] font-bold">どのフォーマットで投稿する？</p>
      <div className="flex flex-col gap-2" role="radiogroup" aria-label="フォーマット">
        {rows.map((r) => {
          const off = r.mode === "plain";
          const on = !off && r.id === value;
          return (
            <div key={r.id} className={`flex flex-col gap-2 rounded-md px-3 py-2.5 ${off ? "border border-dashed border-border" : on ? "border-2 border-primary px-[11px] py-[9px]" : "border border-border"}`}>
              <button
                type="button"
                role="radio"
                aria-checked={on}
                disabled={off}
                onClick={() => onPick(r.id)}
                className="flex items-start gap-2.5 text-left disabled:cursor-default"
              >
                <span
                  aria-hidden
                  className={`mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px] text-[11px] ${
                    on ? "border-primary bg-primary text-on-primary" : off ? "border-dashed border-faint opacity-50" : "border-faint"
                  }`}
                >
                  {on ? "✓" : ""}
                </span>
                <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <span className={`text-[15px] font-bold ${off ? "text-faint" : ""}`}>{r.name}</span>
                  <span className="num text-[13px] text-faint">{off ? MODE_TEXT.plain : `${MODE_TEXT[r.mode]}・これまで ${r.rounds} 本`}</span>
                </span>
              </button>
              {on && r.example && (
                <p className="ml-7 rounded-md bg-subtle max-sm:ml-0 px-2.5 py-2 text-[13px] text-fg">
                  <span className="text-faint">例　</span>
                  {r.example}
                </p>
              )}
              {on && detail && <div className="ml-7 max-sm:ml-0">{detail}</div>}
              {off && r.editHref && (
                <div className="ml-7 flex flex-col items-start gap-2">
                  <p className="text-[13px] text-fg">
                    いまは選べません：<Term k="variable">変数</Term>がないので、毎回まったく同じ投稿になります
                  </p>
                  <ButtonLink href={r.editHref} variant="secondary" size="sm">
                    編集して変数を追加する →
                  </ButtonLink>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <ButtonLink href={newFormatHref} variant="secondary" size="sm" className="self-start">
        新しいフォーマットをつくる →
      </ButtonLink>
    </div>
  );
}

export function KindPicker({
  cards,
  value,
  suggestedKey,
  winners,
  winnersHref,
  formats,
  formatId,
  formatDetail,
  newFormatHref,
  onChange,
  onPickFormat,
}: {
  cards: Card[];
  value: string;
  suggestedKey: string | null;
  winners?: WinnersCard | null;
  winnersHref?: string;
  // カード「フォーマットから」の中の一覧と、選んだフォーマット・その下に出す欄（自分で入れる変数の決め方）
  formats: FormatRow[];
  formatId?: string;
  formatDetail?: ReactNode;
  newFormatHref: string;
  onChange: (c: KindChoice) => void;
  onPickFormat: (id: string) => void;
}) {
  // おすすめを先頭（横いっぱい）に、選べるもの、選べないものの順
  const ordered = [...cards.filter((c) => c.key === suggestedKey && !c.off), ...cards.filter((c) => c.key !== suggestedKey && !c.off), ...cards.filter((c) => c.off)];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-[18px] font-bold">何を投稿する？</h2>
        <p className="text-[14px] text-muted">投稿のネタをどこから作るかを、1 つ選びます。ほかのネタでも回したいときは、あとで自動投稿をもう 1 つ作れます。</p>
      </div>
      {winners && winnersHref && (
        <Link
          href={winnersHref}
          className={`flex flex-col gap-1 rounded-lg px-4 py-3.5 text-fg hover:no-underline ${winners.off ? "border border-dashed border-border" : "border border-border bg-surface hover:bg-subtle"}`}
        >
          <span className={`flex flex-wrap items-center gap-2 text-[16px] font-bold ${winners.off ? "text-faint" : ""}`}>
            自分の投稿でよく見られたものから
            <span aria-hidden className="ml-auto text-[14px] font-normal text-muted">
              →
            </span>
          </span>
          <span className={`text-[14px] ${winners.off ? "text-faint" : "text-muted"}`}>自分の投稿で、よく見られたものの書き方をまねます。それをもとに、AI が毎回新しい投稿を書きます。</span>
          <span className="num mt-0.5 text-[13px] text-faint">{winners.off ? `いまは選べません：${winners.text}` : winners.text}</span>
        </Link>
      )}
      {/* grid-flow-row-dense: 選んで横いっぱいになったカードの前に空いたマスへ、後ろのカードを詰める */}
      <div className="grid grid-flow-row-dense grid-cols-2 gap-3 max-sm:grid-cols-1" role="radiogroup" aria-label="投稿のネタ">
        {ordered.map((c) => {
          const on = !c.off && c.key === value;
          const suggested = c.key === suggestedKey && !c.off;
          const formatList = on && c.choice.kind === "series";
          return (
            <div
              key={c.key}
              onClick={(e) => {
                // 用語の説明（body に出るので、React の上では中から届く）・リンク・中のフォーマットの一覧を押したときは選ばない。丸と名前のボタン・カードの余白で選ぶ
                const t = e.target as HTMLElement;
                if (c.off || !e.currentTarget.contains(t) || t.closest("[data-format-list]")) return;
                const control = t.closest("a, button");
                if (control && control.getAttribute("role") !== "radio") return;
                onChange(c.choice);
              }}
              className={`relative flex flex-col gap-1 rounded-lg px-4 py-3.5 pl-12 ${suggested || formatList ? "col-span-full" : ""} ${
                c.off ? "border border-dashed border-border" : `${formatList ? "" : "cursor-pointer hover:bg-subtle"} bg-surface ${on ? "border-2 border-primary px-[15px] py-[13px] pl-[47px]" : "border border-border"}`
              }`}
            >
              <button
                type="button"
                role="radio"
                aria-checked={on}
                disabled={!!c.off}
                className="flex flex-wrap items-center gap-2 text-left text-[16px] font-bold disabled:cursor-default disabled:text-faint"
              >
                <span
                  aria-hidden
                  className={`absolute top-[18px] left-4 flex size-5 items-center justify-center rounded-full border-[1.5px] text-[12px] ${
                    on ? "border-primary bg-primary text-on-primary" : c.off ? "border-dashed border-faint opacity-50" : "border-faint"
                  }`}
                >
                  {on ? "✓" : ""}
                </span>
                {c.title}
                {suggested && <Badge>おすすめ</Badge>}
              </button>
              {c.description && <p className={`text-[14px] ${c.off ? "text-faint" : "text-muted"}`}>{c.description}</p>}
              {!c.off && c.example && (
                <p className="mt-1 rounded-md bg-subtle px-2.5 py-2 text-[13px] text-fg">
                  <span className="text-faint">例　</span>
                  {c.example}
                </p>
              )}
              {!c.off && c.count && <p className="num mt-0.5 text-[13px] text-faint">{c.count}</p>}
              {c.off && (
                <div className="mt-0.5 flex flex-col items-start gap-2">
                  <p className="text-[13px] text-fg">いまは選べません：{c.off.reason}</p>
                  <ButtonLink href={c.off.href} variant="secondary" size="sm">
                    {c.off.hrefLabel} →
                  </ButtonLink>
                </div>
              )}
              {formatList && <FormatList rows={formats} value={formatId} detail={formatDetail} newFormatHref={newFormatHref} onPick={onPickFormat} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
