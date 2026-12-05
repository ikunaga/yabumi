import { hasXUrl, isManualSns, type SnsKey } from "@/lib/sns";
import { findLinkableUrls, substitutesBodyLinks } from "@/lib/links/rules";
import { findUrls, hasProfileLinkLine, sameUrl, withProfileLink, type ProfileLinkDestination } from "@/lib/posts/profile-link";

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

// 本文を直したときに、SNS ごとの文面も本文についてこさせる（2026-12-05 PM の依頼。通しの確認の 6-9）。
// ついてくるのは、利用者が自分で編集していない文面だけ: 本文をそのまま写した文面と、本文に「▶︎ 〇〇はプロフィールのリンクから」の一言を足しただけの文面
// （④ の「付ける」で Instagram に入る一言・「X は URL なしにする」）。自分で編集した文面は、本文とは別のまま。ついてこないなら null
export function followBody(text: string, before: string, after: string): string | null {
  if (before === after) return null;
  if (text === before) return after;
  const line = text.split("\n").map((l) => l.trim()).find(hasProfileLinkLine);
  if (line && withProfileLink(before, line) === text) return withProfileLink(after, line);
  return null;
}

// その文面が、いまの本文についてくる文面か（本文の写しか、本文にリンクの一言を足しただけ）。
// ついてくる文面は「自分で編集した文面」として扱わない（✎ の印・「本文を編集しても変わりません」を出さない）
export function followsBody(text: string, body: string): boolean {
  return followBody(text, body, `${body}\u0000`) !== null;
}

// 本文が before から after に変わったときの、SNS ごとの文面（skip: 送り終えた SNS など、変えない SNS）。変わらなければ同じものを返す
export function followBodyAll<K extends string>(overrides: Partial<Record<K, string>>, before: string, after: string, skip: (k: K) => boolean = () => false): Partial<Record<K, string>> {
  let next: Partial<Record<K, string>> | null = null;
  for (const [k, text] of Object.entries(overrides) as [K, string | undefined][]) {
    if (text === undefined || skip(k)) continue;
    const v = followBody(text, before, after);
    if (v === null || v === text) continue;
    next ??= { ...overrides };
    next[k] = v;
  }
  return next ?? overrides;
}

// 本文を直して、④ で付けたリンクの URL が本文から消えたか（① の本文の下に「リンクを付け直す」を出す。2026-12-05 PM の依頼。6-8）。
// attached: ④ で付けた URL（付けていなければ null）。いまの本文・SNS ごとの文面のどこにもその URL がなければ、消えた
export function linkDropped(attached: string | null, body: string, overrides: Partial<Record<string, string>>): boolean {
  if (!attached) return false;
  return ![body, ...Object.values(overrides)].some((t) => t !== undefined && findUrls(t).some((u) => sameUrl(u, attached)));
}
