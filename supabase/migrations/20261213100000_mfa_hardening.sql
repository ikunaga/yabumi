-- 2 段階認証の補強（docs/architecture.md の 4.86。2026-12-13 PM の依頼・オーナーの了承）
-- 1. 人ごとの 6 桁の失敗の上限: 続けて 5 回間違えたら 15 分、日本の 1 日で 20 回間違えたら翌日の 0 時まで止める。
--    Free のプランでは Auth の「MFA verification attempt」の hook が使えず、Auth の API を直接呼ばれた失敗は DB に残らない。
--    そこで「yabumi のサーバーを通らない 6 桁では aal2 のトークンを出さない」ことにする:
--    6 桁を確かめる Server Action が直前に通行券（session に結び付け、15 秒で切れる）を置き、
--    Custom Access Token の hook（private.mfa_token_hook）が、6 桁で aal2 に上がるトークン（authentication_method = totp）だけ通行券を確かめる。
--    通行券が無い（直接の API で当てた）ときは、トークンを aal1 に下げて出し、15 分止め、その session を「悪い session」に記録し、知らせのメールを待ちにする。
--    （hook がエラーを返すと Auth は書き込みを丸ごと取り消すので、止めた記録を残すには、出したうえで aal1 に下げるしかない。2026-12-13 にローカルで確かめた。
--     エラーにすると、403 と 422 の違いで当たった数字が分かり、その数字を yabumi の画面で入れ直されてしまう）
--    悪い session は、更新（token_refresh）でも aal1 に下げる。/api/jobs/security-mail が 5 分ごとにメールを送り、その session を消す（ログアウトさせる）
--    同じ理由で、パスワードだけを知った人が Auth の API で自分の認証アプリを直接登録すると、確認まで済んでしまう（トークンは aal1 に下がる）。
--    yabumi が登録を始めた認証アプリを mfa_known_factors に記録し、記録に無い確認済みの認証アプリは、ジョブが 5 分ごとに外す
-- 2. 新しい端末からのログインの知らせ: 端末の印（ブラウザの cookie のランダムな番号）のハッシュと、大まかな端末の名前を残す

-- ===== 失敗の数・止めている時刻・通行券（利用者から読めない。サーバー〈service_role〉と Auth の hook だけ） =====
create table public.mfa_guard (
  user_id uuid primary key references auth.users (id) on delete cascade,
  fail_streak integer not null default 0 check (fail_streak >= 0),
  fail_day date,
  fail_day_count integer not null default 0 check (fail_day_count >= 0),
  locked_until timestamptz,
  lock_reason text check (lock_reason in ('streak', 'daily', 'direct')),
  -- hook が止めたとき（直接の API）だけ true。ジョブがメールを送ったら false に戻す
  lock_mail_pending boolean not null default false,
  pass_session_id uuid,
  pass_expires_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.mfa_guard enable row level security;
-- authenticated・anon には grant しない（読めない・書けない）。Auth の hook は supabase_auth_admin で動くので、そのロールにだけ
grant select, insert, update on public.mfa_guard to supabase_auth_admin;
create policy mfa_guard_auth_admin on public.mfa_guard for all to supabase_auth_admin using (true) with check (true);
create policy mfa_required on public.mfa_guard as restrictive for all to authenticated
  using ((select private.mfa_ok())) with check ((select private.mfa_ok()));

-- ===== 知っている端末（新しい端末からのログインを知らせるため。サーバーだけが読み書きする） =====
create table public.known_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- ブラウザの cookie に置いたランダムな番号の SHA-256（16 進 64 文字）。番号そのものは置かない
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  -- 大まかな端末（例: Mac の Chrome）。User-Agent そのものは置かない
  label text not null check (char_length(label) between 1 and 40),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (user_id, device_hash)
);

alter table public.known_devices enable row level security;

