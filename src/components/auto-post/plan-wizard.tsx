"use client";

import { Term } from "@/components/ui/term";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge, Chip } from "@/components/ui/chip";
import { ErrorBanner } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { HelpTip } from "@/components/ui/help";
import { DisclosureBox } from "@/components/ui/disclosure";
import { SnsTag } from "@/components/ui/marks";
import { Steps } from "@/components/ui/steps";
import { saveAutoPlan } from "@/lib/auto-post/actions";
import { pickSchedule, sameSchedule, scheduleAfterChange } from "@/lib/auto-post/schedule-pick";
import { IG_LINK_NO_TARGET, igLinkLineText, isReviewOnlySns, KIND_LABELS, kindSummary, manualSnsNote, TARGET_MODE_LABELS, X_LINK_NO_TARGET, X_LINK_ROOM_NOTE, xLinkNoRoomText, xLinkTargetText } from "@/lib/auto-post/labels";
import { seriesLength } from "@/lib/auto-post/series-length";
import { xLinkSuffix } from "@/lib/auto-post/x-link";
import { firstNewDueTime, runsPerMonth } from "@/lib/auto-post/schedule";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { formatShort } from "@/lib/time";
import { AUTO_NAME_MAX, DEFAULT_LEAD_HOURS } from "@/lib/auto-post/schema";
import { suggestSchedules, type KindSuggestion, type SuggestMaterials } from "@/lib/auto-post/suggest";
import {
  AUTO_KINDS_STAGE_A,
  AUTO_SNS_STAGE_A,
  TARGET_MODES,
  materialsForInput,
  type AutoKind,
  type AutoImage,
  type AutoMaterials,
  type AutoPlan,
  type AutoPlanInput,
  type AutoSample,
  type AutoSchedule,
  type AutoTargets,
  type TargetMode,
} from "@/lib/auto-post/types";
import type { SeriesFormatCard } from "@/lib/auto-post/ui-queries";
import type { TimeTrends } from "@/lib/metrics/time-bands";
import { X_FIXED_BODY, aiVars, handVars, seriesForPlan, type PlanVars } from "@/lib/post-formats/series";
import { PlanVarsFields, planVarsReady } from "./plan-vars";
import { SNS, isManualSns, type SnsKey } from "@/lib/sns";
import { scheduleText } from "./format";
import { choiceKey, defaultFormatId, formatRows, formatsLink, kindCards, KindPicker, type KindChoice, type WinnersCard } from "./kind-picker";
import { ReviewFlow, ReviewReason, StageCSns } from "./review-why";
import { fitImageToFormat } from "@/lib/auto-post/format-image";
import { formatsBackHref } from "@/lib/post-formats/back";
import { withAutoBack, type AutoBack } from "@/lib/auto-post/back";
import { ImagePicker } from "./image-picker";
import { clearWizardSnapshot, readWizardSnapshot, writeWizardSnapshot } from "./wizard-snapshot";
import { EDIT_FRESH_PARAM } from "@/lib/auto-post/back";
import { SampleCard } from "./sample-card";
import { AUTO_POST_ESTIMATE_USD } from "@/lib/ai/pricing";
import { formatSns } from "@/lib/post-formats/targets";
import { USD_JPY, xMonthYen, xPostYen } from "@/lib/sns/x/pricing";

// 自動の投稿を始める・直す（docs/design/auto-post.md の 1.4・1.5・1.7）。
// 「1 何を › 2 どこに › 3 どのくらい › 4 確かめる」。いまのステップの項目だけ出す。何を・どのくらいの案は AI を呼ばずに決まりで出す（suggest.ts）

export type WizardMaterials = {
  counts: SuggestMaterials;
  seriesFormats: SeriesFormatCard[];
  plainFormats: { id: string; name: string }[];
  destinations: { id: string; label: string }[];
  events: number;
  pillars: number;
  pillarNames: string[];
};

type Props = {
  projectId: string;
  plan: AutoPlan | null; // 直すときだけ
  // 編集のとき: もう作った、これから送る投稿（これらは前の設定のまま送る。保存のポップアップで知らせる）
  made?: { dueAt: string; postId: string }[];
  // もう回の行がある日時（作った・飛ばした・止めた回など。新しい設定でも作り直さない）
  takenDueAts?: string[];
  materials: WizardMaterials;
  kindSuggestion: KindSuggestion;
  connected: SnsKey[];
  planRoles: SnsKey[];
  trends: TimeTrends | null;
  planFrequency: string | null;
  today: string; // 日本時間の YYYY-MM-DD（数え始めの日）
  // 伸びた投稿から来たとき（docs/design/winning-posts.md の 5.）。そのシリーズのフォーマット・伸びた SNS・時刻を選んでおく（始めるのは利用者）
  preset?: WizardPreset | null;
  // 「伸びた投稿から」のカード（始めるときだけ。docs/design/winning-posts.md の 3. の A）
  winners?: WinnersCard | null;
  photo: { enabled: boolean; acknowledged: boolean }; // 自動の回の画像（鍵があるか・AI の画像の注意を読んだか）
  // X に付けるリンクの行き先（X のプロフィールのリンク → リンク先の 1 つ目。なければ「リンクを付ける」を選べない。x-link.ts）
  xLinkTarget: { label: string; source: "profile" | "destination" } | null;
  // Instagram の本文の最後に入れる一言（リンク先があれば毎回。なければ null で、URL を外すだけ。ig-link.ts・2026-12-05 オーナーの決定 B）
  igLink?: { line: string; hasProfileLink: boolean } | null;
};

export type WizardPreset = { formatId: string; sns: SnsKey[]; time: string | null; timeReason: string };

type Step = "what" | "where" | "when" | "confirm";
const STEPS: { key: Step; label: string }[] = [
  { key: "what", label: "何を" },
  { key: "where", label: "どこに" },
  { key: "when", label: "どのくらい" },
  { key: "confirm", label: "確認する" },
];

