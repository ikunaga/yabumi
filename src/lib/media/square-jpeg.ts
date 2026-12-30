// 画像を、ブラウザで正方形の JPEG にする（プロジェクトのアイコン・個人のアカウントの画像で使う。docs/architecture.md の 4.87）。
// 真ん中で正方形に切り、size 四方に縮める。透明な所は白で埋める（JPEG は透明を持てないため。画像の中身の色なので、トークンではなく白を塗る）。
// 撮影の場所などの情報（Exif）は、canvas に描き直すので付かない。サーバーでも sanitizeJpeg で確かめ直す
export const SQUARE_JPEG_SIZE = 256;
// 縮める前の画像の大きさの上限
export const MAX_SQUARE_SOURCE_BYTES = 10 * 1024 * 1024;

export class SquareImageError extends Error {
  constructor(readonly reason: "too_big" | "unreadable") {
    super(reason);
    this.name = "SquareImageError";
  }
}

export const SQUARE_IMAGE_ERRORS: Record<SquareImageError["reason"], string> = {
  too_big: "10MB までの画像を選んでください。",
  unreadable: "この画像は開けませんでした。ほかの写真を選んでください。",
};

export async function squareJpeg(file: Blob, { size = SQUARE_JPEG_SIZE, quality = 0.9 }: { size?: number; quality?: number } = {}): Promise<Blob> {
  if (file.size > MAX_SQUARE_SOURCE_BYTES) throw new SquareImageError("too_big");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new SquareImageError("unreadable");
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx || !side) {
    bitmap.close();
    throw new SquareImageError("unreadable");
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new SquareImageError("unreadable");
  return blob;
}
