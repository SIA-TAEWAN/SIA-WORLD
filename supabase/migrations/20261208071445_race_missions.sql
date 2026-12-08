-- 시아레이스 하루 미션 (2026-12-08, 공용 틀 20261207085547_puzzle_missions_cleanup.sql: game_missions · _missions_of · _mission_add · mission_today)
--   표 = supabase/functions/_shared/race/missions.ts missionConst(MISSIONS). _mission_const 의 'race' 줄은 공용 마이그레이션이 더한다
--   (여기서는 정의하지 않는다. 그 줄이 생기기 전에는 미션을 건너뛴다).
--   race_finish_verified 에 인자 p_stats jsonb default null 이 늘어 옛 8인자 함수를 지운다
--   (배포는 SQL 이 먼저: 옛 Edge Function 이 이름 붙인 8개 인자로 불러도 새 함수가 받는다, 그때 통계는 기록 값으로만).
--   서버가 다시 달려 확인한 완주 판(race_finish_verified 에 온 판 모두)을 _mission_add('race') 로 센다. 결과에 missions.
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   race_finish_verified(uuid, text, int, text, text, int, jsonb, int) ← 182_race_verify.sql (→ 마지막 인자 p_stats jsonb 를 더한 9인자, 나머지는 그대로)

drop function if exists public.race_finish_verified(uuid, text, int, text, text, int, jsonb, int);
create or replace function public.race_finish_verified(
  p_user uuid, p_room_key text, p_round int, p_day text, p_character text, p_time_ms int, p_presses jsonb, p_rules int,
  p_stats jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  rd public.race_rounds;
  elapsed numeric;
  rec public.race_records;
  old_best int;
  go_day date;
  d date;
  n int;
  ghost_n int := 0;
  res jsonb;
  v_mis jsonb;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'need login'; end if;
  if p_rules is distinct from public._race_rules() then raise exception 'old rules'; end if;
  if p_room_key is null or p_room_key !~ '^daily[a-z0-9]{4,19}$' then raise exception 'not daily'; end if;
  perform public._check_character(p_user, p_character, 'race');
  if p_time_ms is null or p_time_ms < public._race_const('min_ms') or p_time_ms > public._race_const('max_ms') then raise exception 'bad time'; end if;
  if p_presses is null or jsonb_typeof(p_presses) <> 'array' or jsonb_array_length(p_presses) = 0 then raise exception 'bad log'; end if;

  select * into rd from public.race_rounds where room_key = p_room_key and round = p_round;
  if not found then raise exception 'no round'; end if;
  if rd.created_by <> p_user then raise exception 'not yours'; end if;

  -- GO 부터 지금까지 흐른 시간과 맞는가 (더 빠른 시계로 미리 계산해 보낼 수 없게)
  elapsed := extract(epoch from (clock_timestamp() - rd.go_at)) * 1000;
  if p_time_ms > elapsed + public._race_const('early_ms') or p_time_ms < elapsed - 120000 then raise exception 'bad time'; end if;

  -- 트랙 날짜 (083 race_daily_submit 과 같은 규칙)
  go_day := (rd.go_at at time zone 'Asia/Seoul')::date;
  begin
    d := coalesce(nullif(p_day, '')::date, go_day);
  exception when others then raise exception 'bad day';
  end;
  if d > go_day or d < go_day - 1 then raise exception 'bad day'; end if;
  if d = go_day - 1 and (rd.go_at at time zone 'Asia/Seoul')::time >= time '00:10' then raise exception 'bad day'; end if;

  -- 한 판에 한 번
  begin
    insert into public.race_runs (room_key, round, user_id, time_ms) values (p_room_key, p_round, p_user, p_time_ms);
  exception when unique_violation then raise exception 'already submitted';
  end;

  -- 역대 최고 기록 (072 race_submit 과 같다)
  select best_ms into old_best from public.race_records where user_id = p_user;
  insert into public.race_records as r (user_id, best_ms, best_at, character, plays)
  values (p_user, p_time_ms, now(), p_character, 1)
  on conflict (user_id) do update set
    plays = r.plays + 1,
    best_at = case when excluded.best_ms < r.best_ms then excluded.best_at else r.best_at end,
    character = case when excluded.best_ms < r.best_ms then excluded.character else r.character end,
    best_ms = least(r.best_ms, excluded.best_ms)
  returning * into rec;
  perform public._grant_sia_coin(p_user, 'race', p_room_key || ':' || p_round || ':' || extract(epoch from rd.created_at)::bigint);
  -- 고양이 구매 조건(30판): 완주 기록이 남은 판
  perform public._count_play(p_user, 'race');

  -- 그날 고스트 = 다시 달려 본 누름 그대로 (그날 내 고스트보다 빠를 때만 바꾼다).
  -- 주간 트리거(096 _race_weekly_on_daily)가 같은 기록의 고스트 캐릭터를 읽으므로 daily_day 를 적기 전에 넣는다
  if jsonb_array_length(p_presses) <= 200 then
    insert into public.race_ghosts as g (day, user_id, ms, character, ghost)
      values (d, p_user, p_time_ms, p_character,
        jsonb_build_object('v', 1, 'day', to_char(d, 'YYYY-MM-DD'), 'char', p_character, 'ms', p_time_ms, 'presses', p_presses))
    on conflict (day, user_id) do update set
      ms = excluded.ms, character = excluded.character, ghost = excluded.ghost, created_at = now()
    where excluded.ms < g.ms;
    get diagnostics ghost_n = row_count;
    delete from public.race_ghosts where day < public._daily_day() - 7;
  end if;

  -- 오늘의 도전 (096 주간 트리거가 이 update 로 돈다)
  update public.race_runs set daily_day = d
    where room_key = p_room_key and round = p_round and user_id = p_user;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'no run'; end if;
  res := public._daily_record(p_user, 'running', -p_time_ms::bigint, jsonb_build_object('ms', p_time_ms), p_room_key || ':' || p_round, d);

  -- 하루 미션: 다시 달려 확인한 완주 판. 통계는 race-finish 가 센 p_stats (없으면 — 함수가 아직 옛 판일 때 — 기록으로 셀 수 있는 것만).
  -- _mission_const('race') 줄이 아직 없으면(공용 마이그레이션 전) 건너뛴다 (_mission_add 가 'bad game' 으로 판 기록까지 막지 않게)
  if public._mission_const('race') is not null then
    v_mis := public._mission_add('race', p_user, case when jsonb_typeof(p_stats) = 'object' then p_stats else jsonb_build_object(
      'runs', 1, 'fast', case when p_time_ms <= 33000 then 1 else 0 end, 'rocket', case when p_time_ms <= 30000 then 1 else 0 end) end);
  end if;

  return jsonb_build_object('accepted', true, 'time_ms', p_time_ms, 'best_ms', rec.best_ms,
    'improved', old_best is null or p_time_ms < old_best, 'plays', rec.plays,
    'day', to_char(d, 'YYYY-MM-DD'), 'daily', res, 'ghost_saved', ghost_n > 0, 'missions', v_mis);
end $$;
revoke all on function public.race_finish_verified(uuid, text, int, text, text, int, jsonb, int, jsonb) from public, anon, authenticated;
grant execute on function public.race_finish_verified(uuid, text, int, text, text, int, jsonb, int, jsonb) to service_role;
