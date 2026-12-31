"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SnsMark } from "@/components/ui/marks";
import { RowChevron, rowLinkClass } from "@/components/ui/row-link";
import type { SnsKey } from "@/lib/sns";

// 新しい投稿の ① に出す、編集した日の新しい下書き（まだどこにも送っていないもの）。日時の文字はサーバーで作る（年をまたぐときは年を付ける）
export type RecentDraft = { id: string; text: string; empty: boolean; sns: SnsKey[]; sendOn: string | null; updatedOn: string };

// 投稿をつくるの「下書きから続ける」（2026-12-31 オーナーの指示: カレンダーの下の「日付のない下書き」を、Compose に移す）。
// 新しい順に数本だけ出して、押すとその下書きを開く。すべての下書きと、字数・画像などの詳しいことは下書きの一覧（/drafts）で見る。
// 書きかけがあるときは、開く前に確かめる（新しい投稿の書きかけは、ほかの画面に移ると残らない）
export function ComposeRecentDrafts({ projectId, drafts, total, unsaved }: { projectId: string; drafts: RecentDraft[]; total: number; unsaved: boolean }) {
  const router = useRouter();
  const [asking, setAsking] = useState<string | null>(null);
  if (drafts.length === 0) return null;
  const base = `/projects/${projectId}`;
  return (
    <Card>
      <CardHeader title="下書きから続ける" action={<span className="num">全 {Math.max(total, drafts.length)} 本</span>} />
      <ul className="px-6 max-sm:px-4">
        {drafts.map((d) => (
          <li key={d.id} className="border-t border-line first:border-t-0">
            <Link
              href={`${base}/posts/${d.id}`}
              onClick={(e) => {
                if (!unsaved) return;
                e.preventDefault();
                setAsking(`${base}/posts/${d.id}`);
              }}
              className={`flex items-center gap-2 py-2.5 hover:no-underline ${rowLinkClass}`}
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className={`truncate text-[15px] ${d.empty ? "text-muted" : "text-fg"}`}>{d.text}</span>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  {d.sns.length > 0 && (
                    <span className="flex gap-1">
                      {d.sns.map((s) => (
                        <SnsMark key={s} sns={s} dotOnly />
                      ))}
                    </span>
                  )}
                  {/* 下書きの日時は「予定」と書かない（予約と区別がつかない）。予約していないことも添える */}
                  <span className="num">{d.sendOn ? `送る日 ${d.sendOn}・まだ予約していません` : "送る日は未定"}</span>
                  <span className="num">編集した日 {d.updatedOn}</span>
                </span>
              </span>
              <RowChevron />
            </Link>
          </li>
        ))}
      </ul>
      <div className="px-6 pt-1 pb-4 max-sm:px-4">
        <ButtonLink variant="secondary" size="sm" href={`${base}/drafts`}>
          下書きの一覧へ →
        </ButtonLink>
      </div>
      <ConfirmDialog
        open={asking !== null}
        title="この下書きを開きますか？"
        confirmLabel="この下書きを開く"
        tone="primary"
        onConfirm={() => {
          if (asking) router.push(asking);
          setAsking(null);
        }}
        onClose={() => setAsking(null)}
      >
        <p>いま書いている内容は消えます。残すときは、先に「下書きに保存する」を押してください。</p>
      </ConfirmDialog>
    </Card>
  );
}
