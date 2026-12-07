-- 오늘의 도전에 시아블록 · 시아스와이프 · 시아과일을 더한다 (공통 틀 082_daily.sql)
--
-- 세 게임은 판이 시드 하나로 정해진다 (블록: 나오는 조각, 스와이프: 처음 판 · 나오는 숫자, 과일: 나오는 과일 순서).
-- 오늘의 판 = 그날(한국 시간) 모두 같은 시드: _daily_seed('<게임>', 날짜) — 날짜 문자열의 md5 앞 8자리를 31비트로.
--   · <게임>_daily_start() → { run, seed, day, best }   (best = 오늘 내 최고 점수, 없으면 null)
--     보통 판과 같은 <게임>_runs 줄에 daily = 오늘 날짜를 적는다. _require_open('<게임>') 은 보통 판처럼 맨 앞.
--     하루에 몇 번이든 할 수 있고, 그날 가장 좋은 점수 하나가 순위에 들어간다 (레이스 · 서바이벌과 같다).
--   · Edge Function(block-finish · swipe-finish · fruit-finish)은 바뀌지 않는다: 판 줄의 시드로 다시 돌려(과일은 검사만)
--     <게임>_finish_verified 를 부른다. 이 파일이 그 함수에 "오늘의 도전" 갈래를 더한다:
--       오늘의 판은 최고 점수 · 주간 기록 · 랭킹 · 도감을 건드리지 않고, 검사를 통과한 판만 _daily_record 로 남긴다.
--       시아코인은 보통 판과 같다 (끝낸 판마다 1개, _grant_sia_coin 의 15초 · 하루 100개 제한 그대로).
--       결과에 daily: { day, best, improved, place, total, late } 를 더한다 (late = 그날 1위 정산이 끝나 기록하지 않음).
--   점수는 그대로 "클수록 좋음". detail: 블록 { lines, combo } · 스와이프 { tile, moves } · 과일 { fruit, merges }.
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   _daily_games()                                   ← 112_card.sql
--   block_finish_verified(uuid, uuid, jsonb, int, jsonb)    ← 122_block.sql
--   swipe_finish_verified(uuid, uuid, jsonb, int, text)     ← 142_swipe.sql
--   fruit_finish_verified(uuid, uuid, jsonb, boolean, jsonb) ← 201_fruit.sql

-- 112 의 목록에 'block' · 'swipe' · 'fruit' 를 더한다 (shared/daily.js DAILY_GAMES 와 같게)
create or replace function public._daily_games() returns text[]
language sql immutable set search_path = public as $$
  select array['running','survival','charge','finger','defense','card','block','swipe','fruit']::text[];
$$;
revoke all on function public._daily_games() from public, anon, authenticated;

-- 그날 모두 같은 시드 (0 ~ 2^31-1)
create or replace function public._daily_seed(p_game text, p_day date) returns bigint
language sql immutable as $$
  select ((('x' || left(md5(p_game || ':' || to_char(p_day, 'YYYY-MM-DD')), 8))::bit(32)::int) & 2147483647)::bigint
$$;
revoke all on function public._daily_seed(text, date) from public, anon, authenticated;

