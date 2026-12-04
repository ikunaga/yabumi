-- フォーマットの変数の名前を変えたときに、名前をキーにして持っているものを付け替える（fix/format-var-add。2026-12-04 オーナーの指摘）
-- 1. そのフォーマットの記録（post_format_rounds.values）。「前の投稿と同じ言葉にならないようにする」と記録の一覧が、いまの名前で読むため
-- 2. そのフォーマットを使う持ち主本人の回し方の、「自分で入れる」変数の決め方（auto_plans.materials.format_vars）と、
--    保存したときの変数の作り方（format_var_modes）。付け替えないと「決めていない」「変数が変わった」で自動投稿が止まる
-- 利用者の権限では、記録の values も回し方も書けない（記録は post_id だけ、回し方は save_auto_plan だけ）。
-- そのため security definer の関数にし、中で持ち主を確かめ、1 つのトランザクションで付け替える。
-- 呼ぶのはフォーマットの保存（updateFormat）のあと。series はもう新しい名前になっている
-- 預かる情報・送り先・使い道は変わらない（docs/legal.md に ① として記録）

-- jsonb の object のキーを、map（古い名前 → 新しい名前）で付け替える。
-- 付け替えた先の名前が、付け替えない元のキーと重なったときは、付け替えたほうを残す（古い変数の言葉が、いまの名前の変数のもの）
create function public.rekey_format_var_object(p_obj jsonb, p_map jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(k.new_key, k.val), '{}'::jsonb)
    from (
      select distinct on (coalesce(p_map->>e.key, e.key)) coalesce(p_map->>e.key, e.key) as new_key, e.value as val
        from jsonb_each(p_obj) e
       order by coalesce(p_map->>e.key, e.key), (p_map ? e.key) desc
    ) k;
$$;
revoke all on function public.rekey_format_var_object(jsonb, jsonb) from public, anon, authenticated, service_role;

-- p_renames: [{"from": 古い名前, "to": 新しい名前}, ...]（12 組まで。画面で、開いたときの名前 → いまの名前にまとめて送る）
create function public.rename_format_vars(p_format_id uuid, p_renames jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_series jsonb;
  v_map jsonb := '{}'::jsonb;
  v_pair jsonb;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  -- 本人のフォーマットだけ（ほかの人の id は、ないものと同じに断る）
  select f.series into v_series from public.post_formats f where f.id = p_format_id and f.owner_id = v_uid for update;
  if not found then
    raise exception 'format not found' using errcode = '42501';
  end if;

  if coalesce(jsonb_typeof(p_renames), '') <> 'array' or jsonb_array_length(p_renames) = 0 or jsonb_array_length(p_renames) > 12 then
    raise exception 'invalid renames' using errcode = '22023';
  end if;
  for v_pair in select e from jsonb_array_elements(p_renames) e loop
    if jsonb_typeof(v_pair) <> 'object'
       or (v_pair - array['from', 'to']::text[]) <> '{}'::jsonb
       or coalesce(jsonb_typeof(v_pair->'from'), '') <> 'string'
       or coalesce(jsonb_typeof(v_pair->'to'), '') <> 'string'
       -- 名前の決まり（format_series_valid と同じ。12 字まで・{ } と改行なし・前後に空白なし）
       or not coalesce(v_pair->>'from' ~ '^[^{}\n\r]{1,12}$', false) or btrim(v_pair->>'from') <> v_pair->>'from'
       or not coalesce(v_pair->>'to' ~ '^[^{}\n\r]{1,12}$', false) or btrim(v_pair->>'to') <> v_pair->>'to'
       or v_pair->>'from' = v_pair->>'to'
       -- 同じ古い名前は 1 組だけ
       or v_map ? (v_pair->>'from')
       -- 新しい名前は、保存したあとのフォーマットの変数にあること
       or not exists (select 1 from jsonb_array_elements(coalesce(v_series->'vars', '[]'::jsonb)) v where v->>'name' = v_pair->>'to')
    then
      raise exception 'invalid renames' using errcode = '22023';
    end if;
    v_map := v_map || jsonb_build_object(v_pair->>'from', v_pair->>'to');
  end loop;
  -- 新しい名前どうしが重ならないこと
  if (select count(distinct e.value) from jsonb_each_text(v_map) e) <> (select count(*) from jsonb_each_text(v_map)) then
    raise exception 'invalid renames' using errcode = '22023';
  end if;

  -- 1. 記録（このフォーマットの、本人の行だけ）
  update public.post_format_rounds r
     set "values" = public.rekey_format_var_object(r."values", v_map)
   where r.format_id = p_format_id
     and r.owner_id = v_uid
     and exists (select 1 from jsonb_object_keys(r."values") k where v_map ? k);

  -- 2. このフォーマットを使う、本人の回し方だけ
  update public.auto_plans a
     set materials = a.materials
       || case when jsonb_typeof(a.materials->'format_vars') = 'object'
               then jsonb_build_object('format_vars', public.rekey_format_var_object(a.materials->'format_vars', v_map)) else '{}'::jsonb end
       || case when jsonb_typeof(a.materials->'format_var_modes') = 'object'
               then jsonb_build_object('format_var_modes', public.rekey_format_var_object(a.materials->'format_var_modes', v_map)) else '{}'::jsonb end
   where a.owner_id = v_uid
     and a.kind = 'series'
     and a.materials->>'format_id' = p_format_id::text
     and (
       exists (select 1 from jsonb_object_keys(case when jsonb_typeof(a.materials->'format_vars') = 'object' then a.materials->'format_vars' else '{}'::jsonb end) k where v_map ? k)
       or exists (select 1 from jsonb_object_keys(case when jsonb_typeof(a.materials->'format_var_modes') = 'object' then a.materials->'format_var_modes' else '{}'::jsonb end) k where v_map ? k)
     );
end;
$$;
revoke all on function public.rename_format_vars(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.rename_format_vars(uuid, jsonb) to authenticated;
