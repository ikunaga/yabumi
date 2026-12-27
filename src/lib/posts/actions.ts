"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ISSUE_LABEL, SNS, checkTarget, hasTitleField, isManualSns, type SnsKey } from "@/lib/sns";
import { hashtagInputProblem, parseHashtagInput, splitTagsByText, withHashtags } from "@/lib/sns/hashtags";
import { xSendVerdict } from "@/lib/sns/x/send-verdict";
import { xOverMessage } from "@/lib/sns/x/send-rules";
import { byHandTooLateMessage, markByHand } from "./by-hand";
import type { ByHandSns } from "@/lib/sns/by-hand";
import { attachRounds } from "@/lib/post-formats/rounds";
import { canPublish, publisherDeps } from "@/lib/sns/adapters";
import { publishDueTargets } from "@/lib/sns/publisher";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fromInputValue, toYmd } from "@/lib/time";
import { fillInMessage, fillInProblem } from "./fill-in";
import { snsNeedingImageReconnect } from "@/lib/media/queries";
import { MediaError, attachMedia } from "@/lib/media/store";
import { attachVideo } from "@/lib/media/video-store";
import { markNotesUsed } from "@/lib/notes/store";
import { preparePostLinks } from "@/lib/links/store";
import { projectLinkBase } from "@/lib/links/domains";
import { shortLinkShownText } from "@/lib/links/rules";
import { connectedAccounts } from "./queries";
import { savePostInputSchema, type SavePostInput, type SavePostResult } from "./schema";
import { checkTikTokChoice, writeTikTokConsent, type CheckedTikTok } from "@/lib/sns/tiktok/consent";
import { checkYouTubeChoice, writeYouTubeConsent, type CheckedYouTube } from "@/lib/sns/youtube/consent";
import { YOUTUBE_USER_DAILY_UPLOADS } from "@/lib/sns/youtube/config";
import { youtubeSchedulesOnDay } from "@/lib/sns/youtube/schedule";
import { isSendNowPost } from "./send-now";

// 引用の投稿（4.52）。X の画面で利用者が送る
const QUOTE_X_ONLY = "引用の投稿は X だけに送れます。ほかの SNS を外すか、引用を外してください";
const QUOTE_NOT_SCHEDULABLE = "X の仕組みで、引用は yabumi から予約できません。下書きに保存して、X の画面で送ってください";

// 予約は少なくとも 5 分後から（送信ジョブの間隔より余裕を持たせる）
const MIN_LEAD_MS = 5 * 60 * 1000;