-- 그날 내 순위 (daily_ranking 의 place 와 같은 rank: 같은 점수는 같은 순위) → { place, total, best }
create or replace function public._daily_place(p_game text, p_day date, p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with mine as (select score, best_at from public.daily_scores where game = p_game and day = p_day and user_id = p_user)
  select jsonb_build_object(
    'best', (select score from mine),
    'place', (select 1 + (select count(*)::int from public.daily_scores s
      where s.game = p_game and s.day = p_day and s.score > m.score) from mine m),
    'total', (select count(*)::int from public.daily_scores where game = p_game and day = p_day))
$$;
revoke all on function public._daily_place(text, date, uuid) from public, anon, authenticated;

-- ================= 시아블록 =================

alter table public.block_runs add column if not exists daily date;

create or replace function public.block_daily_start() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; d date := public._daily_day(); sd bigint := public._daily_seed('block', public._daily_day());
begin
  perform public._require_open('block');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  delete from public.block_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  insert into public.block_runs (user_id, seed, daily) values (me, sd, d) returning block_runs.id into rid;
  return jsonb_build_object('run', rid, 'seed', sd, 'day', to_char(d, 'YYYY-MM-DD'),
    'best', (select score from public.daily_scores where game = 'block' and day = d and user_id = me));
end $$;
revoke all on function public.block_daily_start() from public, anon;
grant execute on function public.block_daily_start() to authenticated;

-- 122 그대로 + 오늘의 도전 갈래 (ru.daily 가 있으면 최고 · 주간 기록 대신 _daily_record)
create or replace function public.block_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_claimed int, p_log jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.block_runs; k jsonb := public._block_const(); b public.block_bests;
  sc int; ln int; mc int; mv int; ok boolean; got boolean := false; nb boolean := false;
  wk date := public._block_week(); rk int; wrk int; prev int; v_daily jsonb; rec jsonb;
begin
  select * into ru from public.block_runs where id = p_run and user_id = p_user for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
  sc := (p_result->>'score')::int; ln := (p_result->>'lines')::int; mc := (p_result->>'maxCombo')::int; mv := (p_result->>'moves')::int;
  if sc is null or sc < 0 or ln is null or ln < 0 or mc is null or mc < 0 or mv is null or mv < 1 then raise exception 'bad result'; end if;
  if extract(epoch from (now() - ru.started_at)) < mv * (k->>'secPerMove')::numeric then raise exception 'too fast'; end if;
  ok := p_claimed is not null and p_claimed = sc;
  update public.block_runs set finished_at = now(), score = sc, lines = ln, max_combo = mc, moves = mv, verified = ok, log = p_log
    where id = ru.id;
  if ok and ru.daily is not null then
    -- 오늘의 도전: 시작한 날의 순위에만 (어제 시작해 자정을 넘긴 판까지. 그보다 오래된 판은 기록하지 않는다)
    if ru.daily >= public._daily_day() - 1 then
      rec := public._daily_record(p_user, 'block', sc, jsonb_build_object('lines', ln, 'combo', mc), ru.id::text, ru.daily);
      v_daily := public._daily_place('block', ru.daily, p_user) || jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'),
        'improved', coalesce((rec->>'improved')::boolean, false), 'late', coalesce((rec->>'late')::boolean, false));
    else
      v_daily := jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'), 'late', true, 'improved', false);
    end if;
    got := public._grant_sia_coin(p_user, 'block', 'run:' || ru.id::text);
  elsif ok then
    select best into prev from public.block_bests where user_id = p_user for update;
    nb := sc > coalesce(prev, 0);
    insert into public.block_bests as t (user_id, best, best_at, lines, max_combo, plays) values (p_user, sc, now(), ln, mc, 1)
    on conflict (user_id) do update set
      plays = t.plays + 1,
      best_at = case when excluded.best > t.best then excluded.best_at else t.best_at end,
      lines = case when excluded.best > t.best then excluded.lines else t.lines end,
      max_combo = case when excluded.best > t.best then excluded.max_combo else t.max_combo end,
      best = greatest(t.best, excluded.best);
    insert into public.block_weekly as w (week, user_id, best, best_at, plays) values (wk, p_user, sc, now(), 1)
    on conflict (week, user_id) do update set
      plays = w.plays + 1,
      best_at = case when excluded.best > w.best then excluded.best_at else w.best_at end,
      best = greatest(w.best, excluded.best);
    -- 5주 지난 주간 줄 정리
    delete from public.block_weekly where week <= wk - 35;
    got := public._grant_sia_coin(p_user, 'block', 'run:' || ru.id::text);
  end if;
  select * into b from public.block_bests where user_id = p_user;
  -- 순위는 랭킹 뷰 그대로 (관리자는 랭킹에 없어 null)
  select place into rk from public.block_ranking where user_id = p_user;
  select place into wrk from public.block_weekly_ranking where user_id = p_user;
  return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0),
    'weekBest', coalesce((select best from public.block_weekly where week = wk and user_id = p_user), 0),
    'newBest', ok and nb, 'rank', rk, 'weekRank', wrk, 'gotCoin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'daily', v_daily);
end $$;
revoke all on function public.block_finish_verified(uuid, uuid, jsonb, int, jsonb) from public, anon, authenticated;
grant execute on function public.block_finish_verified(uuid, uuid, jsonb, int, jsonb) to service_role;

-- ================= 시아스와이프 =================

alter table public.swipe_runs add column if not exists daily date;

create or replace function public.swipe_daily_start() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; d date := public._daily_day(); sd bigint := public._daily_seed('swipe', public._daily_day());
begin
  perform public._require_open('swipe');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  delete from public.swipe_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  insert into public.swipe_runs (user_id, seed, daily) values (me, sd, d) returning swipe_runs.id into rid;
  return jsonb_build_object('run', rid, 'seed', sd, 'day', to_char(d, 'YYYY-MM-DD'),
    'best', (select score from public.daily_scores where game = 'swipe' and day = d and user_id = me));
