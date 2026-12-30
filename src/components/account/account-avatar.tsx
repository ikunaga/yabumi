import { accountAvatarUrl, accountInitial } from "@/lib/account/avatar";

// 個人のアカウントの画像（docs/architecture.md の 4.88）。画像があれば画像、なければメールアドレスの頭文字。
// 丸の枠や地の色は置く所で決める（上の帯の丸・メニューの行・設定の欄）。メールアドレスと並べて出すので、読み上げでは飛ばす（alt は空）
export function AccountAvatar({ email, avatarKey, size, previewUrl }: { email: string; avatarKey: string | null; size: number; previewUrl?: string }) {
  const src = previewUrl ?? (avatarKey ? accountAvatarUrl(avatarKey) : null);
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- ログインが要る route の画像（と、保存する前のブラウザの中の blob）なので、next/image の最適化を通さない
      <img src={src} alt="" width={size} height={size} className="block shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
    );
  }
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center font-bold leading-none select-none" style={{ width: size, height: size, fontSize: Math.round(size * 0.35) }}>
      {accountInitial(email)}
    </span>
  );
}
