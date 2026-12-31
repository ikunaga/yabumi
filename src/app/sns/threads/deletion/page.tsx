import type { Metadata } from "next";
import { PublicCard, PublicFrame } from "@/components/public/public-frame";

export const metadata: Metadata = { title: "データ削除の確認" };

// Delete Callback の応答で Meta に渡す確認ページ。削除は通知を受けた時点で済ませている
export default async function DeletionStatusPage(props: PageProps<"/sns/threads/deletion">) {
  const { code } = await props.searchParams;
  const confirmation = typeof code === "string" && /^[0-9a-f]{16}$/.test(code) ? code : null;

  return (
    <PublicFrame>
      <PublicCard title={`Threads のデータを削除しました`}>
        <p>
         yabumi に保存していた Threads のデータを削除しました。アカウント情報と、つなぐための情報です。Threads から取り込んだ、投稿の数字とフォロワーの数も削除しました。yabumi から Threads の投稿を開くリンクも削除しました。Threads に出した投稿は、Threads に残ります。
        </p>
        <p className="text-muted">yabumi で書いた下書きや投稿の本文は残っています。不要であれば yabumi から削除してください。</p>
        {confirmation && (
          <p className="rounded-md bg-surface2 px-4 py-3 text-[14px]">
            確認コード: <span className="num font-bold">{confirmation}</span>
          </p>
        )}
      </PublicCard>
    </PublicFrame>
  );
}
