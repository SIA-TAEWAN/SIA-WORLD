-- 시아레이스 규칙 2 (2026-12-13): 달리기 실력이 기록에 드러나게 — 속도 단계(퍼펙트 콤보) + 출발 카운트다운.
--   규칙은 supabase/functions/_shared/race/ (sim.ts · constants.ts, RACE_RULES 1 → 2). 같은 누름이 다른 기록을 내므로 _race_rules() 도 2.
--   1. _race_rules() 1 → 2.
--   2. _race_const: min_ms 27000 → 22000 (속도 단계로 최고 6.2 m/s, 흠 없이 달리면 23초대가 나온다. 기기 MIN_VALID_MS),
--      count_ms 3000 새로 (카운트 3 · 2 · 1 길이). 나머지 값은 095 그대로. race_records 의 check 도 22000.
--   3. race_go: '준비' 뒤 1~3초 무작위 GO → 정확히 3초 뒤 GO (화면이 3 · 2 · 1 · 출발! 을 센다. 규칙의 출발 걸음은 그대로 GO 뒤 첫 걸음).
--   4. race_finish_verified: 고스트 jsonb 에 'rules' 를 적고, 그날 내 고스트가 옛 규칙이면 느려도 새 것으로 바꾼다.
--   4-1. 같은 함수: p_stats 가 없을 때의 하루 미션 빠른 완주 기준 33 · 30초 → 30 · 27초 (_shared/race/missions.ts FAST_MS · ROCKET_MS).
--        미션 표(_mission_const 'race' 의 pool: 아이디 · 통계 키 · 횟수)는 그대로라 다시 정의하지 않는다 — 초 기준은 TS(race-finish 가 센 p_stats)에만 있다.
--   5. race_ghost_top: 지금 규칙(_race_rules())으로 달린 고스트만 (옛 고스트는 새 규칙으로 다시 달리면 기록이 달라 기기가 버렸다 → AI 3명).
--   역대 · 오늘 · 주간 기록은 그대로 둔다: 규칙 2 가 더 빨라질 수 있는 규칙이라 옛 기록이 새 기록을 막지 않는다.
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   _race_rules()                ← 182_race_verify.sql
--   _race_const(text)            ← 095_race_ghost.sql (권한 회수는 098)
--   race_go(text)                ← 189_require_open.sql
--   race_finish_verified(… 9인자) ← 20261208071445_race_missions.sql
--   race_ghost_top(text)         ← 20261210133708_ranking_no_admin.sql

-- ---------- 1. 규칙 판본 ----------

create or replace function public._race_rules() returns int
language sql immutable as $$ select 2 $$;
revoke all on function public._race_rules() from public, anon, authenticated;

-- ---------- 2. 상수 ----------

create or replace function public._race_const(p_name text) returns int
language sql immutable as $$
  select case p_name
    when 'min_ms' then 22000        -- 이보다 빠른 기록은 없다 (규칙 2: 흠 없이 달리면 23초대)
    when 'max_ms' then 90000        -- 출발 90초 뒤에는 경기가 끝난다
    when 'early_ms' then 400        -- 기기 시계 오차: 기록이 (지금 - GO)보다 이만큼까지는 커도 된다
    when 'late_ms' then 6000        -- 도착 뒤 이 시간 안에 올려야 한다 (통신 지연)
    when 'lead_ms' then 1200        -- GO 요청부터 '준비'(카운트 시작) 표시까지 (모든 기기에 전달될 시간)
    when 'gap_ms' then 4000         -- 같은 방에서 다음 판을 열 수 있는 최소 간격
    when 'count_ms' then 3000       -- 카운트 3 · 2 · 1 의 길이: '준비' 뒤 이만큼에 GO
  end
$$;
revoke all on function public._race_const(text) from public, anon, authenticated;

alter table public.race_records drop constraint if exists race_records_best_ms_check;
alter table public.race_records add constraint race_records_best_ms_check check (best_ms >= 22000);

-- ---------- 3. GO 시각: 카운트 3초 ----------

