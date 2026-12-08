-- 시아돌격대 하루 미션 (2026-12-08, 공용 틀 20261207085547_puzzle_missions_cleanup.sql: game_missions · _missions_of · _mission_add · mission_today)
--   표 = supabase/functions/_shared/charge/missions.ts missionConst(MISSIONS). _mission_const 의 'charge' 줄은 공용 마이그레이션이 더한다
--   (여기서는 정의하지 않는다. 그 줄이 생기기 전에는 미션을 건너뛴다).
--   charge_finish_verified 에 인자 p_stats jsonb default null 이 늘어 옛 11인자 함수를 지운다
--   (배포는 SQL 이 먼저: 옛 Edge Function 이 이름 붙인 11개 인자로 불러도 새 함수가 받는다, 그때 통계는 여기 값으로만).
--   서버가 다시 돌려 확인한 판 모두(클리어 · 전멸 · 그만두기, 스테이지 · 끝없는 길 · 오늘의 길)를 _mission_add('charge') 로 센다.
--   결과의 result.missions (MissionView: 이번 판으로 받은 코인 gained · 깬 미션 newly).
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   charge_finish_verified(uuid, uuid, int, int, boolean, int, int, numeric, int, int, int) ← 183_charge_verify.sql
--   (→ 마지막 인자 p_stats jsonb 를 더한 12인자, 나머지는 그대로)

