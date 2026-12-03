-- 182: 시아레이스 기록을 서버가 다시 달려 본다 ("끝에 다시 돌려 보기", 시아블록 122 · 시아산책 152 와 같은 틀)
--   까닭: race_submit(최신 정의 072_cat_versus.sql)은 기기가 보낸 기록(ms)을 GO 뒤 흐른 시간과만 맞춰 보고 받았다.
--         race_go 뒤 27초 기다렸다 27000 을 보내면 역대 · 오늘의 도전 · 주간 1위가 되었다.
--   이제: 기기는 한 판 동안 실제로 들어간 누름 [걸음 번호, 0 출발 · 1 점프 · 2 슬라이딩] 을 적어 두었다가 도착하면
--         Edge Function race-finish 로 보낸다. 함수는 그날 트랙(supabase/functions/_shared/race/daily.ts)에서 같은 계산
--         (_shared/race/sim.ts, 고정 걸음 1/120초)으로 처음부터 다시 달려 도착 기록을 정하고, 아래 race_finish_verified
--         (service_role 만)로 남긴다. 한 번에 예전 세 단계(race_submit → race_daily_submit → race_ghost_submit)를 한다:
--           · race_runs (한 판에 한 번) · race_records (역대 최고) · 시아코인 · 고양이 판 수 (_count_play)
--           · 그날 고스트 = 다시 달려 본 그 누름 기록 그대로 (200개 이하일 때, 그날 내 고스트보다 빠를 때만)
--           · race_runs.daily_day (096 의 주간 트리거) · _daily_record (오늘의 도전)
--   그대로인 것: race_go(030) · _race_const(095) · 표 · 뷰 · 트리거 · 고스트 읽기(race_ghost_top) · 주간 랭킹.
--   막는 것: race_submit · race_daily_submit · race_ghost_submit 를 anon · authenticated 가 못 부르게 (지우지는 않는다).
--   규칙 판본: _race_rules() = _shared/race/verify.ts 의 RACE_RULES. 같은 누름이 다른 기록을 내게 규칙을 바꾸면 둘 다 올린다.

-- ---------- 1. 규칙 판본 ----------

create or replace function public._race_rules() returns int
language sql immutable as $$ select 1 $$;
revoke all on function public._race_rules() from public, anon, authenticated;

-- ---------- 2. 다시 달려 본 기록 남기기 (race-finish 만 부른다) ----------

-- p_day: 기기가 트랙을 만든 날짜 'YYYY-MM-DD' (race-finish 가 그날 트랙으로 다시 달렸다).
--        GO 한 날만 받는다. 자정을 넘겨 출발한 판을 위해, GO 가 한국 시간 자정 뒤 10분 안이면 그 전날도 받는다 (083 과 같은 규칙).
-- p_presses: 다시 달려 본 누름 기록 (형식은 race-finish 가 이미 검사했다). 200개 이하이면 그날 고스트로 남긴다.
-- 시간 검사: 기록이 GO 뒤 흐른 시간 + early_ms 보다 길면 안 된다 (아직 달릴 수 없었던 기록).
--            늦게 오는 것은 예전(6초)보다 넉넉히 2분까지 — 기록 자체를 다시 달려 보므로 늦어도 속일 것이 없고,
--            Edge Function 한 번 더 거치는 시간 · 다시 보내기 때문에 정상 기록을 버리지 않게.
-- → { accepted, time_ms, best_ms, improved, plays, day, daily: _daily_record 결과, ghost_saved }
create or replace function public.race_finish_verified(
  p_user uuid, p_room_key text, p_round int, p_day text, p_character text, p_time_ms int, p_presses jsonb, p_rules int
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

  return jsonb_build_object('accepted', true, 'time_ms', p_time_ms, 'best_ms', rec.best_ms,
    'improved', old_best is null or p_time_ms < old_best, 'plays', rec.plays,
    'day', to_char(d, 'YYYY-MM-DD'), 'daily', res, 'ghost_saved', ghost_n > 0);
end $$;
revoke all on function public.race_finish_verified(uuid, text, int, text, text, int, jsonb, int) from public, anon, authenticated;
grant execute on function public.race_finish_verified(uuid, text, int, text, text, int, jsonb, int) to service_role;

-- ---------- 3. 기기가 기록을 그대로 보내던 길을 막는다 ----------

revoke all on function public.race_submit(text, int, int, text) from public, anon, authenticated;
revoke all on function public.race_daily_submit(text, int, text) from public, anon, authenticated;
revoke all on function public.race_ghost_submit(text, int, jsonb) from public, anon, authenticated;
