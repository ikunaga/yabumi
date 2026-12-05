"use client";

import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/chip";
import { Input, Textarea } from "@/components/ui/field";
import { Term } from "@/components/ui/term";
import { Choice } from "@/components/posts/maker-parts";
import {
  MAX_AI_VARS,
  MAX_FORMAT_VARS,
  MAX_SERIES_INSTRUCTION,
  aiVarOrder,
  aiVars,
  fixedBodySeries,
  handVars,
  varNameProblem,
  varPlaces,
  varProblem,
  varRefs,
  type FormatSeries,
  type FormatVar,
  type VarMode,
  type VarPlace,
  type VarTexts,
} from "@/lib/post-formats/series";

// 追加したばかりで、まだ名前を決めていない変数のカード（名前を決めると変数になる）
export type VarDraft = { key: number; name: string; mode: VarMode; instruction: string; unique: boolean; touched: boolean };
// 名前を書き換えている途中の変数（決めるのは欄から離れたときか Enter。打つたびには本文を書き換えない）
export type VarNameEdits = Record<string, { text: string; touched: boolean }>;

// まだ決めていない名前があるか（保存の前に見る）
export function pendingVarNames(series: FormatSeries, drafts: VarDraft[], edits: VarNameEdits): boolean {
  if (drafts.length) return true;
  return Object.entries(edits).some(([name, e]) => e.text.trim() !== name && varNameProblem(e.text, series.vars.map((v) => v.name).filter((n) => n !== name)) !== null);
}

