"use client";

import { findLinkableUrls, substitutesBodyLinks } from "@/lib/links/rules";
import type { PostLinkPreview } from "@/lib/links/store";
import { isManualSns, SNS, type SnsKey } from "@/lib/sns";

// 見え方の欄に出す、送るときの置き換え。保存したあとは実際の短縮リンクを出す（送る前に、送る文をそのまま見せるため）
export function ShortLinkPreviewNote({ sns, text, enabled, preview }: { sns: SnsKey; text: string; enabled: boolean; preview: PostLinkPreview }) {
  if (!enabled || isManualSns(sns) || !substitutesBodyLinks(sns)) return null;
  const urls = findLinkableUrls(text);
  if (!urls.length) return null;
  const saved = new Map((preview[sns] ?? []).map((p) => [p.destination, p.url]));
  return (
    <div className="flex flex-col gap-1 text-xs leading-[1.7] text-muted">
      <p>{SNS[sns].label} には、本文の URL を次の短縮リンクに置き換えて送ります:</p>
      <ul className="flex flex-col gap-0.5">
        {urls.map((u) => (
          <li key={u} className="break-all">
            {saved.get(u) ? <b className="text-fg">{saved.get(u)!.replace(/^https:\/\//, "")}</b> : <span>（保存すると決まります）</span>} ← {u}
          </li>
        ))}
      </ul>
    </div>
  );
}