const WEEKDAYS: { n: number; label: string }[] = [
  { n: 1, label: "月" },
  { n: 2, label: "火" },
  { n: 3, label: "水" },
  { n: 4, label: "木" },
  { n: 5, label: "金" },
  { n: 6, label: "土" },
  { n: 7, label: "日" },
];
const TIMES = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`);


type WizardSnapshot = {
  step: Step;
  kind: AutoKind | null;
  materials: AutoMaterials;
  targets: AutoTargets;
  targetsTouched: boolean;
  xLink: "never" | "always";
  schedule: AutoSchedule | null;
  // 利用者が「どのくらい」を選んだか（前の版の途中の状態にはないので、ないときは schedule があるかで決める）
  scheduleTouched?: boolean;
  custom: boolean;
  instructions: string[];
  image: AutoImage | null;
  name: string;
};

export function PlanWizard(p: Props) {
  const router = useRouter();
  const editing = !!p.plan;
  // 編集も「1 何を」から（いまの設定を選んだ状態で）。確認の段から始めると、どこを直すのかわかりにくい（2026-12-05 オーナーの指示）
  const [step, setStep] = useState<Step>("what");
  // フォーマットの画面へ（作ったら・編集したら、この画面に戻るリンクが出る）
  // ほかの画面（フォーマット・ネタ帳・アカウントの方針・プロジェクトの設定・お知らせ）へ移るときの戻り先（?back=。src/lib/auto-post/back.ts）
  const back: AutoBack = p.plan ? { kind: "plan-edit", planId: p.plan.id } : { kind: "auto-new" };
  const formatsHref = formatsBackHref(p.projectId, back);
  const cards = kindCards(
    {
      seriesFormats: p.materials.seriesFormats,
      plainFormats: p.materials.plainFormats,
      destinations: p.materials.destinations,
      events: p.materials.events,
      pillarNames: p.materials.pillarNames,
      unusedNotes: p.materials.counts.unusedNotes,
      unusedPhotoNotes: p.materials.counts.unusedPhotoNotes,
    },
    p.projectId,
    formatsHref,
    back,
  );
  const rows = formatRows(p.materials, formatsHref);
  // 伸びた投稿の画面から来たときのフォーマット（おすすめはカード「フォーマットから」）。直すときは出さない
  const presetFormat = editing || !p.preset ? null : (p.materials.seriesFormats.find((f) => f.id === p.preset!.formatId) ?? null);
  const seriesCard = cards.find((c) => c.choice.kind === "series" && !c.off) ?? null;
  const presetCard = presetFormat ? seriesCard : null;
  const suggested = editing ? null : (presetCard ?? cards.find((c) => c.choice.kind === p.kindSuggestion.kind && !c.off) ?? null);
  // 始めるときは、おすすめを初めから選んでおく（フォーマットは、伸びた投稿のもの → defaultFormatId）
  const startFormatId = suggested?.choice.kind === "series" ? (presetFormat?.id ?? defaultFormatId(p.materials, true)) : undefined;
  const [kind, setKind] = useState<AutoKind | null>(p.plan?.kind ?? suggested?.choice.kind ?? null);
  const [materials, setMaterials] = useState<AutoMaterials>(p.plan?.materials ?? (startFormatId ? { format_id: startFormatId } : {}));
  // 種類・フォーマットを選び直したら、前の材料の設定は残さない（直すときに元のものへ戻したら、元の設定に戻す）
  const choose = (c: KindChoice) => {
    const original = p.plan && p.plan.kind === c.kind && p.plan.materials.format_id === c.formatId;
    // フォーマットに送り先があれば「どこに」の初めの値にする（自分で「どこに」を変えたあとは上書きしない。2026-12-04 オーナーの指示）
    const fromFormat = c.formatId && !original && !targetsTouched ? formatTargets(c.formatId) : null;
    if (fromFormat) setTargets(fromFormat);
    setKind(c.kind);
    setMaterials(original ? p.plan!.materials : c.formatId ? { format_id: c.formatId } : {});
    // 選び直したら、画像の設定も選び直してもらう（フォーマットの画像・商品の紹介の写真は、選んだもので選べるかが変わる）
    setImage(original ? (p.plan!.image ?? null) : null);
    // 「どのくらい」を選ぶ前なら、選んだものに合う案を出し直す。選んだあと（編集では保存してある設定）は残す
    // （空にすると案の 1 つ目がそのまま保存され、送る時刻が変わっていた。2026-12-05 本番の編集・2026-12-06 本番の新しく作るとき）
    setSchedule((s) => scheduleAfterChange(s, scheduleTouched));
  };
  const pick = (c: KindChoice) => {
    if (c.kind === kind) return;
    // 「フォーマットから」は、選べるものが 1 つだけならそれを選んでおく（おすすめで始まるときの AI の形の 1 つ目は、始めるときだけ）
    choose(c.kind === "series" ? { kind: "series", formatId: p.plan?.kind === "series" ? p.plan.materials.format_id : defaultFormatId(p.materials, false) } : c);
  };
  const pickFormat = (id: string) => {
    if (kind === "series" && materials.format_id === id) return;
    choose({ kind: "series", formatId: id });
  };
  const autoSns = AUTO_SNS_STAGE_A.filter((s) => p.connected.includes(s));
  // フォーマットに覚えた送り先のうち、自動で送れるもの（なければ null）
  const formatTargets = (formatId: string): AutoTargets | null => {
    const f = p.materials.seriesFormats.find((x) => x.id === formatId);
    // 自動で送れる SNS のうちつないだもの（本文が毎回同じ形なら X は外す）。src/lib/post-formats/targets.ts の formatSns
    const sns = f ? formatSns(f.sns, autoSns.filter((s) => !(f.fixedBody && s === "x"))).use : [];
    return sns.length ? Object.fromEntries(sns.map((s) => [s, TARGET_MODES[s][0]])) : null;
  };
  const [targetsTouched, setTargetsTouched] = useState(false);
  const [rawTargets, setTargets] = useState<AutoTargets>(() => {
    if (p.plan) return p.plan.targets;
    const fromFormat = !presetCard && startFormatId ? formatTargets(startFormatId) : null;
    if (fromFormat) return fromFormat;
    const fromPreset = presetCard ? autoSns.filter((s) => p.preset!.sns.includes(s)) : [];
    const preferred = fromPreset.length ? fromPreset : autoSns.filter((s) => p.planRoles.includes(s));
    const picked = preferred.length ? preferred : autoSns.filter((s) => s !== "note" && s !== "substack");
    const fixed = !!startFormatId && !!p.materials.seriesFormats.find((f) => f.id === startFormatId)?.fixedBody;
    return Object.fromEntries(picked.filter((s) => !(fixed && s === "x")).map((s) => [s, TARGET_MODES[s][0]]));
  });
  // 本文が毎回同じシリーズのフォーマット（X を選べない。X_FIXED_BODY）。直すときに前から X があっても、送り先から外して見せ・保存する。
  // 「自分で入れる」変数を「AI に考えてもらう」にすると本文が変わるので、決め方を入れて見る
  const formatCard = kind === "series" ? p.materials.seriesFormats.find((f) => f.id === materials.format_id) : undefined;
  const planSeries = formatCard ? seriesForPlan(formatCard.series, (materials.format_vars ?? {}) as PlanVars).series : null;
  const fixedBody = !!formatCard && !!planSeries && aiVars(planSeries).length > 0 && !aiVars(planSeries).some((v) => formatCard.bodyVars.includes(v.name));
  const targets: AutoTargets = fixedBody && rawTargets.x ? Object.fromEntries(Object.entries(rawTargets).filter(([s]) => s !== "x")) : rawTargets;
  const [xLink, setXLink] = useState<"never" | "always">(p.plan?.xLink ?? "never");
  // シリーズは、フォーマットの文（毎回同じ言葉を入れ、AI の変数は空）とタグの行に、リンクの分を足して X に入るかを数える（series-length.ts）
  const xLen =
    formatCard && targets.x
      ? seriesLength(formatCard.body, ["x"], () => formatCard.xTags, { x: xLinkSuffix("https://example.com") }, seriesForPlan(formatCard.series, (materials.format_vars ?? {}) as PlanVars).fixed)
      : undefined;
  const xLinkNoRoom = !!xLen && xLen.fixedLength >= xLen.max;
  const canXLink = !!p.xLinkTarget && !xLinkNoRoom;
  const [schedule, setSchedule] = useState<AutoSchedule | null>(p.plan?.schedule ?? null);
  // 利用者が「どのくらい」を選んだか。編集では保存してある設定を選んだものとして扱う（送り先などを変えても残す。schedule-pick.ts）
  const [scheduleTouched, setScheduleTouched] = useState(!!p.plan);
  const [custom, setCustom] = useState(false);
  const [instructions, setInstructions] = useState<string[]>(p.plan?.instructions ?? []);
  const [picked, setImage] = useState<AutoImage | null>(p.plan?.image ?? null);
  const [photoAck, setPhotoAck] = useState(p.photo.acknowledged);
  const [name, setName] = useState(p.plan?.name ?? "");
  const [consent, setConsent] = useState(false);
  // 編集の保存の前のポップアップ。新しい設定で作る最初の投稿の日時は、押したときに計算する（描くたびに時刻を読まない）
  const [confirmSave, setConfirmSave] = useState(false);
  const [firstNew, setFirstNew] = useState<Date | null>(null);
  const openSaveNotice = () => {
    setFirstNew(schedule ? firstNewDueTime(schedule, p.takenDueAts ?? (p.made ?? []).map((m) => m.dueAt)) : null);
    setConfirmSave(true);
  };
  const [sample, setSample] = useState<AutoSample | null>(null);
  const [adopt, setAdopt] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 別の画面から戻ったときに、同じ段・同じ選択に戻す（wizard-snapshot.ts）。描いたあとに読む（サーバーの描画と食い違わないように）
  const planId = p.plan?.id ?? null;
  // 戻し終わるまでは書かない（開いた直後の初めの値で、保存しておいた選択を上書きしないように）
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // 一覧・詳しい画面の「編集」から開いたとき（?fresh=1）は、前の途中の状態を使わずに「1 何を」から。
    // 印は道から外す（このあと別の画面へ行ってブラウザの戻るで帰ったときは、途中の状態に戻すため）
    const url = new URL(window.location.href);
    if (url.searchParams.has(EDIT_FRESH_PARAM)) {
      clearWizardSnapshot(p.projectId, planId);
      url.searchParams.delete(EDIT_FRESH_PARAM);
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
    const snap = readWizardSnapshot<WizardSnapshot>(p.projectId, planId);
    if (snap) {
      // 消えたフォーマットを選んでいたら、フォーマットは選び直してもらう
      const formatGone = snap.kind === "series" && !!snap.materials.format_id && !p.materials.seriesFormats.some((f) => f.id === snap.materials.format_id);
      /* eslint-disable react-hooks/set-state-in-effect -- 保存しておいた選択を、描いたあとに 1 回だけ戻す */
      setStep(formatGone ? "what" : snap.step);
      setKind(snap.kind);
      setMaterials(formatGone ? {} : snap.materials);
      setTargets(snap.targets);
      setTargetsTouched(snap.targetsTouched);
      setXLink(snap.xLink);
      setSchedule(snap.schedule);
      setScheduleTouched(snap.scheduleTouched ?? (editing || snap.schedule != null));
      setCustom(snap.custom);
      setInstructions(snap.instructions);
      setImage(snap.image);
      setName(snap.name);
    }
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    // 開いたときに 1 回だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!ready) return;
    const snap: WizardSnapshot = { step, kind, materials, targets: rawTargets, targetsTouched, xLink, schedule, scheduleTouched, custom, instructions, image: picked, name };
    writeWizardSnapshot(p.projectId, planId, snap);
  }, [ready, p.projectId, planId, step, kind, materials, rawTargets, targetsTouched, xLink, schedule, scheduleTouched, custom, instructions, picked, name]);
  const [pending, start] = useTransition();

  const snsList = Object.keys(targets) as SnsKey[];
  // 「確かめて送る」にした SNS（X・TikTok・YouTube は決まりで、Threads などは利用者が選んだとき）
  const reviewSns = snsList.filter((s) => targets[s] === "review");
  // 決まりで出すだけなので、描くたびに出し直す（安い）
  const options = kind
    ? suggestSchedules({
        kind,
        materials: p.materials.counts,
        targets: snsList,
        trends: p.trends,
        planFrequency: p.planFrequency,
        start: p.today,
        fromWinner: presetCard && p.preset?.time && kind === "series" && materials.format_id === p.preset.formatId ? { time: p.preset.time, reason: p.preset.timeReason } : undefined,
      })
    : [];
  const withStart = (s: AutoSchedule): AutoSchedule => ({
    ...s,
    start: s.start || p.today,
  });
  // 使う設定と、案の上に出す札（編集の「いまの設定」・案から消えた「選んだもの」。schedule-pick.ts）
  const { effective: effectiveSchedule, pinned } = pickSchedule({ chosen: schedule, custom, options: options.map((o) => withStart(o.schedule)), saved: p.plan?.schedule ?? null });

  const whatOk =
    !!kind &&
    AUTO_KINDS_STAGE_A.includes(kind) &&
    (kind !== "series" || (!!materials.format_id && planVarsReady(formatCard?.series, materials.format_vars as PlanVars | undefined) && !!planSeries && aiVars(planSeries).length > 0));
  const seriesFormat = kind === "series" ? (p.materials.seriesFormats.find((f) => f.id === materials.format_id) ?? null) : null;
  const formatHasImage = !!seriesFormat?.hasImage;
  const formatHasHeadline = !!seriesFormat?.hasHeadline;
  // シリーズでフォーマットに画像の設定があれば、いつもフォーマットのとおり（選ばせない。保存のサーバーの操作も同じ関数で合わせる）
  const image = fitImageToFormat(kind, seriesFormat, picked, p.photo.enabled);
  // 画像を選んだら、AI の画像の注意を読んでから次へ（DB の save_auto_plan も断る）
  const whereOk = snsList.length > 0 && (!image || photoAck);
  const whenOk = !!effectiveSchedule && effectiveSchedule.weekdays.length > 0;

  const defaultName = kind === "series" ? (p.materials.seriesFormats.find((f) => f.id === materials.format_id)?.name ?? KIND_LABELS.series) : kind ? KIND_LABELS[kind] : "";
  const input = (): Omit<AutoPlanInput, "consent"> | null =>
    kind && effectiveSchedule
      ? {
          id: p.plan?.id,
          name: (name.trim() || defaultName).slice(0, AUTO_NAME_MAX),
          kind,
          materials: materialsForInput(materials),
          targets,
          xLink: targets.x && canXLink ? xLink : "never",
          schedule: effectiveSchedule,
          instructions,
          image,
          leadHours: p.plan?.leadHours ?? DEFAULT_LEAD_HOURS,
        }
      : null;

  const go = (s: Step) => {
    setError(null);
    setStep(s);
  };
  // 上の段の番号で移れる段。前の段はいつでも。編集のときは、前の段がそろっていれば先の段にも（全部の段がもう埋まっているため）
  const reach: Record<Step, boolean> = { what: true, where: whatOk, when: whatOk && whereOk, confirm: whatOk && whereOk && whenOk };
  const stepIndex = (k: Step) => STEPS.findIndex((x) => x.key === k);
  const canGo = (k: Step) => reach[k] && (editing || stepIndex(k) < stepIndex(step));

  const monthly = effectiveSchedule ? runsPerMonth(effectiveSchedule) : 0;
  // 「AI に考えてもらう」を選んだ「自分で入れる」変数の分を足す
  const aiVarCount = formatCard ? handVars(formatCard.series).filter((v) => { const c = materials.format_vars?.[v.name]; return !!c && "instruction" in c; }).length : 0;
  const aiYen = Math.round(monthly * (AUTO_POST_ESTIMATE_USD.perRun + aiVarCount * AUTO_POST_ESTIMATE_USD.perHandVar) * USD_JPY);
  // 画像は 1 枚 約 $0.035、場面を Claude が書くと 約 $0.05（docs/design/auto-sample-image.md の 4.）。多めの $0.05 で数える
  const imageYen = image ? Math.round(monthly * AUTO_POST_ESTIMATE_USD.image * USD_JPY) : 0;
  // X は投稿をつくると同じ数（src/lib/sns/x/pricing.ts の xPostYen・xMonthYen。1 本の円 × 本数を 10 円単位に）
  const xYen = targets.x ? xMonthYen(monthly, xLink === "always") : 0;
  // 1 本あたり（月の目安の下に小さく出す。10 円より小さいときは小数 1 桁。docs/architecture.md 4.75 の「2.3 円・31 円」とそろう）
  const perPost = (usd: number) => {
    const yen = usd * USD_JPY;
    return yen < 10 ? String(Math.round(yen * 10) / 10) : String(Math.round(yen));
  };
  const perPostText = [
    `AI 約 ${perPost(AUTO_POST_ESTIMATE_USD.perRun + aiVarCount * AUTO_POST_ESTIMATE_USD.perHandVar)} 円`,
    ...(image ? [`画像 約 ${perPost(AUTO_POST_ESTIMATE_USD.image)} 円`] : []),
    ...(targets.x ? [`X 約 ${xPostYen(xLink === "always")} 円`] : []),
  ].join("・");

  return (
    <div className="flex flex-col gap-5 max-sm:gap-4">
      <div className="flex flex-col gap-3">
        <h1 className="text-[28px] leading-tight font-bold max-sm:text-[24px]">{editing ? "自動投稿を編集" : "自動投稿をはじめる"}</h1>
        <div className="max-sm:hidden">
          {/* ステップの印は押せない。動くのは下の「次へ」「戻る」だけ（投稿をつくると同じ。2026-11-15 オーナーの指示） */}
          <Steps steps={STEPS} current={step} canGo={canGo} onGo={go} label="自動投稿の段取り" />
        </div>
        <MobileSteps current={step} canGo={canGo} onGo={go} />
      </div>
      {error && <ErrorBanner>{error}</ErrorBanner>}

      {step === "what" && (
        <>
          <KindPicker
            cards={cards}
            value={choiceKey(kind ? { kind } : null)}
            suggestedKey={suggested?.key ?? null}
            winners={editing ? null : p.winners}
            winnersHref={`/projects/${p.projectId}/auto/winners`}
            formats={rows}
            formatId={kind === "series" ? materials.format_id : undefined}
            newFormatHref={formatsLink(formatsHref, "new", "choose")}
            onPickFormat={pickFormat}
            // 自分で入れる変数の決め方は、選んだフォーマットの行のすぐ下に出す（ページの下に出すと、選んでも何も起きないように見える。2026-12-04 PM）
            formatDetail={
              formatCard && handVars(formatCard.series).length > 0 ? (
                <div className="flex flex-col gap-2">
                  <PlanVarsFields
                    series={formatCard.series}
                    bodyVars={formatCard.bodyVars}
                    value={(materials.format_vars ?? {}) as PlanVars}
                    onChange={(v) => setMaterials({ ...materials, format_vars: v })}
                  />
                  {planSeries && aiVars(planSeries).length === 0 && planVarsReady(formatCard.series, materials.format_vars as PlanVars | undefined) && (
                    <p className="text-xs font-semibold text-danger">毎回同じ投稿になるので、このままでは送れません。どれか 1 つの変数を「毎回ちがう言葉を AI が考える」にしてください。</p>
                  )}
                </div>
              ) : null
            }
            onChange={pick}
          />

          {kind && <KindDetail kind={kind} materials={materials} setMaterials={setMaterials} m={p.materials} projectId={p.projectId} back={back} />}

          <Nav
            back={
              <ButtonLink href={editing ? `/projects/${p.projectId}/auto/${p.plan!.id}` : `/projects/${p.projectId}/auto`} variant="text" onClick={() => clearWizardSnapshot(p.projectId, planId)}>
                キャンセル
              </ButtonLink>
            }
            note={
              !kind
                ? "ネタを 1 つ選んでください"
                : kind === "series" && !materials.format_id
                  ? "フォーマットを 1 つ選んでください"
                  : formatCard && !planVarsReady(formatCard.series, materials.format_vars as PlanVars | undefined)
                    ? "変数ごとに、入れ方を選んでください"
                    : null
            }
            next={
              <Button type="button" disabled={!whatOk} onClick={() => go("where")}>
                次へ: どこに
              </Button>
            }
          />
        </>
      )}

      {step === "where" && (
        <>
          <Card className="flex flex-col gap-4 px-6 py-5 max-sm:px-4 max-sm:py-4">
            <div className="flex items-center gap-2">
              <h2 className="text-[18px] font-bold max-sm:text-[16px]">送り先</h2>
              <HelpTip label="送り方の違い">
                「自動で送る」は、作った文をあなたが見なくても、決めた時刻に送ります。「確認して送る」は、作ったら通知します。中身を見て「送る」を押したものだけ送ります。X・TikTok・YouTube
                は、各社の決まりで「確認して送る」だけです。理由は、SNS ごとの「?」に書いてあります。yabumi から note・Substack には送れません。yabumi の下書きに入った文をコピーして、貼ってください。
              </HelpTip>
            </div>
            <ul className="flex flex-col divide-y divide-border">
              {AUTO_SNS_STAGE_A.map((s) => {
                const blocked = s === "x" && fixedBody;
                const on = !!targets[s];
                // note・Substack は手動で投稿する SNS（つながない）。下書きに置くだけなので、つなぐ・URL の登録なしで選べる
                const manual = isManualSns(s);
                const connected = manual || p.connected.includes(s);
                return (
                  <li key={s} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
                    <label className={`flex items-center gap-2.5 ${connected && !blocked ? "cursor-pointer" : "text-muted"}`}>
                      <input
                        type="checkbox"
                        className="size-5 accent-[var(--primary)]"
                        checked={on}
                        disabled={!connected || blocked}
                        onChange={(e) => {
                          const next = { ...targets };
                          if (e.target.checked) next[s] = TARGET_MODES[s][0];
                          else delete next[s];
                          setTargets(next);
                          setTargetsTouched(true);
                          // 「どのくらい」を選ぶ前なら、送り先に合う案を出し直す。選んだあとは残す（2026-12-05・12-06 本番）
                          setSchedule((cur) => scheduleAfterChange(cur, scheduleTouched));
                        }}
                      />
                      <SnsTag sns={s} />
                    </label>
                    {!connected ? (
                      <ButtonLink variant="secondary" size="sm" href={withAutoBack(`/projects/${p.projectId}/edit`, back)}>
                        つなぐ
                      </ButtonLink>
                    ) : (
                      <ModePicker sns={s} value={targets[s] ?? TARGET_MODES[s][0]} disabled={!on} onChange={(m) => {
                          setTargets({ ...targets, [s]: m });
                          setTargetsTouched(true);
                        }} />
                    )}
                    {manual && <p className="w-full text-xs text-muted">{manualSnsNote(SNS[s].label)}</p>}
                    {s === "instagram" && on && (
                      <p className="w-full text-xs text-muted">
                        {image
                          ? "Instagram には、AI がつくった画像を添えて毎回送ります。画像をつくれなかった投稿は、下書きに残ります。"
                          : "Instagram は画像が要るので、写真つきのメモから作る投稿だけ送ります。ほかの投稿は、Instagram には送りません。下の「画像」で AI の画像を選ぶと、毎回送れます。"}
                      </p>
                    )}
                    {s === "instagram" && on && <IgLinkNote igLink={p.igLink ?? null} linksHref={withAutoBack(`/projects/${p.projectId}/links#profile-instagram`, back)} />}
                    {blocked && connected ? <p className="w-full text-xs text-muted">{X_FIXED_BODY}フォーマットの本文に AI が考える変数を置くと、選べます。</p> : isReviewOnlySns(s) && <ReviewReason sns={s} />}
                  </li>
                );
              })}
            </ul>
            <StageCSns />
            {reviewSns.length > 0 && <ReviewFlow sns={reviewSns} />}
            {targets.x && (
              <fieldset className="flex flex-col gap-2 rounded-md border border-border px-4 py-3">
                <legend className="px-1 text-[14px] font-bold">X の投稿に、商品のページのリンクを付けますか</legend>
                <p className="text-xs text-muted">
                  リンクを付けると、<Term k="payPerUse">X に払う料金</Term>が上がります。料金が月の上限に達すると、その月は X に送れません。
                </p>
                <div className="flex flex-wrap gap-2">
                  <Chip on={xLink === "never" || !canXLink} onClick={() => setXLink("never")}>
                    リンクなしで送る・1 本 約 {xPostYen(false)} 円
                  </Chip>
                  <Chip on={xLink === "always" && canXLink} onClick={() => setXLink("always")} disabled={!canXLink} className="disabled:cursor-not-allowed disabled:opacity-50">
                    リンクを付けて送る・1 本 約 {xPostYen(true)} 円
                  </Chip>
                </div>
                {!p.xLinkTarget ? (
                  <div className="flex flex-col items-start gap-2">
                    <p className="text-xs text-muted">{X_LINK_NO_TARGET}</p>
                    <ButtonLink variant="secondary" size="sm" href={withAutoBack(`/projects/${p.projectId}/edit`, back)}>
                      プロジェクトの設定を開く →
                    </ButtonLink>
                  </div>
                ) : xLinkNoRoom ? (
                  <p className="text-xs text-muted">{xLinkNoRoomText(xLen!.fixedLength - xLen!.max + 1)}</p>
                ) : (
                  <p className="text-xs text-muted">
                    {xLinkTargetText(p.xLinkTarget)}
                    {xLink === "always" && <span className="block">{X_LINK_ROOM_NOTE}</span>}
                  </p>
                )}
              </fieldset>
            )}
            {p.connected.length === 0 && <p className="text-sm text-muted">note・Substack のほかは、SNS をつなぐと選べます。</p>}
          </Card>
          {kind && (
            <ImagePicker
              projectId={p.projectId}
              kind={kind}
              formatHasImage={formatHasImage}
              formatHasHeadline={formatHasHeadline}
              formatName={seriesFormat?.name}
              formatImageSpec={seriesFormat?.imageSpec}
              formatsHref={formatsHref}
              formatEditHref={seriesFormat ? formatsLink(formatsHref, "edit", seriesFormat.id) : undefined}
              value={image}
              onChange={setImage}
              photo={{ enabled: p.photo.enabled, acknowledged: photoAck }}
              onAcknowledged={() => setPhotoAck(true)}
            />
          )}
          <Nav
            split
            back={
              <Button type="button" variant="text" onClick={() => go("what")}>
                戻る
              </Button>
            }
            next={
              <Button type="button" disabled={!whereOk} onClick={() => go("when")}>
                次へ: どのくらい
              </Button>
            }
          />
        </>
      )}

      {step === "when" && (
        <>
          <div className="flex flex-col gap-3" role="radiogroup" aria-label="回数と時刻の案">
            {/* 案にない設定を、いちばん上に選べる札として出す。編集の保存してある設定は「いまの設定」（2026-12-05 本番。
                前は何も選ばれていないように見え、案を押すと送る時刻が変わった）。案から選んだあと、送り先などを変えて案から消えたものは「選んだもの」（2026-12-06） */}
            {pinned.map(({ schedule: s, from }) => {
              const on = !custom && !!effectiveSchedule && sameSchedule(effectiveSchedule, s);
              return (
                <button
                  key={from}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    setCustom(false);
                    setSchedule(s);
                    setScheduleTouched(true);
                  }}
                  className={`flex flex-col items-start gap-1 rounded-lg border bg-surface px-5 py-4 text-left max-sm:px-4 ${on ? "border-primary shadow-[0_0_0_1px_var(--primary)]" : "border-border hover:border-input"}`}
                >
                  <span className="num text-[17px] font-bold">{scheduleText(s)}</span>
                  <span className="text-[14px] text-muted">{from === "saved" ? "いまの設定です" : "送り先などを変える前に選んだ回数と時刻です"}</span>
                </button>
              );
            })}
            {options.map((o) => {
              const s = withStart(o.schedule);
              const on = !custom && !!effectiveSchedule && sameSchedule(effectiveSchedule, s);
              return (
                <button
                  key={`${o.perWeek}-${o.schedule.time}`}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    setCustom(false);
                    setSchedule(s);
                    setScheduleTouched(true);
                  }}
                  className={`flex flex-col items-start gap-1 rounded-lg border bg-surface px-5 py-4 text-left max-sm:px-4 ${on ? "border-primary shadow-[0_0_0_1px_var(--primary)]" : "border-border hover:border-input"}`}
                >
                  <span className="num text-[17px] font-bold">
                    {scheduleText(s)}
                    {o.fromPlan && <span className="ml-2 text-sm font-normal text-muted">アカウントの方針の頻度</span>}
                  </span>
                  <span className="text-[14px] text-muted">{o.reason}</span>
                  <span className="text-[14px] text-muted">
                    {o.timeReason}
                    {o.timeSource === "default" && "（あなたの数字がたまったら変わります）"}
                  </span>
                </button>
              );
            })}
          </div>
          <DisclosureBox label="曜日と時刻を自分で決める欄を表示" open={custom} bodyClassName="mt-2 text-[14px] leading-[1.75] text-muted">
            <CustomSchedule
              value={
                effectiveSchedule ?? {
                  weekdays: [2, 5],
                  time: "19:00",
                  every_weeks: 1,
                  start: p.today,
                }
              }
              onChange={(s) => {
                setCustom(true);
                setSchedule(s);
                setScheduleTouched(true);
              }}
            />
          </DisclosureBox>
          <Card className="flex flex-col gap-3 px-6 py-5 max-sm:px-4 max-sm:py-4">
            <p className="text-sm text-muted">送る {DEFAULT_LEAD_HOURS} 時間前に文を作り、できたらカレンダーと通知でお知らせします。長さ・絵文字・口調などの書き方は、次の「確認する」で編集できます。テストで 1 本つくって、見ながら決められます。</p>
          </Card>
          <Nav
            split
            back={
              <Button type="button" variant="text" onClick={() => go("where")}>
                戻る
              </Button>
            }
            next={
              <Button type="button" disabled={!whenOk} onClick={() => go("confirm")}>
                次へ: 確認する
              </Button>
            }
          />
        </>
      )}

      {step === "confirm" && kind && effectiveSchedule && (
        <>
          <Card className="flex flex-col gap-4 px-6 py-5 max-sm:px-4 max-sm:py-4">
            <Field label="名前" htmlFor="auto-name" hint={`一覧とカレンダーに出ます（${AUTO_NAME_MAX} 字まで）`}>
              <Input id="auto-name" maxLength={AUTO_NAME_MAX} value={name} placeholder={defaultName} onChange={(e) => setName(e.target.value)} />
            </Field>
            <dl className="grid grid-cols-[6rem_1fr] gap-x-4 gap-y-2 text-[15px] max-sm:grid-cols-[5rem_1fr]">
              <dt className="text-muted">何を</dt>
              <dd className="flex flex-wrap items-center gap-2">
                {kindSummary(kind, seriesFormat?.name)}
                <EditLink onClick={() => go("what")} />
              </dd>
              <dt className="text-muted">どこに</dt>
              <dd className="flex flex-wrap items-center gap-2">
                {snsList.map((s) => (
                  <span key={s} className="inline-flex items-center gap-1">
                    <SnsTag sns={s} />
                    <span className="text-sm text-muted">{TARGET_MODE_LABELS[targets[s]!]}</span>
                  </span>
                ))}
                <EditLink onClick={() => go("where")} />
                {reviewSns.length > 0 && <ReviewFlow sns={reviewSns} />}
              </dd>
              <dt className="text-muted">どのくらい</dt>
              <dd className="num flex flex-wrap items-center gap-2">
                {scheduleText(effectiveSchedule)}
                <EditLink onClick={() => go("when")} />
              </dd>
            </dl>
          </Card>

          <SampleCard
            projectId={p.projectId}
            input={input}
            instructions={instructions}
            onInstructions={async (next) => {
              setInstructions(next);
              return null;
            }}
            series={kind === "series"}
            adopt={editing ? undefined : { on: adopt, set: setAdopt }}
            onSample={setSample}
          />

          <Card className="flex flex-col gap-4 px-6 py-5 max-sm:px-4 max-sm:py-4">
            {/* 料金は 1 か月の合計（2026-12-04 オーナーの指摘「月額なのか 1 回なのかわからない」）。1 本あたりは下に小さく */}
            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-bold">1 か月の目安</p>
              <div className="flex flex-wrap gap-x-8 gap-y-2">
                <Estimate label="投稿" value={`約 ${monthly}`} unit="本" />
                <Estimate label="AI の料金" value={`約 ${aiYen}`} unit="円" />
                {image && <Estimate label="画像をつくる料金" value={`約 ${imageYen}`} unit="円" />}
                {targets.x && <Estimate label="X に払う料金" value={`約 ${xYen}`} unit="円" />}
              </div>
              <p className="num text-xs text-muted">1 本あたり {perPostText}</p>
              {targets.x && <p className="text-xs text-muted">X に送るたびに、X の料金がかかります。</p>}
            </div>
            {/* 規約（/terms の自動投稿の項）と同じ中身を、1 行ずつ短く（2026-11-21 PM の指摘）。箇条書きは label に入れられないので、説明として結ぶ */}
            <div className="flex items-start gap-2.5 text-[15px] leading-[1.7]">
              <input id="auto-consent" type="checkbox" aria-describedby="auto-consent-list" className="mt-1 size-5 shrink-0 accent-[var(--primary)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <div className="flex flex-col gap-1">
              <label htmlFor="auto-consent" className="font-bold">
                次のことに同意します
              </label>
              <ul id="auto-consent-list" className="flex list-disc flex-col gap-1 pl-5">
                <li>AI が書いた投稿を、あなたのアカウントから送ります。</li>
                <li>「確認して送る」の SNS は、「送る」を押した投稿だけ送ります。</li>
                <li>ほかの SNS は、確認せずに送ります。</li>
                <li>送信済みの投稿の責任は、あなたにあります。</li>
                <li>送る {DEFAULT_LEAD_HOURS} 時間前に、カレンダーと通知で知らせます。</li>
                <li>気になる投稿は、編集するか、送らずに飛ばせます。</li>
                <li>自動投稿そのものを止めることもできます。</li>
              </ul>
              </div>
            </div>
          </Card>

          <Nav
            split
            back={
              <Button type="button" variant="text" onClick={() => go("when")}>
                戻る
              </Button>
            }
            next={
              <Button
                type="button"
                disabled={!consent || pending}
                onClick={() => (editing ? openSaveNotice() : save())}
              >
                {pending ? "保存しています…" : editing ? "保存する" : "はじめる"}
              </Button>
            }
          />
          {editing && <SaveNotice open={confirmSave} projectId={p.projectId} made={p.made ?? []} firstNew={firstNew} onClose={() => setConfirmSave(false)} onSave={() => (setConfirmSave(false), save())} />}
        </>
      )}
    </div>
  );

  function save() {
                  start(async () => {
                    setError(null);
                    const i = input();
                    if (!i) return;
                    const r = await saveAutoPlan(p.projectId, {
                      ...i,
                      consent: true,
                      ...(!editing && adopt && sample?.sampleId ? { sampleId: sample.sampleId } : {}),
                    });
                    if (!r.ok) {
                      setError(r.error);
                      return;
                    }
                    clearWizardSnapshot(p.projectId, planId);
                    // 見本を最初の回にできなかったときは、回し方の画面で理由を 1 回だけ出す
                    const note = r.data.sampleFail ? `&sample=${r.data.sampleFail}` : r.data.firstDueAt ? "&sample=used" : "";
                    router.push(
                      editing
                        ? `/projects/${p.projectId}/auto/${r.data.id}?saved=1${firstNew ? `&from=${encodeURIComponent(firstNew.toISOString())}` : ""}`
                        : `/projects/${p.projectId}/auto?started=1&plan=${r.data.id}${note}`,
                    );
                  });
  }
}