// フォーマットの編集の「変数」の欄（docs/design/format-series.md の 1。2026-11-21 オーナーが案を了承）。
// 変数ごとに 1 枚のカード: 名前（カードの中で編集できる）・入る場所の札・作り方・AI への指示・「前の投稿と重ならないようにする」。
// 「＋ 変数を追加」で空のカードが 1 枚増える（2026-12-04 オーナーの指摘。前はカードの外の欄に名前を入れて押す形で、押すと欄が増えるように見えた）。
// 札（本文・画像・どこにも出ない）は、本文と画像の設定に {名前} が書いてあるかを見て付ける（利用者は選ばない）
export function VariablesFields({
  series,
  texts,
  setSeries,
  drafts,
  setDrafts,
  edits,
  setEdits,
  showErrors,
  onRename,
}: {
  series: FormatSeries;
  texts: VarTexts;
  setSeries: (s: FormatSeries) => void;
  drafts: VarDraft[];
  setDrafts: (f: (d: VarDraft[]) => VarDraft[]) => void;
  edits: VarNameEdits;
  setEdits: (f: (e: VarNameEdits) => VarNameEdits) => void;
  // 保存を押したあと（まだ決めていない名前のエラーを出す）
  showErrors: boolean;
  onRename: (from: string, to: string) => void;
}) {
  const [why, setWhy] = useState<string | null>(null);
  const vars = series.vars;
  const names = vars.map((v) => v.name);
  const update = (n: string, patch: Partial<FormatVar>) => setSeries({ vars: vars.map((v) => (v.name === n ? { ...v, ...patch } : v)) });
  const aiFull = aiVars(series).length >= MAX_AI_VARS;
  const full = vars.length + drafts.length >= MAX_FORMAT_VARS;
  const patchDraft = (key: number, patch: Partial<VarDraft>) => setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const dropEdit = (name: string) =>
    setEdits((o) => {
      const next = { ...o };
      delete next[name];
      return next;
    });
  // 名前を決める。text は欄のいまの文字（打ってすぐ離れたときに、まだ画面に反映していない文字を読まないように）
  function commitName(v: FormatVar, raw: string) {
    const text = raw.trim();
    if (!edits[v.name] && text === v.name) return;
    if (text === v.name) return dropEdit(v.name);
    if (varNameProblem(text, names.filter((n) => n !== v.name))) return setEdits((o) => ({ ...o, [v.name]: { text: raw, touched: true } }));
    dropEdit(v.name);
    onRename(v.name, text);
  }
  function commitDraft(d: VarDraft, raw: string) {
    const text = raw.trim();
    if (varNameProblem(text, names)) return patchDraft(d.key, { name: raw, touched: true });
    const mode = d.mode === "ai" && aiFull ? "hand" : d.mode;
    setSeries({ vars: [...vars, { name: text, mode, instruction: mode === "ai" ? d.instruction : "", unique: mode === "ai" && d.unique }] });
    setDrafts((ds) => ds.filter((x) => x.key !== d.key));
  }
  function addDraft() {
    if (full) return;
    setWhy(null);
    setDrafts((ds) => [...ds, { key: Date.now(), name: "", mode: aiFull ? "hand" : "ai", instruction: "", unique: false, touched: false }]);
  }

  const { order } = aiVarOrder(series);
  const hand = handVars(series);
  return (
    <section className="flex flex-col gap-2.5 rounded-md border border-primary px-3 py-2.5 text-xs" aria-label="変数">
      <p className="text-[13px] font-bold">
        <Term k="variable">変数</Term>
      </p>
      <p className="leading-[1.7] text-muted">本文や絵の説明に {"{商品}"} のように書くと、そこに投稿ごとの言葉が入ります。書いた場所は、名前の横の札に出ます。</p>
      {vars.length === 0 && drafts.length === 0 && <p className="text-muted">まだありません。本文に {"{商品}"} のように書くか、下の「＋ 変数を追加」で追加してください。</p>}
      {vars.map((v) => {
        const e = edits[v.name];
        const nameText = e?.text ?? v.name;
        const nameError = e && (e.touched || showErrors) && nameText.trim() !== v.name ? varNameProblem(nameText, names.filter((n) => n !== v.name)) : null;
        return (
          <VarCard
            key={v.name}
            nameText={nameText}
            nameError={nameError}
            onNameText={(t) => setEdits((o) => ({ ...o, [v.name]: { text: t, touched: o[v.name]?.touched ?? false } }))}
            onNameCommit={(t) => commitName(v, t)}
            places={varPlaces(v.name, texts)}
            v={v}
            others={names.filter((n) => n !== v.name)}
            example={vars.find((o) => o.name !== v.name && !varRefs(o.instruction).includes(v.name))?.name}
            problem={varProblem(series, v.name)}
            onMode={(mode) => (mode === "ai" && v.mode !== "ai" && aiFull ? setWhy(`AI が考える変数は ${MAX_AI_VARS} 個までです。`) : update(v.name, mode === "ai" ? { mode } : { mode, instruction: "", unique: false }))}
            onPatch={(patch) => update(v.name, patch)}
            onDelete={() => (setSeries({ vars: vars.filter((o) => o.name !== v.name) }), dropEdit(v.name))}
          />
        );
      })}
      {drafts.map((d) => {
        const nameError = d.touched || showErrors ? varNameProblem(d.name, names) : null;
        const refs = varRefs(d.instruction);
        const missing = refs.find((n) => !names.includes(n));
        return (
          <VarCard
            key={`draft-${d.key}`}
            autoFocus
            nameText={d.name}
            nameError={nameError}
            onNameText={(t) => patchDraft(d.key, { name: t })}
            onNameCommit={(t) => commitDraft(d, t)}
            places={[]}
            v={{ name: d.name.trim(), mode: d.mode, instruction: d.instruction, unique: d.unique }}
            others={names}
            problem={missing ? `{${missing}} という変数はありません。変数を追加するか、指示から削除してください。` : null}
            onMode={(mode) => (mode === "ai" && aiFull ? setWhy(`AI が考える変数は ${MAX_AI_VARS} 個までです。`) : patchDraft(d.key, mode === "ai" ? { mode } : { mode, instruction: "", unique: false }))}
            onPatch={(patch) => patchDraft(d.key, patch)}
            onDelete={() => setDrafts((ds) => ds.filter((x) => x.key !== d.key))}
            isNew
          />
        );
      })}
      {full ? (
        <span className="text-muted">変数は {MAX_FORMAT_VARS} 個までです。</span>
      ) : (
        <Button type="button" size="sm" variant="secondary" onClick={addDraft} className="self-start">
          ＋ 変数を追加
        </Button>
      )}
      {why && <span className="font-semibold text-danger">{why}</span>}
      {(order.length > 0 || hand.length > 0) && (
        <p className="border-t border-line pt-2 text-muted">
          {order.length > 0 && (
            <>
              AI は、<b className="text-fg">{order.join("、")}</b>の順に考えます。
            </>
          )}
          {hand.length > 0 && (
            <>
              自分で入れる変数は、<b className="text-fg">{hand.map((v) => v.name).join("・")}</b>です。
            </>
          )}
        </p>
      )}
      {/* 本文に AI の変数がないシリーズは、本文が毎回同じ（X に自動で送れない。2026-11-20 PM の指示） */}
      {fixedBodySeries(texts.body, series) && (
        <p className="font-semibold leading-[1.7] text-signal">● このフォーマットは、本文が毎回同じになります。X は同じ文を続けて送れないので、自動投稿では X を選べません。</p>
      )}
    </section>
  );
}

