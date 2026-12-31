-- ホームの「今日の用語」から「×」をなくした（2026-12-31 オーナーの指示。docs/architecture.md の 4.47）。
-- 毎日変わるので閉じなくてよい。出したくない人は学びの表示（learning_enabled）でオフにする。
-- アプリは 2026-12-31 のデプロイ（feat/today-term-no-close）から閉じた日を読み書きしていないので、ここで片付ける:
-- learning_today_term から閉じた日の判定を外し、閉じる関数と列（過去に閉じた日の値）を消す

create or replace function public.learning_today_term(p_term_key text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := public.learning_today_jst();
  v_row public.notification_prefs;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_term_key is null or p_term_key !~ '^[A-Za-z0-9_]{1,64}$' then
    raise exception 'bad term key' using errcode = '22023';
  end if;
  insert into public.notification_prefs (user_id) values (v_uid) on conflict (user_id) do nothing;
  select * into v_row from public.notification_prefs where user_id = v_uid for update;
  if not v_row.learning_enabled then
    return null;
  end if;
  if v_row.learning_term_on = v_today and v_row.learning_term_key is not null then
    return v_row.learning_term_key;
  end if;
  update public.notification_prefs set learning_term_key = p_term_key, learning_term_on = v_today where user_id = v_uid;
  return p_term_key;
end;
$$;
revoke all on function public.learning_today_term(text) from public, anon, authenticated, service_role;
grant execute on function public.learning_today_term(text) to authenticated;
comment on function public.learning_today_term(text) is '今日の用語を日ごとに覚えて返す（4.47）。学びの表示がオフなら null。key の形だけを確かめ、用語集にあるかは表示するときにアプリで確かめる（用語集にない語は画面に出さない）。本人の行だけ';

drop function public.dismiss_learning_today_term();

alter table public.notification_prefs drop column learning_term_dismissed_on;
