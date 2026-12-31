"use client";

import { callAction } from "@/lib/client-errors";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { AiThinking } from "@/components/ui/ai-thinking";
import { Hato } from "@/components/ui/hato";
import { AiName } from "@/components/ui/ai-name";
import { Button, ButtonLink } from "@/components/ui/button";
import { VoiceInputButton } from "@/components/ui/voice-input";
import { ErrorBanner } from "@/components/ui/feedback";
import { Term } from "@/components/ui/term";
import { sendConsultMessage } from "@/lib/ai/consult-actions";
import { REPLY_FAILED_MESSAGE } from "@/lib/ai/consult-reply";
import type { ConsultAssistantContent, ConsultMessage, ConsultTopic } from "@/lib/ai/consult";
import { ROADMAP_STEPS, reviewHeadingOf, roadmapStepOf, type ActionBody, type ActionKind, type ConsultOption, type LegacyConsultAction } from "@/lib/ai/consult-schema";
import { CONSULT_TOPIC_META, listedConsultTopics } from "@/lib/ai/consult-topics";
import { sectionLabel } from "@/lib/ai/plan-coach-prompt";
import { KPIS } from "@/lib/metrics/kpis";
import { describeSection } from "@/lib/plan/describe";
import { formatValue, kpiLabel } from "@/lib/roadmap/schema";
import { SNS, checkTarget, type SnsKey } from "@/lib/sns";
import { formatGoalValueWithUnit, goalMetricScreenLabel } from "@/lib/ai/consult-goals";
import type { ProposalKind } from "@/lib/ai/consult-schema";
import { useCloseThread } from "./close-thread";
import { StyleNotice } from "@/components/posts/style-notice";
import { draftAfterFailure } from "@/lib/chat/draft";

type Input = { kind: "start"; topic: ConsultTopic; itemId?: string; goalId?: string } | { kind: "text"; text: string } | { kind: "adopt"; messageId: string; actionIndex: number };

const TOPIC_BUTTONS = listedConsultTopics().map((topic) => ({ topic, label: CONSULT_TOPIC_META[topic].button }));

const KIND_LABEL: Record<ActionKind | ProposalKind, ReactNode> = {
  plan_section: "アカウントの方針の編集",
  goal_plan: (
    <>
      最終の目標（<Term k="kgi" />）と中間の目標
    </>
  ),
  goal_keep: "いまの目標を続ける",
  goal_kpis: (
    <>
      毎週の目標（<Term k="kpi" />）
    </>
  ),
  goal_actions: "投稿の週の本数",
  action_targets: "投稿の週の本数",
  next_milestone: "次の 1 か月の目標と週の本数",
  milestone: "次の 1 か月の目標と週の本数",
  goal_revise: "目標の見直し",
  revise_goal: "目標の見直し",
  kgi: (
    <>
      最終の目標（<Term k="kgi" />）
    </>
  ),
  kpi_targets: (
    <>
      毎週の目標（<Term k="kpi" />）
    </>
  ),
  goal: (
    <>
      目標（<Term k="kgi" />）と週の目標
    </>
  ),
  roadmap_items: "ロードマップのタスク",
  post_draft: "投稿の下書き",
};