-- race_go: 189_require_open.sql 그대로 + GO = '준비' + count_ms
create or replace function public.race_go(p_room_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int; last_at timestamptz; t timestamptz := clock_timestamp(); r_at timestamptz; g_at timestamptz;
begin
  perform public._require_open('race');
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid()) then raise exception 'need login'; end if;
  if p_room_key is null or p_room_key !~ '^[a-z0-9]{4,24}$' then raise exception 'bad room'; end if;
  -- 같은 방의 요청은 한 번에 하나씩
  perform pg_advisory_xact_lock(hashtext('race:' || p_room_key));
  -- 오래된 판 정리 (기록 올릴 시간이 지난 것)
  delete from public.race_rounds where created_at < t - interval '1 hour';
  -- 너무 자주 부르지 못하게: 같은 사람 기준 (방 기준이면 남이 다른 방의 GO를 계속 막을 수 있다)
  select max(created_at) into last_at from public.race_rounds where created_by = auth.uid();
  if last_at is not null and last_at > t - make_interval(secs => public._race_const('gap_ms') / 1000.0) then raise exception 'too soon'; end if;
  select max(round) into n from public.race_rounds where room_key = p_room_key;
  n := coalesce(n, 0) + 1;
  r_at := t + make_interval(secs => public._race_const('lead_ms') / 1000.0);
  -- 3 · 2 · 1 · 출발! 카운트: '준비'(r_at) 뒤 정확히 count_ms 에 GO (예전: 1~3초 무작위)
  g_at := r_at + make_interval(secs => public._race_const('count_ms') / 1000.0);
  insert into public.race_rounds (room_key, round, ready_at, go_at, created_by, created_at) values (p_room_key, n, r_at, g_at, auth.uid(), t);
  return jsonb_build_object(
    'round', n,
    'ready_at', round(extract(epoch from r_at) * 1000),
    'go_at', round(extract(epoch from g_at) * 1000),
    'now', round(extract(epoch from clock_timestamp()) * 1000));
end $$;

-- ---------- 4. 기록 남기기: 고스트에 규칙 판본 ----------

-- race_finish_verified: 20261208071445_race_missions.sql 그대로 + 고스트 'rules' + p_stats 없을 때의 빠른 완주 기준 30 · 27초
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
        jsonb_build_object('v', 1, 'rules', public._race_rules(), 'day', to_char(d, 'YYYY-MM-DD'), 'char', p_character, 'ms', p_time_ms,
          'presses', p_presses))
    on conflict (day, user_id) do update set
      ms = excluded.ms, character = excluded.character, ghost = excluded.ghost, created_at = now()
    -- 더 빠를 때, 또는 그날 내 고스트가 옛 규칙으로 달린 것일 때 (새 규칙으로는 다시 달릴 수 없다)
    where excluded.ms < g.ms or coalesce((g.ghost->>'rules')::int, 1) <> public._race_rules();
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
      'runs', 1, 'fast', case when p_time_ms <= 30000 then 1 else 0 end, 'rocket', case when p_time_ms <= 27000 then 1 else 0 end) end);
  end if;

  return jsonb_build_object('accepted', true, 'time_ms', p_time_ms, 'best_ms', rec.best_ms,
    'improved', old_best is null or p_time_ms < old_best, 'plays', rec.plays,
    'day', to_char(d, 'YYYY-MM-DD'), 'daily', res, 'ghost_saved', ghost_n > 0, 'missions', v_mis);
end $$;
revoke all on function public.race_finish_verified(uuid, text, int, text, text, int, jsonb, int, jsonb) from public, anon, authenticated;
grant execute on function public.race_finish_verified(uuid, text, int, text, text, int, jsonb, int, jsonb) to service_role;

-- ---------- 5. 고스트 읽기: 지금 규칙의 고스트만 ----------

-- race_ghost_top: 20261210133708_ranking_no_admin.sql 그대로 + 규칙 판본 거르기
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
    and coalesce((g.ghost->>'rules')::int, 1) = public._race_rules()
  left join public.race_ranking rr on rr.user_id = r.user_id
  order by r.rn
  limit 1;
  return res;
end $$;