// 変数のカード 1 枚（決めた変数と、追加したばかりのカードの両方）
function VarCard({
  v,
  nameText,
  nameError,
  onNameText,
  onNameCommit,
  places,
  others,
  example,
  problem,
  onMode,
  onPatch,
  onDelete,
  isNew = false,
  autoFocus = false,
}: {
  v: FormatVar;
  nameText: string;
  nameError: string | null;
  onNameText: (t: string) => void;
  onNameCommit: (text: string) => void;
  places: VarPlace[];
  others: string[];
  // 指示の例に出す変数（その変数の指示に、この変数の名前が入っていないもの。例のとおりに書いて、おたがいのエラーにならないように）
  example?: string;
  problem: string | null;
  onMode: (m: VarMode) => void;
  onPatch: (p: Partial<FormatVar>) => void;
  onDelete: () => void;
  isNew?: boolean;
  autoFocus?: boolean;
}) {
  const id = useId();
  const instructionRef = useRef<HTMLTextAreaElement>(null);
  const shown = nameText.trim() && !/[{}]/.test(nameText) ? nameText.trim() : "作品名";
  function insertRef(token: string) {
    const { next, caret } = insertAt(instructionRef.current, v.instruction, token);
    if ([...next].length > MAX_SERIES_INSTRUCTION) return;
    onPatch({ instruction: next });
    requestAnimationFrame(() => {
      instructionRef.current?.focus();
      instructionRef.current?.setSelectionRange(caret, caret);
    });
  }
  return (
    <div data-var-error={nameError ? "" : undefined} className="flex flex-col gap-2 rounded-md border border-line bg-bg px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <label htmlFor={`${id}-name`} className="font-bold">
          変数の名前
        </label>
        {places.includes("body") && <Badge tone="info">本文</Badge>}
        {places.includes("image") && <Badge tone="success">画像</Badge>}
        {!isNew && places.length === 0 && <Badge>投稿に出ない</Badge>}
        {/* 本文や画像に書いてある変数は、そこから {名前} を消すとなくなる（ここで消しても書いてあれば戻る） */}
        {(isNew || places.length === 0) && (
          <Button type="button" variant="secondary" size="sm" onClick={onDelete} className="ml-auto">
            削除する
          </Button>
        )}
      </div>
      {/* 本文に出ず、画像にだけ使う変数（クイズの答えなど）。止めずに注意だけ出す（2026-12-05 通しの確認 4-6） */}
      {places.includes("image") && !places.includes("body") && (
        <span className="font-semibold leading-[1.7] text-signal">● 本文には書いていない変数です。画像に入るので、本文で隠した答えが画像から伝わることがあります。</span>
      )}
      <div className="flex flex-col gap-1">
        <Input
          id={`${id}-name`}
          autoFocus={autoFocus}
          value={nameText}
          maxLength={20}
          invalid={!!nameError}
          aria-describedby={`${id}-name-note`}
          onChange={(e) => onNameText(e.target.value)}
          onBlur={(e) => onNameCommit(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            onNameCommit(e.currentTarget.value);
          }}
          placeholder="例: 作品名"
          className="w-48 py-2 text-sm max-sm:w-full"
        />
        <span id={`${id}-name-note`} className={nameError ? "font-semibold text-danger" : "text-muted"}>
          {nameError ?? `本文や絵の説明に {${shown}} と書くと、そこに言葉が入ります。`}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Choice on={v.mode === "ai"} onClick={() => onMode("ai")}>
          毎回 AI が考える
        </Choice>
        <Choice on={v.mode === "hand"} onClick={() => onMode("hand")}>
          投稿をつくるときに自分で入れる
        </Choice>
      </div>
      {v.mode === "ai" ? (
        <>
          <label className="flex flex-col gap-1">
            <span className="font-bold">AI への指示</span>
            <Textarea
              ref={instructionRef}
              value={v.instruction}
              maxLength={MAX_SERIES_INSTRUCTION}
              rows={2}
              invalid={!!problem}
              onChange={(e) => onPatch({ instruction: e.target.value })}
              placeholder={places.length === 0 ? "例: だれでも知っている映画を 1 つ" : "例: {映画}を連想できる言葉を 5 つ。「・」でつなぐ"}
              className="min-h-[3.75rem] py-2 text-sm [field-sizing:content]"
            />
          </label>
          {problem && <span className="font-semibold text-danger">{problem}</span>}
          {/* ほかの変数を指示に入れられることを、その場の名前で 1 行とチップで（2026-12-04 オーナーの指示。変数が 1 つだけなら出さない） */}
          {others.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-muted">ほかの変数は、{`{${example ?? others[0]}}`} のように書くと指示に使えます。指示に書いた変数を先に決めてから、AI がこの変数を考えます。</span>
              <div className="flex flex-wrap items-center gap-1.5 text-muted">
                押すと指示に入ります
                {others.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insertRef(`{${n}}`)}
                    className="rounded-full border border-border bg-surface px-2 py-0.5 text-xs text-fg hover:border-primary"
                  >
                    {`{${n}}`}
                  </button>
                ))}
              </div>
            </div>
          )}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={v.unique} onChange={(e) => onPatch({ unique: e.target.checked })} className="accent-[var(--primary)]" />
            <span>前の投稿と同じ言葉にならないようにする</span>
          </label>
        </>
      ) : (
        <span className="leading-[1.7] text-muted">投稿をつくるとき、この変数を入れる欄が出ます。自動投稿では、「自動投稿」の設定で入れ方を選びます。</span>
      )}
      {v.mode === "hand" && places.length === 0 && (
        <span className="leading-[1.7] text-muted">本文か絵の説明に {`{${shown}}`} と書くと使えます。書かないまま保存すると、この変数は消えます。</span>
      )}
      {/* どこにも書いていない AI の変数: 重ならない目印として使うとき（チェックあり）と、まだ本文に書いていないとき（2026-12-04 ja-copy-reviewer） */}
      {places.length === 0 && v.mode === "ai" && (
        <span className="leading-[1.7] text-muted">
          {v.unique ? "投稿には出ません。前の投稿と同じ言葉を選ばないために、AI が見る言葉です。ほかの変数の指示にも使えます。" : `本文か絵の説明に {${shown}} と書くと、投稿に入ります。ほかの変数の指示にも使えます。`}
        </span>
      )}
    </div>
  );
}

// 本文の下に並べる、押すと {名前} を入れるチップ
export function VarChips({ series, onInsert }: { series: FormatSeries; onInsert: (token: string) => void }) {
  if (!series.vars.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
      押すと、その変数を本文に入れます
      {series.vars.map((v) => (
        <button
          key={v.name}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsert(`{${v.name}}`)}
          className="rounded-full border border-border bg-surface px-2 py-0.5 text-xs text-fg hover:border-primary"
        >
          {`{${v.name}}`}
        </button>
      ))}
    </div>
  );
}

// textarea のカーソルの位置に差し込む（選んでいる文字は置きかえる）
export function insertAt(el: HTMLTextAreaElement | null, current: string, token: string): { next: string; caret: number } {
  const start = el?.selectionStart ?? current.length;
  const end = el?.selectionEnd ?? current.length;
  return { next: current.slice(0, start) + token + current.slice(end), caret: start + token.length };
}
