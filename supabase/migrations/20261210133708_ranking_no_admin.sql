-- 모든 랭킹에서 관리자를 뺀다 (주인 2026-12-10 "모든 랭킹에서 관리자 빼줘"). 132_admin_in_ranking.sql 의 결정을 되돌린다.
--   방법: 관리자가 아닌 사람만 담은 뷰 rank_profiles 를 만들고, 랭킹 뷰 · 함수의 'join public.profiles p on p.id = …' 만
--   'join public.rank_profiles p …' 로 바꾼다. 각 정의는 마지막 정의를 그대로 옮겼다 (열 · 순서 · 반환 모양이 같아 create or replace, 권한은 그대로).
--   이미 관리자를 빼던 것 (village · card_mastery · dodge · siege · 주간리그 · 오늘의 도전 1위 보상) 은 그대로 둔다.
--   랭킹 뷰를 읽는 것 (전체랭킹 1등 점수 _ach_firsts, 게임 끝 '몇 등' 답, _walk_ranks 등) 은 따라서 바뀐다.
--   랭킹 뷰 · 함수는 만든 사람 권한으로 돌아 rank_profiles 를 읽을 수 있다. 앱이 직접 읽을 일은 없어 권한은 주지 않는다.

create or replace view public.rank_profiles as
  select * from public.profiles where not coalesce(is_admin, false);
revoke all on public.rank_profiles from public, anon, authenticated;

-- _daily_place (20261207020549_daily_more_games.sql + 관리자 빼기): 오늘의 도전 '몇 등 / 몇 명'
create or replace function public._daily_place(p_game text, p_day date, p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with mine as (select score, best_at from public.daily_scores where game = p_game and day = p_day and user_id = p_user)
  select jsonb_build_object(
    'best', (select score from mine),
    'place', (select 1 + (select count(*)::int from public.daily_scores s join public.rank_profiles p on p.id = s.user_id
      where s.game = p_game and s.day = p_day and s.score > m.score) from mine m),
    'total', (select count(*)::int from public.daily_scores s join public.rank_profiles p on p.id = s.user_id where s.game = p_game and s.day = p_day))
$$;

-- yokai_map_ranking · yokai_total_ranking (20261208030521_yokai.sql + 'total' 도 랭킹 뷰에서 세기)
create or replace function public.yokai_map_ranking(p_map int, p_limit int default 100) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('map', p_map,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('place', t.place, 'userId', t.user_id, 'nickname', t.nickname, 'ticks', t.ticks,
        'deaths', t.deaths, 'character', t.character, 'achievedAt', t.achieved_at) order by t.place)
      from (select * from public.yokai_time_ranking where map = p_map order by place limit greatest(1, least(coalesce(p_limit, 100), 100))) t), '[]'::jsonb),
    'mine', (select jsonb_build_object('place', t.place, 'userId', t.user_id, 'nickname', t.nickname, 'ticks', t.ticks,
        'deaths', t.deaths, 'character', t.character, 'achievedAt', t.achieved_at)
      from public.yokai_time_ranking t where t.map = p_map and t.user_id = auth.uid()),
    'total', coalesce((select count(*) from public.yokai_time_ranking where map = p_map), 0))
$$;

create or replace function public.yokai_total_ranking(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object('place', t.place, 'userId', t.user_id, 'nickname', t.nickname, 'score', t.score,
        'maps', t.maps, 'achievedAt', t.achieved_at) order by t.place)
      from (select * from public.yokai_score_ranking order by place limit greatest(1, least(coalesce(p_limit, 100), 100))) t), '[]'::jsonb),
    'mine', (select jsonb_build_object('place', t.place, 'userId', t.user_id, 'nickname', t.nickname, 'score', t.score,
        'maps', t.maps, 'achievedAt', t.achieved_at)
      from public.yokai_score_ranking t where t.user_id = auth.uid()),
    'total', coalesce((select count(*) from public.yokai_score_ranking), 0))
$$;

