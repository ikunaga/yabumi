"use client";

import { AiName } from "@/components/ui/ai-name";
import { Hato } from "@/components/ui/hato";
import { callAction } from "@/lib/client-errors";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { draftAfterFailure } from "@/lib/chat/draft";
import { AiThinking } from "@/components/ui/ai-thinking";
import { Button } from "@/components/ui/button";
import { VoiceInputButton } from "@/components/ui/voice-input";
import { ErrorBanner } from "@/components/ui/feedback";
import { sendCoachMessage } from "@/lib/ai/plan-coach-actions";
import type { AssistantContent, StoredMessage } from "@/lib/ai/plan-coach";
import { sectionLabel } from "@/lib/ai/plan-coach-prompt";
import { describeSection } from "@/lib/plan/describe";
import type { CoachSectionKey, CoachValue, ProductValue } from "@/lib/ai/plan-coach-schema";
import type { PlanData, SectionKey, SectionValue } from "@/lib/plan/schema";
import { PRODUCT_TYPE_DEFS } from "@/lib/projects/product-types";

type Input =
  | { kind: "start"; focus: SectionKey | null }
  | { kind: "text"; text: string }
  | { kind: "focus"; focus: SectionKey }
  | { kind: "adopt"; messageId: string; optionIndex: number; picks?: number[] };

