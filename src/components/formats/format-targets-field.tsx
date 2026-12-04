"use client";

import { Chip } from "@/components/ui/chip";
import { formatSnsChoices, snsNames } from "@/lib/post-formats/targets";
import { SNS, isManualSns, type SnsKey } from "@/lib/sns";

// フォーマットの「送り先」（2026-12-04 オーナーの指示。docs/design/post-formats.md の 12）。任意・いくつでも。
// 選べるのは、つないだ SNS と note・Substack（手動で投稿）。投稿をつくるの「2 送り先」で選べるものと同じ。
// 保存したあとで外した SNS は消さずに「つないでいません」と付けて残す（押すと外れる。外したら、つなぐまでまた選べない）
export function FormatTargetsField({ value, connected, onChange }: { value: SnsKey[]; connected: SnsKey[]; onChange: (next: SnsKey[]) => void }) {
  const choices = formatSnsChoices(connected, value);
  // 選んだまま、つなぎを外した SNS（投稿をつくるでは選ばれない。ja-copy-reviewer: どうなるかを書く）
  const gone = value.filter((k) => !connected.includes(k) && !isManualSns(k));
  const toggle = (k: SnsKey) => onChange(value.includes(k) ? value.filter((x) => x !== k) : choices.filter((c) => c === k || value.includes(c)));
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="text-xs font-bold">
        送り先<span className="ml-1.5 font-normal text-muted">任意</span>
      </legend>
      <p className="text-xs text-muted">「投稿をつくる」で、ここで選んだ SNS が最初から選ばれます。「自動投稿をはじめる」でも同じです。</p>
      <div className="flex flex-wrap gap-2">
        {choices.map((k) => {
          const on = value.includes(k);
          const off = gone.includes(k);
          return (
            <Chip key={k} type="button" on={on} aria-pressed={on} onClick={() => toggle(k)}>
              {on && <span aria-hidden>✓</span>}
              {SNS[k].label}
              {isManualSns(k) && <span className="text-xs font-normal text-muted">手動で投稿</span>}
              {off && <span className="text-xs font-normal text-danger">つないでいません</span>}
            </Chip>
          );
        })}
      </div>
      {gone.length > 0 && <p className="text-xs text-muted">{snsNames(gone)} はつないでいないので、投稿をつくるときは選ばれません。</p>}
    </fieldset>
  );
}
