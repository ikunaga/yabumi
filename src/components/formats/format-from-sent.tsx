"use client";

import { useEffect, useState, useTransition } from "react";
import { AiQuotaNote } from "@/components/ai/ai-quota-note";
import { useAiQuota } from "@/components/ai/use-ai-quota";
import { AiThinking } from "@/components/ui/ai-thinking";
import { Button, ButtonLink, NotReadyButton } from "@/components/ui/button";
import { Badge } from "@/components/ui/chip";
import { DisclosureBox } from "@/components/ui/disclosure";
import { ErrorBanner } from "@/components/ui/feedback";
import { SnsTag } from "@/components/ui/marks";
import type { FromPostsFit, FromPostsProposal } from "@/lib/ai/format-from-posts";
import { draftFormatsFromPosts } from "@/lib/ai/post-format-actions";
import { listSentPostsForFormat } from "@/lib/post-formats/actions";
import { MAX_SOURCE_POSTS } from "@/lib/post-formats/from-posts";
import { MAX_FORMAT_BODY, MAX_FORMAT_EXAMPLE, POST_FORMAT_DAILY_RUNS, type PostFormatInput } from "@/lib/post-formats/schema";
import { isSeries } from "@/lib/post-formats/series";
import type { SentPost } from "@/lib/post-formats/sent-posts";
import { formatShort } from "@/lib/time";

// 「新しいフォーマット」の「過去の投稿から」（2026-12-04 オーナーの依頼。docs/design/post-formats.md の 11）。
// 自分の送信済みの投稿を新しい順に出し、1〜5 本選ぶ。そのあとの道は 2 つ:
// - AI にフォーマットの案を出してもらう（伸びた投稿の画面と同じ AI。倍率は送らない。押したときだけ）
// - 本文をそのまま入れて、自分で編集する（AI を使わない。1 本だけ選んだとき。本文と例にその投稿を入れて編集の画面を開く）
// どちらも、選んだ案・本文を編集の画面に入れるだけで、保存するのは利用者が「保存する」を押したとき

export type SentDraft = PostFormatInput & { pasted?: boolean };

const cut = (s: string, n: number) => [...s].slice(0, n).join("");

