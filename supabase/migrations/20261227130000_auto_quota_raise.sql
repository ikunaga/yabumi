-- 自動投稿の AI の枠を上げる（2026-12-27 オーナーの了承「枠を上げて」。本番の ddy で、画像の枠 31 枚を 12/23 に、文の AI の枠 $4.9 を 12/26 に使い切った）。
-- 関数の定数だけを変える。数え方・引数・返す列・権限は変えない（定義は前の 3 つの写し。TS の値は src/lib/ai/budget.ts・src/lib/ai/photo.ts。tests/auto-post-limits.test.ts が見張る）
-- - 文の AI の自動投稿の枠: 1 人 1 か月 $4.9 → $9、全体 $5 → $10（ai_budget_check。前の定義は 20261206100000_help_chat_budget.sql）
-- - 自動投稿の画像: 1 人 1 か月 31 → 62 枚（ai_image_quota。前の定義は 20261119110000_auto_post_images.sql）、全体 $3 → $4（reserve_ai_images。前の定義は 20261122100000_sec_db_1121.sql）
-- - 登録して 7 日までの 1 人の枠は変えない（文の AI は $4.9 の 3 分の 1 のまま。前は 1 人の枠の 3 分の 1 で出していたので、自動投稿の分だけ定数にした。画像は 10 枚のまま）
-- 根拠（実績: 文 約 $0.135/本、画像 約 $0.034/枚。いまの回し方は月 44 本ほど → 文 $5.9・画像 $1.5、合わせて約 $7.5。docs/architecture.md の費用）:
--   1 人の枠は月 44 本に余裕を持たせた額（文 $9 で約 66 本、画像 62 枚で 1 日 2 本）。全体の枠は 1 人の枠より小さくしない（文 $10、画像は 62 枚 × $0.034 ≒ $2.1 に余裕を見て $4）