// アカウント設計を AI と話しながら進める画面
export function PlanCoachChat({
  projectId,
  threadId: initialThreadId,
  messages,
  initialFocus,
  aiBlocked = false,
}: {
  projectId: string;
  threadId: string | null;
  messages: StoredMessage[];
  // 設計の画面の「AI と考える」から来たときのセクション
  initialFocus: SectionKey | null;
  // AI を使える量を使い切っている（送る・始める・選ぶを押せない。上の帯で知らせる）
  aiBlocked?: boolean;
}) {
  const router = useRouter();
  const [threadId, setThreadId] = useState(initialThreadId);
  const [text, setText] = useState("");
  const [sentText, setSentText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const locked = pending || aiBlocked;
  const startedFocus = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  function send(input: Input, opts: { newThread?: boolean } = {}) {
    setError(null);
    setSentText(input.kind === "text" ? input.text : null);
    // 送った文は会話に出るので、入力欄はすぐ空にする（返事を待つ間に同じ文が残らないように）。送れなかったら戻す（4.35）
    const restore = () => {
      if (input.kind === "text") setText((cur) => draftAfterFailure(input.text, cur));
    };
    if (input.kind === "text") setText("");
    startTransition(async () => {
      const r = await callAction(() => sendCoachMessage(projectId, opts.newThread ? null : threadId, input));
      if (!r.ok) {
        setError(r.failure.message);
        setSentText(null);
        restore();
        return;
      }
      const res = r.value;
      if (res.threadId) setThreadId(res.threadId);
      if (!res.ok) {
        setError(res.message ?? "うまくいきませんでした。");
        restore();
      }
      setSentText(null);
      router.refresh();
    });
  }

  // 設計の画面の「AI と考える」から来たら、そのセクションの相談を始める（1 回だけ）
  useEffect(() => {
    if (!initialFocus || startedFocus.current || aiBlocked) return;
    startedFocus.current = true;
    router.replace(`/projects/${projectId}/plan/chat`, { scroll: false });
    send(threadId ? { kind: "focus", focus: initialFocus } : { kind: "start", focus: initialFocus });
    // 最初の 1 回だけ動かす
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, pending]);

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const visible = messages.filter((m) => !(m.role === "user" && m.content.kind === "start"));

  function submitText() {
    const t = text.trim();
    if (!t || locked) return;
    send({ kind: "text", text: t });
  }

  return (
    <div className="flex flex-col gap-4">
      {messages.length === 0 && !pending && (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-border bg-surface px-6 py-5 max-sm:px-4">
          <p className="text-[14px] leading-[1.8]">
            AI のふみが 1 つずつ質問します。答えにあわせて、案を 2〜3 個出します。長所・短所とおすすめの理由も付けます。選ぶか、変えたいところを伝えてください。選んだ案だけが、アカウントの方針に保存されます。
          </p>
          <Button disabled={aiBlocked} onClick={() => send({ kind: "start", focus: null })}>相談をはじめる</Button>
        </div>
      )}

      <ol className="flex flex-col gap-4" aria-live="polite">
        {visible.map((m) =>
          m.role === "assistant" ? (
            <AssistantBubble
              key={m.id}
              message={m}
              isLatest={m.id === lastAssistant?.id}
              hato={m.id === lastAssistant?.id && !pending}
              disabled={locked}
              onChoice={(c) => send({ kind: "text", text: c })}
              onAdopt={(i, picks) => send({ kind: "adopt", messageId: m.id, optionIndex: i, ...(picks ? { picks } : {}) })}
              onRevise={(title) => {
                setText(`案「${title}」の、ここを変えたい: `);
                inputRef.current?.focus();
              }}
            />
          ) : (
            <UserBubble key={m.id} message={m} />
          ),
        )}
        {pending && sentText && (
          <li className="flex justify-end">
            <p className="max-w-[80%] rounded-lg bg-primary-soft px-4 py-2.5 text-[14px] leading-[1.7] whitespace-pre-wrap">{sentText}</p>
          </li>
        )}
        {pending && (
          <li className="flex items-start gap-2.5">
            {/* 考えている間は、キャラクター（考える）をここに。返事が届いたら、いちばん新しい返事の横に移る */}
            <Hato mood="thinking" size={24} className="mt-1.5" />
            <AiThinking kind="chat" variant="chat" note="10〜30 秒ほどかかることがあります" />
          </li>
        )}
      </ol>
      <div ref={bottomRef} />

      {error && <ErrorBanner>{error}</ErrorBanner>}

      {(messages.length > 0 || pending) && (
        <div data-bottom-bar className="sticky bottom-0 z-[5] flex flex-col gap-2 bg-bg pt-3 pb-5 max-sm:bottom-[72px] max-sm:-mx-4 max-sm:border-t max-sm:border-border max-sm:bg-surface max-sm:px-4 max-sm:py-3">
          <label htmlFor="coach-input" className="sr-only">
            AI への返事
          </label>
          <textarea
            id="coach-input"
            ref={inputRef}
            rows={2}
            value={text}
            maxLength={2000}
            disabled={aiBlocked}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // 日本語の変換を確定する Enter と区別するため、送るのは ⌘/Ctrl + Enter
              // 変換中（isComposing）は送らない。変換中に入力欄を空にすると、確定した文がまた入ってしまう
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submitText();
              }
            }}
            placeholder={aiBlocked ? "AI を使える量が戻ったら、また書けます" : "自由に答えても大丈夫です（⌘ / Ctrl + Enter で送る）"}
            className="w-full resize-none rounded-md border border-input bg-surface px-3.5 py-2.5 text-[14px] outline-none focus:border-primary focus:shadow-[0_0_0_1px_var(--primary)] max-sm:text-[16px]"
          />
          <div className="flex flex-wrap items-center gap-3">
            <VoiceInputButton target={inputRef} label="返事" onChange={setText} />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={locked}
              onClick={() => send({ kind: "start", focus: null }, { newThread: true })}
            >
              最初から相談する
            </Button>
            <span className="text-xs text-muted">決まったアカウントの方針は残ります。</span>
            <Button className="ml-auto" size="sm" disabled={locked || !text.trim()} onClick={submitText}>
              送る
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function UserBubble({ message }: { message: Extract<StoredMessage, { role: "user" }> }) {
  const c = message.content;
  if (c.kind === "adopt") {
    return (
      <li className="text-center text-sm text-success">
        ✓ 「{sectionLabel(c.section)}」に{c.tags ? ` ${c.tags.map((t) => `#${t}`).join(" ")} を選びました` : `案「${c.title}」を採用しました`}
      </li>
    );
  }
  if (c.kind === "focus") {
    return <li className="text-center text-sm text-muted">「{sectionLabel(c.focus)}」を考えたい</li>;
  }
  if (c.kind !== "text") return null;
  return (
    <li className="flex justify-end">
      <p className="max-w-[80%] rounded-lg bg-primary-soft px-4 py-2.5 text-[14px] leading-[1.7] whitespace-pre-wrap">{c.text}</p>
    </li>
  );
}

function AssistantBubble({
  message,
  isLatest,
  hato,
  disabled,
  onChoice,
  onAdopt,
  onRevise,
}: {
  message: Extract<StoredMessage, { role: "assistant" }>;
  isLatest: boolean;
  // キャラクターを出すのは、いちばん新しい返事だけ（1 つの画面に 1 か所）
  hato: boolean;
  disabled: boolean;
  onChoice: (choice: string) => void;
  onAdopt: (index: number, picks?: number[]) => void;
  onRevise: (title: string) => void;
}) {
  const c: AssistantContent = message.content;
  return (
    <li className="flex flex-col gap-3">
      <div className="max-w-[88%] rounded-lg border border-border bg-surface px-4 py-3 max-sm:max-w-full">
        <AiName hato={hato} />
        <p className="text-[14px] leading-[1.8] whitespace-pre-wrap">{c.message}</p>
      </div>
      {c.proposal && <ProposalCard content={c} disabled={disabled} onAdopt={onAdopt} onRevise={onRevise} />}
      {isLatest && c.choices.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {c.choices.map((choice) => (
            <button
              key={choice}
              type="button"
              disabled={disabled}
              onClick={() => onChoice(choice)}
              className="rounded-full border border-primary px-3.5 py-1.5 text-sm font-semibold text-primary hover:bg-primary-soft disabled:opacity-40"
            >
              {choice}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

function ProposalCard({
  content,
  disabled,
  onAdopt,
  onRevise,
}: {
  content: AssistantContent;
  disabled: boolean;
  onAdopt: (index: number, picks?: number[]) => void;
  onRevise: (title: string) => void;
}) {
  const p = content.proposal!;
  const adopted = content.adopted ?? null;
  const isHashtags = p.section === "hashtags";
  // ハッシュタグの案は、候補ごとに使うかどうかを選ぶ（初めは全部に印）。案の番号 → 外した候補の番号
  const [unpicked, setUnpicked] = useState<Record<number, number[]>>({});
  const picksOf = (i: number) => (p.options[i].value as PlanData["hashtags"]).items.map((_, j) => j).filter((j) => !(unpicked[i] ?? []).includes(j));
  const toggle = (i: number, j: number) => setUnpicked((u) => ({ ...u, [i]: (u[i] ?? []).includes(j) ? (u[i] ?? []).filter((x) => x !== j) : [...(u[i] ?? []), j] }));
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface2 p-4 max-sm:p-3" aria-label={`${sectionLabel(p.section)}の AI の案`}>
      <p className="flex items-center gap-2 text-sm">
        <span className="rounded-full bg-primary-soft px-2.5 py-1 text-xs font-bold text-primary">AI の案</span>
        <b>{sectionLabel(p.section)}</b>
        <span className="text-xs text-muted">{isHashtags ? "印を付けたタグだけがアカウントの方針に保存されます" : "選んだ案だけがアカウントの方針に保存されます"}</span>
      </p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3">
        {p.options.map((o, i) => {
          const isRec = i === p.recommended;
          const isAdopted = adopted === i;
          return (
            <article key={i} className={`flex flex-col gap-2.5 rounded-lg border bg-surface p-4 text-sm ${isAdopted || (adopted === null && isRec) ? "border-primary" : "border-border"}`}>
              <header className="flex flex-wrap items-center gap-2">
                <h3 className="text-[15px] font-bold">{o.title}</h3>
                {isRec && <span className="text-xs font-bold text-primary">おすすめ</span>}
              </header>
              {o.summary && <p className="leading-[1.7]">{o.summary}</p>}
              {isHashtags ? (
                <HashtagPicks
                  items={(o.value as PlanData["hashtags"]).items}
                  // 採用したあとは、選んだ候補だけに印（前の版の採用は全部）
                  picked={isAdopted ? (content.adoptedPicks ?? (o.value as PlanData["hashtags"]).items.map((_, j) => j)) : adopted === null ? picksOf(i) : []}
                  readOnly={adopted !== null}
                  disabled={disabled}
                  onToggle={(j) => toggle(i, j)}
                  name={`${content.proposal!.section}-${i}`}
                />
              ) : (
              <dl className="flex flex-col gap-1.5 border-t border-line pt-2.5">
                {describeCoachValue(p.section, o.value).map((row) => (
                  <div key={row.label}>
                    <dt className="text-xs text-muted">{row.label}</dt>
                    <dd className="leading-[1.7] whitespace-pre-wrap">{row.text}</dd>
                  </div>
                ))}
              </dl>
              )}
              {(o.pros.length > 0 || o.cons.length > 0) && (
                <div className="grid grid-cols-2 gap-2 border-t border-line pt-2.5 text-xs leading-[1.7] max-sm:grid-cols-1">
                  <div>
                    <p className="font-bold text-success">長所</p>
                    <ul>{o.pros.map((x) => <li key={x}>・{x}</li>)}</ul>
                  </div>
                  <div>
                    <p className="font-bold text-muted">短所</p>
                    <ul>{o.cons.map((x) => <li key={x}>・{x}</li>)}</ul>
                  </div>
                </div>
              )}
              <div className="mt-auto pt-1">
                {isAdopted ? (
                  <p className="font-bold text-success">✓ 採用しました</p>
                ) : (
                  <Button
                    size="sm"
                    variant={isRec ? "primary" : "secondary"}
                    disabled={disabled || (isHashtags && picksOf(i).length === 0)}
                    onClick={() => (isHashtags ? onAdopt(i, picksOf(i)) : onAdopt(i))}
                    className="w-full"
                  >
                    {isHashtags ? `印を付けた ${picksOf(i).length} 個にする` : "この案にする"}
                  </Button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {p.reason && (
        <p className="text-sm leading-[1.7]">
          <span className="font-bold text-primary">おすすめの理由: </span>
          {p.reason}
        </p>
      )}
      {adopted === null && (
        <div className="flex flex-wrap gap-2">
          {p.options.map((o) => (
            <Button key={o.title} type="button" variant="secondary" size="sm" disabled={disabled} onClick={() => onRevise(o.title)} className="max-w-full max-sm:h-auto max-sm:min-h-8 max-sm:py-1.5 max-sm:whitespace-normal">
              「{o.title}」を変えたい
            </Button>
          ))}
        </div>
      )}
      {adopted !== null && (
        <p className="text-xs text-muted">
          保存した中身は、「アカウントの方針」の画面でいつでも手で編集できます。
        </p>
      )}
    </section>
  );
}

// ハッシュタグの候補。候補ごとに、どんな人が見ているか・付けるときと、使うかどうかの印
function HashtagPicks({
  items,
  picked,
  readOnly,
  disabled,
  onToggle,
  name,
}: {
  items: PlanData["hashtags"]["items"];
  picked: number[];
  readOnly: boolean;
  disabled: boolean;
  onToggle: (index: number) => void;
  name: string;
}) {
  return (
    <fieldset className="flex flex-col gap-2 border-t border-line pt-2.5">
      <legend className="sr-only">使うハッシュタグ</legend>
      {!readOnly && <p className="text-xs text-muted">使うものに印を付けてください。投稿には、ネタに合うものだけが付きます。</p>}
      {items.map((t, j) => {
        const on = picked.includes(j);
        const id = `${name}-tag-${j}`;
        return (
          <label key={t.tag} htmlFor={id} className={`flex gap-2.5 rounded-md border px-3 py-2 ${on ? "border-primary bg-primary-soft" : "border-line"} ${readOnly ? "" : "cursor-pointer"}`}>
            <input id={id} type="checkbox" checked={on} disabled={readOnly || disabled} onChange={() => onToggle(j)} className="mt-1 size-4 shrink-0 accent-[var(--primary)]" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <b className="break-all">#{t.tag}</b>
              {t.why && <span className="leading-[1.7]">{t.why}</span>}
              {t.when && <span className="text-xs leading-[1.7] text-muted">付けるとき: {t.when}</span>}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

// 案の中身を表の行にする。「何を宣伝するか」はプロジェクトの種類、ほかはアカウント設計のセクション
function describeCoachValue(section: CoachSectionKey, value: CoachValue): { label: string; text: string }[] {
  if (section === "product") {
    const def = PRODUCT_TYPE_DEFS[(value as ProductValue).productType];
    return [
      { label: "宣伝するもの", text: def.label },
      { label: "どんなものか", text: `${def.description}（例: ${def.examples}）` },
    ];
  }
  return describeSection(section, value as SectionValue<SectionKey>);
}
