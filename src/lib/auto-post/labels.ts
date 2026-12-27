import type { AutoImage, AutoKind, AutoRunReason, AutoRunStatus, AutoStopReason, TargetMode } from "./types";

// 自動の投稿の画面の言葉（画面の担当はここを使う。用語をそろえるため）

export const KIND_LABELS: Record<AutoKind, string> = {
  series: "シリーズ",
  product: "商品・サービスの紹介",
  notes: "ネタ帳のメモから",
  pillars: "テーマを順番に",
  rerun: "伸びた投稿の言い直し",
  events: "お知らせ・季節",
  commits: "開発の進み",
};

// 「確かめる」と回し方の画面の「何を」。選んだカードと同じ言い方（シリーズはフォーマットの名前で「シリーズ「連想映画クイズ」」。2026-11-20 オーナーの指摘。かっこ書きにしない〈ui-writing.md の決まり 2〉）
export function kindSummary(kind: AutoKind, formatName?: string | null): string {
  return kind === "series" && formatName ? `${KIND_LABELS.series}「${formatName}」` : KIND_LABELS[kind];
}

// 始める画面の「何を」のカードの 1 行の説明（何が起きるか）。柱は用語の説明を付けるので画面の側で組む
export const KIND_DESCRIPTIONS: Record<Exclude<AutoKind, "pillars">, string> = {
  series: "毎回 AI が新しいお題を考えます。前の投稿と同じお題は出しません。",
  product: "商品のページのリンクを付けて、1 つずつ紹介します。",
  notes: "書きためたメモを 1 つずつ投稿にします。",
  rerun: "よく見られた投稿を、言い方を変えてもう一度出します。",
  events: "登録したお知らせ（イベント・新商品など）を先に投稿します。なければ季節のあいさつにします。",
  commits: "アプリの開発の進み（直したこと・追加したこと）を投稿にします。",
};

export const TARGET_MODE_LABELS: Record<TargetMode, string> = {
  auto: "自動で送る",
  review: "確認して送る",
  by_hand: "手動で投稿",
};

export const RUN_STATUS_LABELS: Record<AutoRunStatus, string> = {
  waiting: "これから作る",
  generating: "作っています",
  scheduled: "予約",
  review: "確認待ち",
  held: "送らずに下書きに残った",
  skipped: "飛ばした",
  canceled: "送るのをやめた",
};

export const RUN_REASON_TEXT: Record<AutoRunReason, string> = {
  no_material: "使える材料がありませんでした",
  cannot_write: "材料だけでは書けませんでした",
  check_failed: "送る前の確認で引っかかりました",
  similar: "前の投稿と似ています",
  made_up: "事実か確認したいところがあります",
  avoid: "アカウントの方針の「やらないこと」に当たります",
  too_long: "字数の上限を超えました",
  ai_limit: "AI の今月の枠を使い切りました",
  daily_limit: "今日の自動投稿の上限に届きました",
  disconnected: "SNS のつながりが切れています",
  error: "うまく作れませんでした",
  user_skipped: "飛ばしました",
  // 回し方を止めていた間（利用者が止めた・yabumi が止めた）の回。誰がなぜ止めたかは、回し方の画面の上に出す（2026-11-25）
  plan_paused: "自動投稿が止まっていた間の投稿なので、つくられていません",
  operator_hold: "yabumi の運営が止めました",
  image_failed: "画像をつくれませんでした",
  format_changed: "フォーマットの変数が変わったので、この投稿はつくりませんでした",
};

export const STOP_REASON_TEXT: Record<AutoStopReason, string> = {
  fail_streak: "2 回続けて送れませんでした",
  disconnected: "SNS のつながりが切れています",
  materials_out: "材料を使い切りました",
  operator: "yabumi の運営が止めました",
  format_changed: "フォーマットの変数が変わりました。「編集」で、変数の決め方を選び直してください",
};

// 送る時刻を過ぎても確かめなかった配信先の理由（post_targets.error_message。engine.ts の EXPIRED_MESSAGE と同じ）と、短い言葉
export const EXPIRED_TARGET_LABEL = "確認できなかったので送りませんでした";