export async function savePost(input: SavePostInput): Promise<SavePostResult> {
  const parsed = savePostInputSchema.safeParse(input);
  if (!parsed.success) return { error: "入力の形式が正しくありません。画面を読み込み直してください。" };
  const { projectId, postId, body, plannedAt, intent, media, video, shortLinks, roadmapItemId, noteIds, xByHand, tiktokByHand, youtubeByHand } = parsed.data;
  // SNS ごとのタグ（# を外し、同じタグは 1 つに）。タグにできない言葉・6 個以上は、下で欄のエラーにする
  // 本文（SNS ごとの文面）にもう書いてあるタグは、タグの行から外して保存する（2 回出さない。PMO2 の x2）
  const targets = parsed.data.targets.map((t) => ({ ...t, hashtags: splitTagsByText(t.bodyOverride ?? body, parseHashtagInput(t.hashtags.join(" ")).tags).keep }));
  const tagProblem = parsed.data.targets.map((t) => ({ sns: t.sns, problem: hashtagInputProblem(t.hashtags.join(" ")) })).find((t) => t.problem);
  const quotePostId = parsed.data.quotePostId ?? null;

  const fieldErrors: NonNullable<SavePostResult["fieldErrors"]> = {};
  if (body.trim() === "") fieldErrors.body = "本文を入れてください";

  const plannedIso = plannedAt ? fromInputValue(plannedAt) : null;
  if (plannedAt && !plannedIso) fieldErrors.plannedAt = "日時の形式が正しくありません";

  const accounts = await connectedAccounts(projectId);
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return { error: "ログインし直してください。" };
  const images = media.length;
  const videos = video ? 1 : 0;
  // 1 つの投稿は、画像か動画 1 本のどちらか（docs/design/video.md の 4.）
  if (images > 0 && videos > 0) fieldErrors.media = "画像と動画は一緒に添えられません。どちらかを外してください。";
  // 送り終えて動画を消した投稿を、動画なしで送り直さない（文だけで送ってしまわないように。docs/design/video.md の 7.）。読むのは利用者の権限（RLS で本人の行だけ）
  if (intent !== "draft" && postId && videos === 0 && images === 0) {
    const { data: removed } = await supabase.from("media_files").select("id").eq("post_id", postId).eq("kind", "video").not("removed_at", "is", null).limit(1);
    if (removed?.length) fieldErrors.media = "添えていた動画は、送り終えたので消しました。動画を選び直してから送ってください。";
  }
  const needReconnect = images > 0 ? await snsNeedingImageReconnect(accounts) : [];
  // Instagram は縦横比を確かめるので、画像の幅と高さを読む（RLS で本人の画像だけ）
  let sizes: { width: number; height: number }[] | undefined;
  if (images > 0 && targets.some((t) => t.sns === "instagram")) {
    const { data: rows } = await supabase.from("media_files").select("id, width, height").eq("kind", "image").in("id", media.map((m) => m.id));
    sizes = (rows ?? []).map((r) => ({ width: r.width, height: r.height }));
  }

  // 送信済み・送信中・取り消し済みの配信先は、もう送らない
  const locked = new Set<SnsKey>();
  if (postId) {
    const { data: existing } = await supabase.from("post_targets").select("sns, status").eq("post_id", postId);
    for (const t of existing ?? []) {
      if (["published", "preparing", "publishing", "deleted"].includes(t.status)) locked.add(t.sns as SnsKey);
    }
  }
  const toSend = targets.filter((t) => !locked.has(t.sns));

  // タグの形は下書きでも確かめる（DB の check で保存できないため）
  if (tagProblem) fieldErrors.targets = `${SNS[tagProblem.sns].label}: ${tagProblem.problem}`;

  // 引用は X だけ（下書きでも。X の画面で送るため）
  if (!fieldErrors.targets && quotePostId && targets.some((t) => t.sns !== "x")) fieldErrors.targets = QUOTE_X_ONLY;

  // TikTok の同意（確かめたもの。予約・今すぐ送るで TikTok を送るときだけ）
  let tiktokChecked: CheckedTikTok | null = null;
  let youtubeChecked: CheckedYouTube | null = null;
  if (intent !== "draft") {
    if (intent === "schedule") {
      if (!plannedIso && !fieldErrors.plannedAt) fieldErrors.plannedAt = "送る日時を決めてください";
      if (plannedIso && new Date(plannedIso).getTime() < Date.now() + MIN_LEAD_MS) {
        fieldErrors.plannedAt = "5 分以上先の日時にしてください";
      }
    }
    if (fieldErrors.targets) {
      // 引用は X だけ（上で決めた）
    } else if (quotePostId) {
      // X の API の引用は、使った分だけ払う方式では使えない（2026-04-20 から。docs/architecture.md の 4.52）
      fieldErrors.targets = QUOTE_NOT_SCHEDULABLE;
    } else if (targets.length === 0) {
      fieldErrors.targets = "送り先の SNS を 1 つ以上選んでください";
    } else if (toSend.length === 0) {
      fieldErrors.targets = "選んだ SNS にはすべて送信済みです";
    } else if (intent === "now" && toSend.every((t) => isManualSns(t.sns))) {
      fieldErrors.targets = "note・Substack は手動で投稿します。予約するか下書きに保存すると、投稿の画面から手動で投稿できます";
    } else if (intent === "now" && toSend.every((t) => isManualSns(t.sns) || (xByHand && t.sns === "x") || (tiktokByHand && t.sns === "tiktok") || (youtubeByHand && t.sns === "youtube"))) {
      fieldErrors.targets = "手動で投稿する SNS だけです。予約するか下書きに保存すると、投稿の画面から手動で投稿できます";
    } else {
      let linkBase: string | undefined;
      // 【】の確かめに使う、本文を書いたのは誰か（画面から来なければ保存してある値）と、結びついたフォーマットの本文（利用者の権限で読み直す）
      const saved = postId ? (await supabase.from("posts").select("format_id, text_origin").eq("id", postId).eq("project_id", projectId).maybeSingle()).data : null;
      const originRaw = parsed.data.textOrigin !== undefined ? parsed.data.textOrigin : (saved?.text_origin ?? null);
      const formatId = parsed.data.formatId !== undefined ? parsed.data.formatId : (saved?.format_id ?? null);
      const formatBody = formatId ? ((await supabase.from("post_formats").select("body").eq("id", formatId).eq("project_id", projectId).maybeSingle()).data?.body ?? null) : null;
      const fillIn = { formatBody, origin: originRaw === "ai" ? ("ai" as const) : originRaw === "self" ? ("self" as const) : null };
      for (const t of toSend) {
        const label = SNS[t.sns].label;
        // 送る文（タグ込み）で確かめる。字数は、短縮リンクに置き換えたあとの長さで数える（画面と同じ。送るときの短縮リンクと同じ長さの仮のもの）
        const text = withHashtags(t.bodyOverride ?? body, t.hashtags);
        const counted = shortLinkShownText(text, t.sns, { enabled: shortLinks, base: linkBase ??= await projectLinkBase(supabase, projectId) });
        const issue = checkTarget(t.sns, counted, { images, videos, sizes }, t.title ?? null).issues[0];
        if (issue) {
          fieldErrors.targets = `${label}: ${ISSUE_LABEL[issue]}`;
          break;
        }
        // 利用者が書き換える印（AI のネタの【作品名】・フォーマットで埋めなかった【変数の名前】）が残っていたら送らない。
        // 自分で書いた本文の【新商品】と、フォーマットの決まった文の【…】は通す（src/lib/posts/fill-in.ts。2026-12-05 通しの確認 6-7）。
        // 直すのは ① 書くの本文か SNS ごとの文面なので、本文の欄のエラーにして ① に戻す（実装担当1 の fix/compose-state）
        const inText = fillInProblem(text, fillIn);
        const left = inText ?? fillInProblem(t.title ?? "", fillIn);
        if (left) {
          fieldErrors.body = fillInMessage(!inText ? `${label} のタイトル` : t.bodyOverride !== null ? `${label} 用の文面` : "本文", left);
          break;
        }
        // 手で投稿する SNS は、つながず、送信の部品もいらない
        if (isManualSns(t.sns)) continue;
        if (!accounts[t.sns]) {
          fieldErrors.targets = `${label} がつながっていないので送れません。下書きとして保存できます。`;
          break;
        }
        if (!canPublish(t.sns)) {
          fieldErrors.targets = `${label} には、まだ送れません。下書きとして保存できます。`;
          break;
        }
        // 画像を送るのに要る権限がない（X は media.write を足す前につないだアカウント）
        if (needReconnect.includes(t.sns)) {
          fieldErrors.targets = `${label} に画像を送るには、つなぎ直しが要ります。プロジェクトの設定の「つないだ SNS」から ${label} をつなぎ直してください。`;
          break;
        }
        // TikTok は、利用者が選んだ公開範囲などを、いまの creator_info で確かめる（docs/design/tiktok.md の 3. と 4.）。手で投稿するなら送らないので見ない
        if (t.sns === "tiktok" && !tiktokByHand) {
          const r = await checkTikTokChoice(createAdminClient(), accounts.tiktok!, parsed.data.tiktok, { scheduled: intent === "schedule" });
          if ("error" in r) {
            fieldErrors.targets = `TikTok: ${r.error}`;
            break;
          }
          tiktokChecked = r;
        }
        // YouTube は、利用者が選んだ公開範囲などと、いまのチャンネルを確かめる（docs/design/youtube.md の 4. と 5.）。手で投稿するなら送らないので見ない
        if (t.sns === "youtube" && !youtubeByHand) {
          const r = await checkYouTubeChoice(createAdminClient(), accounts.youtube!, parsed.data.youtube);
          if ("error" in r) {
            fieldErrors.targets = `YouTube: ${r.error}`;
            break;
          }
          // 1 日 5 本まで（太平洋時間の 1 日。送信ジョブの reserve_youtube_upload と同じ日の区切り。docs/design/youtube.md の 6.）
          const at = intent === "now" ? new Date() : new Date(plannedIso!);
          if ((await youtubeSchedulesOnDay(supabase, at, postId)) >= YOUTUBE_USER_DAILY_UPLOADS) {
            fieldErrors.targets = `YouTube: この日は上限の 1 日 ${YOUTUBE_USER_DAILY_UPLOADS} 本を超えます。別の日にするか、「YouTube は手動で投稿する」を選んでください`;
            break;
          }
          youtubeChecked = r;
        }
        // X の月の上限（送信ジョブと同じ判定。予約は送る時刻の月で見る）。「X は手で投稿する」を選んでいれば、X は送らないので見ない
        if (t.sns === "x" && !xByHand) {
          const at = intent === "now" ? new Date() : new Date(plannedIso!);
          const v = await xSendVerdict(createAdminClient(), userId, { text, altCount: media.filter((m) => m.altText.trim()).length, at });
          if (v.over) {
            fieldErrors.targets = `${xOverMessage(v.over, v)}。X を外すか、「X は手動で投稿する」を選んでください`;
            break;
          }
        }
      }
    }
  }

  if (Object.keys(fieldErrors).length > 0) return { fieldErrors };

  // X・TikTok を手で投稿する（予約・今すぐ送るで、その SNS を送る SNS に入れているとき）。その SNS は送り直さず、自動では送らない
  const xHand = intent !== "draft" && xByHand && toSend.some((t) => t.sns === "x");
  const tiktokHand = intent !== "draft" && tiktokByHand && toSend.some((t) => t.sns === "tiktok");
  const youtubeHand = intent !== "draft" && youtubeByHand && toSend.some((t) => t.sns === "youtube");
  const hands: ByHandSns[] = [...(xHand ? (["x"] as const) : []), ...(tiktokHand ? (["tiktok"] as const) : []), ...(youtubeHand ? (["youtube"] as const) : [])];
  // TikTok を送るときは、同意の記録を書いてから予約にする（記録の前に送信ジョブが TikTok を取り出さないように）
  const tiktokSend = intent !== "draft" && !tiktokHand && tiktokChecked !== null && toSend.some((t) => t.sns === "tiktok");
  // YouTube も同じく、同意の記録を書いてから予約にする
  const youtubeSend = intent !== "draft" && !youtubeHand && youtubeChecked !== null && toSend.some((t) => t.sns === "youtube");

  // 失敗した配信先を、送り直せる状態に戻す
  if (intent !== "draft" && postId) {
    const { error } = await supabase.rpc("requeue_failed_targets", { p_post_id: postId, p_sns: toSend.map((t) => t.sns).filter((s) => !(hands as string[]).includes(s)) });
    if (error) return { error: "保存できませんでした。時間をおいてもう一度お試しください。" };
  }

  const sendAt = intent === "now" ? new Date().toISOString() : plannedIso;
  const { data: savedId, error } = await supabase.rpc("save_post", {
    p_post_id: postId as string,
    p_project_id: projectId,
    p_body: body,
    p_planned_at: sendAt as string,
    // 手で投稿するときは、いったん下書きで保存し、送らない印を付けてから予約にする（印を付ける前に送信ジョブが取り出さないように）
    p_status: intent === "draft" || hands.length > 0 || tiktokSend || youtubeSend ? "draft" : "scheduled",
    p_targets: targets.map((t) => ({
      sns: t.sns,
      title: hasTitleField(t.sns) ? (t.title ?? null) : null,
      body_override: t.bodyOverride,
      social_account_id: isManualSns(t.sns) ? null : (accounts[t.sns] ?? null),
      quote_post_id: t.sns === "x" ? quotePostId : null,
      hashtags: t.hashtags,
    })),
    p_text_origin: (parsed.data.textOrigin ?? null) as string,
  });
  if (error || !savedId) {
    return { error: "保存できませんでした。時間をおいてもう一度お試しください。" };
  }

  if (youtubeSend) {
    const yt = toSend.find((t) => t.sns === "youtube")!;
    try {
      await writeYouTubeConsent(createAdminClient(), {
        userId,
        postId: savedId,
        title: yt.title ?? "",
        // 送信ジョブの rawText（送る文面。タグ込み）と同じもので指紋をとる（TikTok と同じ）
        text: withHashtags(yt.bodyOverride ?? body, yt.hashtags),
        checked: youtubeChecked!,
      });
    } catch (e) {
      console.error("[savePost] YouTube の同意を記録できませんでした", e);
      return { error: "保存できませんでした。時間をおいてもう一度お試しください。" };
    }
    if (hands.length === 0 && !tiktokSend) {
      const { error: statusError } = await supabase.from("posts").update({ status: "scheduled" }).eq("id", savedId).eq("project_id", projectId);
      if (statusError) return { error: "保存できませんでした。時間をおいてもう一度お試しください。" };
    }
  }

  if (tiktokSend) {
    const tk = toSend.find((t) => t.sns === "tiktok")!;
    try {
      await writeTikTokConsent(createAdminClient(), {
        userId,
        postId: savedId,
        title: tk.title ?? "",
        text: withHashtags(tk.bodyOverride ?? body, tk.hashtags),
        mediaIds: media.map((m) => m.id),
        checked: tiktokChecked!,
      });
    } catch (e) {
      console.error("[savePost] TikTok の同意を記録できませんでした", e);
      return { error: "保存できませんでした。時間をおいてもう一度お試しください。" };
    }
    if (hands.length === 0) {
      const { error: statusError } = await supabase.from("posts").update({ status: "scheduled" }).eq("id", savedId).eq("project_id", projectId);
      if (statusError) return { error: "保存できませんでした。時間をおいてもう一度お試しください。" };
    }
  }

  if (hands.length > 0) {
    const late: string[] = [];
    for (const sns of hands) {
      let marked;
      try {
        marked = await markByHand(createAdminClient(), savedId, userId, sns);
      } catch (e) {
        console.error("[savePost] 手動で投稿する印を付けられませんでした", sns, e);
        return { error: "保存できませんでした。時間をおいてもう一度お試しください。" };
      }
      // 送信ジョブが先に取り出していた（読んだときは送信待ちだった）。自動で送られるので、手では出さないよう知らせる
      if (!marked.ok) late.push(byHandTooLateMessage(sns, marked.status));
    }
    // 印を付けられなくても、ほかの SNS は予約に戻す（利用者が送るつもりのもの）
    const { error: statusError } = await supabase.from("posts").update({ status: "scheduled" }).eq("id", savedId).eq("project_id", projectId);
    if (statusError) return { error: "保存できませんでした。時間をおいてもう一度お試しください。" };
    if (late.length > 0) return { error: late.join(" ") };
  }

  // 選んでいた投稿のフォーマットを覚える（下書きから再開したときに戻す）。同じ持ち主・同じプロジェクトのものだけ（DB のトリガー posts_check_format）。
  // 覚えられなくても投稿の保存は済んでいるので、続ける
  if (parsed.data.formatId !== undefined) {
    const { error: formatError } = await supabase.from("posts").update({ format_id: parsed.data.formatId }).eq("id", savedId).eq("project_id", projectId);
    if (formatError) console.error("[savePost] フォーマットを覚えられませんでした", formatError.message);
  }

  // ロードマップのタスクから作った投稿なら、結びつける（その投稿が送られたら、タスクの進み具合に数える。4.23）
  if (roadmapItemId) {
    const { error: linkError } = await supabase.from("posts").update({ roadmap_item_id: roadmapItemId }).eq("id", savedId).eq("project_id", projectId);
    if (linkError) console.error("[savePost] タスクに結びつけられませんでした", linkError.message);
  }

  // 画像を、渡した順と代わりの文にそろえる（外した画像は消える）。動画もそろえる（外した・入れ替えた動画は消える）。送る前に済ませる。
  // 画像と動画は同じ投稿に混ぜられない（DB のトリガー）ので、動画を外すときは画像より先に、添えるときは画像のあとにする
  try {
    const admin = createAdminClient();
    if (!video) await attachVideo(admin, userId, savedId, null, { keepRemoved: media.length === 0 });
    await attachMedia(admin, userId, savedId, media);
    if (video) await attachVideo(admin, userId, savedId, video);
  } catch (e) {
    if (e instanceof MediaError) return { fieldErrors: { media: e.userMessage } };
    console.error("[savePost] 画像を保存できませんでした", e);
    return { error: "画像を保存できませんでした。時間をおいてもう一度お試しください。" };
  }

  // この画面で付けたシリーズの記録を、この投稿に結びつける（以後はリセットで消さない）。失敗しても投稿の保存は済んでいるので、続ける
  try {
    await attachRounds(supabase, [...new Set(parsed.data.formatRoundIds)], savedId);
  } catch (e) {
    console.error("[savePost] シリーズの記録を結びつけられませんでした", e);
  }

  // 「ネタ帳から」入れたメモに「投稿にした」の印を付ける（ネタ帳の「下書きにする」と同じ）。失敗しても投稿の保存は済んでいるので、続ける
  try {
    await markNotesUsed(supabase, [...new Set(noteIds)], savedId, projectId);
  } catch (e) {
    console.error("[savePost] メモに印を付けられませんでした", e);
  }

  // 本文の URL の短縮リンクを用意する（送るときに置き換わる。4.22）。失敗しても保存は済んでいるので、元の URL のまま送る
  try {
    await preparePostLinks(createAdminClient(), { ownerId: userId, projectId, postId: savedId, enabled: shortLinks });
  } catch (e) {
    console.error("[savePost] 短縮リンクを用意できませんでした", e);
  }

  // 今すぐ送るは、ここでは保存だけして投稿の id を返す。画面が続けて sendSavedPost で送り、その間、送り先ごとの進み具合を出す（4.36）。
  // 画面を閉じても、保存した投稿は「いま送る予約」なので、次の送信ジョブ（1 分ごと）が送る
  if (intent === "now") return { sendPostId: savedId };

  revalidatePath(`/projects/${projectId}`, "layout");

  if (intent === "schedule") {
    redirect(`/projects/${projectId}/calendar?week=${toYmd(new Date(plannedIso!))}&done=scheduled`);
  }
  // 下書きに保存したら、開いていたステップのまま（前は ⑤ のまとめに飛んだ。2026-11-18 PMO の付箋 17）
  const step = parsed.data.step ? `&step=${parsed.data.step}` : "";
  // 新しい版の帯から保存したときは、その合図を付ける（同じ URL のまま保存し直しても、帯が移ったと気づけるように）
  const reload = parsed.data.reloadToken ? `&r=${parsed.data.reloadToken}` : "";
  redirect(`/projects/${projectId}/posts/${savedId}?done=saved${step}${reload}`);
}

