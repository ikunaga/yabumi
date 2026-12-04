"use client";

import { useEffect } from "react";

// 開いたときに #… の欄までスクロールする。画面の中で移ったとき（Link）は、読み込み中の画面（loading.tsx）が先に出て、
// 本体が出たときには #… の欄へ動かないので、本体が出てからもう一度動かす（自動投稿の「商品のページのリンクを入れる →」→ 設定の #destinations）
export function ScrollToHash() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) return;
    document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, []);
  return null;
}
