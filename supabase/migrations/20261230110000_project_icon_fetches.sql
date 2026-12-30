-- App Store のアイコンの取り込みの回数（2026-12-30 オーナーの了承。docs/architecture.md の 4.87）
-- 「App Store のアイコンを使う」を押したときだけ、サーバーが iTunes の Lookup API を呼ぶ。押しすぎで Apple に断られないよう、
-- 本人ごと（1 時間 10 回・1 日 20 回）と全体（1 分 15 回。Apple の目安は 1 分 20 回ほど）の上限を、ここで数えてから呼ぶ。
-- 記録は利用者の ID と時刻だけで、1 日たつと消す。書くのも読むのもサーバー（service_role）だけ

create table public.project_icon_fetches (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index project_icon_fetches_owner_idx on public.project_icon_fetches (owner_id, created_at);
create index project_icon_fetches_created_idx on public.project_icon_fetches (created_at);

alter table public.project_icon_fetches enable row level security;
-- 利用者向けのポリシーは作らない（利用者のキーでは読めず、書けない）
revoke all on public.project_icon_fetches from public, anon, authenticated;

-- 1 回分を取る。上限に達していたら取らずに理由を返す（'ok' | 'user_hour' | 'user_day' | 'global'）。
-- 同時に押されても数え違えないよう、全体で 1 つの錠を取ってから数える（呼ばれる数は少ない）
create function public.reserve_project_icon_fetch(p_owner_id uuid, p_now timestamptz default now())
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('project_icon_fetches'));
  delete from public.project_icon_fetches where created_at < p_now - interval '1 day';
  if (select count(*) from public.project_icon_fetches where created_at > p_now - interval '1 minute') >= 15 then
    return 'global';
  end if;
  if (select count(*) from public.project_icon_fetches where owner_id = p_owner_id and created_at > p_now - interval '1 hour') >= 10 then
    return 'user_hour';
  end if;
  if (select count(*) from public.project_icon_fetches where owner_id = p_owner_id and created_at > p_now - interval '1 day') >= 20 then
    return 'user_day';
  end if;
  insert into public.project_icon_fetches (owner_id, created_at) values (p_owner_id, p_now);
  return 'ok';
end;
$$;

revoke all on function public.reserve_project_icon_fetch(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.reserve_project_icon_fetch(uuid, timestamptz) to service_role;