end $$;
revoke all on function public.swipe_daily_start() from public, anon;
grant execute on function public.swipe_daily_start() to authenticated;

-- 142 그대로 + 오늘의 도전 갈래
create or replace function public.swipe_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_claimed int, p_log text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.swipe_runs; k jsonb := public._swipe_const(); b public.swipe_bests;
  sc int; mv int; mt int; ok boolean; got boolean := false; nb boolean := false;
  wk date := public._swipe_week(); rk int; wrk int; prev int; v_daily jsonb; rec jsonb;
begin
  select * into ru from public.swipe_runs where id = p_run and user_id = p_user for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
  sc := (p_result->>'score')::int; mv := (p_result->>'moves')::int; mt := (p_result->>'maxTile')::int;
  if sc is null or sc < 0 or mv is null or mv < 1 or mt is null or mt < 1 then raise exception 'bad result'; end if;
  if extract(epoch from (now() - ru.started_at)) < mv * (k->>'secPerMove')::numeric then raise exception 'too fast'; end if;
  ok := p_claimed is not null and p_claimed = sc;
  update public.swipe_runs set finished_at = now(), score = sc, moves = mv, max_tile = mt, verified = ok, log = p_log
    where id = ru.id;
  if ok and ru.daily is not null then
    if ru.daily >= public._daily_day() - 1 then
      rec := public._daily_record(p_user, 'swipe', sc, jsonb_build_object('tile', mt, 'moves', mv), ru.id::text, ru.daily);
      v_daily := public._daily_place('swipe', ru.daily, p_user) || jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'),
        'improved', coalesce((rec->>'improved')::boolean, false), 'late', coalesce((rec->>'late')::boolean, false));
    else
      v_daily := jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'), 'late', true, 'improved', false);
    end if;
    got := public._grant_sia_coin(p_user, 'swipe', 'run:' || ru.id::text);
  elsif ok then
    select best into prev from public.swipe_bests where user_id = p_user for update;
    nb := sc > coalesce(prev, 0);
    insert into public.swipe_bests as t (user_id, best, best_at, best_tile, max_tile, moves, plays) values (p_user, sc, now(), mt, mt, mv, 1)
    on conflict (user_id) do update set
      plays = t.plays + 1,
      best_tile = greatest(t.best_tile, excluded.best_tile),
      best_at = case when excluded.best > t.best then excluded.best_at else t.best_at end,
      max_tile = case when excluded.best > t.best then excluded.max_tile else t.max_tile end,
      moves = case when excluded.best > t.best then excluded.moves else t.moves end,
      best = greatest(t.best, excluded.best);
    insert into public.swipe_weekly as w (week, user_id, best, best_at, max_tile, plays) values (wk, p_user, sc, now(), mt, 1)
    on conflict (week, user_id) do update set
      plays = w.plays + 1,
      best_at = case when excluded.best > w.best then excluded.best_at else w.best_at end,
      max_tile = case when excluded.best > w.best then excluded.max_tile else w.max_tile end,
      best = greatest(w.best, excluded.best);
    -- 5주 지난 주간 줄 정리
    delete from public.swipe_weekly where week <= wk - 35;
    got := public._grant_sia_coin(p_user, 'swipe', 'run:' || ru.id::text);
  end if;
  select * into b from public.swipe_bests where user_id = p_user;
  select place into rk from public.swipe_ranking where user_id = p_user;
  select place into wrk from public.swipe_weekly_ranking where user_id = p_user;
  return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0),
    'weekBest', coalesce((select best from public.swipe_weekly where week = wk and user_id = p_user), 0),
    'bestTile', coalesce(b.best_tile, 0),
    'newBest', ok and nb, 'rank', rk, 'weekRank', wrk, 'gotCoin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'daily', v_daily);
end $$;
revoke all on function public.swipe_finish_verified(uuid, uuid, jsonb, int, text) from public, anon, authenticated;
grant execute on function public.swipe_finish_verified(uuid, uuid, jsonb, int, text) to service_role;

-- ================= 시아과일 =================

alter table public.fruit_runs add column if not exists daily date;

create or replace function public.fruit_daily_start() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; d date := public._daily_day(); sd bigint := public._daily_seed('fruit', public._daily_day());
begin
  perform public._require_open('fruit');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  delete from public.fruit_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  insert into public.fruit_runs (user_id, seed, daily) values (me, sd, d) returning fruit_runs.id into rid;
  return jsonb_build_object('run', rid, 'seed', sd, 'day', to_char(d, 'YYYY-MM-DD'),
    'best', (select score from public.daily_scores where game = 'fruit' and day = d and user_id = me));
