-- 시아에이스: 오늘의 도전 + 하루 미션 (2026-12-08)
--
-- 1) 오늘의 도전 (블록 · 스와이프 · 과일 20261207020549_daily_more_games.sql 과 같은 틀)
--    오늘의 판 = 끝없는 모드 · 보통 · 그날의 기체 · 그날 모두 같은 씨앗 _daily_seed('ace', 날짜). 해금이 없어도 할 수 있다 (끝없는 모드 · 기체 잠금 무시).
--    그날의 기체 = _ace_daily_ship(날짜): 고양이호를 뺀 12기체에서 _block_fnv('ace:<날짜>:pick') 번째
--      (_shared/ace/missions.ts dailyShip = shared/daily.js dailyPick(목록, 'ace', 날짜) 와 같다 — games/ace/tests/missions.test.ts 가 확인).
--      ace_daily_today() → { day, ship, best, place, total }           (메뉴 카드. best = 오늘 내 최고, 없으면 null)
--      ace_daily_start() → { run, seed, rules, day, ship, best }        (_require_open('ace') 가 맨 앞)
--    판은 보통 판과 같은 ace_runs 줄에 daily = 오늘 날짜를 적고, ace-finish(그대로)가 다시 돌린다.
--    ace_finish_verified 의 판 끝(final, 싸우는 중에 그만둔 판 빼고)에서 오늘의 판은 기록(ace_records) · 판 수(plays) · 랭킹을 건드리지 않고
--    _daily_record(p_user, 'ace', 점수, { sec, kills }, 판 id, 날짜) 로만 남긴다 (하루에 몇 번이든, 그날 가장 높은 점수).
--    해피코인은 보통 판과 같다 (15초 넘은 판 1개). 결과에 daily: { day, best, place, total, improved, late } 를 더한다.
--
-- 2) 하루 미션 (20261207085547_puzzle_missions_cleanup.sql 의 game_missions 틀): 판 끝 조각에서 _mission_add('ace', p_user, 통계).
--    통계는 ace-finish 가 판 전체를 다시 돌린 결과로 만든 새 인자 p_stats (_shared/ace/missions.ts missionStats:
--    runs · kills · bosses · clears · total · score(최댓값) · time). 싸우는 중에 그만둔 판은 세지 않는다 (기록 · 해피코인과 같다). 오늘의 판도 센다.
--    p_stats 가 없으면 (옛 Edge Function) 결과의 점수 · 격추 · 시간으로만. 결과에 missions 를 더한다 (안 센 판은 null).
--    ace_finish_verified 는 인자 p_stats jsonb default null 이 늘어 옛 8인자 함수를 지운다
--    (배포는 SQL 이 먼저: 옛 Edge Function 이 8개 이름으로 불러도 새 함수가 받는다).
--    _mission_const('ace') · _daily_games() 의 'ace' 는 공용 마이그레이션이 더한다.
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   ace_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb) ← 180_ace_verify.sql (지우고 jsonb 인자 하나 더한 9인자로)
-- 새 함수: _ace_daily_ship(date) · ace_daily_today() · ace_daily_start()

alter table public.ace_runs add column if not exists daily date;

-- 그날의 기체 (_shared/ace/missions.ts DAILY_SHIPS · dailyShip 과 같다)
create or replace function public._ace_daily_ship(p_day date) returns text
language sql stable set search_path = public as $$
  select (array['rat','ox','dragon','tiger','rabbit','snake','horse','sheep','monkey','rooster','dog','pig'])[
    1 + (public._block_fnv('ace:' || to_char(p_day, 'YYYY-MM-DD') || ':pick') % 12)::int]
$$;
revoke all on function public._ace_daily_ship(date) from public, anon, authenticated;

-- 메뉴 카드: 오늘의 기체 · 내 최고 · 순위
create or replace function public.ace_daily_today() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); d date := public._daily_day();
begin
  if me is null then raise exception 'need login'; end if;
  return public._daily_place('ace', d, me) || jsonb_build_object('day', to_char(d, 'YYYY-MM-DD'), 'ship', public._ace_daily_ship(d));
end $$;
revoke all on function public.ace_daily_today() from public, anon;
grant execute on function public.ace_daily_today() to authenticated;