// カレンダーの自動の回の言葉（数え方: 確かめ待ちは承認するまで予約に数えない）。
// PC の週・月のマスは札の文字が 6〜8 字ほどで切れるので、札には回し方の名前・投稿の題を出し、この言葉は吹き出し・注意・読み上げ・スマホの一覧に出す
// （2026-11-16 実装担当1 と合わせた。feat/auto-post-entry）
// - before: ジョブがまだ作っていない回（点線の札）
// - awaiting: 送り先がどれも確かめ待ち（点線の札・下書きの見え方。予約に数えない。押すと確かめる画面）。
//   一部だけ確かめ待ち（Threads は送信待ち、X は確かめ待ちなど）は、予約の札に ↻ と「X は確かめ待ちです」の注意
// - scheduled: 予約（ふつうの札に ↻）
// - expired: 確かめないまま送る時刻を過ぎた（! 失敗。error_message に長い文、短くは EXPIRED_TARGET_LABEL）
export const CALENDAR_CHIP = {
  before: "↻ 自動でつくって送る投稿",
  awaiting: "↻ 確認待ち",
  scheduled: "↻",
  expired: "! 失敗",
} as const;

// 「確かめて送る」だけの SNS（DB の is_review_sns と同じ。X・TikTok・YouTube）が、なぜ自動で送れないか。
// 根拠は docs/design/auto-post.md の 4.2（X）・4.4（TikTok）・4.5（YouTube）。言い換えるときも、そこに書いた決まりの範囲を出ない
export const REVIEW_ONLY_SNS = ["x", "tiktok", "youtube"] as const;
export type ReviewOnlySns = (typeof REVIEW_ONLY_SNS)[number];

// 画面にそのまま出す 1 行（「自動で送る」が選べない理由）
export const REVIEW_REASON_SHORT: Record<ReviewOnlySns, string> = {
  x: "X の決まりで、送る前にあなたが中身を見る必要があります",
  tiktok: "TikTok の決まりで、送るたびにあなたの同意が要ります",
  youtube: "YouTube の決まりで、送るたびにあなたの同意が要ります",
};

// 「?」で開く説明（各社の決まりの中身）
export const REVIEW_REASON_DETAIL: Record<ReviewOnlySns, string> = {
  x: "X の開発者向けの決まりでは、X に投稿するサービスは、送る前に「送る中身をそのまま」あなたに見せることになっています。見ないまま AI の文を送ると、この決まりに反するおそれがあり、yabumi から X に送る仕組みごと止められると、ほかの利用者も X に送れなくなります。そこで X は、中身を見て「送る」を押したものだけ送ります。",
  tiktok: "TikTok の決まりでは、送るたびに、送る前の見た目を見せ、公開範囲（だれに見せるか）をあなたが選び、あなたがはっきり同意してから送ることになっています。決めた時刻に、人の操作なしで送ることはできません。",
  youtube: "YouTube の開発者向けの決まりでは、アップロードは 1 本ごとに、行う前にあなたがはっきり同意すること、公開する中身はあなたが最後に決めることになっています。決めた時刻に、人の操作なしで送ることはできません。",
};

// 確かめ待ちになったときの流れ（1 行）
export const REVIEW_FLOW = "送る 24 時間前に通知します。中身を見て「送る」を押した投稿だけ、決めた時刻に送ります。";

// 段階 A で自動の投稿の送り先に選べない SNS の理由（TikTok・YouTube。docs/design/auto-post.md の A6・2.9 の段階 C）
export const STAGE_C_SNS_SHORT = "TikTok と YouTube は、自動投稿ではまだ選べません。「投稿をつくる」から、1 本ずつ送ってください。";

// 自動投稿の送り先の、手動で投稿する SNS（note・Substack）の行に添える文。送る仕組みがないので、yabumi の下書きに置くだけ
// （時刻が来たら、ホームの「手動で投稿する番です」に出る。src/lib/posts/overdue.ts の dueManualPostIds）
export function manualSnsNote(label: string): string {
  return `yabumi から ${label} には送りません。決めた時刻に、AI がつくった文が yabumi の下書きに入ります。ホームに知らせが出たら、文をコピーして ${label} に貼ってください。`;
}
export const STAGE_C_SNS_DETAIL =
  "TikTok と YouTube は、送るたびにあなたの同意が要ります。そのため、決めた時刻に自動で送れません。どちらも、画像か動画が要ります。画像を自動で付けられるようになったら、「確認して送る」で選べるようにします。それまでは、「投稿をつくる」から送ってください。";

export function isReviewOnlySns(sns: string): sns is ReviewOnlySns {
  return (REVIEW_ONLY_SNS as readonly string[]).includes(sns);
}