end $$;
revoke all on function public.fruit_daily_start() from public, anon;
grant execute on function public.fruit_daily_start() to authenticated;

-- 201 그대로 + 오늘의 도전 갈래 (오늘의 판은 도감 top_fruit 도 건드리지 않는다)
create or replace function public.fruit_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_ok boolean, p_log jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.fruit_runs; k jsonb := public._fruit_const(); b public.fruit_bests;
  sc int; dr int; mg int; mc int; tf int; lm bigint; sec numeric; ok boolean; got boolean := false; nb boolean := false;
  wk date := public._fruit_week(); rk int; wrk int; prev int; v_daily jsonb; rec jsonb;
begin
  select * into ru from public.fruit_runs where id = p_run and user_id = p_user for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
  sc := (p_result->>'score')::int; dr := (p_result->>'drops')::int; mg := (p_result->>'merges')::int;
  mc := (p_result->>'maxChain')::int; tf := (p_result->>'topFruit')::int; lm := (p_result->>'lastMs')::bigint;
  if sc is null or sc < 0 or dr is null or dr < 1 or mg is null or mg < 0 or mc is null or mc < 0
    or tf is null or tf < 1 or tf > 11 or lm is null or lm < 0 then raise exception 'bad result'; end if;
  -- 시간: 떨어뜨린 횟수 × secPerDrop 보다 빨리 끝낼 수 없고, 판 안의 시계(마지막으로 떨어뜨린 시각)가 진짜 시간을 앞설 수 없다
  sec := extract(epoch from (now() - ru.started_at));
  ok := coalesce(p_ok, false) and sec >= dr * (k->>'secPerDrop')::numeric and lm / 1000.0 <= sec + 2;
  update public.fruit_runs set finished_at = now(), score = sc, drops = dr, merges = mg, max_chain = mc, top_fruit = tf, verified = ok, log = p_log
    where id = ru.id;
  if ok and ru.daily is not null then
    if ru.daily >= public._daily_day() - 1 then
      rec := public._daily_record(p_user, 'fruit', sc, jsonb_build_object('fruit', tf, 'merges', mg), ru.id::text, ru.daily);
      v_daily := public._daily_place('fruit', ru.daily, p_user) || jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'),
        'improved', coalesce((rec->>'improved')::boolean, false), 'late', coalesce((rec->>'late')::boolean, false));
    else
      v_daily := jsonb_build_object('day', to_char(ru.daily, 'YYYY-MM-DD'), 'late', true, 'improved', false);
    end if;
    got := public._grant_sia_coin(p_user, 'fruit', 'run:' || ru.id::text);
  elsif ok then
    select best into prev from public.fruit_bests where user_id = p_user for update;
    nb := sc > coalesce(prev, 0);
    insert into public.fruit_bests as t (user_id, best, best_at, top_fruit, merges, max_chain, plays) values (p_user, sc, now(), tf, mg, mc, 1)
    on conflict (user_id) do update set
      plays = t.plays + 1,
      top_fruit = greatest(t.top_fruit, excluded.top_fruit),
      best_at = case when excluded.best > t.best then excluded.best_at else t.best_at end,
      merges = case when excluded.best > t.best then excluded.merges else t.merges end,
      max_chain = case when excluded.best > t.best then excluded.max_chain else t.max_chain end,
      best = greatest(t.best, excluded.best);
    insert into public.fruit_weekly as w (week, user_id, best, best_at, plays) values (wk, p_user, sc, now(), 1)
    on conflict (week, user_id) do update set
      plays = w.plays + 1,
      best_at = case when excluded.best > w.best then excluded.best_at else w.best_at end,
      best = greatest(w.best, excluded.best);
    -- 5주 지난 주간 줄 정리
    delete from public.fruit_weekly where week <= wk - 35;
    got := public._grant_sia_coin(p_user, 'fruit', 'run:' || ru.id::text);
  end if;
  select * into b from public.fruit_bests where user_id = p_user;
  select place into rk from public.fruit_ranking where user_id = p_user;
  select place into wrk from public.fruit_weekly_ranking where user_id = p_user;
  return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0),
    'weekBest', coalesce((select best from public.fruit_weekly where week = wk and user_id = p_user), 0),
    'topFruit', coalesce(b.top_fruit, 0),
    'newBest', ok and nb, 'rank', rk, 'weekRank', wrk, 'gotCoin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'daily', v_daily);
end $$;
revoke all on function public.fruit_finish_verified(uuid, uuid, jsonb, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.fruit_finish_verified(uuid, uuid, jsonb, boolean, jsonb) to service_role;
