import { AutoPostHoldBanner } from "@/components/auto-post/hold-banner";
import { AutoPostStoppedBanner } from "@/components/auto-post/stopped-banner";
import { getAutoPostHold } from "@/lib/auto-post/queries";

// 自動の投稿の画面の共通の枠。運営者が止めているときは、どの画面にも上に帯を出す（docs/design/auto-post.md の「運営者が止める」）。
// 自動投稿のジョブが止まっているときも、上に帯を出す（2026-11-23 オーナーの了承。カレンダーと同じ帯）。
// 自動投稿の画面では、これからの回がなくても出す（2026-12-05 通しの確認 △ 5-10: 一覧とはじめる前のウィザードに出ず、はじめた直後に止まっていると知った）。
// カレンダーは、これからの回があるときだけ出す（calendar/page.tsx の showAutoPostStopped）
export default async function AutoLayout(props: LayoutProps<"/projects/[id]/auto">) {
  const hold = await getAutoPostHold();
  const stopped = !hold && process.env.AUTO_POST_ENABLED !== "true";
  if (!hold && !stopped) return props.children;
  return (
    <div className="flex flex-col gap-5 max-sm:gap-4">
      {hold ? <AutoPostHoldBanner heldAt={hold.heldAt} /> : <AutoPostStoppedBanner />}
      {props.children}
    </div>
  );
}
