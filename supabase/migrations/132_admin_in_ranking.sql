-- 132: 관리자 계정도 랭킹에 넣는다 (2026-11-30 사용자 결정). 시아마을(village_ranking)은 그대로 관리자를 뺀다.
--   117 · 119 · 120 · 121 · 122 · 123 · 124 에서 넣었던 'not coalesce(p.is_admin, false)' 조건만 뺀다.
--   각 정의는 마지막 정의를 그대로 옮겼다 (열 · 순서 · 반환 모양이 같아 create or replace 로 바꾸고, 권한은 그대로 남는다).

-- ace_ranking (121_ace.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.ace_ranking as
  select r.mode, r.user_id, p.nickname, r.value, r.ship, r.stage, r.achieved_at,
    (row_number() over (
      partition by r.mode
      order by case when r.mode = 'rush' then r.value end asc, case when r.mode <> 'rush' then r.value end desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over (partition by r.mode))::int as total
  from public.ace_records r join public.profiles p on p.id = r.user_id
  where r.value > 0;

-- block_ranking (122_block.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.block_ranking as
  select b.user_id, p.nickname, b.best, b.lines, b.max_combo, b.best_at as achieved_at,
    (row_number() over (order by b.best desc, b.best_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.block_bests b join public.profiles p on p.id = b.user_id
  where b.best > 0;

-- block_weekly_ranking (122_block.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.block_weekly_ranking as
  select w.user_id, p.nickname, w.best, w.best_at as achieved_at, w.plays,
    (row_number() over (order by w.best desc, w.best_at asc, w.user_id))::int as place,
    (count(*) over ())::int as total,
    w.week
  from public.block_weekly w join public.profiles p on p.id = w.user_id
  -- 이번 주 (_block_week() 와 같은 식. 뷰는 보는 사람 권한으로 함수를 불러 여기서는 직접 쓴다)
  where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.best > 0;

-- block_weekly_last_top (122_block.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace function public.block_weekly_last_top() returns jsonb
language sql stable security definer set search_path = public as $$
  with ranked as (
    select p.nickname, w.best,
      row_number() over (order by w.best desc, w.best_at asc, w.user_id) as place
    from public.block_weekly w join public.profiles p on p.id = w.user_id
    where w.week = public._block_week() - 7 and w.best > 0
  )
  select jsonb_build_object(
    'today', (now() at time zone 'Asia/Seoul')::date,
    'top', coalesce((select jsonb_agg(jsonb_build_object('place', place, 'nickname', nickname, 'best', best) order by place) from ranked where place <= 3), '[]'::jsonb))
$$;

-- card_endless_ranking (117_card_cleanup.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.card_endless_ranking as
  select e.user_id, p.nickname, e.best_floors, e.acts, e.hero, e.achieved_at,
    (row_number() over (order by e.best_floors desc, e.achieved_at asc, e.user_id))::int as place,
    (count(*) over ())::int as total
  from public.card_endless e join public.profiles p on p.id = e.user_id;

-- charge_endless_ranking (120_review_1127c.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.charge_endless_ranking as
  select r.user_id, p.nickname, r.best_meters, r.leader, r.achieved_at,
    (row_number() over (order by r.best_meters desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.charge_endless r join public.profiles p on p.id = r.user_id;

-- charge_stage_ranking (120_review_1127c.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.charge_stage_ranking as
  select r.user_id, p.nickname, r.total_stars, r.cleared_stages,
    (select d.stage_id from public.charge_stages d where d.user_id = r.user_id
      order by split_part(d.stage_id, '-', 1)::int desc, split_part(d.stage_id, '-', 2)::int desc limit 1) as best_stage,
    r.stars_updated_at as achieved_at,
    (row_number() over (order by r.total_stars desc, r.cleared_stages desc, r.stars_updated_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.charge_profiles r join public.profiles p on p.id = r.user_id
  where r.total_stars > 0;

-- charge_stage_tops (124_review_1127d_sql.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace function public.charge_stage_tops(p_region int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  return coalesce((
    select jsonb_object_agg(g.stage_id, jsonb_build_object('top', g.top, 'total', g.total, 'mine', g.mine))
    from (
      select r.stage_id,
        jsonb_agg(jsonb_build_object('place', r.place, 'nickname', r.nickname, 'troops', r.best_troops, 'me', r.user_id = me) order by r.place)
          filter (where r.place <= 3) as top,
        max(r.total) as total,
        (jsonb_agg(jsonb_build_object('place', r.place, 'troops', r.best_troops)) filter (where r.user_id = me)) -> 0 as mine
      from (
        select s.stage_id, s.user_id, p.nickname, s.best_troops,
          (row_number() over (partition by s.stage_id order by s.best_troops desc, s.best_at asc, s.user_id))::int as place,
          (count(*) over (partition by s.stage_id))::int as total
        from public.charge_stages s
        join public.profiles p on p.id = s.user_id
        join public._charge_stages() t on t.stage_id = s.stage_id
        where t.region = p_region and s.best_troops > 0
      ) r
      group by r.stage_id
    ) g
  ), '{}'::jsonb);
end $$;

-- defense_endless_ranking (119_review_fixes.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.defense_endless_ranking as
  select r.user_id, p.nickname, r.best_wave, r.characters, r.achieved_at,
    (row_number() over (order by r.best_wave desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.defense_endless r join public.profiles p on p.id = r.user_id;

-- defense_stage_ranking (119_review_fixes.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.defense_stage_ranking as
  select r.user_id, p.nickname, r.total_stars, r.cleared_stages,
    (select d.stage_id from public.defense_stages d where d.user_id = r.user_id
      order by split_part(d.stage_id, '-', 1)::int desc, split_part(d.stage_id, '-', 2)::int desc limit 1) as best_stage,
    r.stars_updated_at as achieved_at,
    (row_number() over (order by r.total_stars desc, r.cleared_stages desc, r.stars_updated_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.defense_profiles r join public.profiles p on p.id = r.user_id
  where r.total_stars > 0;

-- finger_stage_bests (124_review_1127d_sql.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace function public.finger_stage_bests()
returns table (stage_id text, my_turns int, top_turns int, top_nickname text, top_is_me boolean)
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'need login'; end if;
  return query
    select t.stage_id,
      (select m.best_turns from public.finger_stages m where m.user_id = me and m.stage_id = t.stage_id),
      t.best_turns, t.nickname, t.user_id = me
    from (
      select distinct on (s.stage_id) s.stage_id, s.best_turns, s.user_id, p.nickname
      from public.finger_stages s join public.profiles p on p.id = s.user_id
      order by s.stage_id, s.best_turns asc, s.best_at asc, s.user_id
    ) t;
end;
$$;

-- finger_stage_ranking (120_review_1127c.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.finger_stage_ranking as
  select r.user_id, p.nickname, r.total_stars, r.cleared_stages,
    (select d.stage_id from public.finger_stages d where d.user_id = r.user_id
      order by split_part(d.stage_id, '-', 1)::int desc, split_part(d.stage_id, '-', 2)::int desc limit 1) as best_stage,
    r.stars_updated_at as achieved_at,
    (row_number() over (order by r.total_stars desc, r.cleared_stages desc, r.stars_updated_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.finger_profiles r join public.profiles p on p.id = r.user_id
  where r.total_stars > 0;

-- finger_tower_ranking (120_review_1127c.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.finger_tower_ranking as
  select r.user_id, p.nickname, r.best_floor, r.turns, r.party, r.achieved_at,
    (row_number() over (order by r.best_floor desc, r.turns asc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.finger_tower r join public.profiles p on p.id = r.user_id
  where r.best_floor > 0;

-- nyang_ranking (123_nyang.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.nyang_ranking as
  select r.user_id, p.nickname, r.love, r.cats, r.care_days, r.achieved_at,
    (row_number() over (order by r.love desc, r.care_days desc, r.achieved_at asc nulls last, r.user_id))::int as place,
    (count(*) over ())::int as total
  from (
    select pr.user_id, sum(c.love)::bigint as love, count(*)::int as cats, pr.care_days,
      to_timestamp(max(c.love_at)) as achieved_at
    from public.nyang_profiles pr join public.nyang_cats c on c.user_id = pr.user_id
    group by pr.user_id, pr.care_days
  ) r join public.profiles p on p.id = r.user_id
  where r.love > 0;

-- pang_ranking (119_review_fixes.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.pang_ranking as
  select r.user_id, p.nickname, r.total_stars, r.cleared, r.stars_at as achieved_at,
    (row_number() over (order by r.total_stars desc, r.cleared desc, r.stars_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.pang_profiles r join public.profiles p on p.id = r.user_id
  where r.total_stars > 0;

-- survival_endless_ranking (120_review_1127c.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.survival_endless_ranking as
  select r.user_id, p.nickname, r.map_id, r.best_time, r.best_kills, false as cleared, r.character, r.achieved_at,
    (row_number() over (
      partition by r.map_id
      order by r.best_time desc, r.best_kills desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over (partition by r.map_id))::int as total
  from public.survival_endless_records r join public.profiles p on p.id = r.user_id;

-- survival_hell_ranking (120_review_1127c.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.survival_hell_ranking as
  select r.user_id, p.nickname, r.map_id, r.best_time, r.best_kills, r.cleared, r.character, r.achieved_at,
    (row_number() over (
      partition by r.map_id
      order by r.best_time desc, r.cleared desc, r.best_kills desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over (partition by r.map_id))::int as total
  from public.survival_hell_records r join public.profiles p on p.id = r.user_id;

-- survival_ranking (120_review_1127c.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.survival_ranking as
  select r.user_id, p.nickname, r.map_id, r.best_time, r.best_kills, r.cleared, r.character, r.achieved_at,
    (row_number() over (
      partition by r.map_id
      order by r.best_time desc, r.cleared desc, r.best_kills desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over (partition by r.map_id))::int as total
  from public.survival_records r join public.profiles p on p.id = r.user_id;

-- tower_ranking (120_review_1127c.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.tower_ranking as
  select r.user_id, p.nickname, r.best_floor, r.level, r.best_at as achieved_at,
    (row_number() over (order by r.best_floor desc, r.level desc, r.best_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.tower_profiles r join public.profiles p on p.id = r.user_id
  where r.best_floor > 0;

-- twelve_level_ranking (119_review_fixes.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.twelve_level_ranking as
  select r.user_id, p.nickname, r.level, r.exp, r.mode, r.hero,
    least(12, coalesce((select max(split_part(m.map_id, '-', 1)::int) from public.twelve_maps m
      where m.user_id = r.user_id and m.mode = r.mode and m.clears > 0 and m.map_id ~ '^[0-9]+-8$'), 0) + 1) as region,
    exists (select 1 from public.twelve_maps m where m.user_id = r.user_id and m.mode = 'hard' and m.map_id = 'final') as hard_done,
    r.level_at as achieved_at,
    (row_number() over (order by r.level desc, r.exp desc, r.level_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.twelve_profiles r join public.profiles p on p.id = r.user_id
  where r.cleared_maps > 0;

-- twelve_tower_ranking (119_review_fixes.sql 그대로, 관리자 제외 조건만 뺐다)
create or replace view public.twelve_tower_ranking as
  select r.user_id, p.nickname, r.best_floor, r.best_time, r.level, r.hero, r.achieved_at,
    (row_number() over (order by r.best_floor desc, r.best_time asc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.twelve_tower r join public.profiles p on p.id = r.user_id;
