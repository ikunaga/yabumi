-- プロジェクトのアイコン（2026-12-30 オーナーの依頼・PM の了承。docs/architecture.md の 4.87）
-- 画像は非公開のバケット project-icons の「<owner_id>/<project_id>/<icon_key>.jpg」に置く。
-- 上げるのも読むのもサーバー（secret キー）だけ。画面は /projects/<id>/icon の route を通して読む（route は RLS で本人のプロジェクトかを確かめる）。
-- 場所の文字列は列にしない。projects は表全体に update を grant しているので、場所を列にすると、利用者が他人のファイルの場所を入れて route から読めてしまう。
-- サーバーが本人の owner_id と project_id から場所を組み立てるので、icon_key を書き換えられても自分のフォルダの中しか指せない

alter table public.projects
  -- アイコンの画像の鍵（変えるたびに新しくする。画面の URL の ?v= にも使い、ブラウザに長く残せる）。null なら頭文字の丸
  add column icon_key uuid,
  -- 頭文字の丸の色の番号（src/lib/projects/icon.ts の PROJECT_ICON_COLORS）。null なら ID から決める
  add column icon_color smallint check (icon_color between 0 and 5);

-- ===== バケット =====
-- ブラウザで 256×256 の JPEG にしてから送る。1 枚 512KB まで（ふつうは 20〜30KB）
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-icons', 'project-icons', false, 524288, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
-- 利用者向けの storage.objects のポリシーは作らない（利用者のキーでは読めず、上げられない）

-- ===== 毎日の片付け =====
-- 消してよいアイコンのファイル: いまのプロジェクトのアイコンでない（変えた・外した・プロジェクトを削除した・退会した）もので、1 日たったもの。
-- ふだんは変えた・外した・削除したときにその場で消すので、ここは取りこぼしの受け皿（退会は auth.users からのカスケードで行が消え、ここで消える）
create function public.cleanup_project_icon_candidates(p_limit integer default 200, p_owner_id uuid default null, p_now timestamptz default now())
returns table (storage_path text)
language sql
security definer
set search_path = ''
as $$
  select o.name
    from storage.objects o
   where o.bucket_id = 'project-icons'
     and (p_owner_id is null or (storage.foldername(o.name))[1] = p_owner_id::text)
     and o.created_at < p_now - interval '1 day'
     and not exists (
       select 1 from public.projects p
        where p.icon_key is not null
          and o.name = p.owner_id::text || '/' || p.id::text || '/' || p.icon_key::text || '.jpg'
     )
   limit p_limit;
$$;

revoke all on function public.cleanup_project_icon_candidates(integer, uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.cleanup_project_icon_candidates(integer, uuid, timestamptz) to service_role;