// AI と相談（F09、docs/architecture.md の 4.23）の会話の画面
export function ConsultChat({
  projectId,
  threadId: initialThreadId,
  messages,
  initialTopic,
  initialItemId = null,
  initialGoalId = null,
  closed = false,
  replying = false,
  failed = false,
  aiBlocked = false,
}: {
  projectId: string;
  threadId: string | null;
  messages: ConsultMessage[];
  // ロードマップの「AI と作る」などから来たときの相談
  initialTopic: ConsultTopic | null;
  // 振り返りのタスクから来たときの、そのタスク（相談を終えたら済みにする）
  initialItemId?: string | null;
  // 目標の振り返り（概要の帯から）の、その目標。本人の active で期限が来た・届いたかは、送るときにサーバーが確かめる
  initialGoalId?: string | null;
  // 済んだ会話: 読むだけ（送る・採用する・選ぶは出さない）
  closed?: boolean;
  // サーバーが返事を作っている（送ったあと after() で作る。画面を離れて戻ったときも、ここで待つ）
  replying?: boolean;
  // 最後の返事を作れなかった
  failed?: boolean;
  // AI の枠を使い切っている（送る・選ぶ・入口を押せない。読むことはできる。上の帯で知らせる）
  aiBlocked?: boolean;
}) {
  const router = useRouter();
  const [threadId, setThreadId] = useState(initialThreadId);
  const [text, setText] = useState("");
  const [sentText, setSentText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const started = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const closer = useCloseThread(projectId, threadId);
  // AI が区切った返事で「もう少し相談する」を押したか（押した返事の id）
  const [continuedId, setContinuedId] = useState<string | null>(null);
  // 送って受け付けられたときの発言の数。読み直しで返事（か作れなかった印）が届くまで「考えています」を出す
  const [awaitFrom, setAwaitFrom] = useState<number | null>(null);
  const awaitDone = awaitFrom !== null && (messages.length >= awaitFrom + 2 || (failed && !replying && messages.length >= awaitFrom + 1));
  const awaiting = awaitFrom !== null && !awaitDone;
  const waiting = pending || replying || awaiting;
  // 押せないとき（返事を待っている・AI の枠を使い切っている）
  const locked = waiting || aiBlocked;

  // 返事を待つ間は、3 秒ごとに読み直す（保存された返事を出す）
  useEffect(() => {
    if (!replying && !awaiting) return;
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [replying, awaiting, router]);

  function send(input: Input) {
    setError(null);
    // 返事を待つ間も、何を頼んだかが見えるように、利用者の発言を先に吹き出しで出す（入口のボタンから始めたときも）
    setSentText(input.kind === "text" ? input.text : input.kind === "start" ? CONSULT_TOPIC_META[input.topic].button : null);
    // 送った文は会話に出るので、入力欄はすぐ空にする（返事を待つ間に同じ文が残らないように）。
    // 送れなかったら戻す（古い画面・通信が切れているときは、その理由を出す。4.35）
    const restore = () => {
      if (input.kind === "text") setText((cur) => draftAfterFailure(input.text, cur));
    };
    if (input.kind === "text") setText("");
    startTransition(async () => {
      const r = await callAction(() => sendConsultMessage(projectId, input.kind === "start" ? null : threadId, input));
      if (!r.ok) {
        setError(r.failure.message);
        setSentText(null);
        restore();
        return;
      }
      const res = r.value;
      if (res.redirect) {
        router.push(res.redirect);
        return;
      }
      if (res.threadId && res.threadId !== threadId) {
        setThreadId(res.threadId);
        router.replace(`/projects/${projectId}/consult/${res.threadId}`, { scroll: false });
      }
      if (res.ok) {
        if (res.replying) setAwaitFrom(input.kind === "start" ? 0 : messages.length);
      } else {
        setError(res.message ?? "うまくいきませんでした。");
        restore();
      }
      setSentText(null);
      router.refresh();
    });
  }

  // ロードマップの画面などから来たら、その相談を始める（1 回だけ）
  useEffect(() => {
    if (!initialTopic || started.current || aiBlocked) return;
    started.current = true;
    send({ kind: "start", topic: initialTopic, ...(initialItemId ? { itemId: initialItemId } : {}), ...(initialGoalId ? { goalId: initialGoalId } : {}) });
    // 最初の 1 回だけ動かす
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, waiting]);

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  // 入口（案の見出しを出し分ける）。入口のボタンから始めた会話は最初の発言、まだ返事がないときは渡された入口
  const first = messages[0];
  const topic = first?.role === "user" && first.content.kind === "start" ? first.content.topic : initialTopic;
  // 最後の返事が AI の区切りなら、入力欄の代わりに「これで終わる」「もう少し相談する」を出す
  const last = messages[messages.length - 1];
  const wrapUp = !closed && !waiting && last?.role === "assistant" && last.content.wrapUp && continuedId !== last.id ? last : null;

  useEffect(() => {
    if (continuedId) inputRef.current?.focus();
  }, [continuedId]);

  function submitText() {
    const t = text.trim();
    if (!t || locked) return;
    send({ kind: "text", text: t });
  }

  return (
    <div className="flex flex-col gap-4">
      {messages.length === 0 && !waiting && (
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface px-6 py-5 max-sm:px-4">
          <p className="text-[14px] leading-[1.8]">
            運用の悩みを相談できます。AI のふみが、アカウントの方針・最近の投稿と数字・目標と週ごとのタスクを見ます。そのうえで、案を 2〜3 個出します。「これにする」を押した案だけを追加します。追加する先は、アカウントの方針や、目標と週ごとのタスクです。
          </p>
          <div className="flex flex-wrap gap-2">
            {TOPIC_BUTTONS.map((t) => (
              <button
                key={t.topic}
                type="button"
                disabled={aiBlocked}
                onClick={() => send({ kind: "start", topic: t.topic })}
                className="rounded-full border border-primary px-3.5 py-1.5 text-sm font-semibold text-primary hover:bg-primary-soft disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted">下の欄に、自由に書いて相談することもできます。</p>
        </div>
      )}

      <ol className="flex flex-col gap-4" aria-live="polite">
        {messages.map((m) =>
          m.role === "assistant" ? (
            <AssistantBubble
              key={m.id}
              message={m}
              isLatest={m.id === lastAssistant?.id}
              hato={m.id === lastAssistant?.id && !waiting}
              topic={topic}
              readOnly={closed}
              disabled={locked || closer.pending}
              onChoice={(c) => send({ kind: "text", text: c })}
              onAdopt={(i) => send({ kind: "adopt", messageId: m.id, actionIndex: i })}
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
        {waiting && (
          <li className="flex items-start gap-2.5">
            {/* 考えている間は、キャラクター（考える）をここに。返事が届いたら、いちばん新しい返事の横に移る */}
            <Hato mood="thinking" size={24} className="mt-1.5" />
            <AiThinking kind="chat" variant="chat" note="10〜30 秒ほどかかります。画面を離れても、返事は作り続けます。" />
          </li>
        )}
        {/* 返事を作れなかった（発言は残す。費用の予約は戻してある） */}
        {failed && !waiting && last?.role === "user" && (
          <li>
            <p className="text-[14px] leading-[1.7]">
              <span className="mr-1.5 font-bold text-signal">● 要確認</span>
              {REPLY_FAILED_MESSAGE}
            </p>
          </li>
        )}
      </ol>
      <div ref={bottomRef} />

      {error && <ErrorBanner>{error}</ErrorBanner>}
      {closer.error && <ErrorBanner>{closer.error}</ErrorBanner>}

      {closed ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-border bg-surface px-6 py-5 max-sm:px-4">
          <p className="text-[14px] leading-[1.8]">この相談は完了しました。続けるなら、新しい相談を始めてください。</p>
          <ButtonLink href={`/projects/${projectId}/consult/new`} size="sm">
            新しい相談
          </ButtonLink>
        </div>
      ) : wrapUp ? (
        <div data-bottom-bar className="sticky bottom-0 z-[5] flex flex-col gap-2.5 bg-bg pt-3 pb-5 max-sm:bottom-[72px] max-sm:-mx-4 max-sm:border-t max-sm:border-border max-sm:bg-surface max-sm:px-4 max-sm:py-3">
          {/* 終えると一覧に残るまとめ */}
          <p className="text-[13px] leading-[1.7] text-muted">まとめ: {wrapUp.content.wrapUp?.summary}</p>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button size="sm" disabled={closer.pending} onClick={closer.close}>
              これで終わる
            </Button>
            <Button size="sm" variant="secondary" disabled={closer.pending} onClick={() => setContinuedId(wrapUp.id)}>
              もう少し相談する
            </Button>
          </div>
        </div>
      ) : (
        <div data-bottom-bar className="sticky bottom-0 z-[5] flex flex-col gap-2 bg-bg pt-3 pb-5 max-sm:bottom-[72px] max-sm:-mx-4 max-sm:border-t max-sm:border-border max-sm:bg-surface max-sm:px-4 max-sm:py-3">
          <label htmlFor="consult-input" className="sr-only">
            AI への相談
          </label>
          <textarea
            id="consult-input"
            ref={inputRef}
            rows={2}
            value={text}
            disabled={aiBlocked}
            maxLength={2000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // 日本語の変換を確定する Enter と区別するため、送るのは ⌘/Ctrl + Enter
              // 変換中（isComposing）は送らない。変換中に入力欄を空にすると、確定した文がまた入ってしまう
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submitText();
              }
            }}
            placeholder={aiBlocked ? "AI を使える量が戻ったら、また書けます" : "悩みや、聞きたいことを書いてください（⌘ / Ctrl + Enter で送る）"}
            className="w-full resize-none rounded-md border border-input bg-surface px-3.5 py-2.5 text-[14px] outline-none focus:border-primary focus:shadow-[0_0_0_1px_var(--primary)] max-sm:text-[16px]"
          />
          <div className="flex items-start gap-3">
            <VoiceInputButton className="flex-1" target={inputRef} label="相談" onChange={setText} />
            <Button className="ml-auto" size="sm" disabled={locked || !text.trim()} onClick={submitText}>
              送る
            </Button>
          </div>
          {/* 返事を待つ間は送れない理由（確認役の指摘） */}
          {waiting && !aiBlocked && <p className="text-xs text-muted">返事が出たら、送れます。</p>}
        </div>
      )}
    </div>
  );
}

function UserBubble({ message }: { message: Extract<ConsultMessage, { role: "user" }> }) {
  const c = message.content;
  if (c.kind === "adopt") {
    return <li className="text-center text-sm text-success">✓ 案「{c.title}」を採用しました（{KIND_LABEL[c.actionKind]}）</li>;
  }
  const text = c.kind === "text" ? c.text : (CONSULT_TOPIC_META[c.topic]?.button ?? "");
  return (
    <li className="flex justify-end">
      <p className="max-w-[80%] rounded-lg bg-primary-soft px-4 py-2.5 text-[14px] leading-[1.7] whitespace-pre-wrap">{text}</p>
    </li>
  );
}

function AssistantBubble({
  message,
  isLatest,
  hato,
  topic,
  readOnly,
  disabled,
  onChoice,
  onAdopt,
  onRevise,
}: {
  message: Extract<ConsultMessage, { role: "assistant" }>;
  isLatest: boolean;
  // キャラクターを出すのは、いちばん新しい返事だけ（1 つの画面に 1 か所）
  hato: boolean;
  topic: ConsultTopic | null;
  readOnly: boolean;
  disabled: boolean;
  onChoice: (choice: string) => void;
  onAdopt: (index: number) => void;
  onRevise: (title: string) => void;
}) {
  const c: ConsultAssistantContent = message.content;
  const adopted = c.adopted ?? [];
  return (
    <li className="flex flex-col gap-3">
      <div className="max-w-[88%] rounded-lg border border-border bg-surface px-4 py-3 max-sm:max-w-full">
        <AiName hato={hato} />
        <p className="text-[14px] leading-[1.8] whitespace-pre-wrap">{c.message}</p>
      </div>
      {c.proposal && <ProposalCard content={c} isLatest={isLatest} topic={topic} readOnly={readOnly} disabled={disabled} onAdopt={onAdopt} onRevise={onRevise} />}
      {/* 前の形（2026-10-12 まで）の会話: 種類の違う提案が並び、それぞれ案は 1 つ */}
      {!c.proposal &&
        (c.actions ?? []).map((a, i) => <LegacyActionCard key={i} action={a} adopted={adopted.includes(i)} readOnly={readOnly} disabled={disabled} onAdopt={() => onAdopt(i)} />)}
      {isLatest && !readOnly && c.choices.length > 0 && (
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

function weekText(week: number): string {
  if (week === 0) return "今週";
  if (week === 1) return "来週";
  return `${week} 週後`;
}

// 1 つの項目についての 2〜3 個の案（アカウント設計の相棒と同じ見せ方）。選べるのは 1 つ
function ProposalCard({
  content,
  isLatest,
  topic,
  readOnly,
  disabled,
  onAdopt,
  onRevise,
}: {
  content: ConsultAssistantContent;
  isLatest: boolean;
  topic: ConsultTopic | null;
  readOnly: boolean;
  disabled: boolean;
  onAdopt: (index: number) => void;
  onRevise: (title: string) => void;
}) {
  const p = content.proposal!;
  const adopted = content.adopted?.[0] ?? null;
  const step = roadmapStepOf(p, topic);
  const reviewHeading = reviewHeadingOf(p, topic);
  const stepIndex = step ? ROADMAP_STEPS.findIndex((s) => s.key === step) : -1;
  const isDraft = p.kind === "post_draft";
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface2 p-4 max-sm:p-3" aria-label="AI の案">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-full bg-primary-soft px-2.5 py-1 text-xs font-bold text-primary">AI の案</span>
        {stepIndex >= 0 ? (
          <b>
            ロードマップづくり {stepIndex + 1} / {ROADMAP_STEPS.length} {ROADMAP_STEPS[stepIndex].label}
          </b>
        ) : reviewHeading ? (
          <b>{reviewHeading}</b>
        ) : (
          <b>{p.kind === "plan_section" && p.options[0]?.kind === "plan_section" ? `アカウントの方針: ${sectionLabel(p.options[0].section)}` : KIND_LABEL[p.kind]}</b>
        )}
        {!readOnly && <span className="text-xs text-muted">{isDraft ? "選んだ案を下書きにします" : "選んだ案だけが保存されます"}</span>}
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
              <div className="border-t border-line pt-2.5 leading-[1.7]">
                <ActionBodyView body={o} />
              </div>
              <ProsCons option={o} />
              <div className="mt-auto pt-1">
                {isAdopted ? (
                  <p className="font-bold text-success">✓ 採用しました</p>
                ) : adopted === null && !readOnly ? (
                  <Button size="sm" variant={isRec ? "primary" : "secondary"} disabled={disabled} onClick={() => onAdopt(i)} className="w-full">
                    {isDraft ? "この案を下書きにする" : "この案にする"}
                  </Button>
                ) : null}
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
      {adopted === null && isLatest && !readOnly && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {p.options.map((o) => (
              <Button key={o.title} type="button" variant="secondary" size="sm" disabled={disabled} onClick={() => onRevise(o.title)}>
                「{o.title}」を変えたい
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted">どれも合わなければ、下の欄に思っていることをそのまま書いてください。</p>
        </>
      )}
    </section>
  );
}

function ProsCons({ option: o }: { option: ConsultOption }) {
  if (o.pros.length === 0 && o.cons.length === 0) return null;
  return (
    <div className="grid grid-cols-2 gap-2 border-t border-line pt-2.5 text-xs leading-[1.7] max-sm:grid-cols-1">
      <div>
        <p className="font-bold text-success">長所</p>
        <ul>
          {o.pros.map((x) => (
            <li key={x}>・{x}</li>
          ))}
        </ul>
      </div>
      <div>
        <p className="font-bold text-muted">短所</p>
        <ul>
          {o.cons.map((x) => (
            <li key={x}>・{x}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function ActionBodyView({ body: a }: { body: ActionBody }) {
  switch (a.kind) {
    case "plan_section":
      return (
        <dl className="flex flex-col gap-1.5">
          {describeSection(a.section, a.value).map((row) => (
            <div key={row.label}>
              <dt className="text-xs text-muted">{row.label}</dt>
              <dd className="whitespace-pre-wrap">{row.text}</dd>
            </div>
          ))}
        </dl>
      );
    case "kgi":
    case "goal":
      return (
        <div className="flex flex-col gap-1">
          <p className="font-bold">{a.kgi.statement}</p>
          <p className="text-xs text-muted">
            {kpiLabel(a.kgi.kpi, a.kgi.sns)}を {formatValue(a.kgi.kpi, a.kgi.target)}、期限 {a.kgi.deadline}
          </p>
          {a.kind === "goal" && a.kpiTargets.length > 0 && <KpiTargetList targets={a.kpiTargets} />}
        </div>
      );
    case "kpi_targets":
      return <KpiTargetList targets={a.kpiTargets} />;
    case "goal_plan":
      return (
        <div className="flex flex-col gap-1.5">
          <p className="font-bold">{a.goal.statement}</p>
          <p className="text-xs text-muted">
            {a.goal.weeks} 週で、{goalMetricScreenLabel({ metric: a.goal.metric, action: a.goal.action, sns: a.goal.sns })}を {formatGoalValueWithUnit(a.goal.metric, a.goal.target)}
            {a.goal.provisional && "。仮の目標です"}
          </p>
          {a.milestones.some((m) => m !== null) && (
            <table className="text-xs">
              <caption className="sr-only">中間の目標（4 週ごと）</caption>
              <tbody>
                {a.milestones.map((m, i) => (
                  <tr key={i}>
                    <th scope="row" className="pr-3 text-left font-normal text-muted">
                      {i * 4 + 1}〜{Math.min((i + 1) * 4, a.goal.weeks)} 週目
                    </th>
                    <td className="num">{m === null ? "目標なし" : formatGoalValueWithUnit(a.goal.metric, m)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {a.weekly && <WeeklyList actions={a.weekly} />}
        </div>
      );
    case "goal_keep":
      return <p>いまの目標を、期限まで続けます（何も書き換えません）。</p>;
    case "goal_kpis":
      return (
        <ul className="text-xs">
          {a.kpis.map((k) => (
            <li key={`${k.metric}:${k.action ?? ""}:${k.sns ?? ""}`}>
              ・{goalMetricScreenLabel(k)}: 1 週に {formatGoalValueWithUnit(k.metric, k.per_week)}
            </li>
          ))}
        </ul>
      );
    case "goal_actions":
      return <WeeklyList actions={a.actions} />;
    case "next_milestone":
      return (
        <div className="flex flex-col gap-1 text-xs">
          <p>次の 4 週の目標: {a.target === null ? "なし" : <span className="num">{a.target.toLocaleString("ja-JP")}</span>}</p>
          {a.actions ? <WeeklyList actions={a.actions} /> : <p className="text-muted">週の本数は今のまま</p>}
        </div>
      );
    case "goal_revise":
      return (
        <ul className="text-xs">
          {a.statement && <li>・目標の文: {a.statement}</li>}
          {a.target !== null && (
            <li>
              ・目標の値: <span className="num">{a.target.toLocaleString("ja-JP")}</span>
            </li>
          )}
          {a.extendWeeks > 0 && <li>・期限を {a.extendWeeks} 週のばす</li>}
        </ul>
      );
    case "roadmap_items":
      return (
        <ul className="flex flex-col gap-1">
          {a.items.map((item, i) => (
            <li key={i}>
              <span className="mr-2 text-xs text-muted">{weekText(item.week)}</span>
              {item.title}
              {item.kpi && item.target !== null && <span className="ml-2 text-xs text-muted">（{kpiLabel(item.kpi, item.sns)} {formatValue(item.kpi, item.target)}）</span>}
            </li>
          ))}
        </ul>
      );
    case "post_draft":
      return (
        <div className="flex flex-col gap-1">
          {a.sns && <DraftLength sns={a.sns} text={a.text} />}
          <p className="line-clamp-8 whitespace-pre-wrap">{a.text}</p>
          <StyleNotice style={a.style} />
        </div>
      );
  }
}

// SNS を決めた下書きの字数。上限を超えていれば、何字超えたかを出す（縮め直させても超えたとき。下書きにしたあとで直せる）
function DraftLength({ sns, text }: { sns: SnsKey; text: string }) {
  const { length, maxLength } = checkTarget(sns, text);
  const over = maxLength !== null ? length - maxLength : 0;
  return (
    <p className="text-xs text-muted">
      {SNS[sns].label} 向け・{length.toLocaleString("ja-JP")}
      {maxLength !== null && ` / ${maxLength.toLocaleString("ja-JP")}`} 字
      {over > 0 && <span className="font-bold text-danger">（上限を {over.toLocaleString("ja-JP")} 字超えています。下書きにしたあと、投稿の画面で縮めてください）</span>}
    </p>
  );
}

function WeeklyList({ actions }: { actions: { sns: SnsKey | null; per_week: number }[] }) {
  return (
    <ul className="text-xs">
      {actions.map((x) => (
        <li key={x.sns ?? "all"}>
          ・{x.sns ? SNS[x.sns].label : "すべての SNS"}: 週 {x.per_week} 本
        </li>
      ))}
    </ul>
  );
}

function KpiTargetList({ targets }: { targets: { kpi: keyof typeof KPIS; per_week: number; sns?: SnsKey | null }[] }) {
  return (
    <ul className="text-xs">
      {targets.map((t) => (
        <li key={`${t.kpi}:${t.sns ?? ""}`}>
          ・{kpiLabel(t.kpi, t.sns)}: 1 週に {formatValue(t.kpi, t.per_week)}
        </li>
      ))}
    </ul>
  );
}

function LegacyActionCard({
  action: a,
  adopted,
  readOnly,
  disabled,
  onAdopt,
}: {
  action: LegacyConsultAction;
  adopted: boolean;
  readOnly: boolean;
  disabled: boolean;
  onAdopt: () => void;
}) {
  return (
    <section className="flex max-w-[88%] flex-col gap-2.5 rounded-lg border border-border bg-surface2 p-4 text-sm max-sm:max-w-full max-sm:p-3" aria-label={`AI の提案: ${a.title}`}>
      <p className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-primary-soft px-2.5 py-1 text-xs font-bold text-primary">AI の提案</span>
        <span className="text-xs text-muted">{KIND_LABEL[a.kind]}</span>
      </p>
      <h3 className="text-[15px] font-bold">{a.title}</h3>
      {a.reason && <p className="leading-[1.7] text-muted">{a.reason}</p>}
      <div className="rounded-md border border-line bg-surface p-3 leading-[1.7]">
        {a.kind === "plan_section" && <p className="mb-1 text-xs font-bold">{sectionLabel(a.section)}</p>}
        <ActionBodyView body={a} />
      </div>
      <div>
        {adopted ? (
          <p className="font-bold text-success">✓ 採用しました</p>
        ) : readOnly ? null : (
          <Button size="sm" disabled={disabled} onClick={onAdopt}>
            {a.kind === "post_draft" ? "下書きにする" : "これにする"}
          </Button>
        )}
      </div>
    </section>
  );
}
