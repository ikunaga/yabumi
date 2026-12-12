-- 2 段階認証（docs/architecture.md の 4.84・4.85）を、DB でも求める（2026-12-12 PM の依頼。案 B）。
-- アプリ（proxy・requireUser・createClient）で止めていても、パスワードだけを知った人（aal1 の JWT）が PostgREST を直接呼ぶと、
-- いままでは DB を読み書きできた。次の 2 つを重ねて止める。
--   1. PostgREST の db_pre_request（private.require_mfa）: API を通るすべての問い合わせ（テーブルと rpc。security definer の関数も）の前に確かめ、
--      「確認の済んだ認証アプリがあるのに aal1」の authenticated だけを 401 にする。anon と service_role は止めない
--   2. RLS のある public の全テーブルと storage.objects に、restrictive のポリシー mfa_required（Storage は PostgREST を通らないため）
-- 付け忘れは public.mfa_guard_gaps()（service_role だけが呼べる）で数え、tests/mfa-rls.integration.test.ts が見張る

create schema if not exists private;
revoke all on schema private from public;
-- ポリシーと db_pre_request の関数は、問い合わせをしたロールの権限で呼ばれる。PostgREST が外に出すのは public だけなので、private は API からは呼べない
grant usage on schema private to anon, authenticated, service_role;

-- いまの JWT で、先へ進めてよいか。
-- - authenticated でなければ true（anon・service_role は 2 段階認証と関係ない。ログインの前の rpc も anon）
-- - authenticated で、aal2 なら true
-- - authenticated で、aal1 なら、確認の済んだ認証アプリが無いときだけ true
-- - 判定できない（JWT が無い・sub が無い・aal が aal1 でも aal2 でもない）ときは false
-- auth.mfa_factors は authenticated から読めないので security definer（索引 mfa_factors_user_id_idx が効く）
create or replace function private.mfa_ok()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_claims jsonb := auth.jwt();
  v_role text;
  v_aal text;
  v_uid uuid;
begin
  v_role := coalesce(v_claims ->> 'role', nullif(current_setting('request.jwt.claim.role', true), ''));
  if v_role is distinct from 'authenticated' then
    -- JWT が読めないのに authenticated のロールで動いているときは断る
    return coalesce(nullif(current_setting('role', true), ''), '') <> 'authenticated';
  end if;
  v_aal := v_claims ->> 'aal';
  if v_aal = 'aal2' then
    return true;
  end if;
  if v_aal is distinct from 'aal1' then
    return false;
  end if;
  begin
    v_uid := (v_claims ->> 'sub')::uuid;
  exception when others then
    return false;
  end;
  if v_uid is null then
    return false;
  end if;
  return not exists (
    select 1 from auth.mfa_factors f
    where f.user_id = v_uid and f.status = 'verified'
  );
end;
$$;

revoke all on function private.mfa_ok() from public, anon, authenticated, service_role;
grant execute on function private.mfa_ok() to anon, authenticated, service_role;

-- PostgREST の db_pre_request。断るときは 401（PostgREST の PT401）
create or replace function private.require_mfa()
returns void
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not private.mfa_ok() then
    raise sqlstate 'PT401' using
      message = 'mfa_required',
      detail = 'Two-factor authentication is required for this session.',
      hint = 'Verify the authenticator code (aal2) first.';
  end if;
end;
$$;

revoke all on function private.require_mfa() from public, anon, authenticated, service_role;
grant execute on function private.require_mfa() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'private.require_mfa';
notify pgrst, 'reload config';

-- RLS のある public の全テーブルに、restrictive のポリシーを付ける（いまあるポリシーに「かつ」で重なる）
do $$
declare
  t record;
begin
  for t in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity
  loop
    execute format('drop policy if exists mfa_required on public.%I', t.relname);
    execute format(
      'create policy mfa_required on public.%I as restrictive for all to authenticated using ((select private.mfa_ok())) with check ((select private.mfa_ok()))',
      t.relname
    );
  end loop;
end;
$$;

-- Storage（画像と動画）。PostgREST を通らないので、ポリシーで止める
drop policy if exists mfa_required on storage.objects;
create policy mfa_required on storage.objects as restrictive for all to authenticated
  using ((select private.mfa_ok()))
  with check ((select private.mfa_ok()));

-- 付け忘れを数える（テストが service_role で呼ぶ）。返す行が 0 なら、すべて付いている
create or replace function public.mfa_guard_gaps()
returns table (kind text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  -- RLS が無い public のテーブル（決まりでは、どれも RLS を有効にする）
  select 'no_rls', c.relname::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
  union all
  -- RLS があるのに mfa_required が無い（restrictive・authenticated・全操作）
  select 'no_policy', c.relname::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'storage')
    and (n.nspname = 'public' or c.relname = 'objects')
    and c.relkind in ('r', 'p') and c.relrowsecurity
    and not exists (
      select 1 from pg_policies p
      where p.schemaname = n.nspname and p.tablename = c.relname and p.policyname = 'mfa_required'
        and p.permissive = 'RESTRICTIVE' and p.cmd = 'ALL' and p.roles = array['authenticated']::name[]
        and p.qual like '%private.mfa_ok()%' and p.with_check like '%private.mfa_ok()%'
    )
  union all
  -- db_pre_request が設定されていない
  select 'no_pre_request', 'authenticator'
  where not exists (
    select 1 from pg_db_role_setting s join pg_roles r on r.oid = s.setrole
    where r.rolname = 'authenticator' and s.setdatabase = 0
      and 'pgrst.db_pre_request=private.require_mfa' = any (s.setconfig)
  );
$$;

revoke all on function public.mfa_guard_gaps() from public, anon, authenticated, service_role;
grant execute on function public.mfa_guard_gaps() to service_role;
