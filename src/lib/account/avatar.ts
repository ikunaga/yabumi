// 個人のアカウントの画像（docs/architecture.md の 4.88）。画面とサーバーの両方から使う、副作用のない部分。
// プロジェクトのアイコン（4.87・src/lib/projects/icon.ts）と同じ形にそろえる

export const ACCOUNT_AVATAR_BUCKET = "account-avatars";
// ブラウザで正方形に切り、この大きさの JPEG にして送る（src/lib/media/square-jpeg.ts の SQUARE_JPEG_SIZE と同じ）
export const ACCOUNT_AVATAR_SIZE = 256;
// 送られてくる JPEG の上限（バケットは 512KB。ふつうは 20〜30KB）
export const MAX_ACCOUNT_AVATAR_BYTES = 200 * 1024;

// Storage の場所。本人の user_id と avatar_key から組み立てる（場所を列に持たない理由はマイグレーション 20261230130000 の頭）
export function accountAvatarPath(userId: string, avatarKey: string): string {
  return `${userId}/${avatarKey}.jpg`;
}

// 画面の URL。?v= が変わるとブラウザが読み直す（同じ v のあいだは 1 年残す）。読めるのはログインしている本人の画像だけ
export function accountAvatarUrl(avatarKey: string): string {
  return `/settings/avatar?v=${avatarKey}`;
}

// 画像がないときの丸の字。メールアドレスの頭の 1 文字（英字は大文字）
export function accountInitial(email: string): string {
  return (email.trim()[0] ?? "?").toUpperCase();
}
