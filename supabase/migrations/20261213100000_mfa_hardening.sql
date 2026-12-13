-- 2 段階認証の補強（docs/architecture.md の 4.86。2026-12-13 PM の依頼・オーナーの了承）
-- 1. 人ごとの 6 桁の失敗の上限: 続けて 5 回間違えたら 15 分、日本の 1 日で 20 回間違えたら翌日の 0 時まで止める。
--    Free のプランでは Auth の「MFA verification attempt」の hook が使えず、Auth の API を直接呼ばれた失敗は DB に残らない。
--    そこで 6 桁を yabumi が DB の中で先に確かめ（public.mfa_attempt。auth.mfa_factors.secret から TOTP を計算する。鍵は DB の外に出さない）、
--    合っていたときだけ、その回の通行券（public.mfa_passes。session に結び付け、60 秒で切れ、1 回で使い切る）を置いてから、Auth の verify で aal2 にする。
--    Custom Access Token の hook（private.mfa_token_hook）は、6 桁で aal2 に上がるトークン（authentication_method = totp）だけ通行券を確かめる。
--    違う 6 桁は Auth に届かないので、通行券の窓を開けて直接の API で総当たりすることはできない（2026-12-13 の読み直しの指摘 H1・H2）。
--    通行券が無い（直接の API で当てた）ときは、トークンを aal1 に下げて出し、15 分止め、その session を「悪い session」に記録し、知らせのメールを待ちにする。
--    （hook がエラーを返すと Auth は書き込みを丸ごと取り消すので、止めた記録を残すには、出したうえで aal1 に下げるしかない。2026-12-13 にローカルで確かめた）
--    悪い session は、更新（token_refresh）でも aal1 に下げ、DB（private.mfa_ok）も aal2 として扱わない。/api/jobs/security-mail が 5 分ごとにメールを送り、その session を消す
--    yabumi の確かめのあと Auth の verify が通らなかったのに、その回の通行券が使われていたら（同じ session から別に 6 桁が送られた）、その場で session を消して止める（二重の守り）
--    auth.mfa_factors.secret は Supabase の内部の列。暗号化などで形が変わったら、確かめられないとして断り（数えない）、ジョブが運営者にメールする（4.86 に戻し方）
--    同じ理由で、パスワードだけを知った人が Auth の API で自分の認証アプリを直接登録すると、確認まで済んでしまう（トークンは aal1 に下がる）。
--    yabumi が登録を始めた認証アプリを mfa_known_factors に記録し、記録に無い確認済みの認証アプリは、ジョブが 5 分ごとに外す
-- 2. 新しい端末からのログインの知らせ: 端末の印（ブラウザの cookie のランダムな番号）のハッシュと、大まかな端末の名前を残す

-- ===== 失敗の数・止めている時刻・通行券（利用者から読めない。サーバー〈service_role〉と Auth の hook だけ） =====
create table public.mfa_guard (
  user_id uuid primary key references auth.users (id) on delete cascade,
  fail_streak integer not null default 0 check (fail_streak >= 0),
  -- 数えている日（日本の日付）。fail_day_count と pass_day_count はこの日の数
  count_day date,
  fail_day_count integer not null default 0 check (fail_day_count >= 0),
  -- 通行券を置いた数（6 桁が合った回）。1 日 30 回まで（Auth の verify を yabumi から呼び続けさせない）
  pass_day_count integer not null default 0 check (pass_day_count >= 0),
  locked_until timestamptz,
  lock_reason text check (lock_reason in ('streak', 'daily', 'direct')),
  -- hook・通行券の確かめが止めたとき（直接の API）だけ true。ジョブがメールを送れたら false に戻す
  lock_mail_pending boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.mfa_guard enable row level security;
-- authenticated・anon には grant しない（読めない・書けない）。Auth の hook は supabase_auth_admin で動くので、そのロールにだけ
grant select, insert, update on public.mfa_guard to supabase_auth_admin;
create policy mfa_guard_auth_admin on public.mfa_guard for all to supabase_auth_admin using (true) with check (true);
create policy mfa_required on public.mfa_guard as restrictive for all to authenticated
  using ((select private.mfa_ok())) with check ((select private.mfa_ok()));

-- ===== 通行券（6 桁が合った回ごとに 1 行。同じ session で 2 つのタブから送っても、それぞれの回に 1 つずつ） =====
create table public.mfa_passes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null,
  -- 合った認証アプリと、合った 6 桁のカウンタ（verify が通ったら、mfa_pass_end が last_counter を進める）
  factor_id uuid not null,
  counter bigint not null,
  expires_at timestamptz not null,
  -- hook が aal2 を出したとき（使い切った）
  consumed_at timestamptz,
  -- Server Action が Auth の verify のあとに片付けた時刻と、その verify が通ったか（mfa_pass_end）
  ended_at timestamptz,
  ended_ok boolean,
  created_at timestamptz not null default now()
);

