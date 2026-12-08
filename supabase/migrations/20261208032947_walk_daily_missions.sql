-- 시아산책: 오늘의 도전 + 하루 미션 (2026-12-08)
--
-- 1) 오늘의 도전 (블록 · 스와이프 · 과일 20261207020549_daily_more_games.sql 과 같은 틀)
--    오늘의 길 = 끝없는 산책을 그날(한국 날짜) 모두 같은 씨앗 _daily_seed('walk', 날짜)로. 하루에 몇 번이든, 그날 가장 먼 거리 하나가 순위에.
--    누구나 (36판을 안 깼어도), 목숨을 쓰지 않는다. 캐릭터는 보통 판처럼 내가 쓸 수 있는 친구만 (_check_character + 띠 잠금).
--      walk_daily_start(p_character text default 'rat', p_rules int default null)
--        → { run, stage: null, seed, day, best(오늘 내 최고 m, 없으면 null), lives, nextLife }
--        _require_open('walk') 가 맨 앞, p_rules 가 서버 규칙 판과 다르면 'old rules' (walk_start 와 같다).
--        walk_runs 줄에 daily = 오늘 날짜를 적는다 → walk-finish(바뀌지 않음, stage null = 끝없는 모드로 다시 돌린다) → walk_finish_verified.
--    점수 = 간 거리(m) (끝없는 산책의 점수와 같다, 클수록 좋음). detail { m, sec }.
--    오늘의 판은 끝없는 산책 최고 거리 · 주간 기록 · 랭킹 · 목숨을 건드리지 않고 _daily_record 로만 남긴다.
--    해피코인은 보통 판과 같다 (끝난 판마다 1개, 15초 · 하루 100개 제한 그대로, 못 준 것은 _walk_pay_owed).
--    결과에 daily: { day, best, place, total, improved, late } (late = 그날 1위 정산이 끝나 기록하지 않음).
--
-- 2) 하루 미션 (공용 틀 20261207085547_puzzle_missions_cleanup.sql: game_missions · _missions_of · _mission_add · mission_today)
--    표 = supabase/functions/_shared/walk/missions.ts missionConst(MISSIONS). _mission_const 의 'walk' 줄과 _daily_games() 의 'walk' 는
--    공용 마이그레이션이 더한다 (여기서는 정의하지 않는다).
--    walk_finish_verified 에 인자 p_stats jsonb default null 이 늘어 옛 8인자 함수를 지운다
--    (배포는 SQL 이 먼저: 옛 Edge Function 이 8개 이름으로 불러도 새 함수가 받는다, 그때 통계는 여기 값으로만).
--    서버가 다시 돌려 확인한 판(walk_finish_verified 에 온 판 모두: 깸 · 실패 · 포기 · 끝없는 산책 · 오늘의 도전)을 _mission_add('walk') 로 센다.
--    결과에 missions (MissionView: 이번 판으로 받은 코인 gained · 깬 미션 newly).
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   walk_finish_verified(uuid, uuid, text, int, int, int, int, text) ← 152_walk.sql  (→ 마지막 인자 p_stats jsonb 를 더한 9인자)
-- 새 함수: walk_daily_start(text, int)
-- 표: walk_runs.daily date 열 추가

alter table public.walk_runs add column if not exists daily date;

-- ---------- 오늘의 도전 시작 ----------