// 見本を直す指示のチップ（docs/design/auto-sample-image.md の 1.1。押すと指示に足す。自分で書く欄もある）
export const INSTRUCTION_PRESETS = ["もっと短く", "絵文字なし", "やわらかく", "宣伝っぽさを減らす", "ハッシュタグなし", "季節の話から入る"] as const;

// 自動の回の画像の設定の 1 行（回し方の画面の「画像」）
export function autoImageLabel(image: AutoImage | null): string {
  if (!image) return "画像なしで送る";
  const head = image.headline === "ai" ? "・見出しは AI が書く" : image.headline === "format" ? "・フォーマットの見出し" : "";
  if (image.source === "format") return `フォーマットの画像${head}`;
  const size = { auto: "送り先に合わせる", portrait: "縦 4:5", square: "正方形 1:1", landscape: "横 16:9" }[image.size];
  return `AI がつくる（${image.style === "photo" ? "写真のように" : "イラストで"}・${size}）${head}`;
}

// 下書きに回した回（held）の理由と、利用者がすること（ホームの帯・自動投稿の「これからの投稿」・投稿の画面。2026-11-23 オーナーの了承。
// 文は ja-copy-reviewer の指摘で書き直した）。送る前の確認の理由（reason_detail）があれば、1 文として添える
const HELD_LEAD: Partial<Record<AutoRunReason, string>> = {
  check_failed: "送る前の確認で、注意が出ました。",
  similar: "前の投稿と似ています。",
  made_up: "事実と違うかもしれない言葉があります。",
  avoid: "アカウントの方針の「やらないこと」に当たります。",
  too_long: "文が長すぎて、送れない SNS があります。",
};
const HELD_TAIL: Partial<Record<AutoRunReason, string>> = {
  made_up: "正しいか確認してから、予約してください。",
  too_long: "短く編集してから、予約してください。",
};
export function heldReasonText(reason: AutoRunReason | null | undefined, detail?: string | null): string {
  if (reason === "image_failed") return "この投稿に、画像を付けられませんでした。画像を追加してから、予約してください。画像なしでよければ、文を確認して予約してください。";
  // 自動投稿で AI を使える量を使い切って、画像を付けられなかった（detail は quotaDetail の「今月の…を使える量を使い切りました。1/1 から、また自動投稿をつくれます」）
  if (reason === "ai_limit") {
    const d = detail?.trim() ? `${detail.trim().replace(/[。.]+$/, "")}。` : "今月、AI で画像をつくれる量を使い切りました。";
    return `${d}この投稿は、画像なしの下書きに残っています。画像を付けるなら、「画像・動画」で追加してください。画像なしでよければ、「送る」で予約してください。`;
  }
  const lead = reason ? HELD_LEAD[reason] : undefined;
  if (reason && lead) {
    const d = detail?.trim() ? `${[...detail.trim().replace(/[。.]+$/, "")].slice(0, 80).join("")}。` : "";
    return `${lead}${d}${HELD_TAIL[reason] ?? "文を編集してから、予約してください。"}`;
  }
  return "この投稿は、送る前に確認が必要です。中身を見てから、予約してください。";
}

// 回を作れなかった（reason = error）ときの、利用者向けの続きの文（2026-11-24）。reason_detail は運営者が原因を追うための文
// （例外の種類など）なので、画面にはそのまま出さない。時間内に作り終えられなかったときだけ、そのことを書く
export const TIMEOUT_DETAIL = "時間内に作り終えられませんでした。3 回試しました";
export function errorRunText(detail: string | null | undefined): string {
  // ja-copy-reviewer の指摘（2026-11-24）: この 1 本は送らないことと、利用者は何もしなくてよいこと（次はいつもどおり送る）を書く
  return detail === TIMEOUT_DETAIL
    ? "作るのに時間がかかりすぎて、作り終えられませんでした。この投稿は送っていません。次の投稿は、いつもどおり送ります。"
    : "この投稿は作れなかったので、送っていません。次の投稿は、いつもどおり送ります。";
}