-- ace_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.ace_ranking as
  select r.mode, r.user_id, p.nickname, r.value, r.ship, r.stage, r.achieved_at,
    (row_number() over (
      partition by r.mode
      order by case when r.mode = 'rush' then r.value end asc, case when r.mode <> 'rush' then r.value end desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over (partition by r.mode))::int as total
  from public.ace_records r join public.rank_profiles p on p.id = r.user_id
  where r.value > 0;

-- block_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.block_ranking as
  select b.user_id, p.nickname, b.best, b.lines, b.max_combo, b.best_at as achieved_at,
    (row_number() over (order by b.best desc, b.best_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.block_bests b join public.rank_profiles p on p.id = b.user_id
  where b.best > 0;

-- block_state (133_review_1130c.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace function public.block_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); b public.block_bests; wb int; top record;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  select * into b from public.block_bests where user_id = me;
  select best into wb from public.block_weekly where week = public._block_week() and user_id = me;
  select p.nickname, w.best into top from public.block_weekly w join public.rank_profiles p on p.id = w.user_id
    where w.week = public._block_week() order by w.best desc, w.best_at asc, w.user_id limit 1;
  return jsonb_build_object(
    'best', coalesce(b.best, 0), 'bestAt', b.best_at, 'weekBest', coalesce(wb, 0),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'weekTop', case when top.best is null then null else jsonb_build_object('name', top.nickname, 'score', top.best) end);
end $$;

-- block_weekly_last_top (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace function public.block_weekly_last_top() returns jsonb
language sql stable security definer set search_path = public as $$
  with ranked as (
    select p.nickname, w.best,
      row_number() over (order by w.best desc, w.best_at asc, w.user_id) as place
    from public.block_weekly w join public.rank_profiles p on p.id = w.user_id
    where w.week = public._block_week() - 7 and w.best > 0
  )
  select jsonb_build_object(
    'today', (now() at time zone 'Asia/Seoul')::date,
    'top', coalesce((select jsonb_agg(jsonb_build_object('place', place, 'nickname', nickname, 'best', best) order by place) from ranked where place <= 3), '[]'::jsonb))
$$;

-- block_weekly_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.block_weekly_ranking as
  select w.user_id, p.nickname, w.best, w.best_at as achieved_at, w.plays,
    (row_number() over (order by w.best desc, w.best_at asc, w.user_id))::int as place,
    (count(*) over ())::int as total,
    w.week
  from public.block_weekly w join public.rank_profiles p on p.id = w.user_id
  -- 이번 주 (_block_week() 와 같은 식. 뷰는 보는 사람 권한으로 함수를 불러 여기서는 직접 쓴다)
  where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.best > 0;

-- box_ranking (145_box.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.box_ranking as
  select b.user_id, p.nickname, (b.stage - 1) as cleared, b.cleared_at as achieved_at,
    (row_number() over (order by b.stage desc, b.cleared_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.box_profiles b join public.rank_profiles p on p.id = b.user_id
  where b.stage > 1;

-- box_state (145_box.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace function public.box_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); st int; wc int; top record; adm boolean;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  select stage into st from public.box_profiles where user_id = me;
  st := coalesce(st, 1);
  select cleared into wc from public.box_weekly where week = public._box_week() and user_id = me;
  select p.nickname, w.cleared into top from public.box_weekly w join public.rank_profiles p on p.id = w.user_id
    where w.week = public._box_week() and w.cleared > 0 order by w.cleared desc, w.cleared_at asc, w.user_id limit 1;
  select coalesce(is_admin, false) into adm from public.profiles where id = me;
  return jsonb_build_object(
    'stage', st, 'cleared', st - 1, 'lastStage', public._box_level_count(), 'weekCleared', coalesce(wc, 0),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'weekTop', case when top.cleared is null then null else jsonb_build_object('name', top.nickname, 'cleared', top.cleared) end,
    'isAdmin', adm);
end $$;

-- box_weekly_last_top (145_box.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace function public.box_weekly_last_top() returns jsonb
language sql stable security definer set search_path = public as $$
  with ranked as (
    select p.nickname, w.cleared,
      row_number() over (order by w.cleared desc, w.cleared_at asc, w.user_id) as place
    from public.box_weekly w join public.rank_profiles p on p.id = w.user_id
    where w.week = public._box_week() - 7 and w.cleared > 0
  )
  select jsonb_build_object(
    'today', (now() at time zone 'Asia/Seoul')::date,
    'top', coalesce((select jsonb_agg(jsonb_build_object('place', place, 'nickname', nickname, 'cleared', cleared) order by place) from ranked where place <= 3), '[]'::jsonb))
$$;

-- box_weekly_ranking (145_box.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.box_weekly_ranking as
  select w.user_id, p.nickname, w.cleared, w.cleared_at as achieved_at,
    (row_number() over (order by w.cleared desc, w.cleared_at asc, w.user_id))::int as place,
    (count(*) over ())::int as total,
    w.week
  from public.box_weekly w join public.rank_profiles p on p.id = w.user_id
  -- 이번 주 (_box_week() 와 같은 식. 뷰는 보는 사람 권한으로 함수를 불러 여기서는 직접 쓴다)
  where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.cleared > 0;

-- bubble_duo_ranking (153_bubble.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.bubble_duo_ranking as
  select d.user_a, pa.nickname as nickname_a, d.user_b, pb.nickname as nickname_b, d.score, d.round, d.achieved_at,
    (row_number() over (order by d.score desc, d.round desc, d.achieved_at asc, d.user_a, d.user_b))::int as place,
    (count(*) over ())::int as total
  from public.bubble_duo_best d join public.rank_profiles pa on pa.id = d.user_a join public.rank_profiles pb on pb.id = d.user_b
  where d.score > 0;

-- bubble_solo_ranking (153_bubble.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.bubble_solo_ranking as
  select b.user_id, p.nickname, b.best_solo as score, b.best_solo_round as round, b.best_solo_at as achieved_at,
    (row_number() over (order by b.best_solo desc, b.best_solo_round desc, b.best_solo_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.bubble_profiles b join public.rank_profiles p on p.id = b.user_id
  where b.best_solo > 0;

-- card_endless_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.card_endless_ranking as
  select e.user_id, p.nickname, e.best_floors, e.acts, e.hero, e.achieved_at,
    (row_number() over (order by e.best_floors desc, e.achieved_at asc, e.user_id))::int as place,
    (count(*) over ())::int as total
  from public.card_endless e join public.rank_profiles p on p.id = e.user_id;

-- casino_ranking (017_wallets.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.casino_ranking as
  select w.user_id, p.nickname, w.chips as amount
  from public.wallets w join public.rank_profiles p on p.id = w.user_id
  order by w.chips desc;

-- charge_endless_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.charge_endless_ranking as
  select r.user_id, p.nickname, r.best_meters, r.leader, r.achieved_at,
    (row_number() over (order by r.best_meters desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.charge_endless r join public.rank_profiles p on p.id = r.user_id;

-- charge_stage_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.charge_stage_ranking as
  select r.user_id, p.nickname, r.total_stars, r.cleared_stages,
    (select d.stage_id from public.charge_stages d where d.user_id = r.user_id
      order by split_part(d.stage_id, '-', 1)::int desc, split_part(d.stage_id, '-', 2)::int desc limit 1) as best_stage,
    r.stars_updated_at as achieved_at,
    (row_number() over (order by r.total_stars desc, r.cleared_stages desc, r.stars_updated_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.charge_profiles r join public.rank_profiles p on p.id = r.user_id
  where r.total_stars > 0;

-- charge_stage_tops (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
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
        join public.rank_profiles p on p.id = s.user_id
        join public._charge_stages() t on t.stage_id = s.stage_id
        where t.region = p_region and s.best_troops > 0
      ) r
      group by r.stage_id
    ) g
  ), '{}'::jsonb);
end $$;

-- daily_ranking (082_daily.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace function public.daily_ranking(p_game text, p_day text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  d date;
  top jsonb;
  mine jsonb;
  total int;
begin
  if me is null then raise exception 'need login'; end if;
  if not (p_game = any (public._daily_games())) then raise exception 'bad game'; end if;
  begin
    d := coalesce(nullif(p_day, '')::date, public._daily_day());
  exception when others then
    raise exception 'bad day';
  end;
  if d > public._daily_day() or d < public._daily_day() - 30 then raise exception 'bad day'; end if;

  with ranked as (
    select s.user_id, s.score, s.detail, s.plays, p.nickname,
      rank() over (order by s.score desc) as place,
      row_number() over (order by s.score desc, s.best_at asc, s.user_id) as rn
    from public.daily_scores s join public.rank_profiles p on p.id = s.user_id
    where s.game = p_game and s.day = d
  )
  select
    coalesce((select jsonb_agg(jsonb_build_object('place', r.place, 'nickname', r.nickname,
      'score', r.score, 'detail', r.detail, 'me', r.user_id = me) order by r.rn)
      from ranked r where r.rn <= 50), '[]'::jsonb),
    (select jsonb_build_object('place', r.place, 'score', r.score, 'detail', r.detail, 'plays', r.plays)
      from ranked r where r.user_id = me),
    (select count(*)::int from ranked)
  into top, mine, total;

  return jsonb_build_object('day', to_char(d, 'YYYY-MM-DD'), 'today', to_char(public._daily_day(), 'YYYY-MM-DD'),
    'top', top, 'mine', mine, 'total', total);
end;
$$;

-- defense_endless_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.defense_endless_ranking as
  select r.user_id, p.nickname, r.best_wave, r.characters, r.achieved_at,
    (row_number() over (order by r.best_wave desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.defense_endless r join public.rank_profiles p on p.id = r.user_id;

-- defense_stage_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.defense_stage_ranking as
  select r.user_id, p.nickname, r.total_stars, r.cleared_stages,
    (select d.stage_id from public.defense_stages d where d.user_id = r.user_id
      order by split_part(d.stage_id, '-', 1)::int desc, split_part(d.stage_id, '-', 2)::int desc limit 1) as best_stage,
    r.stars_updated_at as achieved_at,
    (row_number() over (order by r.total_stars desc, r.cleared_stages desc, r.stars_updated_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.defense_profiles r join public.rank_profiles p on p.id = r.user_id
  where r.total_stars > 0;

-- dungeon_duo_ranking (176_dungeon.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.dungeon_duo_ranking as
  select d.user_a, pa.nickname as nickname_a, d.user_b, pb.nickname as nickname_b, d.score, d.chapter, d.class_a, d.class_b, d.achieved_at,
    (row_number() over (order by d.score desc, d.chapter desc, d.achieved_at asc, d.user_a, d.user_b))::int as place,
    (count(*) over ())::int as total
  from public.dungeon_duo_best d join public.rank_profiles pa on pa.id = d.user_a join public.rank_profiles pb on pb.id = d.user_b
  where d.score > 0;

-- dungeon_solo_ranking (176_dungeon.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.dungeon_solo_ranking as
  select b.user_id, p.nickname, b.best_solo as score, b.best_solo_chapter as chapter, b.best_solo_class as cls, b.best_solo_at as achieved_at,
    (row_number() over (order by b.best_solo desc, b.best_solo_chapter desc, b.best_solo_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.dungeon_profiles b join public.rank_profiles p on p.id = b.user_id
  where b.best_solo > 0;

-- finger_stage_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.finger_stage_ranking as
  select r.user_id, p.nickname, r.total_stars, r.cleared_stages,
    (select d.stage_id from public.finger_stages d where d.user_id = r.user_id
      order by split_part(d.stage_id, '-', 1)::int desc, split_part(d.stage_id, '-', 2)::int desc limit 1) as best_stage,
    r.stars_updated_at as achieved_at,
    (row_number() over (order by r.total_stars desc, r.cleared_stages desc, r.stars_updated_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.finger_profiles r join public.rank_profiles p on p.id = r.user_id
  where r.total_stars > 0;

-- finger_tower_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.finger_tower_ranking as
  select r.user_id, p.nickname, r.best_floor, r.turns, r.party, r.achieved_at,
    (row_number() over (order by r.best_floor desc, r.turns asc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.finger_tower r join public.rank_profiles p on p.id = r.user_id
  where r.best_floor > 0;

-- fruit_ranking (201_fruit.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.fruit_ranking as
  select b.user_id, p.nickname, b.best, b.top_fruit, b.merges, b.max_chain, b.best_at as achieved_at,
    (row_number() over (order by b.best desc, b.best_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.fruit_bests b join public.rank_profiles p on p.id = b.user_id
  where b.best > 0;

-- fruit_state (201_fruit.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace function public.fruit_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); b public.fruit_bests; wb int; top record;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  select * into b from public.fruit_bests where user_id = me;
  select best into wb from public.fruit_weekly where week = public._fruit_week() and user_id = me;
  select p.nickname, w.best into top from public.fruit_weekly w join public.rank_profiles p on p.id = w.user_id
    where w.week = public._fruit_week() order by w.best desc, w.best_at asc, w.user_id limit 1;
  return jsonb_build_object(
    'best', coalesce(b.best, 0), 'bestAt', b.best_at, 'weekBest', coalesce(wb, 0), 'topFruit', coalesce(b.top_fruit, 0),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'weekTop', case when top.best is null then null else jsonb_build_object('name', top.nickname, 'score', top.best) end);
end $$;

-- fruit_weekly_last_top (201_fruit.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace function public.fruit_weekly_last_top() returns jsonb
language sql stable security definer set search_path = public as $$
  with ranked as (
    select p.nickname, w.best,
      row_number() over (order by w.best desc, w.best_at asc, w.user_id) as place
    from public.fruit_weekly w join public.rank_profiles p on p.id = w.user_id
    where w.week = public._fruit_week() - 7 and w.best > 0
  )
  select jsonb_build_object(
    'today', (now() at time zone 'Asia/Seoul')::date,
    'top', coalesce((select jsonb_agg(jsonb_build_object('place', place, 'nickname', nickname, 'best', best) order by place) from ranked where place <= 3), '[]'::jsonb))
$$;

-- fruit_weekly_ranking (201_fruit.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.fruit_weekly_ranking as
  select w.user_id, p.nickname, w.best, w.best_at as achieved_at, w.plays,
    (row_number() over (order by w.best desc, w.best_at asc, w.user_id))::int as place,
    (count(*) over ())::int as total,
    w.week
  from public.fruit_weekly w join public.rank_profiles p on p.id = w.user_id
  -- 이번 주 (_fruit_week() 와 같은 식. 뷰는 보는 사람 권한으로 함수를 불러 여기서는 직접 쓴다)
  where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.best > 0;

-- hive_ranking (20261208035024_hive.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.hive_ranking as
  select b.user_id, p.nickname, (b.stage - 1) as cleared, b.cleared_at as achieved_at,
    (row_number() over (order by b.stage desc, b.cleared_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.hive_profiles b join public.rank_profiles p on p.id = b.user_id
  where b.stage > 1;

-- hive_state (20261208035024_hive.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace function public.hive_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); st int; wc int; top record; adm boolean;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  select stage into st from public.hive_profiles where user_id = me;
  st := coalesce(st, 1);
  select cleared into wc from public.hive_weekly where week = public._hive_week() and user_id = me;
  select p.nickname, w.cleared into top from public.hive_weekly w join public.rank_profiles p on p.id = w.user_id
    where w.week = public._hive_week() and w.cleared > 0 order by w.cleared desc, w.cleared_at asc, w.user_id limit 1;
  select coalesce(is_admin, false) into adm from public.profiles where id = me;
  return jsonb_build_object(
    'stage', st, 'cleared', st - 1, 'lastStage', public._hive_level_count(), 'weekCleared', coalesce(wc, 0),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'weekTop', case when top.cleared is null then null else jsonb_build_object('name', top.nickname, 'cleared', top.cleared) end,
    'isAdmin', adm);
end $$;

-- hive_weekly_last_top (20261208035024_hive.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace function public.hive_weekly_last_top() returns jsonb
language sql stable security definer set search_path = public as $$
  with ranked as (
    select p.nickname, w.cleared,
      row_number() over (order by w.cleared desc, w.cleared_at asc, w.user_id) as place
    from public.hive_weekly w join public.rank_profiles p on p.id = w.user_id
    where w.week = public._hive_week() - 7 and w.cleared > 0
  )
  select jsonb_build_object(
    'today', (now() at time zone 'Asia/Seoul')::date,
    'top', coalesce((select jsonb_agg(jsonb_build_object('place', place, 'nickname', nickname, 'cleared', cleared) order by place) from ranked where place <= 3), '[]'::jsonb))
$$;

-- hive_weekly_ranking (20261208035024_hive.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.hive_weekly_ranking as
  select w.user_id, p.nickname, w.cleared, w.cleared_at as achieved_at,
    (row_number() over (order by w.cleared desc, w.cleared_at asc, w.user_id))::int as place,
    (count(*) over ())::int as total,
    w.week
  from public.hive_weekly w join public.rank_profiles p on p.id = w.user_id
  where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.cleared > 0;

-- matgo_ranking (017_wallets.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.matgo_ranking as
  select w.user_id, p.nickname, w.nyang as amount
  from public.wallets w join public.rank_profiles p on p.id = w.user_id
  order by w.nyang desc;

-- nyang_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.nyang_ranking as
  select r.user_id, p.nickname, r.love, r.cats, r.care_days, r.achieved_at,
    (row_number() over (order by r.love desc, r.care_days desc, r.achieved_at asc nulls last, r.user_id))::int as place,
    (count(*) over ())::int as total
  from (
    select pr.user_id, sum(c.love)::bigint as love, count(*)::int as cats, pr.care_days,
      to_timestamp(max(c.love_at)) as achieved_at
    from public.nyang_profiles pr join public.nyang_cats c on c.user_id = pr.user_id
    group by pr.user_id, pr.care_days
  ) r join public.rank_profiles p on p.id = r.user_id
  where r.love > 0;

-- ov_ranking (20261205062107_ov_ranking_active.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.ov_ranking as
  select o.user_id, p.nickname, o.dev, o.dev_at as achieved_at,
    (row_number() over (order by o.dev desc, o.dev_at asc, o.user_id))::int as place,
    (count(*) over ())::int as total
  from public.ov_profiles o
  join public.rank_profiles p on p.id = o.user_id
  cross join public.ov_world w
  where w.id = 1 and o.dev > 0
    and coalesce((w.state->'seen'->>o.user_id::text)::bigint, 0)
        >= floor(extract(epoch from now()) * 1000)::bigint - 3 * 86400000;

-- pang_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.pang_ranking as
  select r.user_id, p.nickname, r.total_stars, r.cleared, r.stars_at as achieved_at,
    (row_number() over (order by r.total_stars desc, r.cleared desc, r.stars_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.pang_profiles r join public.rank_profiles p on p.id = r.user_id
  where r.total_stars > 0;

-- race_ghost_top (095_race_ghost.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace function public.race_ghost_top(p_day text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  d date;
  res jsonb;
begin
  if me is null then raise exception 'need login'; end if;
  if p_day is null or p_day !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'bad day'; end if;
  begin
    d := p_day::date;
  exception when others then
    raise exception 'bad day';
  end;
  if d > public._daily_day() or d < public._daily_day() - 7 then raise exception 'bad day'; end if;

  with ranked as (
    select s.user_id, p.nickname,
      rank() over (order by s.score desc) as place,
      row_number() over (order by s.score desc, s.best_at asc, s.user_id) as rn
    from public.daily_scores s join public.rank_profiles p on p.id = s.user_id
    where s.game = 'running' and s.day = d
  )
  select jsonb_build_object('ghost', g.ghost, 'nickname', r.nickname, 'character', g.character, 'ms', g.ms,
      'place', rr.place, 'day_place', r.place, 'me', r.user_id = me)
    into res
  from ranked r
  join public.race_ghosts g on g.day = d and g.user_id = r.user_id
  left join public.race_ranking rr on rr.user_id = r.user_id
  order by r.rn
  limit 1;
  return res;
end $$;

-- race_ranking (029_race.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.race_ranking as
  select r.user_id, p.nickname, r.best_ms, r.best_at, r.character, r.plays,
    (row_number() over (order by r.best_ms asc, r.best_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.race_records r join public.rank_profiles p on p.id = r.user_id;

-- race_weekly_last_top (096_race_weekly.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace function public.race_weekly_last_top() returns jsonb
language sql stable security definer set search_path = public as $$
  with t as (select public._daily_day() as today),
  wk as (select today, public._race_week(today) as this_week, public._race_week(today) - 7 as last_week from t),
  ranked as (
    select w.user_id, p.nickname, w.best_ms, w.character,
      row_number() over (order by w.best_ms asc, w.best_at asc, w.user_id) as place
    from public.race_weekly w join public.rank_profiles p on p.id = w.user_id, wk
    where w.week = wk.last_week
  )
  select jsonb_build_object(
    'today', to_char(wk.today, 'YYYY-MM-DD'),
    'week', to_char(wk.this_week, 'YYYY-MM-DD'),
    'last_week', to_char(wk.last_week, 'YYYY-MM-DD'),
    'top', coalesce((select jsonb_agg(jsonb_build_object('place', r.place, 'user_id', r.user_id, 'nickname', r.nickname,
        'best_ms', r.best_ms, 'character', r.character) order by r.place) from ranked r where r.place <= 3), '[]'::jsonb))
  from wk
$$;

-- race_weekly_ranking (096_race_weekly.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.race_weekly_ranking as
  select w.user_id, p.nickname, w.best_ms, w.best_at, w.character, w.plays,
    (row_number() over (order by w.best_ms asc, w.best_at asc, w.user_id))::int as place,
    (count(*) over ())::int as total,
    w.week
  from public.race_weekly w join public.rank_profiles p on p.id = w.user_id
  where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date;

-- survival_endless_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.survival_endless_ranking as
  select r.user_id, p.nickname, r.map_id, r.best_time, r.best_kills, false as cleared, r.character, r.achieved_at,
    (row_number() over (
      partition by r.map_id
      order by r.best_time desc, r.best_kills desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over (partition by r.map_id))::int as total
  from public.survival_endless_records r join public.rank_profiles p on p.id = r.user_id;

-- survival_hell_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.survival_hell_ranking as
  select r.user_id, p.nickname, r.map_id, r.best_time, r.best_kills, r.cleared, r.character, r.achieved_at,
    (row_number() over (
      partition by r.map_id
      order by r.best_time desc, r.cleared desc, r.best_kills desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over (partition by r.map_id))::int as total
  from public.survival_hell_records r join public.rank_profiles p on p.id = r.user_id;

-- survival_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.survival_ranking as
  select r.user_id, p.nickname, r.map_id, r.best_time, r.best_kills, r.cleared, r.character, r.achieved_at,
    (row_number() over (
      partition by r.map_id
      order by r.best_time desc, r.cleared desc, r.best_kills desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over (partition by r.map_id))::int as total
  from public.survival_records r join public.rank_profiles p on p.id = r.user_id;

-- swipe_ranking (142_swipe.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.swipe_ranking as
  select b.user_id, p.nickname, b.best, b.max_tile, b.best_tile, b.moves, b.best_at as achieved_at,
    (row_number() over (order by b.best desc, b.best_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.swipe_bests b join public.rank_profiles p on p.id = b.user_id
  where b.best > 0;

-- swipe_state (142_swipe.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace function public.swipe_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); b public.swipe_bests; wb int; top record;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  select * into b from public.swipe_bests where user_id = me;
  select best into wb from public.swipe_weekly where week = public._swipe_week() and user_id = me;
  select p.nickname, w.best into top from public.swipe_weekly w join public.rank_profiles p on p.id = w.user_id
    where w.week = public._swipe_week() order by w.best desc, w.best_at asc, w.user_id limit 1;
  return jsonb_build_object(
    'best', coalesce(b.best, 0), 'bestAt', b.best_at, 'bestTile', coalesce(b.best_tile, 0), 'weekBest', coalesce(wb, 0),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'weekTop', case when top.best is null then null else jsonb_build_object('name', top.nickname, 'score', top.best) end);
end $$;

-- swipe_weekly_last_top (142_swipe.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace function public.swipe_weekly_last_top() returns jsonb
language sql stable security definer set search_path = public as $$
  with ranked as (
    select p.nickname, w.best,
      row_number() over (order by w.best desc, w.best_at asc, w.user_id) as place
    from public.swipe_weekly w join public.rank_profiles p on p.id = w.user_id
    where w.week = public._swipe_week() - 7 and w.best > 0
  )
  select jsonb_build_object(
    'today', (now() at time zone 'Asia/Seoul')::date,
    'top', coalesce((select jsonb_agg(jsonb_build_object('place', place, 'nickname', nickname, 'best', best) order by place) from ranked where place <= 3), '[]'::jsonb))
$$;

-- swipe_weekly_ranking (142_swipe.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.swipe_weekly_ranking as
  select w.user_id, p.nickname, w.best, w.max_tile, w.best_at as achieved_at, w.plays,
    (row_number() over (order by w.best desc, w.best_at asc, w.user_id))::int as place,
    (count(*) over ())::int as total,
    w.week
  from public.swipe_weekly w join public.rank_profiles p on p.id = w.user_id
  -- 이번 주 (_swipe_week() 와 같은 식. 뷰는 보는 사람 권한으로 함수를 불러 여기서는 직접 쓴다)
  where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.best > 0;

-- tower_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.tower_ranking as
  select r.user_id, p.nickname, r.best_floor, r.level, r.best_at as achieved_at,
    (row_number() over (order by r.best_floor desc, r.level desc, r.best_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.tower_profiles r join public.rank_profiles p on p.id = r.user_id
  where r.best_floor > 0;

-- traffic_ranking (146_traffic.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.traffic_ranking as
  select b.user_id, p.nickname, (b.stage - 1) as cleared, b.cleared_at as achieved_at,
    (row_number() over (order by b.stage desc, b.cleared_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.traffic_profiles b join public.rank_profiles p on p.id = b.user_id
  where b.stage > 1;

-- traffic_state (146_traffic.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace function public.traffic_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); st int; wc int; top record; adm boolean;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  select stage into st from public.traffic_profiles where user_id = me;
  st := coalesce(st, 1);
  select cleared into wc from public.traffic_weekly where week = public._traffic_week() and user_id = me;
  select p.nickname, w.cleared into top from public.traffic_weekly w join public.rank_profiles p on p.id = w.user_id
    where w.week = public._traffic_week() and w.cleared > 0 order by w.cleared desc, w.cleared_at asc, w.user_id limit 1;
  select coalesce(is_admin, false) into adm from public.profiles where id = me;
  return jsonb_build_object(
    'stage', st, 'cleared', st - 1, 'lastStage', public._traffic_level_count(), 'weekCleared', coalesce(wc, 0),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'weekTop', case when top.cleared is null then null else jsonb_build_object('name', top.nickname, 'cleared', top.cleared) end,
    'isAdmin', adm);
end $$;

-- traffic_weekly_last_top (146_traffic.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace function public.traffic_weekly_last_top() returns jsonb
language sql stable security definer set search_path = public as $$
  with ranked as (
    select p.nickname, w.cleared,
      row_number() over (order by w.cleared desc, w.cleared_at asc, w.user_id) as place
    from public.traffic_weekly w join public.rank_profiles p on p.id = w.user_id
    where w.week = public._traffic_week() - 7 and w.cleared > 0
  )
  select jsonb_build_object(
    'today', (now() at time zone 'Asia/Seoul')::date,
    'top', coalesce((select jsonb_agg(jsonb_build_object('place', place, 'nickname', nickname, 'cleared', cleared) order by place) from ranked where place <= 3), '[]'::jsonb))
$$;

-- traffic_weekly_ranking (146_traffic.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.traffic_weekly_ranking as
  select w.user_id, p.nickname, w.cleared, w.cleared_at as achieved_at,
    (row_number() over (order by w.cleared desc, w.cleared_at asc, w.user_id))::int as place,
    (count(*) over ())::int as total,
    w.week
  from public.traffic_weekly w join public.rank_profiles p on p.id = w.user_id
  -- 이번 주 (_traffic_week() 와 같은 식. 뷰는 보는 사람 권한으로 함수를 불러 여기서는 직접 쓴다)
  where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.cleared > 0;

-- twelve_level_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.twelve_level_ranking as
  select r.user_id, p.nickname, r.level, r.exp, r.mode, r.hero,
    least(12, coalesce((select max(split_part(m.map_id, '-', 1)::int) from public.twelve_maps m
      where m.user_id = r.user_id and m.mode = r.mode and m.clears > 0 and m.map_id ~ '^[0-9]+-8$'), 0) + 1) as region,
    exists (select 1 from public.twelve_maps m where m.user_id = r.user_id and m.mode = 'hard' and m.map_id = 'final') as hard_done,
    r.level_at as achieved_at,
    (row_number() over (order by r.level desc, r.exp desc, r.level_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.twelve_profiles r join public.rank_profiles p on p.id = r.user_id
  where r.cleared_maps > 0;

-- twelve_tower_ranking (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.twelve_tower_ranking as
  select r.user_id, p.nickname, r.best_floor, r.best_time, r.level, r.hero, r.achieved_at,
    (row_number() over (order by r.best_floor desc, r.best_time asc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.twelve_tower r join public.rank_profiles p on p.id = r.user_id;

-- volleyball_ranking (034_volleyball.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.volleyball_ranking as
  select r.user_id, p.nickname, r.wins, r.losses, r.last_character, r.reached_at,
    (row_number() over (
      order by r.wins desc,
        (case when r.wins + r.losses > 0 then r.wins::numeric / (r.wins + r.losses) else 0 end) desc,
        r.reached_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.volleyball_rankings r join public.rank_profiles p on p.id = r.user_id;

-- walk_ranking (152_walk.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.walk_ranking as
  select r.mode, r.user_id, r.nickname, r.value, r.achieved_at,
    (row_number() over (partition by r.mode order by r.value desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over (partition by r.mode))::int as total
  from (
    select 'adventure'::text as mode, w.user_id, p.nickname, w.total as value, w.total_at as achieved_at
      from public.walk_profiles w join public.rank_profiles p on p.id = w.user_id where w.total > 0
    union all
    select 'endless'::text, w.user_id, p.nickname, w.endless_best, w.endless_at
      from public.walk_profiles w join public.rank_profiles p on p.id = w.user_id where w.endless_best > 0
  ) r;

-- walk_weekly_ranking (152_walk.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.walk_weekly_ranking as
  select r.mode, r.user_id, r.nickname, r.value, r.achieved_at,
    (row_number() over (partition by r.mode order by r.value desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over (partition by r.mode))::int as total
  from (
    -- 이번 주 (_walk_week() 와 같은 식. 뷰는 보는 사람 권한으로 함수를 불러 여기서는 직접 쓴다)
    select 'adventure'::text as mode, w.user_id, p.nickname, w.total as value, w.total_at as achieved_at
      from public.walk_weekly w join public.rank_profiles p on p.id = w.user_id
      where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.total > 0
    union all
    select 'endless'::text, w.user_id, p.nickname, w.endless, w.endless_at
      from public.walk_weekly w join public.rank_profiles p on p.id = w.user_id
      where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.endless > 0
  ) r;

-- wall_ranking (20261205143037_wall.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.wall_ranking as
  select r.user_id, p.nickname, r.wins, r.losses, r.reached_at,
    (row_number() over (
      order by r.wins desc,
        (case when r.wins + r.losses > 0 then r.wins::numeric / (r.wins + r.losses) else 0 end) desc,
        r.reached_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.wall_rankings r join public.rank_profiles p on p.id = r.user_id;

-- war_ranking (156_war.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.war_ranking as
  select r.mode, r.user_id, r.nickname, r.value, r.achieved_at,
    (row_number() over (partition by r.mode order by case when r.mode = 'hard' then r.value else -r.value end, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over (partition by r.mode))::int as total
  from (
    select 'pvp'::text as mode, w.user_id, p.nickname, w.pvp_wins as value, w.pvp_at as achieved_at
      from public.war_profiles w join public.rank_profiles p on p.id = w.user_id where w.pvp_wins > 0
    union all
    select 'hard'::text, w.user_id, p.nickname, w.hard_best, w.hard_at
      from public.war_profiles w join public.rank_profiles p on p.id = w.user_id where w.hard_best is not null
  ) r;

-- yokai_score_ranking (20261208030521_yokai.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.yokai_score_ranking as
  select w.user_id, p.nickname, w.total as score, cardinality(w.cleared) as maps, w.total_at as achieved_at,
    (row_number() over (order by w.total desc, w.total_at asc, w.user_id))::int as place,
    (count(*) over ())::int as total
  from public.yokai_profiles w join public.rank_profiles p on p.id = w.user_id
  where w.total > 0;

-- yokai_time_ranking (20261208030521_yokai.sql 그대로, 관리자 빼기: profiles → rank_profiles)
create or replace view public.yokai_time_ranking as
  select b.map, b.user_id, p.nickname, b.best_ticks as ticks, b.best_ticks_deaths as deaths, b.best_ticks_char as character,
    b.best_ticks_at as achieved_at,
    (row_number() over (partition by b.map order by b.best_ticks asc, b.best_ticks_at asc, b.user_id))::int as place,
    (count(*) over (partition by b.map))::int as total
  from public.yokai_best b join public.rank_profiles p on p.id = b.user_id
  where b.best_ticks is not null;

-- finger_stage_bests (132_admin_in_ranking.sql 그대로, 관리자 빼기: profiles → rank_profiles — 판마다 1위 기록)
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
      from public.finger_stages s join public.rank_profiles p on p.id = s.user_id
      order by s.stage_id, s.best_turns asc, s.best_at asc, s.user_id
    ) t;
end;
$$;

-- _ach_firsts (20261208035024_hive.sql 그대로, 관리자 빼기: 관리자는 0, 탱크 · 카지노 · 맞고의 1위 비교에서 관리자 기록을 뺀다)
create or replace function public._ach_firsts(p_user uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare
  n int := 0;
  b record;
  hit boolean;
begin
  if exists (select 1 from public.profiles where id = p_user and coalesce(is_admin, false)) then return 0; end if; -- 관리자는 랭킹에 없다
  for b in
    select * from (values
      ('race', 'select 1 from public.race_ranking where place = 1 and user_id = $1'),
      ('volleyball', 'select 1 from public.volleyball_ranking where place = 1 and user_id = $1'),
      ('survival', 'select 1 from public.survival_ranking where place = 1 and map_id = ''field'' and user_id = $1'),
      ('defense', 'select 1 from public.defense_stage_ranking where place = 1 and user_id = $1'),
      ('charge', 'select 1 from public.charge_stage_ranking where place = 1 and user_id = $1'),
      ('finger', 'select 1 from public.finger_stage_ranking where place = 1 and user_id = $1'),
      ('twelve', 'select 1 from public.twelve_level_ranking where place = 1 and user_id = $1'),
      ('village', 'select 1 from public.village_ranking where place = 1 and user_id = $1'),
      ('tower', 'select 1 from public.tower_ranking where place = 1 and user_id = $1'),
      ('card', 'select 1 from public.card_mastery_ranking where place = 1 and user_id = $1'),
      ('pang', 'select 1 from public.pang_ranking where place = 1 and user_id = $1'),
      ('nyang', 'select 1 from public.nyang_ranking where place = 1 and user_id = $1'),
      ('openvillage', 'select 1 from public.ov_ranking where place = 1 and user_id = $1'),
      ('wall', 'select 1 from public.wall_ranking where place = 1 and user_id = $1'),
      ('block', 'select 1 from public.block_ranking where place = 1 and user_id = $1'),
      ('box', 'select 1 from public.box_ranking where place = 1 and user_id = $1'),
      ('traffic', 'select 1 from public.traffic_ranking where place = 1 and user_id = $1'),
      ('swipe', 'select 1 from public.swipe_ranking where place = 1 and user_id = $1'),
      ('fruit', 'select 1 from public.fruit_ranking where place = 1 and user_id = $1'),
      ('ace', 'select 1 from public.ace_ranking where place = 1 and mode = ''arcade_normal'' and user_id = $1'),
      ('walk', 'select 1 from public.walk_ranking where place = 1 and mode = ''adventure'' and user_id = $1'),
      ('bubble', 'select 1 from public.bubble_solo_ranking where place = 1 and user_id = $1'),
      ('war', 'select 1 from public.war_ranking where place = 1 and mode = ''pvp'' and user_id = $1'),
      ('dungeon', 'select 1 from public.dungeon_solo_ranking where place = 1 and user_id = $1'),
      ('yokai', 'select 1 from public.yokai_score_ranking where place = 1 and user_id = $1'),
      ('dodge', 'select 1 from public.dodge_ranking where place = 1 and mode = ''league'' and user_id = $1'),
      ('siege', 'select 1 from public.siege_stage_ranking where place = 1 and user_id = $1'),
      ('hive', 'select 1 from public.hive_ranking where place = 1 and user_id = $1'),
      -- 탱크 승수: 로비와 같은 순서 (승수 → 승률, wallet.js tankWinRanking). 둘 다 같으면 함께 1등
      ('tank', 'select 1 from public.player_points m where m.user_id = $1 and m.wins > 0 and not exists (select 1 from public.player_points o
                join public.rank_profiles op on op.id = o.user_id
                where o.wins > m.wins or (o.wins = m.wins and o.wins::numeric / greatest(o.wins + o.losses, 1) > m.wins::numeric / greatest(m.wins + m.losses, 1)))'),
      ('tank', 'select 1 from public.target_scores where user_id = $1 and best > 0 and best = (select max(t.best) from public.target_scores t join public.rank_profiles tp on tp.id = t.user_id)'),
      ('casino', 'select 1 from public.wallets where user_id = $1 and chips > 10000 and chips = (select max(w.chips) from public.wallets w join public.rank_profiles wp on wp.id = w.user_id)'),
      ('matgo', 'select 1 from public.wallets where user_id = $1 and nyang > 10000 and nyang = (select max(w.nyang) from public.wallets w join public.rank_profiles wp on wp.id = w.user_id)')
    ) t(game, q)
  loop
    continue when public._game_closed(b.game);
    begin
      execute 'select exists (' || b.q || ')' into hit using p_user;
      if hit then n := n + 1; end if;
    exception when others then
      raise warning '_ach_firsts %: %', b.game, sqlerrm; -- 그 판을 못 읽으면 세지 않는다 (표 이름이 바뀌었으면 로그에 남는다)
    end;
  end loop;
  return n;
end $$;
revoke all on function public._ach_firsts(uuid) from public, anon, authenticated;

-- 시아탱크 랭킹: 기기가 player_points / target_scores 를 직접 읽던 것을 관리자 뺀 뷰로 (shared/wallet.js · games/tank/src/net/supabase.ts)
-- 예전 기록(user_id 없음, legacy_id 만)은 그대로 보인다
create or replace view public.tank_points_ranking as
  select pp.user_id, pp.legacy_id, pp.points, pp.wins, pp.losses, p.nickname
  from public.player_points pp left join public.profiles p on p.id = pp.user_id
  where pp.user_id is null or (p.id is not null and not coalesce(p.is_admin, false));
revoke all on public.tank_points_ranking from anon, authenticated;
grant select on public.tank_points_ranking to anon, authenticated;

create or replace view public.tank_target_ranking as
  select ts.user_id, ts.legacy_id, ts.best, p.nickname
  from public.target_scores ts left join public.profiles p on p.id = ts.user_id
  where ts.user_id is null or (p.id is not null and not coalesce(p.is_admin, false));
revoke all on public.tank_target_ranking from anon, authenticated;
grant select on public.tank_target_ranking to anon, authenticated;