// 編集を保存する前のポップアップ: もう作った投稿は前の設定のまま送り、いつの投稿から新しい設定になるかを知らせる（2026-11-21 オーナー）
function SaveNotice({
  open,
  projectId,
  made,
  firstNew,
  onClose,
  onSave,
}: {
  open: boolean;
  projectId: string;
  made: { dueAt: string; postId: string }[];
  firstNew: Date | null;
  onClose: () => void;
  onSave: () => void;
}) {
  const from = firstNew ? formatShort(firstNew.toISOString()) : null;
  const dates = made.map((m) => formatShort(m.dueAt));
  // 投稿の数は「本」（CLAUDE.md の呼び方。2026-11-24 PM の指摘）
  const which = dates.length <= 2 ? `${dates.join(" と ")} の投稿` : `${dates[0]} など ${dates.length} 本の投稿`;
  return (
    <ConfirmDialog
      open={open}
      title={made.length ? `${which}は、変える前の設定で送ります` : "次の投稿から、新しい設定でつくります"}
      confirmLabel="保存する"
      cancelLabel="編集に戻る"
      tone="primary"
      onClose={onClose}
      onConfirm={onSave}
    >
      {made.length ? (
        <div className="flex flex-col gap-2">
          <p>
            {made.length > 1 ? `この ${made.length} 本は、もうできています。` : "この投稿は、もうできています。"}
            {from ? `新しい設定になるのは、${from} の投稿からです。` : ""}
          </p>
          <p>できている投稿の中身を変えたいときは、その投稿を開いて編集します。新しいタブで開くので、この画面の編集は消えません。</p>
          <ul className="flex flex-col gap-1">
            {made.map((m) => (
              <li key={m.postId}>
                <ButtonLink variant="secondary" size="sm" href={`/projects/${projectId}/posts/${m.postId}`} target="_blank" rel="noopener">
                  {formatShort(m.dueAt)} の投稿を開く
                </ButtonLink>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p>{from ? `次の投稿は ${from} です。` : "送る曜日と時刻を選ぶと、次の投稿の日時が決まります。"}</p>
      )}
    </ConfirmDialog>
  );
}

// 下の帯（docs/design/ui-writing.md の決まり 10）。「キャンセル」は主ボタンの左に並べて右寄せ。
// 「戻る」（split）は手順の帯なので、戻るを左・次へを右に分ける。スマホはどちらも横 2 列。理由の文は上の行
function Nav({ back, next, note, split = false }: { back: React.ReactNode; next: React.ReactNode; note?: string | null; split?: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      {note && (
        <p role="status" className="text-right text-[14px] text-muted max-sm:text-center">
          {note}
        </p>
      )}
      <div className={`flex items-center gap-3 max-sm:grid max-sm:grid-cols-2 [&>*]:max-sm:w-full ${split ? "justify-between" : "justify-end"}`}>
        {back}
        {next}
      </div>
    </div>
  );
}

function EditLink({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" variant="secondary" size="sm" onClick={onClick}>
      編集
    </Button>
  );
}

function Estimate({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <p className="flex items-baseline gap-1.5">
      <span className="text-sm text-muted">{label}</span>
      <span className="num text-[22px] font-bold">{value}</span>
      <span className="text-sm font-bold text-muted">{unit}</span>
    </p>
  );
}

function ModePicker({ sns, value, disabled, onChange }: { sns: SnsKey; value: TargetMode; disabled: boolean; onChange: (m: TargetMode) => void }) {
  const modes = TARGET_MODES[sns];
  if (modes.length === 1) return <Badge tone={value === "auto" ? "info" : "neutral"}>{TARGET_MODE_LABELS[value]}</Badge>;
  return (
    <div className="flex gap-1.5" role="radiogroup" aria-label={`${SNS[sns].label}の送り方`}>
      {modes.map((m) => (
        <Chip key={m} on={value === m} disabled={disabled} role="radio" aria-checked={value === m} onClick={() => onChange(m)}>
          {TARGET_MODE_LABELS[m]}
        </Chip>
      ))}
    </div>
  );
}

function KindDetail({ kind, materials, setMaterials, m, projectId, back }: { kind: AutoKind; materials: AutoMaterials; setMaterials: (x: AutoMaterials) => void; m: WizardMaterials; projectId: string; back: AutoBack }) {
  if (kind === "product") {
    const picked = materials.destination_ids ?? [];
    return (
      <Card className="flex flex-col gap-2 px-6 py-5 max-sm:px-4 max-sm:py-4">
        <p className="text-[14px] font-bold">紹介するリンク先</p>
        <div className="flex flex-wrap gap-2">
          <Chip on={picked.length === 0} onClick={() => setMaterials({ ...materials, destination_ids: undefined })}>
            登録したリンク先を順番に使う
          </Chip>
          {m.destinations.map((d) => {
            const on = picked.includes(d.id);
            return (
              <Chip
                key={d.id}
                on={on}
                onClick={() =>
                  setMaterials({
                    ...materials,
                    destination_ids: on ? picked.filter((x) => x !== d.id) : [...picked, d.id],
                  })
                }
              >
                {d.label}
              </Chip>
            );
          })}
        </div>
      </Card>
    );
  }
  if (kind === "notes") {
    const order = materials.note_order ?? "old_first";
    return (
      <Card className="flex flex-col gap-2 px-6 py-5 max-sm:px-4 max-sm:py-4">
        <p className="text-[14px] font-bold">メモの選び方</p>
        <div className="flex flex-wrap gap-2">
          <Chip on={order === "old_first"} onClick={() => setMaterials({ ...materials, note_order: "old_first" })}>
            古い順
          </Chip>
          <Chip on={order === "photo_first"} onClick={() => setMaterials({ ...materials, note_order: "photo_first" })}>
            写真つきを先に
          </Chip>
        </div>
      </Card>
    );
  }
  if (kind === "events") {
    return (
      <Card className="flex flex-col gap-2 px-6 py-5 max-sm:px-4 max-sm:py-4">
        <p className="flex flex-wrap items-center gap-x-3 text-[14px]">
          <span className="font-bold">登録したお知らせ・季節の予定 {m.events} 件</span>
          <ButtonLink variant="secondary" size="sm" href={withAutoBack(`/projects/${projectId}/auto/events`, back)}>
            お知らせを入れる →
          </ButtonLink>
        </p>
        <label className="flex items-center gap-2.5 text-[15px]">
          <input
            type="checkbox"
            className="size-5 accent-[var(--primary)]"
            checked={!!materials.skip_if_empty}
            onChange={(e) =>
              setMaterials({
                ...materials,
                skip_if_empty: e.target.checked || undefined,
              })
            }
          />
          予定がない日は、季節のあいさつの投稿を飛ばす
        </label>
      </Card>
    );
  }
  return null;
}

function CustomSchedule({ value, onChange }: { value: AutoSchedule; onChange: (s: AutoSchedule) => void }) {
  return (
    <div className="flex flex-col gap-3 pt-1 text-fg">
      <fieldset className="flex flex-col gap-1.5">
        <legend className="text-[14px] font-bold">曜日</legend>
        <div className="flex flex-wrap gap-1.5">
          {WEEKDAYS.map((d) => {
            const on = value.weekdays.includes(d.n);
            return (
              <Chip
                key={d.n}
                on={on}
                onClick={() =>
                  onChange({
                    ...value,
                    weekdays: on ? value.weekdays.filter((x) => x !== d.n) : [...value.weekdays, d.n].sort(),
                  })
                }
              >
                {d.label}
              </Chip>
            );
          })}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-4">
        <label className="flex flex-col gap-1.5 text-[14px] font-bold">
          時刻
          <select className="h-11 rounded-md border border-input bg-surface px-3 text-base font-normal" value={value.time} onChange={(e) => onChange({ ...value, time: e.target.value })}>
            {TIMES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-[14px] font-bold">
          間隔
          <select
            className="h-11 rounded-md border border-input bg-surface px-3 text-base font-normal"
            value={value.every_weeks}
            onChange={(e) =>
              onChange({
                ...value,
                every_weeks: Number(e.target.value) as AutoSchedule["every_weeks"],
              })
            }
          >
            <option value={1}>毎週</option>
            <option value={2}>2 週ごと</option>
            <option value={3}>3 週ごと</option>
            <option value={4}>4 週ごと</option>
          </select>
        </label>
      </div>
      {value.weekdays.length === 0 && <p className="text-sm font-semibold text-danger">曜日を 1 つ以上選んでください。</p>}
    </div>
  );
}

// スマホのステップ: 「2/4 どこに」と点（投稿をつくるの step-nav と同じ形。1 行に収める）。移れる段の点は押せる（上の段の番号と同じ決まり）
function MobileSteps({ current, canGo, onGo }: { current: Step; canGo: (k: Step) => boolean; onGo: (k: Step) => void }) {
  const i = STEPS.findIndex((s) => s.key === current);
  return (
    <nav aria-label="自動投稿の段取り" className="flex items-center justify-between gap-3 sm:hidden">
      <p className="text-[15px] font-bold">
        <span className="num">
          {i + 1}/{STEPS.length}
        </span>{" "}
        {STEPS[i].label}
      </p>
      <ol className="flex items-center gap-1">
        {STEPS.map((s, n) => {
          const on = s.key === current;
          const dot = (
            <>
              <span className="sr-only">{`${n + 1} ${s.label}`}</span>
              <span aria-hidden className={`block rounded-full ${on ? "size-3 bg-primary ring-2 ring-primary ring-offset-2 ring-offset-bg" : "size-2.5 border border-input bg-surface"}`} />
            </>
          );
          return (
            <li key={s.key}>
              {!on && canGo(s.key) ? (
                <button type="button" onClick={() => onGo(s.key)} className="flex size-11 items-center justify-center rounded-full hover:bg-subtle">
                  {dot}
                </button>
              ) : (
                <span aria-current={on ? "step" : undefined} className="flex size-11 items-center justify-center">
                  {dot}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

// 「どこに」の Instagram の行: 本文の最後に入れる一言（投稿をつくるの ④ リンク設定と同じ決まり。2026-12-05 オーナーの決定 B）。
// プロフィール用の短縮リンクがまだなければ、つくるボタンも出す（押された数を数えられるように。?back= でウィザードに戻れる）
function IgLinkNote({ igLink, linksHref }: { igLink: { line: string; hasProfileLink: boolean } | null; linksHref: string }) {
  if (!igLink) return <p className="w-full text-xs text-muted">{IG_LINK_NO_TARGET}</p>;
  return (
    <div className="flex w-full flex-col items-start gap-2">
      <p className="text-xs text-muted">{igLinkLineText(igLink.line)}</p>
      {!igLink.hasProfileLink && (
        <>
          <p className="text-xs text-muted">つくったリンクは、Instagram のアプリでプロフィールに貼ってください。</p>
          <ButtonLink variant="secondary" size="sm" href={linksHref}>
            プロフィール用の短縮リンクをつくる →
          </ButtonLink>
        </>
      )}
    </div>
  );
}