create index mfa_passes_user_session on public.mfa_passes (user_id, session_id);
alter table public.mfa_passes enable row level security;
grant select, update on public.mfa_passes to supabase_auth_admin;
create policy mfa_passes_auth_admin on public.mfa_passes for all to supabase_auth_admin using (true) with check (true);
create policy mfa_required on public.mfa_passes as restrictive for all to authenticated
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
  -- Auth が認証アプリを消したら（削除・止める・退会）、この行も消える（最後に合ったカウンタを残さない）
  factor_id uuid primary key references auth.mfa_factors (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- 最後に合った 6 桁のカウンタ（30 秒ごとの番号）。これ以下のカウンタの 6 桁は、合わないものとして扱う（使い回させない。読み直しの指摘 N2）
  last_counter bigint,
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

-- ===== TOTP の計算（Supabase の Auth と同じ: SHA-1・6 桁・30 秒。RFC 6238） =====
-- 鍵（base32）を返す・ログに出す・例外のメッセージに入れる道を作らない。形が違えば null を返すだけ。
-- 呼べるのは持ち主（マイグレーションのロール）だけ。public.mfa_attempt（security definer）の中から使う
create or replace function private.mfa_base32_decode(p_text text)
returns bytea
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_alpha constant text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  v_s text;
  v_buffer bigint := 0;
  v_bits integer := 0;
  v_out bytea := ''::bytea;
begin
  if p_text is null or p_text !~ '^[A-Z2-7]+=*$' then
    return null;
  end if;
  v_s := rtrim(p_text, '=');
  for i in 1 .. length(v_s) loop
    v_buffer := ((v_buffer << 5) | (strpos(v_alpha, substr(v_s, i, 1)) - 1)) & 65535;
    v_bits := v_bits + 5;
    if v_bits >= 8 then
      v_bits := v_bits - 8;
      v_out := v_out || set_byte('\x00'::bytea, 0, ((v_buffer >> v_bits) & 255)::integer);
    end if;
  end loop;
  return v_out;
end;
$$;

create or replace function private.mfa_totp(p_secret text, p_counter bigint)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_key bytea := private.mfa_base32_decode(p_secret);
  v_h bytea;
  v_o integer;
  v_bin bigint;
begin
  if v_key is null or length(v_key) = 0 or p_counter is null then
    return null;
  end if;
  v_h := extensions.hmac(int8send(p_counter), v_key, 'sha1');
  v_o := get_byte(v_h, 19) & 15;
  v_bin := ((get_byte(v_h, v_o) & 127)::bigint << 24)
         | (get_byte(v_h, v_o + 1)::bigint << 16)
         | (get_byte(v_h, v_o + 2)::bigint << 8)
         | get_byte(v_h, v_o + 3)::bigint;
  return lpad((v_bin % 1000000)::text, 6, '0');
end;
$$;

revoke all on function private.mfa_base32_decode(text) from public, anon, authenticated, service_role;
revoke all on function private.mfa_totp(text, bigint) from public, anon, authenticated, service_role;

-- ===== 6 桁を 1 回確かめる（Server Action が service_role で呼ぶ。1 つのトランザクションで数えて終わる） =====
-- status:
-- - locked: 止めている（locked_until まで）
-- - reused: 一度通った 6 桁（last_counter 以下のカウンタの 6 桁）と同じだった。数えない（合った 6 桁でしか起きない。読み直しの指摘 R2）
-- - wrong: どの認証アプリの 6 桁とも違った。数える。この回で止めたら newly_locked = true（Server Action がその場でメールを送る）
-- - unavailable: 鍵の形が変わっていて、読める鍵が 1 つも無い（数えない。ジョブが運営者に知らせる）。読める鍵で比べて違ったなら wrong
-- - ok: 合った。その回の通行券を置き、合った認証アプリ（factor_id）と通行券の番号（pass_id）を返す
-- 前後 1 つずつ（30 秒ずつ）の数字も合っているとみなす（Supabase の Auth と同じ）
create or replace function public.mfa_attempt(p_user_id uuid, p_session_id uuid, p_factor_ids uuid[], p_code text)
returns table (status text, factor_id uuid, pass_id bigint, locked_until timestamptz, newly_locked boolean, reason text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
  v_counter bigint := floor(extract(epoch from clock_timestamp()) / 30)::bigint;
  g public.mfa_guard%rowtype;
  f record;
  v_match uuid;
  v_unreadable boolean := false;
  v_checked boolean := false;
  v_match_counter bigint;
  v_reused boolean := false;
  v_pass bigint;
  v_newly boolean := false;
begin
  if p_user_id is null or p_session_id is null or p_code is null or p_code !~ '^[0-9]{6}$' then
    raise exception 'mfa_attempt: bad arguments';
  end if;
  insert into public.mfa_guard (user_id) values (p_user_id) on conflict (user_id) do nothing;
  select * into g from public.mfa_guard m where m.user_id = p_user_id for update;
  if g.locked_until is not null and g.locked_until > now() then
    return query select 'locked'::text, null::uuid, null::bigint, g.locked_until, false, g.lock_reason;
    return;
  end if;
  if g.count_day is distinct from v_today then
    g.count_day := v_today;
    g.fail_day_count := 0;
    g.pass_day_count := 0;
  end if;

  -- yabumi から登録した認証アプリ（mfa_known_factors）だけ。Auth の API で直接登録したものでは、yabumi からも aal2 にしない
  for f in
    select mf.id, mf.secret, k.last_counter from auth.mfa_factors mf
    join public.mfa_known_factors k on k.factor_id = mf.id and k.user_id = mf.user_id
    where mf.user_id = p_user_id and mf.id = any (coalesce(p_factor_ids, '{}')) and mf.factor_type = 'totp'
    order by mf.created_at
    for update of k
  loop
    if private.mfa_base32_decode(f.secret) is null then
      v_unreadable := true;
      continue;
    end if;
    v_checked := true;
    for k in -1 .. 1 loop
      -- 前に通ったカウンタ以下は使わせない（同じ 6 桁なら reused として、数えずに断る）
      if f.last_counter is not null and v_counter + k <= f.last_counter then
        if private.mfa_totp(f.secret, v_counter + k) = p_code then
          v_reused := true;
        end if;
        continue;
      end if;
      if private.mfa_totp(f.secret, v_counter + k) = p_code then
        v_match := f.id;
        v_match_counter := v_counter + k;
        exit;
      end if;
    end loop;
    exit when v_match is not null;
  end loop;

  -- 確かめられない（読める鍵が 1 つも無い）ときだけ、数えずに断る。読める鍵で比べて違ったなら、ほかの鍵が読めなくても数える
  if v_match is null and v_unreadable and not v_checked then
    update public.mfa_guard m
      set count_day = g.count_day, fail_day_count = g.fail_day_count, pass_day_count = g.pass_day_count, updated_at = now()
      where m.user_id = p_user_id;
    return query select 'unavailable'::text, null::uuid, null::bigint, null::timestamptz, false, null::text;
    return;
  end if;

  if v_match is null and v_reused then
    update public.mfa_guard m
      set count_day = g.count_day, fail_day_count = g.fail_day_count, pass_day_count = g.pass_day_count, updated_at = now()
      where m.user_id = p_user_id;
    return query select 'reused'::text, null::uuid, null::bigint, null::timestamptz, false, null::text;
    return;
  end if;

  if v_match is null then
    g.fail_streak := g.fail_streak + 1;
    g.fail_day_count := g.fail_day_count + 1;
    if g.fail_day_count >= 20 then
      -- 日本の翌日の 0 時まで
      g.locked_until := ((v_today + 1)::timestamp at time zone 'Asia/Tokyo');
      g.lock_reason := 'daily';
      g.fail_streak := 0;
      v_newly := true;
    elsif g.fail_streak >= 5 then
      g.locked_until := now() + interval '15 minutes';
      g.lock_reason := 'streak';
      g.fail_streak := 0;
      v_newly := true;
    end if;
    update public.mfa_guard m
      set fail_streak = g.fail_streak, count_day = g.count_day, fail_day_count = g.fail_day_count,
          pass_day_count = g.pass_day_count, locked_until = g.locked_until, lock_reason = g.lock_reason, updated_at = now()
      where m.user_id = p_user_id;
    return query select 'wrong'::text, null::uuid, null::bigint,
      case when v_newly then g.locked_until end, v_newly, case when v_newly then g.lock_reason end;
    return;
  end if;

  -- 合った。通行券を置ける数（1 日 30 回）をこえたら、翌日まで止める
  if g.pass_day_count >= 30 then
    g.locked_until := ((v_today + 1)::timestamp at time zone 'Asia/Tokyo');
    update public.mfa_guard m
      set fail_streak = 0, count_day = g.count_day, fail_day_count = g.fail_day_count, pass_day_count = g.pass_day_count,
          locked_until = g.locked_until, lock_reason = 'daily', updated_at = now()
      where m.user_id = p_user_id;
    return query select 'locked'::text, null::uuid, null::bigint, g.locked_until, false, 'daily'::text;
    return;
  end if;
  insert into public.mfa_passes (user_id, session_id, factor_id, counter, expires_at)
    values (p_user_id, p_session_id, v_match, v_match_counter, now() + interval '60 seconds')
    returning id into v_pass;
  update public.mfa_guard m
    set fail_streak = 0, count_day = g.count_day, fail_day_count = g.fail_day_count,
        pass_day_count = g.pass_day_count + 1, updated_at = now()
    where m.user_id = p_user_id;
  delete from public.mfa_passes x where x.user_id = p_user_id and x.expires_at < now() - interval '1 day';
  return query select 'ok'::text, v_match, v_pass, null::timestamptz, false, null::text;
end;
$$;

revoke all on function public.mfa_attempt(uuid, uuid, uuid[], text) from public, anon, authenticated, service_role;
grant execute on function public.mfa_attempt(uuid, uuid, uuid[], text) to service_role;

-- ===== 止める（直接の API）。hook と mfa_pass_end が使う =====
-- 15 分止め、メールを待ちにし、この session を悪い session にする
create or replace function private.mfa_lock_direct(p_user_id uuid, p_session_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  insert into public.mfa_guard as m (user_id, locked_until, lock_reason, lock_mail_pending, fail_streak)
    values (p_user_id, now() + interval '15 minutes', 'direct', true, 0)
    on conflict (user_id) do update
      set locked_until = greatest(coalesce(m.locked_until, now()), now() + interval '15 minutes'),
          lock_reason = 'direct', lock_mail_pending = true, fail_streak = 0, updated_at = now();
  if p_session_id is not null then
    insert into public.mfa_poisoned_sessions (session_id, user_id) values (p_session_id, p_user_id)
      on conflict (session_id) do nothing;
  end if;
end;
$$;

revoke all on function private.mfa_lock_direct(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function private.mfa_lock_direct(uuid, uuid) to supabase_auth_admin;

-- ===== Auth の verify のあと（Server Action が呼ぶ。どう終わっても呼ぶ） =====
-- その回を片付け済みにし、同じ session の回がすべて片付いたら、まとめて判断する（読み直しの指摘 N3）:
-- 使われた通行券の数が、verify が通った回の数より多ければ、同じ session から yabumi の手順の外で 6 桁が送られて aal2 が出ている。
-- その session をその場で消し（ログアウトさせる）、15 分止め、メールを待ちにして true を返す（二重の守り。読み直しの指摘 H1）。
-- 回ごとに「自分の通行券が使われたか」で判断しないのは、hook がどの回の verify かを知らず、同じ session の 2 つのタブでは、
-- 別の回の通行券を使うことがあるため（B が A の通行券を使い、A の verify が失敗すると、本人を止めてしまう）。数で突き合わせれば、どの回が使ったかによらない
-- session を消せなくても（ロックの待ちなど）、止める記録とメールの待ちは残す（読み直しの指摘 N4。ジョブが 5 分ごとに消す）
create or replace function public.mfa_pass_end(p_pass_id bigint, p_ok boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
  p public.mfa_passes%rowtype;
  v_open integer;
  v_consumed integer;
  v_ok integer;
begin
  select * into p from public.mfa_passes x where x.id = p_pass_id;
  if not found or p.ended_at is not null then
    return false;
  end if;
  -- 同じ session の回をまとめて押さえ、1 つずつ判断する
  perform 1 from public.mfa_passes x where x.user_id = p.user_id and x.session_id = p.session_id for update;
  update public.mfa_passes x set ended_at = now(), ended_ok = coalesce(p_ok, false) where x.id = p_pass_id;
  -- verify が通った 6 桁だけを、使ったものにする（通らなければ、同じ 6 桁で入れ直せる。読み直しの指摘 R2）
  if coalesce(p_ok, false) then
    update public.mfa_known_factors k
      set last_counter = greatest(coalesce(k.last_counter, p.counter), p.counter)
      where k.factor_id = p.factor_id;
  end if;
  -- 期限の切れた、片付けられていない回（片付けが落ちたなど）は、片付け済み（失敗）として扱う（読み直しの指摘 R1）
  select count(*) filter (where x.ended_at is null and x.expires_at > now()),
         count(*) filter (where x.consumed_at is not null),
         count(*) filter (where x.ended_ok)
    into v_open, v_consumed, v_ok
    from public.mfa_passes x where x.user_id = p.user_id and x.session_id = p.session_id;
  -- まだ確かめている回（期限内）がある。最後に片付ける回が判断する
  if v_open > 0 then
    return false;
  end if;
  -- 消す前に、Auth が aal2 を出した（使われた）通行券の 6 桁も、使ったものにする。片付けが遅れて
  -- 期限を過ぎた回の行をここで消すと、その回の mfa_pass_end は行を見つけられず、カウンタを進められないため（自動のセキュリティの確認の指摘）
  update public.mfa_known_factors k
    set last_counter = greatest(coalesce(k.last_counter, c.counter), c.counter)
    from (select x.factor_id, max(x.counter) as counter from public.mfa_passes x
          where x.user_id = p.user_id and x.session_id = p.session_id and (x.consumed_at is not null or x.ended_ok)
          group by x.factor_id) c
    where k.factor_id = c.factor_id;
  delete from public.mfa_passes x where x.user_id = p.user_id and x.session_id = p.session_id;
  if v_consumed <= v_ok then
    return false;
  end if;
  perform private.mfa_lock_direct(p.user_id, p.session_id);
  begin
    delete from auth.sessions s where s.id = p.session_id;
  exception when others then
    raise warning 'mfa_pass_end: session could not be deleted now; the job will delete it';
  end;
  return true;
end;
$$;

revoke all on function public.mfa_pass_end(bigint, boolean) from public, anon, authenticated, service_role;
grant execute on function public.mfa_pass_end(bigint, boolean) to service_role;

-- ===== hook・通行券の確かめが止めた人へのメール（ジョブが送り、送れた分だけ待ちを消す） =====
create or replace function public.mfa_lock_mails_pending()
returns table (user_id uuid, locked_until timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, m.locked_until from public.mfa_guard m where m.lock_mail_pending;
$$;

revoke all on function public.mfa_lock_mails_pending() from public, anon, authenticated, service_role;
grant execute on function public.mfa_lock_mails_pending() to service_role;

-- 送ったときの解除の時刻と同じときだけ消す（送ったあとにまた止めたなら、新しい時刻でもう一度送る）
create or replace function public.mfa_lock_mail_sent(p_user_id uuid, p_locked_until timestamptz)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.mfa_guard m
    set lock_mail_pending = false, updated_at = now()
    where m.user_id = p_user_id and m.lock_mail_pending and m.locked_until is not distinct from p_locked_until;
$$;

revoke all on function public.mfa_lock_mail_sent(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.mfa_lock_mail_sent(uuid, timestamptz) to service_role;

-- ===== 鍵の形の見張り: 平文の base32 でない totp の鍵の数（0 でなければ、ジョブが運営者にメールする）。鍵そのものは返さない =====
create or replace function public.mfa_unreadable_secrets()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from auth.mfa_factors f
  where f.factor_type = 'totp' and (f.secret is null or f.secret !~ '^[A-Z2-7]+=*$');
$$;

revoke all on function public.mfa_unreadable_secrets() from public, anon, authenticated, service_role;
grant execute on function public.mfa_unreadable_secrets() to service_role;

-- ===== 悪い session を消す（ログアウトさせる。refresh_tokens も一緒に消える）。記録と古い通行券は 1 日で消す =====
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
  delete from public.mfa_passes x where x.expires_at < now() - interval '1 day';
  return v_count;
end;
$$;

revoke all on function public.mfa_poisoned_sessions_sweep() from public, anon, authenticated, service_role;
grant execute on function public.mfa_poisoned_sessions_sweep() to service_role;

-- ===== DB の 2 段階認証の確かめ（20261212130000_mfa_required の private.mfa_ok）に、悪い session を足す =====
-- 悪い session の aal2 は、aal2 として扱わない（ジョブが session を消すまでの間も、DB を読ませない）。調べるのに失敗したら断る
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
    begin
      return not exists (
        select 1 from public.mfa_poisoned_sessions p where p.session_id = (v_claims ->> 'session_id')::uuid
      );
    exception when others then
      return false;
    end;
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

-- ===== Custom Access Token の hook（supabase/config.toml の [auth.hook.custom_access_token]。本番はダッシュボード。deploy.md の 5-11） =====
-- 倒し方（2026-12-13 PM の決定。読み直しの指摘 M1 で、aal2 を出すときは確かめられなければ下げるようにした）:
-- - 6 桁で aal2 に上がるトークン（totp）以外（パスワードのログイン・更新など）は、必ず出す（ここで壊れても、全員がログインできなくならない）。
--   ただし aal2 のトークンは、悪い session なら aal1 に下げ、調べるのに失敗したときも aal1 に下げる（aal1 はエラーでもそのまま出す）
-- - totp は、その session の、使っていない・切れていない通行券（片付け済みなら verify が通った回の分）があれば 1 つ使い切って出す。無ければ aal1 に下げて出し（止める）、調べるのに失敗したら出さない（403）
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
  v_locked timestamptz;
  v_pass bigint;
begin
  if event ->> 'authentication_method' is distinct from 'totp' then
    if v_claims ->> 'aal' = 'aal2' then
      begin
        if exists (select 1 from public.mfa_poisoned_sessions p where p.session_id = (v_claims ->> 'session_id')::uuid) then
          v_claims := jsonb_set(v_claims, '{aal}', '"aal1"');
        end if;
      exception when others then
        v_claims := jsonb_set(v_claims, '{aal}', '"aal1"');
      end;
    end if;
    return jsonb_build_object('claims', v_claims);
  end if;
  begin
    v_uid := (event ->> 'user_id')::uuid;
    v_sid := (v_claims ->> 'session_id')::uuid;
    select m.locked_until into v_locked from public.mfa_guard m where m.user_id = v_uid;
    if v_sid is not null and (v_locked is null or v_locked <= now()) then
      -- 使っていない・切れていない通行券。片付け済みのものは、verify が通った回の分だけ（2 つのタブで、
      -- 先に通った回が別の回の通行券を使ったとき、その回の通行券を残りの回が使う）。mfa_pass_end が押さえている間は待つ
      select x.id into v_pass from public.mfa_passes x
        where x.user_id = v_uid and x.session_id = v_sid and x.consumed_at is null and x.expires_at > now()
          and (x.ended_at is null or x.ended_ok)
        order by x.id
        limit 1
        for update;
      if v_pass is not null then
        update public.mfa_passes x set consumed_at = now() where x.id = v_pass;
        return jsonb_build_object('claims', v_claims);
      end if;
    end if;
    -- yabumi のサーバーを通らずに当てた（Auth の API を直接呼んだ）か、止めている間に当てた。
    -- aal1 に下げて出し、15 分止め、メールを待ちにし、この session を悪い session にする（出すので、この書き込みは残る）
    perform private.mfa_lock_direct(v_uid, v_sid);
    return jsonb_build_object('claims', jsonb_set(v_claims, '{aal}', '"aal1"'));
  exception when others then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'mfa_check_failed'));
  end;
end;
$$;

grant usage on schema private to supabase_auth_admin;
revoke all on function private.mfa_token_hook(jsonb) from public, anon, authenticated, service_role;
grant execute on function private.mfa_token_hook(jsonb) to supabase_auth_admin;

-- ===== 見張りのジョブ（メール・悪い session・記録に無い認証アプリ・鍵の形）: 5 分ごと =====
select cron.schedule('yabumi-security-mail', '*/5 * * * *', $$select public.invoke_job('/api/jobs/security-mail')$$);