-- ===== 悪い session（yabumi のサーバーを通らずに 6 桁を当てた session）。hook が書き、ジョブが消す =====
create table public.mfa_poisoned_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.mfa_poisoned_sessions enable row level security;
grant select, insert, update on public.mfa_poisoned_sessions to supabase_auth_admin;
create policy mfa_poisoned_sessions_auth_admin on public.mfa_poisoned_sessions for all to supabase_auth_admin using (true) with check (true);
create policy mfa_required on public.mfa_poisoned_sessions as restrictive for all to authenticated
  using ((select private.mfa_ok())) with check ((select private.mfa_ok()));
create policy mfa_required on public.known_devices as restrictive for all to authenticated
  using ((select private.mfa_ok())) with check ((select private.mfa_ok()));

-- ===== yabumi が登録を始めた認証アプリ（startMfaEnroll が service_role で書く）。記録に無い確認済みのものは、ジョブが外す =====
create table public.mfa_known_factors (
  factor_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.mfa_known_factors enable row level security;
create policy mfa_required on public.mfa_known_factors as restrictive for all to authenticated
  using ((select private.mfa_ok())) with check ((select private.mfa_ok()));

-- いまある確認済みの認証アプリは、yabumi から登録したもの（2026-12-13 の時点）
insert into public.mfa_known_factors (factor_id, user_id)
  select f.id, f.user_id from auth.mfa_factors f where f.status = 'verified'
  on conflict (factor_id) do nothing;

-- 記録に無い、確認済みの認証アプリ（ジョブが Auth の admin API で外す）
create or replace function public.mfa_foreign_factors()
returns table (user_id uuid, factor_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select f.user_id, f.id
  from auth.mfa_factors f
  where f.status = 'verified'
    and not exists (select 1 from public.mfa_known_factors k where k.factor_id = f.id);
$$;

revoke all on function public.mfa_foreign_factors() from public, anon, authenticated, service_role;
grant execute on function public.mfa_foreign_factors() to service_role;

-- ===== 6 桁を確かめる前（Server Action が呼ぶ） =====
-- 止めていれば解除の時刻を返す。そうでなければ、この回を先に失敗として数え（同時にいくつ送っても上限をこえない）、
-- 通行券（この session だけ、15 秒）を置いて null を返す。成功・数えない終わり方なら mfa_attempt_end が数を戻す
create or replace function public.mfa_attempt_begin(p_user_id uuid, p_session_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
  g public.mfa_guard%rowtype;
begin
  if p_user_id is null or p_session_id is null then
    raise exception 'mfa_attempt_begin: user and session are required';
  end if;
  insert into public.mfa_guard (user_id) values (p_user_id) on conflict (user_id) do nothing;
  select * into g from public.mfa_guard m where m.user_id = p_user_id for update;
  if g.locked_until is not null and g.locked_until > now() then
    return g.locked_until;
  end if;
  if g.fail_day is distinct from v_today then
    g.fail_day := v_today;
    g.fail_day_count := 0;
  end if;
  if g.fail_streak >= 5 or g.fail_day_count >= 20 then
    -- 確かめている途中の分（通行券が生きている）で上限に達している（同時に送られた）ときは、その分が終わるまで断る
    if g.pass_expires_at is not null and g.pass_expires_at > now() then
      return g.pass_expires_at;
    end if;
    -- 途中で終わった分（end が呼ばれず、通行券も切れた）は失敗として決め、ふつうに止める。断り続けて入れなくしない
    if g.fail_day_count >= 20 then
      g.locked_until := ((v_today + 1)::timestamp at time zone 'Asia/Tokyo');
      g.lock_reason := 'daily';
    else
      g.locked_until := now() + interval '15 minutes';
      g.lock_reason := 'streak';
    end if;
    update public.mfa_guard m
      set fail_streak = 0, fail_day = g.fail_day, fail_day_count = g.fail_day_count,
          locked_until = g.locked_until, lock_reason = g.lock_reason,
          pass_session_id = null, pass_expires_at = null, updated_at = now()
      where m.user_id = p_user_id;
    return g.locked_until;
  end if;
  update public.mfa_guard m
    set fail_day = g.fail_day, fail_day_count = g.fail_day_count + 1, fail_streak = g.fail_streak + 1,
        pass_session_id = p_session_id, pass_expires_at = now() + interval '15 seconds', updated_at = now()
    where m.user_id = p_user_id;
  return null;
end;
$$;

revoke all on function public.mfa_attempt_begin(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.mfa_attempt_begin(uuid, uuid) to service_role;

-- ===== 6 桁を確かめたあと =====
-- p_result: ok（通った）・fail（6 桁が違った）・void（6 桁と関係なく終わった。エラー・ログイン切れ・例外）。
-- どれでも通行券を消す。ok と void は begin で数えた 1 回を戻し、ok は続けての数も 0 にする。
-- fail は begin で数えた分で上限を見る。この回で止めたら newly_locked = true（Server Action がその場でメールを送る）
create or replace function public.mfa_attempt_end(p_user_id uuid, p_result text)
returns table (locked_until timestamptz, newly_locked boolean, reason text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.mfa_guard%rowtype;
begin
  if p_result is null or p_result not in ('ok', 'fail', 'void') then
    raise exception 'mfa_attempt_end: unknown result %', p_result;
  end if;
  select * into g from public.mfa_guard m where m.user_id = p_user_id for update;
  if not found then
    return query select null::timestamptz, false, null::text;
    return;
  end if;
  if p_result <> 'fail' then
    update public.mfa_guard m
      set fail_streak = case when p_result = 'ok' then 0 else greatest(g.fail_streak - 1, 0) end,
          fail_day_count = greatest(g.fail_day_count - 1, 0),
          pass_session_id = null, pass_expires_at = null, updated_at = now()
      where m.user_id = p_user_id;
    return query select null::timestamptz, false, null::text;
    return;
  end if;
  if g.locked_until is not null and g.locked_until > now() then
    -- 同時に送られた分のうち、先に終わったものがもう止めている
    update public.mfa_guard m set pass_session_id = null, pass_expires_at = null, updated_at = now() where m.user_id = p_user_id;
    return query select g.locked_until, false, g.lock_reason;
    return;
  end if;
  if g.fail_day_count >= 20 then
    -- 日本の翌日の 0 時まで
    g.locked_until := (((now() at time zone 'Asia/Tokyo')::date + 1)::timestamp at time zone 'Asia/Tokyo');
    g.lock_reason := 'daily';
  elsif g.fail_streak >= 5 then
    g.locked_until := now() + interval '15 minutes';
    g.lock_reason := 'streak';
  else
    update public.mfa_guard m set pass_session_id = null, pass_expires_at = null, updated_at = now() where m.user_id = p_user_id;
    return query select null::timestamptz, false, null::text;
    return;
  end if;
  update public.mfa_guard m
    set fail_streak = 0, locked_until = g.locked_until, lock_reason = g.lock_reason,
        pass_session_id = null, pass_expires_at = null, updated_at = now()
    where m.user_id = p_user_id;
  return query select g.locked_until, true, g.lock_reason;
end;
$$;

revoke all on function public.mfa_attempt_end(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.mfa_attempt_end(uuid, text) to service_role;

-- ===== hook が止めた人へのメールを、ジョブが取り出す（取り出したら待ちを消す） =====
create or replace function public.mfa_lock_mails_claim()
returns table (user_id uuid, locked_until timestamptz)
language sql
security definer
set search_path = ''
as $$
  update public.mfa_guard m
    set lock_mail_pending = false, updated_at = now()
    where m.lock_mail_pending
  returning m.user_id, m.locked_until;
$$;

revoke all on function public.mfa_lock_mails_claim() from public, anon, authenticated, service_role;
grant execute on function public.mfa_lock_mails_claim() to service_role;

-- ===== 悪い session を消す（ログアウトさせる。refresh_tokens も一緒に消える）。記録は 1 日で消す =====
create or replace function public.mfa_poisoned_sessions_sweep()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from auth.sessions s using public.mfa_poisoned_sessions p where s.id = p.session_id;
  get diagnostics v_count = row_count;
  delete from public.mfa_poisoned_sessions p where p.created_at < now() - interval '1 day';
  return v_count;
end;
$$;

revoke all on function public.mfa_poisoned_sessions_sweep() from public, anon, authenticated, service_role;
grant execute on function public.mfa_poisoned_sessions_sweep() to service_role;

-- ===== Custom Access Token の hook（supabase/config.toml の [auth.hook.custom_access_token]。本番はダッシュボード。deploy.md の 5-11） =====
-- 倒し方（2026-12-13 PM の決定）:
-- - 6 桁で aal2 に上がるトークン（totp）以外（パスワードのログイン・更新など）は、必ず出す。調べるのに失敗したら、そのまま出す
--   （ここで壊れても、全員がログインできなくならない）。悪い session の aal2 だけは aal1 に下げる
-- - totp は、通行券を確かめられないときは aal2 で出さない。通行券が無ければ aal1 に下げて出し、調べるのに失敗したら出さない（403）
-- Supabase の決まりで security definer にしない（supabase_auth_admin の権限で動く）
create or replace function private.mfa_token_hook(event jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_claims jsonb := event -> 'claims';
  v_uid uuid;
  v_sid uuid;
  g public.mfa_guard%rowtype;
begin
  if event ->> 'authentication_method' is distinct from 'totp' then
    if v_claims ->> 'aal' = 'aal2' then
      begin
        if exists (select 1 from public.mfa_poisoned_sessions p where p.session_id = (v_claims ->> 'session_id')::uuid) then
          v_claims := jsonb_set(v_claims, '{aal}', '"aal1"');
        end if;
      exception when others then
        null;
      end;
    end if;
    return jsonb_build_object('claims', v_claims);
  end if;
  begin
    v_uid := (event ->> 'user_id')::uuid;
    v_sid := (v_claims ->> 'session_id')::uuid;
    select * into g from public.mfa_guard m where m.user_id = v_uid for update;
    if found and v_sid is not null and g.pass_session_id = v_sid and g.pass_expires_at > now()
       and (g.locked_until is null or g.locked_until <= now()) then
      update public.mfa_guard m set pass_session_id = null, pass_expires_at = null, updated_at = now() where m.user_id = v_uid;
      return jsonb_build_object('claims', v_claims);
    end if;
    -- yabumi のサーバーを通らずに当てた（Auth の API を直接呼んだ）か、止めている間に当てた。
    -- aal1 に下げて出し、15 分止め、メールを待ちにし、この session を悪い session にする（出すので、この書き込みは残る）
    insert into public.mfa_guard as m (user_id, locked_until, lock_reason, lock_mail_pending, fail_streak)
      values (v_uid, now() + interval '15 minutes', 'direct', true, 0)
      on conflict (user_id) do update
        set locked_until = greatest(coalesce(m.locked_until, now()), now() + interval '15 minutes'),
            lock_reason = 'direct', lock_mail_pending = true,
            fail_streak = 0, pass_session_id = null, pass_expires_at = null, updated_at = now();
    if v_sid is not null then
      insert into public.mfa_poisoned_sessions (session_id, user_id) values (v_sid, v_uid) on conflict (session_id) do nothing;
    end if;
    return jsonb_build_object('claims', jsonb_set(v_claims, '{aal}', '"aal1"'));
  exception when others then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'mfa_check_failed'));
  end;
end;
$$;

grant usage on schema private to supabase_auth_admin;
revoke all on function private.mfa_token_hook(jsonb) from public, anon, authenticated, service_role;
grant execute on function private.mfa_token_hook(jsonb) to supabase_auth_admin;

-- ===== hook が止めた人へのメール: 5 分ごと =====
select cron.schedule('yabumi-security-mail', '*/5 * * * *', $$select public.invoke_job('/api/jobs/security-mail')$$);