// X に付けるリンクのリンク先（設定の画面と回し方の画面。x-link.ts の resolveXLinkTarget。2026-11-30。ja-copy-reviewer の案で書き直した）
export function xLinkTargetText(t: { label: string; source: "profile" | "destination" }): string {
  return t.source === "profile"
    ? `リンク先は「${t.label}」です。「短縮リンク」で X のプロフィール用に作ったものと同じです。`
    : `リンク先は「${t.label}」です。「プロジェクトの設定」で入れたリンク先の、いちばん上のものです。`;
}
export const X_LINK_NO_TARGET = "リンク先がまだないので、選べません。「プロジェクトの設定」で、商品のページの URL を入れてください。";
export const X_LINK_NO_TARGET_PLAN = "X にはリンクを付ける設定です。リンク先がないため、いまはリンクなしで送っています。「プロジェクトの設定」でリンク先を入れると、付けて送ります。";
export function xLinkNoRoomText(shortenBy: number): string {
  return `このフォーマットの文だけで、X の字数がほぼいっぱいです。リンクを付けるには、「フォーマット」で文をあと ${shortenBy} 字以上短くしてください。`;
}
export const X_LINK_ROOM_NOTE = "本文の最後の行にリンクが入ります。その分、本文はリンクなしより少し短くなります。";
// 下書きに回した理由（回の一覧・メール。reason_detail は 200 字まで）
export const X_LINK_TOO_LONG = "リンクを付けると、X の字数をこえます。この投稿は送らず、下書きに残しました。下書きで文を短くしてから、送ってください。";
export const X_LINK_SERIES_TOO_LONG =
  "フォーマットの文とリンクを合わせると、X の字数をこえます。この投稿は送らず、下書きに残しました。下書きで文を短くしてから、送ってください。次から送れるように、「フォーマット」で文を短くしてください。";

// Instagram の最後の一言（「▶︎ 〇〇はプロフィールのリンクから」。ig-link.ts）を入れると字数をこえたとき（2026-12-05）
export const IG_LINK_TOO_LONG = "本文の最後に入れる案内を合わせると、Instagram で送れる字数をこえます。この投稿は送らず、下書きに残しました。「下書き」で Instagram の文面を短くして、送ってください。";
export const IG_LINK_SERIES_TOO_LONG =
  "フォーマットの文と最後の案内で、Instagram で送れる字数をこえます。この投稿は送らず、下書きに残しました。この投稿は「下書き」から送れます。次からも送れるように、「フォーマット」で文を短くしてください。";
// 設定の画面（どこに）の Instagram の行
export const igLinkLineText = (line: string) => `Instagram の本文の URL は押せません。最後に「${line}」と入れます。`;
export const IG_LINK_NO_TARGET = "Instagram では本文の URL を押せません。URL は入れずに送ります。";

// テストでつくった投稿を 1 回目に使えなかった理由（engine.ts の adoptSample。2026-12-04 オーナーの指摘「これなんで」）。
// 自由な文は URL に載せず、種類だけを ?sample= で一覧の画面に渡し、そこで文にする
export const SAMPLE_FAIL_CODES = ["changed", "no_image", "expired", "flagged", "no_sns", "held", "other"] as const;
export type SampleFailCode = (typeof SAMPLE_FAIL_CODES)[number];
export const isSampleFailCode = (v: unknown): v is SampleFailCode => typeof v === "string" && (SAMPLE_FAIL_CODES as readonly string[]).includes(v);
const SAMPLE_FAIL_REASON: Record<SampleFailCode, string> = {
  changed: "テストでつくったあとに、設定を変えたためです。",
  no_image: "テストでつくった投稿に、画像が付いていなかったためです。",
  expired: "テストでつくった投稿は、1 日たって削除されたためです。",
  flagged: "テストでつくった投稿に、送る前の確認で注意が出たためです。",
  no_sns: "選んだ SNS のつながりが切れていたか、1 日の上限に届いていたためです。",
  held: "",
  other: "",
};
// held（運営が止めている）は、1 回目の流れの文を続けない（止めている間はつくらない）
export function sampleFailText(code: SampleFailCode): string {
  if (code === "held") return "テストでつくった投稿は送りません。yabumi の運営が、自動投稿をいま止めています。再開すると、1 回目をつくります。";
  return `テストでつくった投稿は送りません。1 回目は新しくつくります。${SAMPLE_FAIL_REASON[code]}`;
}
// 始めたあとの 1 回目の流れ。確認して送る SNS があれば確認待ちに入る（ないときは、つくったら通知）
export function firstRunText(p: { leadHours: number; review: boolean }): string {
  return p.review ? `1 回目は、送る ${p.leadHours} 時間前につくります。「確認待ち」で確認すると送ります。` : `1 回目は、送る ${p.leadHours} 時間前につくり、通知でお知らせします。`;
}