create or replace function public.ace_daily_start() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; d date := public._daily_day(); sd bigint := public._daily_seed('ace', public._daily_day());
  sh text := public._ace_daily_ship(public._daily_day());
begin
  perform public._require_open('ace');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ace_row(me);
  -- 오래된 판 정리 (ace_start 와 같다)
  delete from public.ace_runs where user_id = me
    and ((finished_at is null and started_at < now() - interval '1 day') or started_at < now() - interval '14 days');
  insert into public.ace_runs (user_id, mode, difficulty, ship, first_stage, stage_at, seed, rules, daily)
    values (me, 'endless', 'normal', sh, 1, 1, sd, public._ace_rules(), d)
    returning ace_runs.id into rid;
  return jsonb_build_object('run', rid, 'seed', sd, 'rules', public._ace_rules(), 'day', to_char(d, 'YYYY-MM-DD'), 'ship', sh,
    'best', (select score from public.daily_scores where game = 'ace' and day = d and user_id = me));
end $$;
revoke all on function public.ace_daily_start() from public, anon;
grant execute on function public.ace_daily_start() to authenticated;

-- 180 그대로 + 인자 p_stats + 오늘의 도전 갈래 + 하루 미션 (판 끝, 싸우는 중 그만둔 판 빼고, 지갑 값을 읽기 전에)
drop function if exists public.ace_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb);
create or replace function public.ace_finish_verified(p_user uuid, p_run uuid, p_seq int, p_ticks int, p_state jsonb, p_log text, p_final boolean, p_result jsonb,
  p_stats jsonb default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._ace_verify_const(); ru public.ace_runs; r public.ace_profiles;
  v_score int; v_rank int; v_kills int; v_sec int; v_stage int; v_cleared int; v_done boolean; v_playing boolean;
  newly jsonb := null; rmode text := null; val int := null; got boolean := false; best int := 0; old int;
  v_daily jsonb := null; rec jsonb; v_mis jsonb := null;
begin
  select * into ru from public.ace_runs where id = p_run for update;
  if ru.id is null or ru.user_id <> p_user then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.rules is distinct from public._ace_rules() then raise exception 'old rules'; end if;
  if p_seq is null or p_seq <> ru.seq then raise exception 'stale seq'; end if;
  if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
  if p_ticks is null or p_ticks < ru.ticks or p_ticks > ru.ticks + (k->>'chunkTicks')::int then raise exception 'bad result'; end if;
  -- 게임 시간이 실제로 지난 시간보다 길 수 없다
  if p_ticks::numeric / 60 > extract(epoch from (now() - ru.started_at)) + (k->>'timeSlack')::int then raise exception 'too fast'; end if;
  if p_result is null or jsonb_typeof(p_result) <> 'object' or p_result->>'mode' is distinct from ru.mode then raise exception 'bad result'; end if;

  v_score := least(greatest(coalesce((p_result->>'score')::bigint, 0), 0), 2000000000);
  v_rank := least(greatest(coalesce((p_result->>'rankScore')::bigint, 0), 0), 2000000000);
  v_kills := least(greatest(coalesce((p_result->>'kills')::bigint, 0), 0), 2000000000);
  v_sec := least(greatest(coalesce((p_result->>'seconds')::bigint, 0), 0), 2000000000);
  v_stage := least(greatest(coalesce((p_result->>'stage')::int, 0), 0), 12);
  v_cleared := least(greatest(coalesce((p_result->>'cleared')::int, 0), 0), 12);
  v_done := coalesce((p_result->>'done')::boolean, false);
  v_playing := coalesce((p_result->>'playing')::boolean, false);

  -- 아케이드: 깬 스테이지 → 기체 해금 (121 ace_clear 와 같다)
  if ru.mode = 'arcade' and v_cleared >= ru.first_stage then
    r := public._ace_row(p_user);
    select * into r from public.ace_profiles where user_id = p_user for update;
    if v_cleared > r.cleared then
      -- 다시 보낸 조각이 클리어 둘 이상을 묶어 와도 그 사이 기체를 모두 알린다
      newly := (select jsonb_agg(s order by i) from unnest(array['tiger','rabbit','snake','horse','sheep','monkey','rooster','dog','pig']) with ordinality as t(s, i) where i > r.cleared and i <= v_cleared);
      update public.ace_profiles set cleared = v_cleared, all_clear = all_clear or v_cleared >= 12, updated_at = now() where user_id = p_user;
    elsif v_cleared >= 12 and not r.all_clear then
      update public.ace_profiles set all_clear = true, updated_at = now() where user_id = p_user;
    end if;
  end if;

  update public.ace_runs set seq = seq + 1, ticks = p_ticks, state = case when p_final then null else p_state end, result = p_result,
    stage_at = case when ru.mode = 'arcade' then greatest(stage_at, v_cleared + 1) else stage_at end,
    finished_at = case when p_final then now() end,
    score = case when p_final then v_score else score end, rank_score = case when p_final then v_rank else rank_score end,
    kills = case when p_final then v_kills else kills end, seconds = case when p_final then v_sec else seconds end
  where id = ru.id;
  insert into public.ace_run_logs (run_id, seq, log) values (ru.id, p_seq, left(coalesce(p_log, ''), 1000000)) on conflict (run_id, seq) do nothing;

  -- 판 끝: 기록 · 시아코인 (싸우는 중에 그만둔 판은 없음)
  if p_final and not v_playing then
    if ru.daily is not null then
      -- 오늘의 도전: 시작한 날의 순위에만 (어제 시작해 자정을 넘긴 판까지. 그보다 오래된 판은 기록하지 않는다). 모드 기록 · 판 수 · 랭킹은 그대로
      if ru.daily >= public._daily_day() - 1 then
        rec := public._daily_record(p_user, 'ace', v_score, jsonb_build_object('sec', v_sec, 'kills', v_kills), ru.id::text, ru.daily);
        v_daily := public._daily_place('ace', ru.daily, p_user) || jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'),
          'improved', coalesce((rec->>'improved')::boolean, false), 'late', coalesce((rec->>'late')::boolean, false));
      else
        v_daily := jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'), 'late', true, 'improved', false);
      end if;
    else
      perform public._ace_row(p_user);
      update public.ace_profiles set plays = plays + 1, updated_at = now() where user_id = p_user;
      if ru.mode = 'arcade' then rmode := 'arcade_' || ru.difficulty; val := v_rank;
      elsif ru.mode = 'rush' then if v_done then rmode := 'rush'; val := v_sec; end if;
      else rmode := 'endless'; val := v_sec;
      end if;
      if rmode is not null and val > 0 then
        select value into old from public.ace_records where user_id = p_user and mode = rmode for update;
        if old is null then
          insert into public.ace_records (user_id, mode, value, ship, stage) values (p_user, rmode, val, ru.ship, v_stage);
        elsif (rmode = 'rush' and val < old) or (rmode <> 'rush' and val > old) then
          update public.ace_records set value = val, ship = ru.ship, stage = v_stage, achieved_at = now() where user_id = p_user and mode = rmode;
        end if;
        best := coalesce((select value from public.ace_records where user_id = p_user and mode = rmode), 0);
      end if;
    end if;
    if p_ticks >= (k->>'coinMinSec')::int * 60 then got := public._grant_sia_coin(p_user, 'ace', 'run:' || ru.id::text); end if;
    -- 하루 미션: ace-finish 가 판 전체를 다시 돌려 센 통계 (없으면 — 함수가 아직 옛 판일 때 — 결과의 점수 · 격추 · 시간으로만)
    v_mis := public._mission_add('ace', p_user, case when jsonb_typeof(p_stats) = 'object' then p_stats
      else jsonb_build_object('runs', 1, 'kills', v_kills, 'total', v_score, 'score', v_score, 'time', v_sec) end);
  end if;

  return jsonb_build_object('seq', p_seq + 1, 'final', coalesce(p_final, false), 'cleared', (select cleared from public.ace_profiles where user_id = p_user),
    'unlocked', coalesce(newly, '[]'::jsonb), 'gotCoin', got, 'best', best,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'daily', v_daily, 'missions', v_mis);
end $$;
revoke all on function public.ace_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.ace_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb, jsonb) to service_role;
