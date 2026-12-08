-- 시아요괴행 하루 미션 (2026-12-08, 20261207085547_puzzle_missions_cleanup.sql 의 game_missions 틀)
--
-- 판 끝(yokai_finish_verified, 깸 · 실패 · 포기 모두 — 서버가 다시 돌려 확인한 판)에서 _mission_add('yokai', p_user, 통계).
-- 통계는 yokai-finish 가 입력 기록을 다시 돌린 결과로 만든 새 인자 p_stats (supabase/functions/_shared/yokai/missions.ts missionStats:
--   runs(10초 넘게 · 깬 판) · clears · kills · treasure · bosses · nodeath · time(초) · score(깬 판 점수, 최댓값)).
-- p_stats 가 없으면 (옛 Edge Function) 결과 · 틱 · 죽은 수로만. 결과에 missions 를 더한다 (안 센 판은 null).
-- _mission_const('yokai') 줄은 공용 마이그레이션이 더한다 — 그 전에는 미션을 건너뛴다.
-- yokai_finish_verified 는 인자 p_stats jsonb default null 이 늘어 옛 8인자 함수를 지운다
-- (배포는 SQL 이 먼저: 옛 Edge Function 이 8개 이름으로 불러도 새 함수가 받는다).
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   yokai_finish_verified(uuid, uuid, text, int, int, int, jsonb, text) ← 20261208030521_yokai.sql (지우고 jsonb 인자 하나 더한 9인자로)

drop function if exists public.yokai_finish_verified(uuid, uuid, text, int, int, int, jsonb, text);
create or replace function public.yokai_finish_verified(p_user uuid, p_run uuid, p_result text, p_ticks int, p_deaths int, p_score int,
  p_codex jsonb, p_log text, p_stats jsonb default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._yokai_const(); ru public.yokai_runs; r public.yokai_profiles; b public.yokai_best;
  sc int; new_time boolean := false; new_score boolean := false; new_clear boolean := false; unlock text; tot int; got boolean := false;
  v_mis jsonb := null;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'no run'; end if;
  if p_result is null or p_result not in ('clear', 'fail') or p_ticks is null or p_ticks < 0 or p_deaths is null or p_deaths < 0
     or p_score is null or p_score < 0 or (p_result = 'clear' and p_ticks < 1) then
    raise exception 'bad result';
  end if;
  perform public._yokai_row(p_user);
  -- 진행 줄을 잠근다 (같은 사람의 기록은 하나씩)
  select * into r from public.yokai_profiles where user_id = p_user for update;
  select * into ru from public.yokai_runs where id = p_run and user_id = p_user for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
  if extract(epoch from (now() - ru.started_at)) < p_ticks::numeric / (k->>'tickHz')::int * (k->>'realRatio')::numeric - (k->>'slackSec')::numeric then
    raise exception 'too fast';
  end if;
  sc := least(p_score, (k->'maxScore'->>(ru.map - 1))::int);

  update public.yokai_runs set finished_at = now(), result = p_result, ticks = p_ticks, deaths = p_deaths, score = sc,
    log = left(p_log, 600000) where id = ru.id;

  if p_result = 'clear' then
    new_clear := not (ru.map = any(r.cleared));
    insert into public.yokai_best (user_id, map) values (p_user, ru.map) on conflict (user_id, map) do nothing;
    select * into b from public.yokai_best where user_id = p_user and map = ru.map for update;
    new_time := b.best_ticks is null or p_ticks < b.best_ticks;
    new_score := sc > b.best_score;
    update public.yokai_best set
      best_ticks = case when new_time then p_ticks else best_ticks end,
      best_ticks_char = case when new_time then ru.character else best_ticks_char end,
      best_ticks_deaths = case when new_time then p_deaths else best_ticks_deaths end,
      best_ticks_at = case when new_time then now() else best_ticks_at end,
      best_score = case when new_score then sc else best_score end,
      best_score_at = case when new_score then now() else best_score_at end
    where user_id = p_user and map = ru.map;
    select coalesce(sum(best_score), 0)::int into tot from public.yokai_best where user_id = p_user;
    if new_clear and ru.map <= 8 then unlock := (public._yokai_zodiac())[ru.map + 4]; end if;
    update public.yokai_profiles set
      cleared = case when new_clear then array(select distinct x from unnest(cleared || ru.map) x order by x) else cleared end,
      total = tot, total_at = case when tot > total then now() else total_at end
    where user_id = p_user;
  end if;
  update public.yokai_profiles set codex = public._yokai_codex_merge(codex, p_codex), plays = plays + 1, updated_at = now()
    where user_id = p_user;

  -- 해피코인: 15초 이상인 판마다 1개 (못 주면 밀린 판 하나), 짧은 판은 '한 판' 표시만
  if p_ticks >= (k->>'coinTicks')::int then
    got := public._grant_sia_coin(p_user, 'yokai', 'run:' || ru.id::text);
    if not got then perform public._yokai_pay_owed(p_user); end if;
  else
    perform public._mark_play(p_user, 'yokai', 'run:' || ru.id::text);
  end if;

  -- 하루 미션: yokai-finish 가 다시 돌려 센 판 통계 (없으면 — 함수가 아직 옛 판일 때 — 결과 · 틱 · 죽은 수로만).
  -- _mission_const('yokai') 줄이 아직 없으면(공용 마이그레이션 전) 건너뛴다 (_mission_add 가 'bad game' 을 내지 않게). 지갑 값을 읽기 전에
  if public._mission_const('yokai') is not null then
    v_mis := public._mission_add('yokai', p_user, case when jsonb_typeof(p_stats) = 'object' then p_stats
      else jsonb_build_object('runs', case when p_result = 'clear' or p_ticks >= 600 then 1 else 0 end, 'clears', case when p_result = 'clear' then 1 else 0 end,
        'nodeath', case when p_result = 'clear' and p_deaths = 0 then 1 else 0 end, 'time', p_ticks / 60, 'score', case when p_result = 'clear' then sc else 0 end) end);
  end if;

  select * into r from public.yokai_profiles where user_id = p_user;
  select * into b from public.yokai_best where user_id = p_user and map = ru.map;
  return jsonb_build_object('verified', true, 'result', p_result, 'map', ru.map, 'ticks', p_ticks, 'deaths', p_deaths, 'score', sc,
    'newBestTime', new_time, 'newBestScore', new_score, 'bestTicks', b.best_ticks, 'bestScore', coalesce(b.best_score, 0),
    'unlocked', unlock, 'cleared', to_jsonb(r.cleared), 'newClear', new_clear, 'total', r.total, 'coin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'missions', v_mis) || public._yokai_ranks(p_user, ru.map);
end $$;
revoke all on function public.yokai_finish_verified(uuid, uuid, text, int, int, int, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.yokai_finish_verified(uuid, uuid, text, int, int, int, jsonb, text, jsonb) to service_role;
