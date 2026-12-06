-- 成果を受け取る API（docs/design/outcome-api.md。2026-12-06 オーナーが案 B で了承・PM が表と関数の案を了承）。
-- 利用者のサーバーから、会員登録（signup）と有料の会員になった（subscribe）の数を送ってもらい、日ごとの合計だけを持つ。
-- - キーはプロジェクトごと・書き込み専用。DB にはハッシュだけを置く（使えるのは 2 つまで）
-- - イベントそのものは持たない。冪等キーは送る側の値の SHA-256 だけを 35 日預かる
-- - 上限は関数の中の定数（呼び出し側からは変えられない）
-- - 手で記録した成果とは、種類ごとにどちらか一方だけを数える（API で 1 件でも届いた種類は自動。goal_metric_total も合わせる）

-- ===== ① キー（ハッシュだけ） =====
create table public.outcome_api_keys (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  key_hash bytea not null unique check (octet_length(key_hash) = 32),
  -- 画面に出す先頭の 12 字（ybm_live_ と 3 字）
  prefix text not null check (prefix ~ '^ybm_live_[A-Za-z0-9_-]{3}$'),
  label text not null default '' check (char_length(label) <= 40),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index outcome_api_keys_project_idx on public.outcome_api_keys (project_id, created_at);
create index outcome_api_keys_owner_idx on public.outcome_api_keys (owner_id);

alter table public.outcome_api_keys enable row level security;
create policy "outcome_api_keys_select_own" on public.outcome_api_keys
  for select to authenticated using ((select auth.uid()) = owner_id);
revoke all on public.outcome_api_keys from anon, authenticated;
-- key_hash は本人にも読ませない（列で絞る）。作る・取り消すは関数だけ
grant select (id, project_id, prefix, label, created_at, last_used_at, revoked_at) on public.outcome_api_keys to authenticated;

-- ===== ② 日ごとの合計（中身はこれだけ） =====
create table public.outcome_events_daily (
  project_id uuid not null references public.projects (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  event_type text not null check (event_type in ('signup', 'subscribe')),
  -- 短縮リンクが付けた SNS の名前か 'unknown'
  source text not null default 'unknown' check (source in ('x', 'threads', 'instagram', 'facebook', 'tiktok', 'youtube', 'note', 'substack', 'link', 'unknown')),
  -- そのプロジェクトの短縮リンクのコードか ''
  campaign text not null default '' check (campaign = '' or campaign ~ '^[A-Za-z0-9]{6,12}$'),
  count integer not null default 0 check (count between 0 and 10000000),
  updated_at timestamptz not null default now(),
  primary key (project_id, day, event_type, source, campaign)
);
create index outcome_events_daily_owner_idx on public.outcome_events_daily (owner_id, day);
create index outcome_events_daily_type_idx on public.outcome_events_daily (project_id, event_type, day);

alter table public.outcome_events_daily enable row level security;
create policy "outcome_events_daily_select_own" on public.outcome_events_daily
  for select to authenticated using ((select auth.uid()) = owner_id);
-- 画面で、種類ごとに API の分を削除できる（試しに送った分を消して、手で記録に戻せるように。2026-12-06 PM の指示）
create policy "outcome_events_daily_delete_own" on public.outcome_events_daily
  for delete to authenticated using ((select auth.uid()) = owner_id);
revoke all on public.outcome_events_daily from anon, authenticated;
grant select, delete on public.outcome_events_daily to authenticated;

-- ===== ③ 冪等キーのハッシュ（35 日）、④ キーごと・1 分ごとの回数（90 日）、⑤ 全体の 1 日の数（90 日）。どれもサーバーの関数だけが触る =====
create table public.outcome_event_receipts (
  project_id uuid not null references public.projects (id) on delete cascade,
  id_hash bytea not null check (octet_length(id_hash) = 32),
  received_at timestamptz not null default now(),
  primary key (project_id, id_hash)
);
create index outcome_event_receipts_received_idx on public.outcome_event_receipts (received_at);

create table public.outcome_api_usage (
  key_id uuid not null references public.outcome_api_keys (id) on delete cascade,
  bucket timestamptz not null,
  calls integer not null default 0,
  events integer not null default 0,
  accepted integer not null default 0,
  duplicate integer not null default 0,
  -- 断った呼び出しの数（理由ごと: invalid・rate_limited・global_limit）
  rejected jsonb not null default '{}',
  primary key (key_id, bucket)
);
create index outcome_api_usage_bucket_idx on public.outcome_api_usage (bucket);

create table public.outcome_api_global_daily (
  day date primary key,
  events integer not null default 0,
  calls integer not null default 0
);

alter table public.outcome_event_receipts enable row level security;
alter table public.outcome_api_usage enable row level security;
alter table public.outcome_api_global_daily enable row level security;
revoke all on public.outcome_event_receipts from anon, authenticated;
revoke all on public.outcome_api_usage from anon, authenticated;
revoke all on public.outcome_api_global_daily from anon, authenticated;

-- ===== 回数を足す（record_outcome_events の中だけで使う） =====
create function public.outcome_api_usage_add(p_key_id uuid, p_bucket timestamptz, p_events integer, p_accepted integer, p_duplicate integer, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.outcome_api_usage as u (key_id, bucket, calls, events, accepted, duplicate, rejected)
  values (p_key_id, p_bucket, 1, p_events, p_accepted, p_duplicate, case when p_reason is null then '{}'::jsonb else jsonb_build_object(p_reason, 1) end)
  on conflict (key_id, bucket) do update
    set calls = u.calls + 1,
        events = u.events + excluded.events,
        accepted = u.accepted + excluded.accepted,
        duplicate = u.duplicate + excluded.duplicate,
        rejected = case when p_reason is null then u.rejected
                        else u.rejected || jsonb_build_object(p_reason, coalesce((u.rejected ->> p_reason)::integer, 0) + 1) end;
end;
$$;

revoke all on function public.outcome_api_usage_add(uuid, timestamptz, integer, integer, integer, text) from public, anon, authenticated, service_role;

-- ===== 受け取る（受け口の Route Handler から、service_role で呼ぶ） =====
-- p_key_hash: 受け取ったキーの SHA-256。p_events: 受け口で確かめて形をそろえたイベント（id_hash・type・occurred_at・count・source・campaign）。
-- p_invalid: 受け口で断った理由（本文の形が違うなど）。あれば数えずに、キーごとの「断った数」だけを足す。
-- 返り値: {status: ok, accepted, duplicate} / unauthorized / rate_limited（retry_after 秒）/ global_limit / invalid（index・field）
create function public.record_outcome_events(p_key_hash bytea, p_events jsonb, p_invalid text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- 上限（docs/design/outcome-api.md の 3.1。2026-12-06 オーナーが了承）
  c_minute_calls constant integer := 60;
  c_day_calls constant integer := 2000;
  c_day_events constant integer := 10000;
  c_global_events constant integer := 100000;
  c_global_calls constant integer := 20000;
  c_max_batch constant integer := 50;
  v_key public.outcome_api_keys%rowtype;
  v_now timestamptz := now();
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
  v_day_start timestamptz := ((now() at time zone 'Asia/Tokyo')::date)::timestamp at time zone 'Asia/Tokyo';
  v_minute timestamptz := date_trunc('minute', now());
  v_min_calls integer;
  v_day_calls integer;
  v_day_events integer;
  v_g public.outcome_api_global_daily%rowtype;
  v_n integer;
  v_e jsonb;
  v_i integer := 0;
  v_at timestamptz;
  v_count integer;
  v_source text;
  v_campaign text;
  v_field text;
  v_accepted integer := 0;
  v_dup integer := 0;
begin
  -- キーごとの数を正しく数えるため、キーの行を押さえる（同じキーの呼び出しは 1 つずつ）
  select * into v_key from public.outcome_api_keys k where k.key_hash = p_key_hash and k.revoked_at is null for update;
  if not found then
    return jsonb_build_object('status', 'unauthorized');
  end if;

  select coalesce(sum(u.calls) filter (where u.bucket = v_minute), 0), coalesce(sum(u.calls), 0), coalesce(sum(u.events), 0)
    into v_min_calls, v_day_calls, v_day_events
    from public.outcome_api_usage u
   where u.key_id = v_key.id and u.bucket >= v_day_start;

  if v_min_calls >= c_minute_calls then
    perform public.outcome_api_usage_add(v_key.id, v_minute, 0, 0, 0, 'rate_limited');
    return jsonb_build_object('status', 'rate_limited', 'retry_after', greatest(1, 60 - floor(extract(second from v_now))::integer));
  end if;
  if v_day_calls >= c_day_calls then
    perform public.outcome_api_usage_add(v_key.id, v_minute, 0, 0, 0, 'rate_limited');
    return jsonb_build_object('status', 'rate_limited', 'retry_after', greatest(60, ceil(extract(epoch from (v_day_start + interval '1 day' - v_now)))::integer));
  end if;

  if p_invalid is not null then
    perform public.outcome_api_usage_add(v_key.id, v_minute, 0, 0, 0, 'invalid');
    return jsonb_build_object('status', 'invalid');
  end if;

  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) not between 1 and c_max_batch then
    perform public.outcome_api_usage_add(v_key.id, v_minute, 0, 0, 0, 'invalid');
    return jsonb_build_object('status', 'invalid', 'field', 'events');
  end if;
  v_n := jsonb_array_length(p_events);

  if v_day_events + v_n > c_day_events then
    perform public.outcome_api_usage_add(v_key.id, v_minute, 0, 0, 0, 'rate_limited');
    return jsonb_build_object('status', 'rate_limited', 'retry_after', greatest(60, ceil(extract(epoch from (v_day_start + interval '1 day' - v_now)))::integer));
  end if;

  -- 中身をもう一度確かめる（受け口でも確かめている。ここは最後の守り）
  for v_e in select value from jsonb_array_elements(p_events) loop
    v_field := null;
    if jsonb_typeof(v_e) <> 'object' or exists (select 1 from jsonb_object_keys(v_e) k where k not in ('id_hash', 'type', 'occurred_at', 'count', 'source', 'campaign')) then
      v_field := 'event';
    elsif coalesce(v_e ->> 'id_hash', '') !~ '^[0-9a-f]{64}$' then
      v_field := 'id';
    elsif coalesce(v_e ->> 'type', '') not in ('signup', 'subscribe') then
      v_field := 'type';
    elsif jsonb_typeof(v_e -> 'count') <> 'number' or (v_e ->> 'count') !~ '^[0-9]{1,4}$' or (v_e ->> 'count')::integer not between 1 and 1000 then
      v_field := 'count';
    elsif coalesce(v_e ->> 'source', '') not in ('x', 'threads', 'instagram', 'facebook', 'tiktok', 'youtube', 'note', 'substack', 'link', 'unknown') then
      v_field := 'utm_source';
    elsif coalesce(v_e ->> 'campaign', '') !~ '^([A-Za-z0-9]{6,12})?$' then
      v_field := 'utm_campaign';
    else
      begin
        v_at := (v_e ->> 'occurred_at')::timestamptz;
      exception when others then
        v_at := null;
      end;
      if v_at is null or v_at > v_now + interval '5 minutes' or v_at < v_now - interval '8 days' then
        v_field := 'occurred_at';
      end if;
    end if;
    if v_field is not null then
      perform public.outcome_api_usage_add(v_key.id, v_minute, 0, 0, 0, 'invalid');
      return jsonb_build_object('status', 'invalid', 'index', v_i, 'field', v_field);
    end if;
    v_i := v_i + 1;
  end loop;

  -- 全体の上限（キーごとの上限の中で受けた分だけを数える）
  insert into public.outcome_api_global_daily (day) values (v_today) on conflict (day) do nothing;
  select * into v_g from public.outcome_api_global_daily g where g.day = v_today for update;
  if v_g.events + v_n > c_global_events or v_g.calls + 1 > c_global_calls then
    perform public.outcome_api_usage_add(v_key.id, v_minute, 0, 0, 0, 'global_limit');
    return jsonb_build_object('status', 'global_limit');
  end if;

  for v_e in select value from jsonb_array_elements(p_events) loop
    insert into public.outcome_event_receipts (project_id, id_hash)
    values (v_key.project_id, decode(v_e ->> 'id_hash', 'hex'))
    on conflict (project_id, id_hash) do nothing;
    if not found then
      v_dup := v_dup + 1;
      continue;
    end if;
    v_at := (v_e ->> 'occurred_at')::timestamptz;
    v_count := (v_e ->> 'count')::integer;
    v_source := v_e ->> 'source';
    -- 短縮リンクのコードは、そのプロジェクトのものだけ残す
    v_campaign := coalesce(v_e ->> 'campaign', '');
    if v_campaign <> '' and not exists (select 1 from public.short_links l where l.project_id = v_key.project_id and l.code = v_campaign) then
      v_campaign := '';
    end if;
    insert into public.outcome_events_daily as d (project_id, owner_id, day, event_type, source, campaign, count)
    values (v_key.project_id, v_key.owner_id, (v_at at time zone 'Asia/Tokyo')::date, v_e ->> 'type', v_source, v_campaign, v_count)
    on conflict (project_id, day, event_type, source, campaign) do update
      set count = least(d.count + excluded.count, 10000000),
          updated_at = now();
    v_accepted := v_accepted + 1;
  end loop;

  update public.outcome_api_global_daily g set events = g.events + v_n, calls = g.calls + 1 where g.day = v_today;
  perform public.outcome_api_usage_add(v_key.id, v_minute, v_n, v_accepted, v_dup, null);
  update public.outcome_api_keys k set last_used_at = v_now where k.id = v_key.id;
  return jsonb_build_object('status', 'ok', 'accepted', v_accepted, 'duplicate', v_dup);
end;
$$;

revoke all on function public.record_outcome_events(bytea, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.record_outcome_events(bytea, jsonb, text) to service_role;

-- ===== キーを作る（サーバーの操作から service_role で呼ぶ。本人のプロジェクトかは、サーバーとここの両方で確かめる） =====
-- 返り値: ok / not_found（本人のプロジェクトでない）/ too_many（使えるキーがもう 2 つある）
create function public.issue_outcome_api_key(p_owner_id uuid, p_project_id uuid, p_key_hash bytea, p_prefix text, p_label text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- 同じプロジェクトでの作成を 1 つずつにする（2 つまでを正しく数える）
  perform 1 from public.projects p where p.id = p_project_id and p.owner_id = p_owner_id for update;
  if not found then
    return 'not_found';
  end if;
  if (select count(*) from public.outcome_api_keys k where k.project_id = p_project_id and k.revoked_at is null) >= 2 then
    return 'too_many';
  end if;
  insert into public.outcome_api_keys (project_id, owner_id, key_hash, prefix, label)
  values (p_project_id, p_owner_id, p_key_hash, p_prefix, coalesce(p_label, ''));
  return 'ok';
end;
$$;

revoke all on function public.issue_outcome_api_key(uuid, uuid, bytea, text, text) from public, anon, authenticated, service_role;
grant execute on function public.issue_outcome_api_key(uuid, uuid, bytea, text, text) to service_role;

-- ===== キーを取り消す（本人のキーだけ。すぐに使えなくなる） =====
create function public.revoke_outcome_api_key(p_key_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.outcome_api_keys k
     set revoked_at = now()
   where k.id = p_key_id and k.owner_id = (select auth.uid()) and k.revoked_at is null;
  return found;
end;
$$;

revoke all on function public.revoke_outcome_api_key(uuid) from public, anon, authenticated, service_role;
grant execute on function public.revoke_outcome_api_key(uuid) to authenticated;

-- ===== 今日と直近 7 日（日本時間）の、受けた数・断った数（本人のプロジェクトだけ。取り消したキーの分も含む） =====
create function public.outcome_api_usage_summary(p_project_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today_start timestamptz := ((now() at time zone 'Asia/Tokyo')::date)::timestamp at time zone 'Asia/Tokyo';
  v_week_start timestamptz := (((now() at time zone 'Asia/Tokyo')::date - 6))::timestamp at time zone 'Asia/Tokyo';
  v_result jsonb;
begin
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.owner_id = (select auth.uid())) then
    return null;
  end if;
  with u as (
    select u.* from public.outcome_api_usage u
      join public.outcome_api_keys k on k.id = u.key_id
     where k.project_id = p_project_id and u.bucket >= v_week_start
  ),
  r as (
    select (u.bucket >= v_today_start) as is_today, e.key as reason, sum(e.value::integer) as n
      from u, jsonb_each_text(u.rejected) e
     group by 1, 2
  )
  select jsonb_build_object(
    'today', jsonb_build_object(
      'accepted', (select coalesce(sum(u.accepted), 0) from u where u.bucket >= v_today_start),
      'duplicate', (select coalesce(sum(u.duplicate), 0) from u where u.bucket >= v_today_start),
      'rejected', (select coalesce(jsonb_object_agg(r.reason, r.n), '{}'::jsonb) from r where r.is_today)
    ),
    'week', jsonb_build_object(
      'accepted', (select coalesce(sum(u.accepted), 0) from u),
      'duplicate', (select coalesce(sum(u.duplicate), 0) from u),
      'rejected', (select coalesce(jsonb_object_agg(x.reason, x.n), '{}'::jsonb) from (select r.reason, sum(r.n) as n from r group by r.reason) x)
    )
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.outcome_api_usage_summary(uuid) from public, anon, authenticated, service_role;
grant execute on function public.outcome_api_usage_summary(uuid) to authenticated;

-- ===== 成果の種類ごとの、いちばん古い記録の日（分析で、前の期間と比べられるかを決める。本人の分だけ。RLS のまま読む） =====
create function public.outcome_first_days(p_project_id uuid)
returns table (source text, kind text, day date)
language sql
stable
security invoker
set search_path = ''
as $$
  select 'manual', o.action, min(o.day) from public.project_outcomes_daily o where o.project_id = p_project_id group by o.action
  union all
  select 'api', e.event_type, min(e.day) from public.outcome_events_daily e where e.project_id = p_project_id group by e.event_type;
$$;

revoke all on function public.outcome_first_days(uuid) from public, anon, authenticated, service_role;
grant execute on function public.outcome_first_days(uuid) to authenticated, service_role;

-- ===== 古いものを消す（毎日のジョブ。冪等キーは 35 日、回数は 90 日） =====
create function public.prune_outcome_api()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.outcome_event_receipts where received_at < now() - interval '35 days';
  delete from public.outcome_api_usage where bucket < now() - interval '90 days';
  delete from public.outcome_api_global_daily where day < (now() at time zone 'Asia/Tokyo')::date - 90;
end;
$$;

revoke all on function public.prune_outcome_api() from public, anon, authenticated, service_role;

-- 日本時間 3:45（ほかの消すジョブ 3:30・3:50 の間）
select cron.schedule('yabumi-prune-outcome-api', '45 18 * * *', $$select public.prune_outcome_api()$$);

-- ===== 目標の数字（goal_metric_total）: 成果は、API で届いたことがある種類は API の合計で数える =====
-- 20261106150000_goals.sql の定義を写し、outcomes の分岐だけを変えた（ほかは同じ）
create or replace function public.goal_metric_total(p_project_id uuid, p_metric text, p_action text, p_sns public.sns_key, p_from date, p_to date)
returns table (value numeric, counted_through date, available boolean)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_to date := least(p_to, (now() at time zone 'Asia/Tokyo')::date);
begin
  if p_from is null or v_to is null or p_from > v_to then
    return query select 0::numeric, null::date, true;
    return;
  end if;
  if p_metric = 'posts' then
    return query
      select count(*)::numeric, v_to, true
        from public.counted_post_targets(p_project_id, p_from, v_to) c
       where c.state = 'published' and (p_sns is null or c.sns = p_sns::text);
  elsif p_metric = 'link_clicks' then
    return query
      select coalesce(sum(c.clicks), 0)::numeric, v_to, true
        from public.link_click_daily c
        join public.short_links l on l.id = c.link_id
       where l.project_id = p_project_id and c.day between p_from and v_to;
  elsif p_metric in ('downloads', 'store_page_views') then
    return query
      with rows as (
        select d.day, d."values"
          from public.store_daily d
         where d.project_id = p_project_id
           and d.source in (case when p_metric = 'downloads' then 'app_store' else 'app_store_views' end, 'google_play')
      )
      select coalesce(sum((r."values" ->> case when p_metric = 'downloads' then 'downloads' else 'page_views' end)::numeric) filter (where r.day between p_from and v_to), 0),
             max(r.day) filter (where r.day <= v_to),
             exists (select 1 from rows)
        from rows r;
  elsif p_metric = 'revenue' then
    return query
      select coalesce((select (d."values" ->> 'revenue')::numeric from public.store_daily d
                        where d.project_id = p_project_id and d.source = 'revenuecat' and d.day <= v_to order by d.day desc limit 1), 0),
             (select max(d.day) from public.store_daily d where d.project_id = p_project_id and d.source = 'revenuecat' and d.day <= v_to),
             exists (select 1 from public.store_daily d where d.project_id = p_project_id and d.source = 'revenuecat');
  elsif p_metric = 'outcomes' then
    -- API で 1 件でも届いたことがある種類は、API の合計だけを数える（手で記録した分は数えない。種類ごとにどちらか一方。docs/design/outcome-api.md の 5.2）
    if exists (select 1 from public.outcome_events_daily e where e.project_id = p_project_id and e.event_type = p_action) then
      return query
        select coalesce(sum(e.count) filter (where e.day between p_from and v_to), 0)::numeric,
               max(e.day) filter (where e.day between p_from and v_to),
               true
          from public.outcome_events_daily e
         where e.project_id = p_project_id and e.event_type = p_action;
    else
      return query
        select coalesce(sum(o.count) filter (where o.day between p_from and v_to), 0)::numeric,
               max(o.day) filter (where o.day between p_from and v_to),
               true
          from public.project_outcomes_daily o
         where o.project_id = p_project_id and o.action = p_action;
    end if;
  elsif p_metric = 'followers' then
    return query
      with accounts as (
        select psa.social_account_id
          from public.project_social_accounts psa
          join public.social_accounts a on a.id = psa.social_account_id
         where psa.project_id = p_project_id and (p_sns is null or a.sns = p_sns)
      ),
      first_f as (
        select distinct on (am.social_account_id) am.social_account_id, (am."values" ->> 'followers')::numeric as f
          from public.account_metrics am join accounts using (social_account_id)
         where am.day between p_from and v_to and am."values" ? 'followers'
         order by am.social_account_id, am.day
      ),
      last_f as (
        select distinct on (am.social_account_id) am.social_account_id, (am."values" ->> 'followers')::numeric as f, am.day
          from public.account_metrics am join accounts using (social_account_id)
         where am.day between p_from and v_to and am."values" ? 'followers'
         order by am.social_account_id, am.day desc
      )
      select coalesce(sum(greatest(l.f - fi.f, 0)), 0), max(l.day),
             exists (select 1 from public.account_metrics am join accounts using (social_account_id))
        from last_f l join first_f fi using (social_account_id);
  elsif p_metric = 'views' then
    return query
      with latest as (
        select distinct on (m.post_target_id) (m."values" ->> 'views')::numeric as views, m.captured_at
          from public.post_metrics m
          join public.post_targets t on t.id = m.post_target_id
          join public.posts p on p.id = t.post_id
         where p.project_id = p_project_id
           and (p_sns is null or t.sns = p_sns)
           and (t.published_at at time zone 'Asia/Tokyo')::date between p_from and v_to
           and m."values" ? 'views'
         order by m.post_target_id, m.day_index desc
      )
      select coalesce(sum(l.views), 0), (max(l.captured_at) at time zone 'Asia/Tokyo')::date, exists (select 1 from latest)
        from latest l;
  else
    raise exception 'unknown metric %', p_metric using errcode = '22023';
  end if;
end;
$$;

comment on function public.goal_metric_total(uuid, text, text, public.sns_key, date, date) is '目標・中間の目標・KPI の数字を数える 1 か所（docs/design/goals-model.md の 2.3）';

revoke all on function public.goal_metric_total(uuid, text, text, public.sns_key, date, date) from public, anon, authenticated, service_role;
grant execute on function public.goal_metric_total(uuid, text, text, public.sns_key, date, date) to authenticated, service_role;
