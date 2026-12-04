import { hasXUrl, isManualSns, type SnsKey } from "@/lib/sns";
import { findLinkableUrls, substitutesBodyLinks } from "@/lib/links/rules";
import { findUrls, hasProfileLinkLine, sameUrl, type ProfileLinkDestination } from "@/lib/posts/profile-link";

// 投稿をつくるの ④ リンク設定（docs/design/compose-steps.md の 12.）。画面から切り離した決まりだけ
// 上の段: どのリンク先を付けるか・付けるかどうか。下の段: 送り先の SNS ごとの扱いを 1 行ずつ

// いま付いているリンク: 本文の最初の URL（本文になければ、SNS ごとの文面の最初の URL）。なければ null
export function currentLinkUrl(body: string, overrides: Partial<Record<SnsKey, string>>): string | null {
  const first = findUrls(body)[0];
  if (first) return first;
  for (const text of Object.values(overrides)) {
    if (!text) continue;
    const u = findUrls(text)[0];
    if (u) return u;
  }
  return null;
}

// 選ぶ欄の項目。付いている URL が登録したリンク先になければ、「本文の URL」として先頭に足す
export type LinkChoice = { url: string; label: string; registered: boolean };
export function linkChoices(destinations: ProfileLinkDestination[], current: string | null): LinkChoice[] {
  const list = destinations.map((d) => ({ url: d.url, label: d.label ?? d.url, registered: true }));
  if (current && !destinations.some((d) => sameUrl(d.url, current))) list.unshift({ url: current, label: "本文の URL", registered: false });
  return list;
}

// URL だけの行の前に残りがちな「ご予約はこちら：」のような行
const LEAD_LINE = /^(?:[▶︎▶▷→⇒👉➡️・\s]*)(?:(?:詳しく|くわしく|ご予約|予約|ご購入|購入|お申し込み|申し込み|ダウンロード)は?)?(?:こちら|ここ|下記|以下|リンク)(?:から)?(?:[:：→⇒↓👇\s]*)$/u;

// 文面から、その URL を外す（スイッチを切ったとき）。URL だけの行は、すぐ前の「こちら：」の行ごと消す。ほかの URL は残す
export function withoutUrl(text: string, url: string): string {
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    const urls = findUrls(raw).filter((u) => sameUrl(u, url));
    if (!urls.length) {
      out.push(raw);
      continue;
    }
    let rest = raw;
    for (const u of urls) rest = rest.split(u).join("");
    rest = rest.replace(/[ 　]{2,}/g, " ").replace(/[\s　]*[:：→⇒▶︎▶▷👉➡️]+[\s　]*$/u, "").replace(/[\s　]+$/, "");
    if (rest.trim() === "") {
      const prev = out[out.length - 1]?.trim();
      if (prev && LEAD_LINE.test(prev)) out.pop();
      continue;
    }
    out.push(rest);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// 文面の URL を、別のリンク先に入れ替える（選ぶ欄で選び直したとき）
export function replaceUrl(text: string, from: string, to: string): string {
  return findUrls(text)
    .filter((u) => sameUrl(u, from))
    .reduce((t, u) => t.split(u).join(to), text);
}

// 下の段の 1 行の種類
export type LinkRow =
  | { sns: SnsKey; kind: "x_url" | "x_profile" | "x_none" }
  | { sns: SnsKey; kind: "short" | "raw" | "none" }
  | { sns: SnsKey; kind: "ig_url" | "ig_line" | "ig_none" }
  | { sns: SnsKey; kind: "manual" };

// 送り先ごとの行。text はその SNS で送る文面、shortLinks は投稿の「短縮リンクにする」（前にオフで保存した投稿は false のまま送る）
export function linkRows(targets: { sns: SnsKey; text: string }[], shortLinks: boolean): LinkRow[] {
  return targets.map(({ sns, text }): LinkRow => {
    if (isManualSns(sns)) return { sns, kind: "manual" };
    if (sns === "x") return { sns, kind: hasXUrl(text) ? "x_url" : hasProfileLinkLine(text) ? "x_profile" : "x_none" };
    if (!substitutesBodyLinks(sns)) return { sns, kind: findUrls(text).length ? "ig_url" : hasProfileLinkLine(text) ? "ig_line" : "ig_none" };
    if (!findLinkableUrls(text).length) return { sns, kind: "none" };
    return { sns, kind: shortLinks ? "short" : "raw" };
  });
}

// 投稿の「短縮リンクにする」。切り替えはなくしたので、開いたときの値のまま保存して送る（新しい投稿はオン、前にオフで保存した投稿はオフ）
export function initialShortLinks(saved: boolean | undefined | null): boolean {
  return saved ?? true;
}
