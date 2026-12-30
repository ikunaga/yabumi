-- project_icon_fetches（20261230110000）に、2 段階認証の RESTRICTIVE のポリシーを付ける（20261213100000_mfa_hardening のやり方）。
-- 利用者向けのポリシーも grant もない表だが、RLS のある全テーブルに付ける決まり（tests/mfa-rls.integration.test.ts が見張る）に合わせる
create policy mfa_required on public.project_icon_fetches as restrictive for all to authenticated
  using ((select private.mfa_ok())) with check ((select private.mfa_ok()));
