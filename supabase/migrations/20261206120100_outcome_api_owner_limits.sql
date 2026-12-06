-- 成果を受け取る API: 1 日の上限を、キーごとから利用者ごとに変える（2026-12-06 自動のセキュリティの確認の指摘）。
-- 前は、キーを作り直す（使えなくして新しく作る）と 1 日の数が 0 に戻り、1 人で全体の上限（1 日 10 万件・2 万回）を使い切れた。
-- - 1 日の回数・件数は、利用者ごとの表 outcome_api_owner_daily で数える（キー・プロジェクトを消しても残る。退会で消える。90 日で消す）
-- - 1 分の上限はキーごとのまま
-- - キーを作れるのは、利用者ごとに 1 日 5 つまで（使えなくしたキーも数える）
-- 1 人が使える量は 1 日 10,000 件・2,000 回までなので、全体の上限（10 万件・2 万回）を 1 人で使い切ることはない

create table public.outcome_api_owner_daily (
  owner_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  calls integer not null default 0,
  events integer not null default 0,
  keys_issued integer not null default 0,
  primary key (owner_id, day)
);
create index outcome_api_owner_daily_day_idx on public.outcome_api_owner_daily (day);
alter table public.outcome_api_owner_daily enable row level security;
-- ポリシーも grant もない（security definer の関数の中だけで読み書きする）
revoke all on public.outcome_api_owner_daily from anon, authenticated;

-- ===== 受け取る =====
create or replace function public.record_outcome_events(p_key_hash bytea, p_events jsonb, p_invalid text default null)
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
  v_o public.outcome_api_owner_daily%rowtype;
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

  -- 1 日の上限は、利用者ごとに数える（キーを作り直す・使えなくする・プロジェクトを作り直すことで、数が戻らないように）。
  -- 利用者の今日の行を押さえるので、同じ利用者の呼び出しは 1 つずつ進む
  insert into public.outcome_api_owner_daily (owner_id, day) values (v_key.owner_id, v_today) on conflict (owner_id, day) do nothing;
  select * into v_o from public.outcome_api_owner_daily o where o.owner_id = v_key.owner_id and o.day = v_today for update;
  v_day_calls := v_o.calls;
  v_day_events := v_o.events;
  -- 1 分の上限は、キーごと（1 日の上限は利用者ごとなので、キーを増やしても 1 日の量は増えない）
  select coalesce(sum(u.calls), 0) into v_min_calls from public.outcome_api_usage u where u.key_id = v_key.id and u.bucket = v_minute;
  -- 認められたキーの呼び出しは、断ったものも含めて、利用者の 1 日の回数に数える
  update public.outcome_api_owner_daily o set calls = o.calls + 1 where o.owner_id = v_key.owner_id and o.day = v_today;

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
  update public.outcome_api_owner_daily o set events = o.events + v_n where o.owner_id = v_key.owner_id and o.day = v_today;
  perform public.outcome_api_usage_add(v_key.id, v_minute, v_n, v_accepted, v_dup, null);
  update public.outcome_api_keys k set last_used_at = v_now where k.id = v_key.id;
  return jsonb_build_object('status', 'ok', 'accepted', v_accepted, 'duplicate', v_dup);
end;
$$;

revoke all on function public.record_outcome_events(bytea, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.record_outcome_events(bytea, jsonb, text) to service_role;

-- ===== キーを作る =====
-- 返り値: ok / not_found（本人のプロジェクトでない）/ too_many（使えるキーがもう 2 つある）/ too_many_today（今日はもう 5 つ作った）
create or replace function public.issue_outcome_api_key(p_owner_id uuid, p_project_id uuid, p_key_hash bytea, p_prefix text, p_label text)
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
  -- 1 日に作れるキーは、利用者ごとに 5 つまで（使えなくしたキー・消したプロジェクトのキーも数える）
  insert into public.outcome_api_owner_daily (owner_id, day) values (p_owner_id, (now() at time zone 'Asia/Tokyo')::date) on conflict (owner_id, day) do nothing;
  update public.outcome_api_owner_daily o set keys_issued = o.keys_issued + 1
   where o.owner_id = p_owner_id and o.day = (now() at time zone 'Asia/Tokyo')::date and o.keys_issued < 5;
  if not found then
    return 'too_many_today';
  end if;
  insert into public.outcome_api_keys (project_id, owner_id, key_hash, prefix, label)
  values (p_project_id, p_owner_id, p_key_hash, p_prefix, coalesce(p_label, ''));
  return 'ok';
end;
$$;

revoke all on function public.issue_outcome_api_key(uuid, uuid, bytea, text, text) from public, anon, authenticated, service_role;
grant execute on function public.issue_outcome_api_key(uuid, uuid, bytea, text, text) to service_role;

-- ===== 古いものを消す =====
create or replace function public.prune_outcome_api()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.outcome_event_receipts where received_at < now() - interval '35 days';
  delete from public.outcome_api_usage where bucket < now() - interval '90 days';
  delete from public.outcome_api_global_daily where day < (now() at time zone 'Asia/Tokyo')::date - 90;
  delete from public.outcome_api_owner_daily where day < (now() at time zone 'Asia/Tokyo')::date - 90;
end;
$$;

revoke all on function public.prune_outcome_api() from public, anon, authenticated, service_role;