drop function if exists public.charge_finish_verified(uuid, uuid, int, int, boolean, int, int, numeric, int, int, int);
create or replace function public.charge_finish_verified(
  p_user uuid, p_run uuid, p_rules int, p_ticks int, p_cleared boolean, p_troops int, p_kills int, p_progress numeric, p_meters int, p_bosses int, p_crate int,
  p_stats jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := p_user;
  -- 183: 판 시간은 다시 돌린 틱 수로 (1초 60틱, 내림)
  p_time int := floor(p_ticks / 60.0);
  rn public.charge_runs;
  pr public.charge_profiles;
  st record;
  endless boolean;
  elapsed numeric;
  n_stars int := 0;
  old_stars int := 0;
  first boolean := false;
  best boolean := false;
  raw numeric := 0;
  crate numeric := 0;
  coin_mul numeric;
  leader_mul numeric;
  n_coins int;
  before_leaders text[];
  after_leaders text[];
  got_coin boolean := false;
  daily boolean;
  d_day date;
  d_out jsonb;
  v_mis jsonb;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into rn from public.charge_runs where id = p_run for update;
  if not found or rn.user_id <> me then raise exception 'no run'; end if;
  if rn.finished_at is not null then raise exception 'already finished'; end if;
  -- 183: 판을 시작할 때의 규칙 판본으로 다시 돌린 결과만 (규칙이 바뀌기 전에 시작한 판은 다시 하게)
  if p_rules is null or rn.rules is distinct from p_rules or p_rules <> public._charge_const('rules') then raise exception 'old rules'; end if;
  if p_ticks is null or p_ticks < 0 then raise exception 'bad result'; end if;
  daily := rn.mode = 'daily';
  -- 오늘의 길은 끝없는 길과 같은 검사·엽전 식을 쓴다
  endless := rn.mode in ('endless', 'daily');
  if p_time is null or p_cleared is null or p_troops is null or p_kills is null or p_progress is null or p_meters is null or p_bosses is null or p_crate is null then raise exception 'bad result'; end if;
  if p_time < 0 or p_time > (case when endless then public._charge_const('endless_max_time') else public._charge_const('max_time') end) then raise exception 'bad time'; end if;
  if p_troops < 0 or p_troops > public._charge_const('max_troops') or p_kills < 0 or p_crate < 0 or p_progress < 0 or p_progress > 1 or p_meters < 0 or p_bosses < 0 then raise exception 'bad result'; end if;
  if endless then
    if p_cleared then raise exception 'bad result'; end if;
    if p_meters > p_time * public._charge_const('run_speed') / public._charge_const('meter') + 5 then raise exception 'bad result'; end if;
    if p_bosses > floor(p_meters * public._charge_const('meter') / public._charge_const('endless_seg')) + 1 then raise exception 'bad result'; end if;
  elsif p_cleared and (p_time < public._charge_const('clear_min_time') or p_troops < 1) then raise exception 'bad result';
  end if;
  elapsed := extract(epoch from (now() - rn.started_at));
  if elapsed < p_time - public._charge_const('time_slack') then raise exception 'too early'; end if;
  if elapsed > public._charge_const('max_age') then raise exception 'too late'; end if;
  -- 107: 프로필 행 잠금을 겹침 검사 앞으로 — 같은 사람의 판 끝내기를 한 번에 하나씩 (두 판이 동시에 끝나 서로의 끝을 못 보고 둘 다 지나가지 않게)
  pr := public._charge_profile_row(me);
  -- 겹침: 두 판의 최소 판 시간이 실제로 겹칠 때만 (101).
  --   (가) 이 판보다 늦게 시작한 판: 이 판의 최소 판 시간(받은 시간 − time_slack, 'too early' 검사와 같은 값)이 그 판 시작을 넘김
  --   (나) 먼저 시작한 판: 그 판의 최소 판 시간(적힌 시간 − time_slack)이 이 판 시작을 넘김
  -- 먼저 시작한 판이 늦게 저장된 것(못 보낸 판을 다시 보냄)만으로는 겹침이 아니다
  if exists (
    select 1 from public.charge_runs o
    where o.user_id = me and o.id <> rn.id and o.finished_at is not null
      and (
        (o.started_at > rn.started_at
          and rn.started_at + make_interval(secs => p_time - public._charge_const('time_slack')) > o.started_at)
        or (o.started_at <= rn.started_at
          and o.started_at + make_interval(secs => coalesce(o.time, 0) - public._charge_const('time_slack')) > rn.started_at)
      )
  ) then raise exception 'overlap'; end if;

  before_leaders := public._charge_unlocked(me);
  -- 183: 엽전 강화도 판을 시작할 때의 값으로 (다시 돌린 강화와 같게. 판 도중 다른 탭에서 산 강화는 이 판에 안 든다)
  coin_mul := 1 + 0.05 * least(5, greatest(0, coalesce((rn.upgrades ->> 'coin')::int, 0)));
  select l.coin_mul into leader_mul from public._charge_leaders() l where l.id = rn.leader;
  leader_mul := coalesce(leader_mul, 1);

  if daily then
    raw := floor(p_meters / 20.0) + 5 * p_bosses;
    -- 끝없는 길 최고 기록(charge_endless)은 건드리지 않고, 그 판이 달린 코스의 날짜(daily_day) 순위에만 넣는다.
    -- 판마다 한 번만 끝낼 수 있으니(already finished) 같은 판이 두 번 들어가지 않는다.
    d_day := coalesce(rn.daily_day, (rn.started_at at time zone 'Asia/Seoul')::date);
    if p_meters > 0 and d_day >= public._daily_day() - 1 and d_day <= public._daily_day() then
      d_out := public._daily_record(me, 'charge', p_meters::bigint,
        jsonb_build_object('meters', p_meters, 'kills', p_kills, 'bosses', p_bosses, 'leader', rn.leader), p_run::text, d_day);
      best := coalesce((d_out ->> 'improved')::boolean, false);
    end if;
  elsif endless then
    raw := floor(p_meters / 20.0) + 5 * p_bosses;
    if p_meters > 0 and not exists (select 1 from public.charge_endless e where e.user_id = me and e.best_meters >= p_meters) then
      insert into public.charge_endless (user_id, best_meters, leader, achieved_at) values (me, p_meters, rn.leader, now())
      on conflict (user_id) do update set best_meters = excluded.best_meters, leader = excluded.leader, achieved_at = excluded.achieved_at;
      best := true;
    end if;
  else
    select * into st from public._charge_stages() t where t.stage_id = rn.stage_id;
    if not found then raise exception 'bad stage'; end if;
    crate := least(p_crate, round(st.crate_coins * 1.2));
    if p_cleared then
      n_stars := case when p_troops >= st.stars3 then 3 when p_troops >= st.stars2 then 2 else 1 end;
      select s.stars into old_stars from public.charge_stages s where s.user_id = me and s.stage_id = rn.stage_id;
      first := old_stars is null;
      old_stars := coalesce(old_stars, 0);
      raw := 15 + 5 * st.region + 5 * n_stars + (case when first then 20 + 10 * st.region else 0 end);
      insert into public.charge_stages (user_id, stage_id, stars, best_troops) values (me, rn.stage_id, n_stars, p_troops)
      on conflict (user_id, stage_id) do update set stars = greatest(public.charge_stages.stars, excluded.stars),
        best_troops = greatest(public.charge_stages.best_troops, excluded.best_troops);
      best := n_stars > old_stars;
    else
      raw := floor((15 + 5 * st.region) * 0.3 * least(1, greatest(0, p_progress)));
    end if;
  end if;

  n_coins := floor((raw + crate) * coin_mul * leader_mul);
  update public.charge_profiles set
    coins = coins + n_coins,
    total_stars = coalesce((select sum(s.stars) from public.charge_stages s where s.user_id = me), 0),
    cleared_stages = (select count(*) from public.charge_stages s where s.user_id = me),
    stars_updated_at = case when best and not endless then now() else stars_updated_at end,
    updated_at = now()
  where user_id = me;
  update public.charge_runs set finished_at = now(), time = p_time, cleared = p_cleared, troops = p_troops, kills = p_kills,
    meters = p_meters, bosses = p_bosses, coins_earned = n_coins, ticks = p_ticks where id = rn.id;
  after_leaders := public._charge_unlocked(me);
  -- 시아코인: 20초 넘게 한 판마다 1 (중복·15초·하루 한도는 _grant_sia_coin 안에서)
  if p_time >= public._charge_const('coin_min_time') then
    got_coin := public._grant_sia_coin(me, 'charge', p_run::text);
  end if;
  -- 하루 미션: 다시 돌려 확인한 판 모두 (스테이지 · 끝없는 길 · 오늘의 길, 그만두기도). 통계는 charge-finish 가 만든 p_stats
  -- (없으면 — 함수가 아직 옛 판일 때 — 여기 값으로만). _mission_const('charge') 줄이 아직 없으면(공용 마이그레이션 전) 건너뛴다
  if public._mission_const('charge') is not null then
    v_mis := public._mission_add('charge', me, case when jsonb_typeof(p_stats) = 'object' then p_stats else jsonb_build_object(
      'runs', case when p_cleared or p_ticks >= 1200 then 1 else 0 end,
      'clears', case when p_cleared then 1 else 0 end,
      'stars', n_stars, 'star3', case when n_stars >= 3 then 1 else 0 end,
      'kills', p_kills, 'far', case when endless then p_meters else 0 end) end);
  end if;
  return jsonb_build_object(
    'profile', public._charge_profile_json(me),
    'result', jsonb_build_object(
      'coins', n_coins, 'stars', n_stars, 'first', first, 'best', best, 'siaCoin', got_coin, 'daily', d_out, 'missions', v_mis,
      'newLeaders', to_jsonb(array(select x from unnest(after_leaders) x where not (x = any(before_leaders))))
    )
  );
end $$;
revoke all on function public.charge_finish_verified(uuid, uuid, int, int, boolean, int, int, numeric, int, int, int, jsonb) from public, anon, authenticated;
grant execute on function public.charge_finish_verified(uuid, uuid, int, int, boolean, int, int, numeric, int, int, int, jsonb) to service_role;
