"use client";

import { AiName } from "@/components/ui/ai-name";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { HelpAskResponse } from "@/app/api/help/ask/route";
import { Button, ButtonLink, NotReadyButton, buttonClass } from "@/components/ui/button";
import type { HelpReply, HelpTurn } from "@/lib/help/help-chat";
import { HELP_MAX_QUESTION } from "@/lib/help/rules";
import { draftAfterFailure } from "@/lib/chat/draft";

// 使い方のヘルプ（docs/design/help-chat.md）。ログイン後のどの画面でも、右下の「?」から yabumi の使い方を AI に聞ける。
// 質問と答えはこの画面の中だけで持ち、保存しない。窓を閉じると消える（画面を移っても、閉じるまでは残る）
type Item = { role: "user"; text: string } | { role: "assistant"; reply: HelpReply } | { role: "error"; text: string };

export function HelpChat({ ready, contact }: { ready: boolean; contact: string | null }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  // 上限に届いた（この窓を閉じるまで、質問できなくする）
  const [limited, setLimited] = useState(false);
  const titleId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [items, pending]);

  useBottomBarLift();

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function close() {
    setOpen(false);
    setItems([]);
    setQuestion("");
    setLimited(false);
  }

  async function ask() {
    const q = question.trim();
    if (!q || pending || !ready || limited) return;
    const history: HelpTurn[] = items.flatMap((it): HelpTurn[] => (it.role === "user" ? [{ role: "user", text: it.text }] : it.role === "assistant" ? [{ role: "assistant", text: it.reply.answer }] : []));
    setItems((xs) => [...xs, { role: "user", text: q }]);
    setQuestion("");
    setPending(true);
    try {
      const res = await fetch("/api/help/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: q, pathname, history }) });
      const body = (await res.json().catch(() => ({}))) as HelpAskResponse;
      if (body.limited) setLimited(true);
      setItems((xs) => [...xs, body.reply ? { role: "assistant", reply: body.reply } : { role: "error", text: body.error ?? "うまくいきませんでした。時間をおいてもう一度お試しください。" }]);
      // 答えられなかったときは、質問を入力欄へ戻す（もう一度送れるように）
      if (!body.reply) setQuestion((cur) => draftAfterFailure(q, cur));
    } catch {
      setItems((xs) => [...xs, { role: "error", text: "つながりませんでした。通信の状態を確認して、もう一度お試しください。" }]);
      setQuestion((cur) => draftAfterFailure(q, cur));
    } finally {
      setPending(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="使い方を AI に聞く"
        title="使い方を AI に聞く"
        aria-haspopup="dialog"
        className="help-anchor fixed right-4 z-10 inline-flex size-12 items-center justify-center rounded-full bg-primary text-xl font-bold text-on-primary shadow-pop hover:bg-primary-hover sm:right-6"
      >
        ?
      </button>
    );
  }

  const count = [...question].length;
  return (
    <section
      role="dialog"
      aria-labelledby={titleId}
      className="help-anchor fixed right-4 z-30 flex max-h-[calc(100dvh-var(--help-bottom)-16px)] w-[min(24rem,calc(100vw-2rem))] flex-col rounded-lg border border-border bg-surface text-fg shadow-pop sm:right-6"
    >
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h2 id={titleId} className="text-base font-bold">
          使い方の質問
        </h2>
        <Button type="button" variant="text" size="sm" onClick={close}>
          閉じる
        </Button>
      </header>

      <div ref={listRef} className="flex min-h-[8rem] flex-1 flex-col gap-3 overflow-y-auto px-4 py-3 text-sm" aria-live="polite">
        {items.length === 0 &&
          (ready ? (
            <div className="space-y-1 text-muted">
              <p>yabumi の使い方を、AI のふみが答えます。</p>
              <p>質問と答えは保存しません。閉じると消えます。</p>
            </div>
          ) : (
            <p className="text-muted">使い方の質問は、まだ使えません。</p>
          ))}
        {items.map((it, i) =>
          it.role === "user" ? (
            <p key={i} className="ml-8 self-end rounded-lg bg-subtle px-3 py-2 whitespace-pre-wrap">
              {it.text}
            </p>
          ) : it.role === "error" ? (
            <p key={i} className="mr-8 text-muted">
              {it.text}
            </p>
          ) : (
            <Answer key={i} reply={it.reply} contact={contact} />
          ),
        )}
        {pending && <p className="text-muted">ふみが考えています…</p>}
      </div>

      <form
        className="space-y-2 border-t border-border px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
      >
        <label htmlFor={`${titleId}-q`} className="sr-only">
          質問
        </label>
        <textarea
          id={`${titleId}-q`}
          ref={inputRef}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={HELP_MAX_QUESTION}
          rows={2}
          disabled={!ready || limited}
          placeholder={ready && !limited ? "例: 自動投稿を止めるには？" : ""}
          className="w-full resize-none rounded-md border border-input bg-surface px-3 py-2 text-base text-fg placeholder:text-faint disabled:bg-subtle"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="num text-xs text-muted">
            {count}/{HELP_MAX_QUESTION} 字
          </span>
          {ready ? (
            <Button type="submit" size="sm" disabled={pending || limited || count === 0}>
              質問する
            </Button>
          ) : (
            <NotReadyButton size="sm">質問する</NotReadyButton>
          )}
        </div>
      </form>
    </section>
  );
}

function Answer({ reply, contact }: { reply: HelpReply; contact: string | null }) {
  return (
    <div className="mr-8 space-y-2">
      <AiName className="" />
      <p className="whitespace-pre-wrap">{reply.answer}</p>
      {reply.links.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {reply.links.map((l) => (
            <ButtonLink key={l.href} href={l.href} variant="secondary" size="sm">
              {l.label} →
            </ButtonLink>
          ))}
        </div>
      )}
      {reply.kind === "unknown" && contact && (
        <div className="space-y-1">
          <p className="text-muted">わからないことは、メールでお問い合わせください。宛先は {contact} です。</p>
          <a href={`mailto:${contact}`} className={buttonClass({ variant: "secondary", size: "sm" })}>
            yabumi の運営に問い合わせる ↗
          </a>
        </div>
      )}
    </div>
  );
}

// スマホで、画面の下に貼り付いた操作の帯（data-bottom-bar）があれば、その上端までの高さを --help-lift に入れる（globals.css の .help-anchor が使う）。
// 帯は画面を移ったり、入力欄が伸びたりすると変わるので、DOM と大きさの変化を見て測り直す。下に貼り付いていない帯（中身が短くて途中にある）は数えない
function useBottomBarLift() {
  useEffect(() => {
    const root = document.documentElement;
    let frame = 0;
    const measure = () => {
      frame = 0;
      let lift = 0;
      if (window.innerWidth < 640) {
        for (const el of document.querySelectorAll("[data-bottom-bar]")) {
          const r = el.getBoundingClientRect();
          if (r.height > 0 && r.bottom >= window.innerHeight - 120) lift = Math.max(lift, window.innerHeight - r.top);
        }
      }
      if (lift > 0) root.style.setProperty("--help-lift", `${Math.round(lift)}px`);
      else root.style.removeProperty("--help-lift");
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const resize = new ResizeObserver(schedule);
    const watch = () => {
      resize.disconnect();
      for (const el of document.querySelectorAll("[data-bottom-bar]")) resize.observe(el);
      schedule();
    };
    const mutations = new MutationObserver(watch);
    mutations.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, { passive: true });
    watch();
    return () => {
      mutations.disconnect();
      resize.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule);
      if (frame) cancelAnimationFrame(frame);
      root.style.removeProperty("--help-lift");
    };
  }, []);
}