create or replace function public.walk_daily_start(p_character text default 'rat', p_rules int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.walk_profiles; adm boolean; lv record; rid uuid;
  k jsonb := public._walk_const(); d date := public._daily_day(); sd bigint := public._daily_seed('walk', public._daily_day());
begin
  perform public._require_open('walk');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- 이 탭의 규칙 판이 서버와 다르면 거절 (끝을 보내면 walk-finish 가 'old rules' 로 버린다)
  if p_rules is not null and p_rules <> (k->>'rules')::int then raise exception 'old rules'; end if;
  perform public._check_character(me, p_character, 'walk');
  r := public._walk_row(me);
  adm := public._walk_is_admin(me);
  if not adm and p_character = any(public._walk_zodiac()) and not (p_character = any(public._walk_unlocked(r.cleared, false))) then
    raise exception 'locked character';
  end if;
  -- 목숨은 쓰지 않는다 (지금 목숨만 알려 준다)
  select * into lv from public._walk_refill(me);
  perform public._walk_pay_owed(me);
  -- 끝을 보내지 않은 오래된 판 정리
  delete from public.walk_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  insert into public.walk_runs (user_id, stage, seed, character, daily) values (me, null, sd, p_character, d) returning walk_runs.id into rid;
  update public.walk_profiles set character = p_character, updated_at = now() where user_id = me;
  return jsonb_build_object('run', rid, 'stage', null, 'seed', sd, 'day', to_char(d, 'YYYY-MM-DD'),
    'best', (select score from public.daily_scores where game = 'walk' and day = d and user_id = me),
    'lives', lv.o_lives, 'nextLife', lv.o_next);
end $$;
revoke all on function public.walk_daily_start(text, int) from public, anon;
grant execute on function public.walk_daily_start(text, int) to authenticated;

-- ---------- 끝 (walk-finish 만) ----------

-- 152 그대로 + 오늘의 도전 갈래 (ru.daily) + 하루 미션 (_mission_add('walk'), 지갑 값을 읽기 전에) + 결과에 daily · missions.
-- 옛 8인자 함수는 지운다 (이름 붙인 8개 인자로 부르면 새 함수가 받는다: p_stats 는 null)
drop function if exists public.walk_finish_verified(uuid, uuid, text, int, int, int, int, text);
create or replace function public.walk_finish_verified(p_user uuid, p_run uuid, p_result text, p_score int, p_stars int, p_ticks int, p_distance int, p_log text,
  p_stats jsonb default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._walk_const(); mx int := (k->>'livesMax')::int; ru public.walk_runs; r public.walk_profiles; lv record;
  key text; prev int; nb jsonb; ns jsonb; tot int; cl int; regs0 int; regs1 int; unlock text; back boolean := false; newrec boolean := false;
  wk date := public._walk_week(); wr public.walk_weekly; wbest jsonb; wtot int; got boolean; adm boolean;
  v_daily jsonb; rec jsonb; v_mis jsonb;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'no run'; end if;
  if p_result is null or p_result not in ('clear', 'fail') or p_ticks is null or p_ticks < 0 or p_score is null or p_score < 0
     or p_score > (k->>'maxScore')::int or p_stars is null or p_stars < 0 or p_stars > 3 or p_distance is null or p_distance < 0 then
    raise exception 'bad result';
  end if;
  perform public._walk_row(p_user);
  select * into lv from public._walk_refill(p_user);   -- 진행 줄을 잠근다 (같은 사람의 기록은 하나씩)
  select * into ru from public.walk_runs where id = p_run and user_id = p_user for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
  if extract(epoch from (now() - ru.started_at)) < p_ticks * (k->>'secPerTick')::numeric then raise exception 'too fast'; end if;
  if ru.stage is null then
    -- 끝없는 모드(오늘의 도전도)는 늘 '걸려서 끝' (실패), 점수 = 거리
    if p_result <> 'fail' or p_score <> p_distance or p_distance * 4 > p_ticks or p_stars <> 0 then raise exception 'bad result'; end if;
  elsif p_result = 'clear' then
    if p_stars < 1 or p_distance <> 0 then raise exception 'bad result'; end if;
  elsif p_score <> 0 or p_stars <> 0 or p_distance <> 0 then
    raise exception 'bad result';
  end if;

  update public.walk_runs set finished_at = now(), result = p_result, score = p_score, stars = p_stars, ticks = p_ticks,
    distance = p_distance, log = left(p_log, 300000) where id = ru.id;
  select * into r from public.walk_profiles where user_id = p_user;
  adm := public._walk_is_admin(p_user);
  nb := r.best; ns := r.stars; tot := r.total; cl := r.cleared;
  regs0 := r.cleared / 3;
  select * into wr from public.walk_weekly where week = wk and user_id = p_user;

  if ru.daily is not null then
    -- 오늘의 도전: 시작한 날의 순위에만 (어제 시작해 자정을 넘긴 판까지. 그보다 오래된 판은 기록하지 않는다).
    -- 끝없는 산책 최고 거리 · 주간 기록 · 랭킹은 그대로
    update public.walk_profiles set plays = plays + 1, updated_at = now() where user_id = p_user;
    if ru.daily >= public._daily_day() - 1 then
      rec := public._daily_record(p_user, 'walk', p_distance, jsonb_build_object('m', p_distance, 'sec', p_ticks / 60), ru.id::text, ru.daily);
      v_daily := public._daily_place('walk', ru.daily, p_user) || jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'),
        'improved', coalesce((rec->>'improved')::boolean, false), 'late', coalesce((rec->>'late')::boolean, false));
    else
      v_daily := jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'), 'late', true, 'improved', false);
    end if;
    newrec := coalesce((v_daily->>'improved')::boolean, false);
  elsif ru.stage is not null and p_result = 'clear' then
    key := ru.stage::text;
    prev := coalesce((r.best->>key)::int, -1);
    if p_score > prev then nb := jsonb_set(r.best, array[key], to_jsonb(p_score)); newrec := true; end if;
    if p_stars > coalesce((r.stars->>key)::int, 0) then ns := jsonb_set(r.stars, array[key], to_jsonb(p_stars)); end if;
    select coalesce(sum(value::int), 0) into tot from jsonb_each_text(nb);
    cl := greatest(r.cleared, ru.stage);
    back := true;
    update public.walk_profiles set best = nb, stars = ns, total = tot,
      total_at = case when tot > r.total then now() else total_at end, cleared = cl,
      lives = least(mx, lives + 1), lives_at = case when lives + 1 >= mx then null else lives_at end,
      plays = plays + 1, updated_at = now()
    where user_id = p_user;
    -- 이번 주 최고 점수 합
    wbest := coalesce(wr.best, '{}'::jsonb);
    if p_score > coalesce((wbest->>key)::int, -1) then wbest := jsonb_set(wbest, array[key], to_jsonb(p_score)); end if;
    select coalesce(sum(value::int), 0) into wtot from jsonb_each_text(wbest);
    insert into public.walk_weekly as w (week, user_id, best, total, total_at) values (wk, p_user, wbest, wtot, now())
      on conflict (week, user_id) do update set best = excluded.best, total = excluded.total,
        total_at = case when excluded.total > w.total then now() else w.total_at end;
  elsif ru.stage is null then
    -- 신기록 = 전 최고 거리보다 멀리 (같으면 아님, 판 점수와 같은 규칙)
    newrec := p_distance > 0 and p_distance > r.endless_best;
    update public.walk_profiles set
      endless_at = case when p_distance > endless_best then now() else endless_at end,
      endless_best = greatest(endless_best, p_distance), plays = plays + 1, updated_at = now()
    where user_id = p_user;
    if p_distance > 0 then
      insert into public.walk_weekly as w (week, user_id, endless, endless_at) values (wk, p_user, p_distance, now())
        on conflict (week, user_id) do update set endless = greatest(w.endless, excluded.endless),
          endless_at = case when excluded.endless > w.endless then now() else w.endless_at end;
    end if;
  else
    update public.walk_profiles set plays = plays + 1, updated_at = now() where user_id = p_user;
  end if;
  -- 5주 지난 주간 줄 정리
  delete from public.walk_weekly where week <= wk - 35;

  regs1 := cl / 3;
  -- 새로 깬 지역의 띠 (1지역 쥐는 처음부터라 칭호만)
  unlock := case when regs1 > regs0 and regs1 >= 2 then (public._walk_zodiac())[regs1] end;

  got := public._grant_sia_coin(p_user, 'walk', 'run:' || ru.id::text);
  if not got then perform public._walk_pay_owed(p_user); end if;
  -- 하루 미션: 확인된 판 모두. 통계는 walk-finish 가 다시 돌리며 센 p_stats (없으면 — 함수가 아직 옛 판일 때 — 여기 값으로만)
  v_mis := public._mission_add('walk', p_user, case when jsonb_typeof(p_stats) = 'object' then p_stats else jsonb_build_object(
    'runs', case when p_result = 'clear' or p_ticks >= 600 then 1 else 0 end,
    'clears', case when p_result = 'clear' then 1 else 0 end,
    'stars', case when p_result = 'clear' then p_stars else 0 end,
    'star3', case when p_result = 'clear' and p_stars >= 3 then 1 else 0 end,
    'walked', p_distance, 'far', case when ru.stage is null then p_distance else 0 end) end);
  select * into lv from public._walk_refill(p_user);
  select * into r from public.walk_profiles where user_id = p_user;
  return jsonb_build_object('verified', true, 'result', p_result, 'stage', ru.stage, 'score', p_score, 'stars', p_stars,
    -- 오늘의 판은 그날 내 최고 (끝없는 산책 최고가 아니다)
    'best', case when ru.daily is not null then coalesce((v_daily->>'best')::int, 0) when ru.stage is null then r.endless_best else coalesce((r.best->>ru.stage::text)::int, 0) end,
    'bestStars', case when ru.stage is null then 0 else coalesce((r.stars->>ru.stage::text)::int, 0) end,
    'newRecord', newrec,
    'cleared', r.cleared, 'regions', r.cleared / 3, 'unlocked', to_jsonb(public._walk_unlocked(r.cleared, adm)), 'newUnlock', unlock,
    'title', case when r.cleared >= 3 then '첫걸음' end, 'total', r.total, 'endlessBest', r.endless_best,
    'lives', lv.o_lives, 'nextLife', lv.o_next, 'lifeBack', back, 'gotCoin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
    'daily', v_daily, 'missions', v_mis) || public._walk_ranks(p_user);
end $$;
revoke all on function public.walk_finish_verified(uuid, uuid, text, int, int, int, int, text, jsonb) from public, anon, authenticated;
grant execute on function public.walk_finish_verified(uuid, uuid, text, int, int, int, int, text, jsonb) to service_role;
