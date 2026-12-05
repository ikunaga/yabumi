"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { SuccessBanner } from "@/components/ui/feedback";

// 確認待ちで「送る」などを押したあとの知らせ（2026-12-05 通しの確認 ✗ 5-10「押しても何も出ない。送ったのか予約したのかわからない」）。
// 押すとカードが一覧から消えるので、知らせはカードの外（一覧の上）に出す。router.refresh() のあとも残るように、ここで持つ
const Ctx = createContext<(message: string) => void>(() => {});

export function ReviewNoticeProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  return (
    <Ctx.Provider value={setMessage}>
      {message && <SuccessBanner>{message}</SuccessBanner>}
      {children}
    </Ctx.Provider>
  );
}

export const useReviewNotice = () => useContext(Ctx);