export function FormatFromSent({ projectId, aiEnabled, onPick }: { projectId: string; aiEnabled: boolean; onPick: (d: SentDraft) => void }) {
  const quota = useAiQuota("post_format", aiEnabled);
  const [posts, setPosts] = useState<SentPost[] | null>(null);
  const [more, setMore] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [result, setResult] = useState<{
    fit: FromPostsFit;
    fitReason: string;
    proposals: FromPostsProposal[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, startLoad] = useTransition();
  const [pending, start] = useTransition();

  const load = (offset: number) =>
    startLoad(async () => {
      const r = await listSentPostsForFormat(projectId, offset);
      if (r.error || !r.posts) return setError(r.error ?? "送信済みの投稿を読めませんでした。");
      const got = r.posts;
      // 「もっと見る」で、前の一覧に続けて足す（同じ投稿は重ねない）
      setPosts((p) => [...(p ?? []), ...got.filter((x) => !p?.some((o) => o.postId === x.postId))]);
      setMore(Boolean(r.more));
    });
  useEffect(() => {
    load(0);
    // 開いたときに 1 回だけ読む
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const toggle = (id: string) => {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_SOURCE_POSTS ? p : [...p, id]));
    setResult(null);
    setError(null);
  };
  const ask = () =>
    start(async () => {
      setError(null);
      const r = await draftFormatsFromPosts(projectId, picked, "sent");
      if (r.error || !r.fit) return setError(r.error ?? "うまくいきませんでした。");
      setResult({
        fit: r.fit,
        fitReason: r.fitReason ?? "",
        proposals: r.proposals ?? [],
      });
    });
  const paste = () => {
    const p = posts?.find((x) => x.postId === picked[0]);
    if (!p || picked.length !== 1) return;
    onPick({
      name: "",
      purpose: "",
      body: cut(p.body.trim(), MAX_FORMAT_BODY),
      example: cut(p.body.trim(), MAX_FORMAT_EXAMPLE),
      pillar: "",
      hashtags: {},
      pasted: true,
    });
  };

  if (posts === null) return error ? <ErrorBanner>{error}</ErrorBanner> : <p className="text-xs text-faint">読み込んでいます…</p>;
  if (posts.length === 0) {
    return (
      <div className="flex flex-col gap-2">
        <p className="font-bold">送信済みの投稿は、まだありません</p>
        <p className="text-sm text-muted">投稿を送ると、ここから選べます。</p>
        <ButtonLink href={`/projects/${projectId}/compose`} variant="secondary" size="sm" className="self-start max-sm:w-full">
          投稿をつくる
        </ButtonLink>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="font-bold">フォーマットにしたい投稿を選びます</p>
        <p className="text-sm text-muted">{MAX_SOURCE_POSTS} 本まで選べます。似た投稿を一緒に選ぶと、AI の案が合いやすくなります。</p>
      </div>
      {/* 一覧は枠の中でスクロールする（30 本並ぶと、下の 2 つのボタンが遠くなるため） */}
      <div className="flex max-h-[26rem] flex-col overflow-y-auto rounded-md border border-line px-3 py-3">
        <ul className="flex flex-col divide-y divide-line" aria-label="送信済みの投稿">
          {posts.map((p) => (
            <li key={p.postId} className="py-3 first:pt-0 last:pb-0">
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" checked={picked.includes(p.postId)} onChange={() => toggle(p.postId)} className="mt-1 size-4 shrink-0 accent-[var(--primary)]" />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="truncate text-[15px] font-bold">{p.title}</span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
                    {p.sns.map((s) => (
                      <SnsTag key={s} sns={s} />
                    ))}
                    <span className="num text-faint">{formatShort(p.sentAt)}</span>
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </div>
      {/* 「もっと見る」は枠の外に置く（枠の中だと、下まで送らないと見えない。ja-copy-reviewer） */}
      {more && (
        <Button size="sm" variant="secondary" className="self-start max-sm:w-full" disabled={loading} onClick={() => load(posts.length)}>
          {loading ? "読み込んでいます…" : "もっと見る"}
        </Button>
      )}

      <div className="flex flex-col gap-3 border-t border-line pt-4">
        <p className="text-sm font-bold">
          選んだ投稿 <span className="num">{picked.length}</span> 本
        </p>
        {picked.length === 0 && <p className="text-xs text-muted">投稿を選ぶと、下のボタンを押せます。</p>}
        <div className="flex flex-col gap-1.5">
          {aiEnabled ? (
            <Button disabled={pending || !picked.length || quota.blocked !== null} onClick={ask} className="self-start max-sm:w-full">
              {pending ? "考えています…" : result ? "フォーマットの案を出し直す" : "AI にフォーマットの案を出してもらう"}
            </Button>
          ) : (
            <NotReadyButton className="self-start max-sm:w-full">AI にフォーマットの案を出してもらう</NotReadyButton>
          )}
          <span className="text-xs text-muted">案を出すたびに 10〜15 円ほどかかります。「AI とつくる」と合わせて 1 日 {POST_FORMAT_DAILY_RUNS} 回までです。</span>
          {quota.blocked && <AiQuotaNote blocked={quota.blocked} />}
        </div>
        <div className="flex flex-col gap-1.5">
          <Button variant="secondary" disabled={picked.length !== 1} onClick={paste} className="self-start max-sm:w-full">
            本文をそのまま入れて、自分で編集する
          </Button>
          <span className="text-xs text-muted">{picked.length > 1 ? "本文をそのまま使えるのは、1 本だけ選んだときです。" : "AI は使いません。費用はかかりません。"}</span>
        </div>
      </div>
      {pending && <AiThinking kind="brief" note="10〜20 秒ほどかかります" />}
      {error && <ErrorBanner>{error}</ErrorBanner>}

      {result && !pending && (
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <p className="font-bold">フォーマットの案</p>
          {result.fit === "none" || !result.proposals.length ? (
            <p className="text-sm text-muted">
              選んだ投稿は、その時だけの話題でした。くり返し使うフォーマットにはしにくいです。
              {result.fitReason}ほかの投稿を選ぶと、フォーマットにできることがあります。
            </p>
          ) : (
            <>
              {result.fitReason && <p className="text-sm text-muted">{result.fitReason}</p>}
              <p className="text-xs text-muted">「これを使う」を押すと、編集の画面に移ります。編集してから保存してください。</p>
              <ul className="flex flex-col gap-2">
                {result.proposals.map((p) => {
                  const auto = isSeries(p.series);
                  return (
                    <li key={p.name} className="flex flex-col gap-1.5 rounded-md border border-line px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-bold">{p.name}</span>
                        <Badge>{auto ? "自動投稿で使える" : "自分で埋めて使う"}</Badge>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="ml-auto"
                          onClick={() =>
                            onPick({
                              name: p.name,
                              purpose: p.purpose,
                              body: p.body,
                              example: p.example,
                              pillar: "",
                              hashtags: {},
                              series: p.series,
                            })
                          }
                        >
                          これを使う
                        </Button>
                      </div>
                      {p.purpose && <p className="text-xs text-muted">{p.purpose}</p>}
                      <p className="rounded-md bg-surface2 px-3 py-2 text-[13px] leading-[1.7] whitespace-pre-wrap">{p.body}</p>
                      {p.why && <p className="text-xs leading-[1.7] text-muted">{p.why}</p>}
                      {p.example && (
                        <DisclosureBox label="できあがりの例を表示" className="text-xs">
                          <p className="text-[13px] leading-[1.7] whitespace-pre-wrap">{p.example}</p>
                        </DisclosureBox>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