create or replace function public.ai_budget_check(p_owner_id uuid, p_purpose text, p_cost_usd numeric, p_scope_owner uuid default null, p_as_of timestamptz default null)
returns table (status text, global_month_usd numeric, new_until date, by_new_user boolean, cost_usd numeric, user_cap_usd numeric, user_month_usd numeric)
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- 1 人の月の枠（文の AI）。2026-11-21 オーナーの決定で $3 → $9.9（みんなの合計 $10 のすぐ下）。招待の前にプランと一緒に決め直す（launch-checklist 2.3）
  c_user_monthly_usd constant numeric := 9.9;
  c_global_monthly_usd constant numeric := 10;
  c_user_daily_turns constant integer := 60;
  c_voice_memo_daily_runs constant integer := 3;
  c_post_format_daily_runs constant integer := 10;
  c_post_format_round_daily_runs constant integer := 20;
  -- 使い方のヘルプ（help_chat）は 1 人 1 日 30 回まで。ふだんの往復 60 回には数えない（2026-12-06 PM の決定。src/lib/help/rules.ts の HELP_CHAT_DAILY_RUNS と同じ値）
  c_help_chat_daily_runs constant integer := 30;
  -- 自動の投稿の枠（docs/design/auto-post.md の A4。2026-11-16 オーナーが (a) に決めた）。ふだんの枠（上の 3 つ）とは別に数える
  -- 1 人の月の枠（自動投稿の文の AI）。2026-11-21 オーナーの決定で $3 → $4.9（合計 $5 のすぐ下）。招待の前にプランと一緒に決め直す（launch-checklist 2.3）
  c_auto_user_monthly_usd constant numeric := 9;
  c_auto_global_monthly_usd constant numeric := 10;
  -- 登録して 7 日までの 1 人の自動投稿の枠は変えない（前の $4.9 の 3 分の 1。2026-12-27 オーナーの了承: 「登録 7 日までの枠は変えない」）
  c_auto_new_user_monthly_usd constant numeric := 4.9 / 3;
  c_auto_user_daily_runs constant integer := 10;
  -- 見本を作る（auto_post_sample）は 1 人 1 日 5 回まで。ジョブの回の 10 回とは別に数える（docs/design/auto-sample-image.md の 1.4）
  c_auto_sample_daily_runs constant integer := 5;
  c_new_days constant interval := interval '7 days';
  v_floor numeric;
  v_cost numeric;
  v_now timestamptz := now();
  v_month_start timestamptz := date_trunc('month', v_now at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo';
  v_day_start timestamptz := date_trunc('day', v_now at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo';
  v_created timestamptz;
  v_new boolean;
  v_new_until date;
  v_global numeric;
  v_new_global numeric;
  v_user numeric;
  v_today integer;
  v_auto boolean := p_purpose in ('auto_post', 'auto_post_check', 'auto_post_sample', 'auto_post_scene');
  v_auto_today integer;
  -- この用途の枠（自動の投稿か、ふだんか）
  v_user_cap numeric := case when v_auto then c_auto_user_monthly_usd else c_user_monthly_usd end;
  v_global_cap numeric := case when v_auto then c_auto_global_monthly_usd else c_global_monthly_usd end;
  v_new_user_cap numeric := case when v_auto then c_auto_new_user_monthly_usd else c_user_monthly_usd / 3 end;
  -- この人のいまの月の枠（登録して 7 日までは 1/3）
  v_cap numeric;
begin
  -- 用途ごとの見込みの下限（米ドル）。その用途で使う呼び出しのうち、出力の上限がいちばん小さいものの最大の額
  -- （src/lib/ai/budget.ts の reserveEstimateUsd と同じ数え方。tests/ai-budget.test.ts で確かめる）。知らない用途は断る
  v_floor := case p_purpose
    when 'account_plan' then 0.25     -- 設計の相棒（出力 8,000）
    when 'consult' then 0.15          -- 相談（8,000）と縮める（4,000）
    when 'app_description' then 0.10  -- 読むファイルを選ぶ（2,000）と紹介文（4,000）
    when 'post_ideas' then 0.15       -- ネタ（16,000）と縮める（4,000）
    when 'ai_check' then 0.15         -- AI っぽさチェック（4,000）
    when 'image_brief' then 0.15      -- 画像の文字の案（4,000）
    when 'image_photo_idea' then 0.15 -- 写真・絵の場面の案（4,000）
    when 'tidy_draft' then 0.15       -- 投稿に整える（8,000）と縮める（4,000）
    when 'voice_memo' then 0.15       -- 書き方（文調のメモ）を読み取る（4,000）
    when 'post_format' then 0.12      -- 投稿のフォーマットの案を AI とつくる（3,000）
    when 'post_format_round' then 0.11 -- シリーズの次の回の案（2,500）
    when 'auto_post' then 0.13        -- 自動の投稿の文を作る（3,200）・縮める・直す
    when 'auto_post_check' then 0.15  -- 自動の回の AI っぽさチェック（4,000。ai_check と同じ）
    when 'auto_post_sample' then 0.13 -- 見本を作る（auto_post と同じ呼び出し。3,200）・縮める
    when 'auto_post_scene' then 0.15  -- 自動の回の画像の場面（写真・絵の場面の案と同じ呼び出し。4,000）
    when 'help_chat' then 0.0075    -- 使い方のヘルプ（Haiku 5.5 に固定。出力 1,000。見込みは Haiku の長い入力の単価で数える）
  end;
  if p_owner_id is null or v_floor is null or p_cost_usd is null or p_cost_usd < 0 then
    raise exception 'invalid reservation' using errcode = '22023';
  end if;
  -- 渡された見込みが下限より小さければ、下限で予約する
  v_cost := greatest(p_cost_usd, v_floor);
  select u.created_at into v_created from auth.users u where u.id = p_owner_id;
  if v_created is null then
    raise exception 'unknown user' using errcode = '22023';
  end if;
  v_new := v_created + c_new_days > coalesce(p_as_of, v_now);
  v_new_until := ((v_created + c_new_days) at time zone 'Asia/Tokyo')::date;
  v_cap := case when v_new then v_new_user_cap else v_user_cap end;

  -- ふだんの用途と自動の投稿の用途は、別々の枠で数える（v_auto の側だけを合計する）
  select coalesce(sum(a.cost_usd), 0) into v_global
    from public.ai_usage a
   where a.created_at >= v_month_start
     and (a.purpose in ('auto_post', 'auto_post_check', 'auto_post_sample', 'auto_post_scene')) = v_auto
     and (p_scope_owner is null or a.owner_id in (p_scope_owner, p_owner_id));
  select coalesce(sum(a.cost_usd) filter (where a.created_at >= v_month_start), 0),
         (count(*) filter (where a.created_at >= v_day_start and a.purpose <> 'help_chat'))::integer,
         (count(*) filter (where a.created_at >= v_day_start and a.purpose = 'auto_post'))::integer
    into v_user, v_today, v_auto_today
    from public.ai_usage a
   where a.owner_id = p_owner_id
     and (a.purpose in ('auto_post', 'auto_post_check', 'auto_post_sample', 'auto_post_scene')) = v_auto
     and a.created_at >= least(v_month_start, v_day_start);

  if v_global + v_cost > v_global_cap then
    return query select 'global_limit'::text, v_global, null::date, v_new, v_cost, v_cap, v_user;
    return;
  end if;
  if v_new then
    -- 今月、新しい人のときに予約した行（退会しても残る）
    select coalesce(sum(a.cost_usd), 0) into v_new_global
      from public.ai_usage a
     where a.created_at >= v_month_start
       and a.by_new_user
       and (a.purpose in ('auto_post', 'auto_post_check', 'auto_post_sample', 'auto_post_scene')) = v_auto
       and (p_scope_owner is null or a.owner_id in (p_scope_owner, p_owner_id));
    if v_new_global + v_cost > v_global_cap / 3 then
      return query select 'new_global_limit'::text, v_global, v_new_until, v_new, v_cost, v_cap, v_user;
      return;
    end if;
    if v_user + v_cost > v_new_user_cap then
      return query select 'new_user_limit'::text, v_global, v_new_until, v_new, v_cost, v_cap, v_user;
      return;
    end if;
  elsif v_user + v_cost > v_user_cap then
    return query select 'user_limit'::text, v_global, null::date, v_new, v_cost, v_cap, v_user;
    return;
  end if;
  -- 1 日の回数: ふだんは往復 60 回、自動の投稿は作る（auto_post）回数で 10 回（チェックは数えない。作った回ごとに 1〜2 回なので）
  if (not v_auto and p_purpose <> 'help_chat' and v_today >= c_user_daily_turns) or (p_purpose = 'auto_post' and v_auto_today >= c_auto_user_daily_runs) then
    return query select 'daily_limit'::text, v_global, null::date, v_new, v_cost, v_cap, v_user;
    return;
  end if;
  -- 見本を作る（auto_post_sample）は 1 人 1 日 5 回まで（同じ lock の中で数える。src/lib/auto-post/schema.ts の AUTO_SAMPLE_DAILY_RUNS と同じ値）
  if p_purpose = 'auto_post_sample' and (
    select count(*) from public.ai_usage a where a.owner_id = p_owner_id and a.purpose = 'auto_post_sample' and a.created_at >= v_day_start
  ) >= c_auto_sample_daily_runs then
    return query select 'auto_sample_limit'::text, v_global, null::date, v_new, v_cost, v_cap, v_user;
    return;
  end if;
  -- 書き方の読み取り（voice_memo）は 1 人 1 日 3 回まで。予約と同じ lock の中で数えるので、同時に押しても超えない
  -- （利用者が消せない ai_usage で数える。src/lib/plan/voice-rules.ts の VOICE_MEMO_DAILY_RUNS と同じ値）
  if p_purpose = 'voice_memo' and (
    select count(*) from public.ai_usage a where a.owner_id = p_owner_id and a.purpose = 'voice_memo' and a.created_at >= v_day_start
  ) >= c_voice_memo_daily_runs then
    return query select 'voice_memo_limit'::text, v_global, null::date, v_new, v_cost, v_cap, v_user;
    return;
  end if;
  -- 投稿のフォーマットを AI とつくる（post_format）は 1 人 1 日 10 回まで（voice_memo と同じ数え方。src/lib/post-formats/schema.ts の POST_FORMAT_DAILY_RUNS と同じ値）
  if p_purpose = 'post_format' and (
    select count(*) from public.ai_usage a where a.owner_id = p_owner_id and a.purpose = 'post_format' and a.created_at >= v_day_start
  ) >= c_post_format_daily_runs then
    return query select 'post_format_limit'::text, v_global, null::date, v_new, v_cost, v_cap, v_user;
    return;
  end if;
  -- シリーズの次の回の案（post_format_round）は 1 人 1 日 20 回まで（同じ数え方。src/lib/post-formats/series.ts の SERIES_DAILY_RUNS と同じ値）
  if p_purpose = 'post_format_round' and (
    select count(*) from public.ai_usage a where a.owner_id = p_owner_id and a.purpose = 'post_format_round' and a.created_at >= v_day_start
  ) >= c_post_format_round_daily_runs then
    return query select 'post_format_round_limit'::text, v_global, null::date, v_new, v_cost, v_cap, v_user;
    return;
  end if;
  -- 使い方のヘルプ（help_chat）は 1 人 1 日 30 回まで（同じ数え方）
  if p_purpose = 'help_chat' and (
    select count(*) from public.ai_usage a where a.owner_id = p_owner_id and a.purpose = 'help_chat' and a.created_at >= v_day_start
  ) >= c_help_chat_daily_runs then
    return query select 'help_chat_limit'::text, v_global, null::date, v_new, v_cost, v_cap, v_user;
    return;
  end if;

  return query select 'ok'::text, v_global, case when v_new then v_new_until end, v_new, v_cost, v_cap, v_user;
end;
$$;

comment on function public.ai_budget_check(uuid, text, numeric, uuid, timestamptz) is 'AI の上限（関数の中で固定）と数え方。reserve_ai_usage と ai_budget_status だけが使う。user_cap_usd はこの人のいまの月の枠（登録して 7 日までは 1/3）';
revoke all on function public.ai_budget_check(uuid, text, numeric, uuid, timestamptz) from public, anon, authenticated, service_role;

create or replace function public.ai_image_quota(p_owner_id uuid, p_as_of timestamptz default null, p_scope_owner uuid default null, p_auto boolean default false)
returns table (
  user_month_images integer,
  user_monthly_limit integer,
  new_until timestamptz,
  global_month_usd numeric,
  new_users_month_usd numeric,
  attempts_today integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- 手でつくる分（4.25 の ②）と、自動の投稿の分（docs/design/auto-sample-image.md の Q6。2026-11-19 オーナーが了承）は別に数える
  c_user_monthly_images constant integer := case when p_auto then 62 else 20 end;
  c_new_user_monthly_images constant integer := case when p_auto then 10 else 3 end;
  c_new_user_days constant interval := interval '7 days';
  v_month_start timestamptz := date_trunc('month', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo';
  v_day_start timestamptz := date_trunc('day', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo';
  v_registered timestamptz;
begin
  select u.created_at into v_registered from auth.users u where u.id = p_owner_id;
  if v_registered is null then
    raise exception 'unknown user' using errcode = '22023';
  end if;
  return query
  select
    (select coalesce(sum(j.images), 0)::integer from public.ai_image_jobs j
      where j.owner_id = p_owner_id and j.created_at >= v_month_start and j.status <> 'failed' and j.auto = p_auto),
    case when v_registered + c_new_user_days > coalesce(p_as_of, now()) then c_new_user_monthly_images else c_user_monthly_images end,
    case when v_registered + c_new_user_days > coalesce(p_as_of, now()) then v_registered + c_new_user_days else null end,
    (select coalesce(sum(j.cost_usd), 0) from public.ai_image_jobs j
      where j.created_at >= v_month_start and j.status <> 'failed' and j.auto = p_auto and (p_scope_owner is null or j.owner_id = p_scope_owner)),
    (select coalesce(sum(j.cost_usd), 0) from public.ai_image_jobs j
      where j.created_at >= v_month_start and j.status <> 'failed' and j.auto = p_auto and j.by_new_user
        and (p_scope_owner is null or j.owner_id = p_scope_owner)),
    (select count(*)::integer from public.ai_image_jobs j where j.owner_id = p_owner_id and j.created_at >= v_day_start and j.auto = p_auto);
end;
$$;
revoke all on function public.ai_image_quota(uuid, timestamptz, uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.ai_image_quota(uuid, timestamptz, uuid, boolean) to service_role;

create or replace function public.reserve_ai_images(
  p_owner_id uuid,
  p_project_id uuid,
  p_model text,
  p_images integer,
  p_cost_usd numeric,
  p_scope_owner uuid default null,
  p_as_of timestamptz default null,
  p_auto boolean default false
)
returns table (
  job_id uuid,
  status text,
  user_month_images integer,
  user_monthly_limit integer,
  new_until timestamptz,
  global_month_usd numeric
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- 全体の月の上限: 手でつくる分 $6.66、自動の投稿の分 $3（別に数える。docs/architecture.md の費用）
  c_global_monthly_usd constant numeric := case when p_auto then 4 else 6.66 end;
  c_new_users_share constant numeric := 1.0 / 3;
  c_daily_attempts constant integer := 20;
  q record;
  v_id uuid;
begin
  if p_images < 1 or p_images > 4 or p_cost_usd is null or p_cost_usd <= 0 then
    raise exception 'images out of range' using errcode = '22023';
  end if;
  -- 運営者が利用者ごとに止めている間は、自動投稿の分の画像を断る（L7。reserve_ai_usage と同じ。文の予約が先に断るが、ここでも断る）
  if p_auto and public.auto_post_held(p_owner_id) then
    return query select null::uuid, 'auto_post_hold'::text, 0, 0, null::timestamptz, 0::numeric;
    return;
  end if;
  perform pg_advisory_xact_lock(hashtext('ai_image_jobs'));
  select * into q from public.ai_image_quota(p_owner_id, p_as_of, p_scope_owner, p_auto);
  -- 試みの回数（作れなかった回も数える）
  if q.attempts_today >= c_daily_attempts then
    return query select null::uuid, 'attempt_limit'::text, q.user_month_images, q.user_monthly_limit, q.new_until, q.global_month_usd;
    return;
  end if;
  if q.global_month_usd + p_cost_usd > c_global_monthly_usd then
    return query select null::uuid, 'global_limit'::text, q.user_month_images, q.user_monthly_limit, q.new_until, q.global_month_usd;
    return;
  end if;
  -- 登録 7 日以内の人たち全体の枠（全体の 3 分の 1）
  if q.new_until is not null and q.new_users_month_usd + p_cost_usd > c_global_monthly_usd * c_new_users_share then
    return query select null::uuid, 'new_users_limit'::text, q.user_month_images, q.user_monthly_limit, q.new_until, q.global_month_usd;
    return;
  end if;
  if q.user_month_images + p_images > q.user_monthly_limit then
    return query select null::uuid, 'user_limit'::text, q.user_month_images, q.user_monthly_limit, q.new_until, q.global_month_usd;
    return;
  end if;
  insert into public.ai_image_jobs (owner_id, project_id, model, images, cost_usd, by_new_user, auto)
  values (p_owner_id, p_project_id, p_model, p_images, p_cost_usd, q.new_until is not null, p_auto)
  returning id into v_id;
  return query select v_id, 'ok'::text, q.user_month_images + p_images, q.user_monthly_limit, q.new_until, q.global_month_usd + p_cost_usd;
end;
$$;
revoke all on function public.reserve_ai_images(uuid, uuid, text, integer, numeric, uuid, timestamptz, boolean) from public, anon, authenticated, service_role;
grant execute on function public.reserve_ai_images(uuid, uuid, text, integer, numeric, uuid, timestamptz, boolean) to service_role;
