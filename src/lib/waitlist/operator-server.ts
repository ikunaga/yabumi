import "server-only";
import { notFound, redirect } from "next/navigation";
import { verifiedTotpFactors } from "@/lib/auth/mfa";
import { createClient } from "@/lib/supabase/server";
import { isOperatorUser } from "./operator";

// 2 段階認証が無い運営者を送る先（アカウントの画面の 2 段階認証の欄）
export const OPERATOR_MFA_SETUP_PATH = "/settings?mfa=admin#mfa";

export type OperatorAccess =
  | { status: "ok"; email: string }
  // 運営者だが、2 段階認証を有効にしていないか、いまの session で 6 桁を入れていない
  | { status: "needs_mfa" }
  // 運営者でない・ログインしていない・確かめられない
  | { status: "denied" };

// ログインしている人が、運営者として操作してよいか。
// JWT の中のメールアドレスではなく、Auth のサーバーに問い合わせた利用者（getUser）で、確認が済んでいるかも見る（L6）。
// 運営者は 2 段階認証が必須（4.84）。確認の済んだ認証アプリがあり、いまの session が aal2 のときだけ通す
export async function operatorAccess(): Promise<OperatorAccess> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user || !isOperatorUser(data.user)) return { status: "denied" };
  const { data: claims } = await supabase.auth.getClaims();
  const factors = verifiedTotpFactors(data.user.factors);
  if (factors.length === 0 || claims?.claims?.aal !== "aal2") return { status: "needs_mfa" };
  return { status: "ok", email: data.user.email ?? "" };
}

// 運営者の処理（Server Actions・API）から使う。運営者として操作してよければそのメールアドレス、だめなら null（呼ぶ側は断る）
export async function currentOperatorEmail(): Promise<string | null> {
  const access = await operatorAccess();
  return access.status === "ok" ? access.email : null;
}

// 運営者の画面から使う。運営者でなければ 404、2 段階認証が無ければアカウントの画面の案内へ送る
export async function requireOperatorPage(): Promise<string> {
  const access = await operatorAccess();
  if (access.status === "needs_mfa") redirect(OPERATOR_MFA_SETUP_PATH);
  if (access.status !== "ok") notFound();
  return access.email;
}