// 失敗したときは { error } を返し、作成画面に出す（成功したときはカレンダーへ移る）
export async function deletePost(projectId: string, postId: string): Promise<{ error?: string }> {
  if (!z.uuid().safeParse(projectId).success || !z.uuid().safeParse(postId).success) redirect("/projects");
  const supabase = await createClient();
  const { error } = await supabase.from("posts").delete().eq("project_id", projectId).eq("id", postId);
  if (error) return { error: "投稿を削除できませんでした。時間をおいて、もう一度お試しください。" };
  revalidatePath(`/projects/${projectId}`, "layout");
  redirect(`/projects/${projectId}/calendar?done=deleted`);
}

// 送り終えたかどうか（投稿の画面の ?done=）
export type SendDone = "sent" | "sending" | "send_failed" | "preparing";

// 今すぐ送る（savePost で保存した投稿を送る）。送り終えたら投稿の画面に移る。
// 「いま送る予約」になっている本人の投稿だけを送る（isSendNowPost）
export async function sendSavedPost(projectId: string, postId: string): Promise<{ error?: string }> {
  if (!z.uuid().safeParse(projectId).success || !z.uuid().safeParse(postId).success) return { error: "入力の形式が正しくありません。" };
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return { error: "ログインし直してください。" };
  const { data: post } = await supabase.from("posts").select("id, status, planned_at").eq("id", postId).eq("project_id", projectId).maybeSingle();
  if (!post) return { error: "投稿が見つかりません。" };
  if (!isSendNowPost(post, new Date())) return { error: "この投稿は、いま送る投稿ではありません。" };

  // 予約ジョブと重なっても、claim_due_targets が同じ配信先を 2 回取り出さない
  let done: SendDone = "sent";
  try {
    const outcomes = await publishDueTargets(createAdminClient(), publisherDeps(), { postId });
    if (outcomes.length === 0) done = "sending";
    else if (outcomes.some((o) => o.result === "failed" || o.result === "retry")) done = "send_failed";
    // 画像の準備中（Threads・Instagram）や、時間が足りず次の回に回したものは、次の送信ジョブ（1 分ごと）で続きを送る
    else if (outcomes.some((o) => o.result === "preparing" || o.result === "deferred")) done = "preparing";
  } catch (e) {
    console.error("[sendSavedPost] 送信に失敗しました", e);
    done = "send_failed";
  }
  revalidatePath(`/projects/${projectId}`, "layout");
  redirect(`/projects/${projectId}/posts/${postId}?done=${done}`);
}
