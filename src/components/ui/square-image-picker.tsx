"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SQUARE_IMAGE_ERRORS, SQUARE_JPEG_SIZE, SquareImageError, squareJpeg } from "@/lib/media/square-jpeg";

// 「画像を選ぶ」のボタン。選んだ画像を真ん中で正方形に切り、size 四方の JPEG にして onPicked に渡す（保存はしない）。
// プロジェクトのアイコンと個人のアカウントの画像で使い回す。読めないときは onError に画面に出す文を渡す
export function SquareImagePicker({
  onPicked,
  onError,
  label = "画像を選ぶ",
  size = SQUARE_JPEG_SIZE,
  disabled = false,
}: {
  onPicked: (jpeg: Blob) => void;
  onError: (message: string) => void;
  label?: string;
  size?: number;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);

  async function pick(file: File | undefined) {
    if (!file) return;
    setReading(true);
    try {
      onPicked(await squareJpeg(file, { size }));
    } catch (e) {
      onError(SQUARE_IMAGE_ERRORS[e instanceof SquareImageError ? e.reason : "unreadable"]);
    } finally {
      setReading(false);
      if (ref.current) ref.current.value = "";
    }
  }

  return (
    <>
      <Button type="button" variant="secondary" size="sm" disabled={disabled || reading} onClick={() => ref.current?.click()}>
        {reading ? "画像を開いています…" : label}
      </Button>
      <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
    </>
  );
}
