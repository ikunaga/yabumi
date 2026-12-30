-- 個人のアカウントの画像（2026-12-30 オーナーの依頼「個人のアカウントにも画像を設定できるようにして」・PM の了承。docs/architecture.md の 4.88）
-- プロジェクトのアイコン（20261230100000・4.87）と同じ形にする。
-- 画像は非公開のバケット account-avatars の「<user_id>/<avatar_key>.jpg」に置く。上げるのも読むのもサーバー（secret キー）だけ。
-- 画面は /settings/avatar の route を通して読む（route はログインしている本人の行だけを読む）。
-- 場所の文字列は列にしない。サーバーが本人の user_id と avatar_key から組み立てる。
-- avatar_key を書くのも、ファイルを置いたあとのサーバーのアクションだけ（利用者には select だけを grant する）。
-- 本人がブラウザから書けると、置いていない鍵や古い鍵を指せて、片付けの前提（いまの鍵のファイルは消さない）が崩れるため（2026-12-30 PM）

create table public.account_avatars (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- 画像の鍵（変えるたびに新しくする。画面の URL の ?v= にも使い、ブラウザに長く残せる）
  avatar_key uuid not null,
  updated_at timestamptz not null default now()
);

alter table public.account_avatars enable row level security;

create policy account_avatars_select_own on public.account_avatars
  for select to authenticated using (user_id = (select auth.uid()));

-- 2 段階認証（20261213100000_mfa_hardening のやり方）
create policy mfa_required on public.account_avatars as restrictive for all to authenticated
  using ((select private.mfa_ok())) with check ((select private.mfa_ok()));

-- 利用者には読むことだけ。insert・update・delete はサーバー（service_role）だけ
revoke all on public.account_avatars from public, anon, authenticated;
grant select on public.account_avatars to authenticated;

-- ===== バケット =====
-- ブラウザで 256×256 の JPEG にしてから送る。1 枚 512KB まで（ふつうは 20〜30KB）
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('account-avatars', 'account-avatars', false, 524288, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
-- 利用者向けの storage.objects のポリシーは作らない（利用者のキーでは読めず、上げられない）

-- ===== 毎日の片付け =====
-- 消してよい画像のファイル: いまの画像でない（変えた・外した・退会した）もので、1 日たったもの。
-- ふだんは変えた・外した・退会したときにその場で消すので、ここは取りこぼしの受け皿（退会は auth.users からのカスケードで行が消え、ここで消える）
create function public.cleanup_account_avatar_candidates(p_limit integer default 200, p_user_id uuid default null, p_now timestamptz default now())
returns table (storage_path text)
language sql
security definer
set search_path = ''
as $$
  select o.name
    from storage.objects o
   where o.bucket_id = 'account-avatars'
     and (p_user_id is null or (storage.foldername(o.name))[1] = p_user_id::text)
     and o.created_at < p_now - interval '1 day'
     and not exists (
       select 1 from public.account_avatars a
        where o.name = a.user_id::text || '/' || a.avatar_key::text || '.jpg'
     )
   limit p_limit;
$$;

revoke all on function public.cleanup_account_avatar_candidates(integer, uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.cleanup_account_avatar_candidates(integer, uuid, timestamptz) to service_role;
