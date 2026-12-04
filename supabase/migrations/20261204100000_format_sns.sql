-- 投稿のフォーマットに「送り先の SNS」を持たせる（2026-12-04 オーナーの指示「フォーマットの作成ときに、送信先のSNSも設定できるようにして」。
-- docs/design/post-formats.md の 12）。
-- 空は「決めていない」。投稿をつくるで「フォーマットから書く」でこのフォーマットを選ぶと、「2 送り先」をこの SNS で選んだ状態にする。
-- 自動投稿の「どこに」の初期値にも使う。つないでいない SNS も持ててよい（あとで外した SNS。画面で印を付けて残し、使うときに外す）

-- SNS の名前は 8 種類だけ・重ならない・8 個まで（画面とサーバーの決まりは src/lib/post-formats/schema.ts。ここは守りの二重化）
create function public.post_format_sns_valid(p_sns text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_sns is not null
    and cardinality(p_sns) <= 8
    and p_sns <@ array['x', 'threads', 'instagram', 'facebook', 'tiktok', 'youtube', 'note', 'substack']::text[]
    and cardinality(p_sns) = (select count(distinct s) from unnest(p_sns) as u(s))
$$;

revoke all on function public.post_format_sns_valid(text[]) from public, anon, authenticated, service_role;
-- check の中で呼ぶので、書く人（authenticated・service_role）に要る（format_series_valid と同じ）
grant execute on function public.post_format_sns_valid(text[]) to authenticated, service_role;

alter table public.post_formats add column sns text[] not null default '{}'
  constraint post_formats_sns_check check (public.post_format_sns_valid(sns));

comment on column public.post_formats.sns is '送り先の SNS（空は決めていない）。投稿をつくる・自動投稿の送り先の初期値。つないでいない SNS も残る（使うときに外す）';

-- 本人が書く列（ほかの列と同じ。RLS のポリシーはいまのまま本人の行だけ）
grant insert (sns) on public.post_formats to authenticated;
grant update (sns) on public.post_formats to authenticated;
