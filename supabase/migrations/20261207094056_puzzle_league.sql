-- 퍼즐 주간리그 (주인 2026-12-07: "퍼즐도 주간리그 추가 — 팡팡 · 블록 · 상자 · 과일 · 스와이프 · 트래픽 중 하나 랜덤", "도전은 한 주에 한 번")
--
-- 카지노 주간리그(20261207050049_casino_weekly_league.sql)와 같은 주(월요일 00:00 ~ 일요일 24:00 KST)에 따로 돈다.
--   · 주마다 퍼즐 게임 하나: 주 날짜의 해시로 정한다 (_pleague_pick). 지난 주 게임은 빼고, 닫힌 게임(game_open:<id> = false)도 뺀다
--     (여섯이 다 닫혀 있으면 지난 주 게임만 뺀 다섯에서). 이번 주 줄(pleague_weeks)을 처음 읽을 때 정해 적는다.
--     관리자는 set_puzzle_league_game: 'auto' | 'off' (app_settings 'puzzle_league_game') · 게임 id (이번 주만, 아무도 시작하기 전).
--   · 주마다 모두 같은 판: 팡팡 · 상자 · 트래픽은 스테이지 하나(_pleague_stage — 팡팡 11~120 · 상자 11~60 · 트래픽 11~100, 잠금과 상관없이),
--     블록 · 과일 · 스와이프 · 팡팡은 시드 하나 (_daily_seed('pleague:<게임>', 주)).
--   · 한 사람 한 주에 도전 한 번 (주인 결정): puzzle_league_start(game) 이 그 주 판(run)을 만들고 pleague_entries 에 줄을 적는다.
--     줄이 있으면 다시 시작할 수 없다 ('league played'). 다만 상자 · 트래픽은 끝내지 않은 그 판을 이어서 할 수 있다
--     (시간은 처음 시작한 때부터 계속 흐른다 — 다시 시작해도 얻는 것이 없다). 블록 · 과일 · 스와이프 · 팡팡은 판을 버리면 기록 없이 끝.
--   · 기록 = 그 한 판의 결과. 점수 게임(팡팡 · 블록 · 과일 · 스와이프)은 점수 높은 순 → 먼저 기록한 순,
--     시간 게임(상자 · 트래픽)은 깬 시간 짧은 순 → 걸음 · 누르기 적은 순 → 먼저 기록한 순.
--     상자 · 트래픽 시간 = 서버 시각으로 잰 시작(puzzle_league_start) ~ 끝(*-finish) 사이 (기기 시계를 믿지 않는다).
--     트래픽에서 하트를 다 잃거나 판을 버리면 기록 없음. 팡팡은 깨지 못한 판도 그 점수가 기록이다.
--   · 판 확인은 각 게임의 *-finish Edge Function 그대로 (다시 돌리기 · 과일은 검사만). <게임>_finish_verified 에 리그 갈래를 더했다:
--     리그 판은 별 · 최고 기록 · 진행 · 주간 기록 · 랭킹 · 오늘의 도전 · 하루 미션 · 판마다 해피코인을 건드리지 않고
--     _pleague_record 로 리그 줄에만 적는다 + _mark_play (주말 이벤트 '한 판' 판정). 결과에 league: {...} 를 더한다.
--     블록 · 스와이프 · 팡팡은 서버가 다시 돌린 점수를 적는다 (기기 점수와 달라도 — 한 번뿐인 도전을 기기 차이로 잃지 않게).
--     과일은 검사를 통과한 판만 (아니면 기록 없이 끝).
--     상자 · 트래픽 리그 판은 box_runs / traffic_runs 에 test = true (관리자 시험 판과 같은 길: Edge Function 이 판 줄의 스테이지로 다시 돌리고,
--     진행 · 랭킹 · 코인이 없다) + league = 주 로 적는다 → box-finish · traffic-finish 는 바뀌지 않는다.
--   · 관리자는 순위 · 상금에서 뺀다 (도전은 할 수 있다).
--   · 월요일 00:20 KST (pg_cron 'sia-pleague-weekly', 일요일 15:20 UTC — 카지노 'sia-league-weekly' 15:15 뒤) 지난 주 정산:
--     final_place, 1 · 2 · 3등 해피코인 200 · 100 · 50 (_league_prize) 을 wallets.sia_coins 에 바로 (sia_coin_logs 아님),
--     pleague_prizes (week, place) 기본 키로 한 번만, 로비에서 puzzle_league_notices() 로 한 번 본다.
--     업적: 주간리그 우승 · 입상(league_wins · league_top3)은 카지노 · 퍼즐 상금을 합쳐 센다, 받은 해피코인에 상금을 더한다.
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   block_finish_verified(uuid, uuid, jsonb, int, jsonb)      ← 20261207045257_block_daily_missions.sql
--   swipe_finish_verified(uuid, uuid, jsonb, int, text)       ← 20261207085547_puzzle_missions_cleanup.sql
--   fruit_finish_verified(uuid, uuid, jsonb, boolean, jsonb)  ← 20261207055342_fruit_melon_missions.sql
--   pang_finish_verified(uuid, uuid, jsonb, jsonb, jsonb)     ← 20261207085547_puzzle_missions_cleanup.sql
--   box_finish_verified(uuid, uuid, int, int, int, text, jsonb)     ← 20261207085547_puzzle_missions_cleanup.sql
--   traffic_finish_verified(uuid, uuid, int, int, int, text, jsonb) ← 20261207085547_puzzle_missions_cleanup.sql
--   _ach_stats(uuid)                                          ← 20261207085547_puzzle_missions_cleanup.sql
-- 리그 판은 어느 게임이든 하루 미션(_block_mission_add · _fruit_mission_add · _mission_add)에 넣지 않는다 (리그 갈래가 먼저 돌아간다).
--   _ach_active_since(uuid, timestamptz)                      ← 20261207050049_casino_weekly_league.sql
-- 상자 · 트래픽 시작(box_start · traffic_start)의 '하던 판 이어하기' 는 not test 판만 보므로 리그 판(test)을 집지 않는다.
-- 팡팡 시작(pang_start, 20261205064854)의 재시도는 try_id 가 같은 판만 집는다 (리그 판은 try_id 없음).

-- ---------- 1. 표 ----------

alter table public.block_runs add column if not exists league date;
alter table public.swipe_runs add column if not exists league date;
alter table public.fruit_runs add column if not exists league date;
alter table public.pang_runs add column if not exists league date;
alter table public.box_runs add column if not exists league date;
alter table public.traffic_runs add column if not exists league date;

create table if not exists public.pleague_weeks (
  week date primary key check (extract(isodow from week) = 1),
  game text not null check (game in ('pang', 'block', 'box', 'fruit', 'swipe', 'traffic')),
  stage int,
  seed bigint not null check (seed >= 0),
  picked_by text not null default 'auto' check (picked_by in ('auto', 'admin')),
  settled_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.pleague_weeks enable row level security;
revoke all on public.pleague_weeks from anon, authenticated;

-- 한 사람 한 주에 한 줄 = 도전 한 번. 결과(score · time_ms)가 null 이면 아직 하는 중이거나 기록 없이 끝난 도전 (finished_at 으로 구분)
create table if not exists public.pleague_entries (
  week date not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  game text not null,
  stage int,
  run_id uuid not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  score int,            -- 점수 게임: 클수록 위
  time_ms int,          -- 시간 게임: 작을수록 위
  moves int,            -- 시간 게임 동점: 적을수록 위 (상자 걸음 · 트래픽 누르기)
  detail jsonb,
  recorded_at timestamptz,
  final_place int,
  primary key (week, user_id)
);
create unique index if not exists pleague_entries_run_idx on public.pleague_entries (run_id);
alter table public.pleague_entries enable row level security;
revoke all on public.pleague_entries from anon, authenticated;

create table if not exists public.pleague_prizes (
  week date not null,
  place int not null check (place between 1 and 3),
  user_id uuid not null references public.profiles(id) on delete cascade,
  game text not null,
  stage int,
  score int,
  time_ms int,
  moves int,
  coins int not null,
  created_at timestamptz not null default now(),
  seen_at timestamptz,
  primary key (week, place),
  unique (week, user_id)
);
create index if not exists pleague_prizes_user_idx on public.pleague_prizes (user_id, created_at desc);
alter table public.pleague_prizes enable row level security;
revoke all on public.pleague_prizes from anon, authenticated;

insert into public.app_settings (key, value) values ('puzzle_league_game', '"auto"'::jsonb) on conflict (key) do nothing;

-- ---------- 2. 도우미 ----------

-- 리그 게임 (shared/puzzle-league.js PUZZLE_LEAGUE_GAMES 와 같은 순서)
create or replace function public._pleague_games() returns text[]
language sql immutable as $$ select array['pang', 'block', 'box', 'fruit', 'swipe', 'traffic']::text[] $$;
revoke all on function public._pleague_games() from public, anon, authenticated;

-- 시간으로 겨루는 게임 (나머지는 점수)
create or replace function public._pleague_timed(p_game text) returns boolean
language sql immutable as $$ select p_game in ('box', 'traffic') $$;
revoke all on function public._pleague_timed(text) from public, anon, authenticated;

-- 주의 게임 고르기: 지난 주 게임(p_prev)을 빼고 열린 게임 중에서 주 날짜의 해시로 (모두 닫혔으면 지난 주만 뺀 다섯 중에서)
create or replace function public._pleague_pick(p_week date, p_prev text) returns text
language plpgsql stable security definer set search_path = public as $$
declare pool text[];
begin
  select array_agg(g order by o) into pool from unnest(public._pleague_games()) with ordinality u(g, o)
    where g is distinct from p_prev and not public._game_closed(g);
  if pool is null then
    select array_agg(g order by o) into pool from unnest(public._pleague_games()) with ordinality u(g, o) where g is distinct from p_prev;
  end if;
  return pool[1 + (public._daily_seed('pleague-game', p_week) % array_length(pool, 1))::int];
end $$;
revoke all on function public._pleague_pick(date, text) from public, anon, authenticated;

-- 그 주 · 그 게임의 스테이지 (팡팡 · 상자 · 트래픽만, 나머지 null). 너무 쉽지도 길지도 않은 앞쪽 구간에서
create or replace function public._pleague_stage(p_game text, p_week date) returns int
language plpgsql stable security definer set search_path = public as $$
declare lo int; hi int;
begin
  if p_game = 'pang' then lo := 11; hi := least(120, public._pang_last());
  elsif p_game = 'box' then lo := 11; hi := least(60, public._box_level_count());
  elsif p_game = 'traffic' then lo := 11; hi := least(100, public._traffic_level_count());
  else return null;
  end if;
  return lo + (public._daily_seed('pleague-stage:' || p_game, p_week) % (hi - lo + 1))::int;
end $$;
revoke all on function public._pleague_stage(text, date) from public, anon, authenticated;

-- 그 주 · 그 게임의 시드 (모두 같은 판)
create or replace function public._pleague_seed(p_game text, p_week date) returns bigint
language sql immutable as $$ select public._daily_seed('pleague:' || p_game, p_week) $$;
revoke all on function public._pleague_seed(text, date) from public, anon, authenticated;

-- 이번 주 줄 (없으면 지금 만든다) + 꺼졌는지. → (week, game | null(꺼짐), stage, seed)
create or replace function public._pleague_now(out week date, out game text, out stage int, out seed bigint)
language plpgsql security definer set search_path = public as $$
declare g text; prev text;
begin
  week := public._league_week(public._kst_today());
  if not exists (select 1 from public.pleague_weeks w where w.week = _pleague_now.week) then
    select w.game into prev from public.pleague_weeks w where w.week = _pleague_now.week - 7;
    g := public._pleague_pick(week, prev);
    insert into public.pleague_weeks (week, game, stage, seed, picked_by)
    values (week, g, public._pleague_stage(g, week), public._pleague_seed(g, week), 'auto')
    on conflict on constraint pleague_weeks_pkey do nothing;
  end if;
  if coalesce((select value #>> '{}' from public.app_settings where key = 'puzzle_league_game'), 'auto') = 'off' then
    game := null;
    return;
  end if;
  select w.game, w.stage, w.seed into game, stage, seed from public.pleague_weeks w where w.week = _pleague_now.week;
end $$;
revoke all on function public._pleague_now() from public, anon, authenticated;

-- 그 주 순위표 (기록이 있는 사람, 관리자 빼고). 정산 · 상태 · 보드가 같은 순서를 쓴다
create or replace function public._pleague_ranked(p_week date)
returns table (user_id uuid, score int, time_ms int, moves int, recorded_at timestamptz, place bigint)
language sql stable security definer set search_path = public as $$
  select e.user_id, e.score, e.time_ms, e.moves, e.recorded_at,
    row_number() over (order by e.score desc nulls last, e.time_ms asc nulls last, e.moves asc nulls last, e.recorded_at, e.user_id) as place
  from public.pleague_entries e join public.profiles p on p.id = e.user_id
  where e.week = p_week and (e.score is not null or e.time_ms is not null) and not coalesce(p.is_admin, false)
$$;
revoke all on function public._pleague_ranked(date) from public, anon, authenticated;

-- 내 도전 (없으면 null) → { started, finished, recorded, score, timeMs, moves, place, total, resumable, startedAt }
create or replace function public._pleague_me(p_week date, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e public.pleague_entries; pl bigint; n int; res boolean := false;
begin
  select * into e from public.pleague_entries where week = p_week and user_id = p_user;
  if not found then return null; end if;
  select count(*) into n from public._pleague_ranked(p_week);
  select r.place into pl from public._pleague_ranked(p_week) r where r.user_id = p_user;
  -- 상자 · 트래픽: 끝내지 않은 그 판을 이어서 할 수 있나 (판 줄의 '너무 늦음' 24시간 전까지)
  if e.finished_at is null and public._pleague_timed(e.game) then
    if e.game = 'box' then
      res := exists (select 1 from public.box_runs where id = e.run_id and finished_at is null and started_at > now() - interval '23 hours');
    else
      res := exists (select 1 from public.traffic_runs where id = e.run_id and finished_at is null and started_at > now() - interval '23 hours');
    end if;
  end if;
  return jsonb_build_object('started', true, 'finished', e.finished_at is not null,
    'recorded', e.score is not null or e.time_ms is not null,
    'score', e.score, 'timeMs', e.time_ms, 'moves', e.moves, 'place', pl, 'total', n,
    'resumable', res, 'startedAt', e.started_at);
end $$;
revoke all on function public._pleague_me(date, uuid) from public, anon, authenticated;

-- 리그 판 하나의 결과를 적는다 (<게임>_finish_verified 만 부른다). p_score · p_time_ms 가 모두 null 이면 기록 없이 끝 (검사 실패).
-- → { week, game, stage, recorded, late, score, timeMs, moves, place, total }  (late = 그 주 정산이 끝나 적지 않음)
create or replace function public._pleague_record(p_user uuid, p_game text, p_run uuid, p_score int, p_time_ms int, p_moves int, p_detail jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.pleague_entries; late boolean := false; has boolean := p_score is not null or p_time_ms is not null;
begin
  select * into e from public.pleague_entries where run_id = p_run and user_id = p_user;
  if not found then return null; end if;
  -- 정산(_pleague_settle)과 겹치지 않게 그 주마다 한 줄로 세운다
  perform pg_advisory_xact_lock(hashtext('pleague:' || e.week::text));
  select * into e from public.pleague_entries where run_id = p_run and user_id = p_user for update;
  if exists (select 1 from public.pleague_weeks where week = e.week and settled_at is not null) then
    late := true;
    update public.pleague_entries set finished_at = coalesce(finished_at, now()) where week = e.week and user_id = p_user;
  elsif e.finished_at is null then
    update public.pleague_entries set finished_at = now(),
      score = case when has then p_score end, time_ms = case when has then p_time_ms end,
      moves = case when has then p_moves end, detail = p_detail, recorded_at = case when has then now() end
    where week = e.week and user_id = p_user;
  end if;
  -- 판마다 해피코인 대신 '판을 끝냈다' 만 (주말 이벤트 판정) — 확인된 판만
  if has then perform public._mark_play(p_user, p_game, 'pleague:' || p_run::text); end if;
  return coalesce(public._pleague_me(e.week, p_user), '{}'::jsonb) || jsonb_build_object(
    'week', to_char(e.week, 'YYYY-MM-DD'), 'game', e.game, 'stage', e.stage, 'late', late);
end $$;
revoke all on function public._pleague_record(uuid, text, uuid, int, int, int, jsonb) from public, anon, authenticated;

-- ---------- 3. 시작 (도전 한 번) ----------

-- 이번 주 리그 판을 시작한다 → { run, seed, stage, week, game, resume, startedAt }
-- 오류: 'bad game' · 'game closed' · 'need login' · 'league closed'(꺼짐) · 'league game'(이번 주 게임이 아님) · 'league over'(정산 끝) · 'league played'(이번 주 도전을 이미 함)
create or replace function public.puzzle_league_start(p_game text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); cur record; e public.pleague_entries; rid uuid; st timestamptz := now();
begin
  if p_game is null or not (p_game = any (public._pleague_games())) then raise exception 'bad game'; end if;
  perform public._require_open(p_game);
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform pg_advisory_xact_lock(hashtext('pleague-user:' || me::text));
  select * into cur from public._pleague_now();
  if cur.game is null then raise exception 'league closed'; end if;
  if p_game is distinct from cur.game then raise exception 'league game'; end if;
  if exists (select 1 from public.pleague_weeks where week = cur.week and settled_at is not null) then raise exception 'league over'; end if;
  select * into e from public.pleague_entries where week = cur.week and user_id = me;
  if found then
    -- 상자 · 트래픽: 끝내지 않은 그 판 이어하기 (시간은 처음부터 계속)
    if e.finished_at is null and coalesce((public._pleague_me(cur.week, me)->>'resumable')::boolean, false) then
      return jsonb_build_object('run', e.run_id, 'seed', cur.seed, 'stage', e.stage, 'week', to_char(cur.week, 'YYYY-MM-DD'),
        'game', e.game, 'resume', true, 'startedAt', e.started_at);
    end if;
    raise exception 'league played';
  end if;
  if p_game = 'block' then
    insert into public.block_runs (user_id, seed, league) values (me, cur.seed, cur.week) returning id into rid;
  elsif p_game = 'swipe' then
    insert into public.swipe_runs (user_id, seed, league) values (me, cur.seed, cur.week) returning id into rid;
  elsif p_game = 'fruit' then
    insert into public.fruit_runs (user_id, seed, league) values (me, cur.seed, cur.week) returning id into rid;
  elsif p_game = 'pang' then
    insert into public.pang_runs (user_id, stage, seed, league) values (me, cur.stage, cur.seed, cur.week) returning id into rid;
  elsif p_game = 'box' then
    insert into public.box_runs (user_id, stage, test, league) values (me, cur.stage, true, cur.week) returning id into rid;
  else
    insert into public.traffic_runs (user_id, stage, test, league) values (me, cur.stage, true, cur.week) returning id into rid;
  end if;
  insert into public.pleague_entries (week, user_id, game, stage, run_id, started_at) values (cur.week, me, p_game, cur.stage, rid, st);
  return jsonb_build_object('run', rid, 'seed', cur.seed, 'stage', cur.stage, 'week', to_char(cur.week, 'YYYY-MM-DD'),
    'game', p_game, 'resume', false, 'startedAt', st);
end $$;
revoke all on function public.puzzle_league_start(text) from public, anon;
grant execute on function public.puzzle_league_start(text) to authenticated;

-- ---------- 4. 화면용 ----------

-- 이번 주 퍼즐 리그 (로비 배너 · 게임 화면) → { active, off, week, game, stage, timed, endsAt, prizes, participants, settled, open, me }
create or replace function public.puzzle_league_status() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); cur record; settled boolean; n int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into cur from public._pleague_now();
  if cur.game is null then
    return jsonb_build_object('active', false, 'off', true, 'week', to_char(cur.week, 'YYYY-MM-DD'));
  end if;
  settled := exists (select 1 from public.pleague_weeks where week = cur.week and settled_at is not null);
  select count(*) into n from public._pleague_ranked(cur.week);
  return jsonb_build_object('active', true, 'week', to_char(cur.week, 'YYYY-MM-DD'), 'game', cur.game, 'stage', cur.stage,
    'timed', public._pleague_timed(cur.game),
    'endsAt', (cur.week + 7)::timestamp at time zone 'Asia/Seoul',
    'prizes', jsonb_build_array(public._league_prize(1), public._league_prize(2), public._league_prize(3)),
    'participants', n, 'settled', settled, 'open', public._weekend_open(cur.game),
    'me', public._pleague_me(cur.week, me));
end $$;
revoke all on function public.puzzle_league_status() from public, anon;
grant execute on function public.puzzle_league_status() to authenticated;

-- 랭킹 '퍼즐리그' 보드: 이번 주 순위 (기록 있는 사람, 관리자 빼고, 상위 100) + 내 줄 + 지난 주(상금을 준 가장 최근 주) 1~3등
-- → { week, game, stage, timed, endsAt, total, rows: [{ place, user_id, nickname, score, timeMs, moves }], mine, last }
create or replace function public.puzzle_league_board() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); wk date := public._league_week(public._kst_today()); w public.pleague_weeks;
  v_rows jsonb; v_mine jsonb; v_total int; lw date; v_last jsonb;
begin
  if me is null then raise exception 'need login'; end if;
  select * into w from public.pleague_weeks where week = wk;
  with r as (
    select x.user_id, p.nickname, x.score, x.time_ms, x.moves, x.place
    from public._pleague_ranked(wk) x join public.profiles p on p.id = x.user_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('place', place, 'user_id', user_id, 'nickname', nickname,
      'score', score, 'timeMs', time_ms, 'moves', moves) order by place) filter (where place <= 100), '[]'::jsonb),
    (jsonb_agg(jsonb_build_object('place', place, 'user_id', user_id, 'nickname', nickname, 'score', score, 'timeMs', time_ms, 'moves', moves))
      filter (where user_id = me)) -> 0,
    count(*)
  into v_rows, v_mine, v_total from r;
  select max(week) into lw from public.pleague_prizes where week < wk;
  if lw is not null then
    select jsonb_build_object('week', to_char(lw, 'YYYY-MM-DD'), 'game', min(x.game), 'stage', min(x.stage),
      'top', jsonb_agg(jsonb_build_object('place', x.place, 'nickname', p.nickname, 'score', x.score, 'timeMs', x.time_ms,
        'moves', x.moves, 'coins', x.coins) order by x.place))
    into v_last from public.pleague_prizes x join public.profiles p on p.id = x.user_id where x.week = lw;
  end if;
  return jsonb_build_object('week', to_char(wk, 'YYYY-MM-DD'), 'game', w.game, 'stage', w.stage,
    'timed', case when w.game is null then null else public._pleague_timed(w.game) end,
    'endsAt', (wk + 7)::timestamp at time zone 'Asia/Seoul', 'total', v_total, 'rows', v_rows, 'mine', v_mine, 'last', v_last);
end $$;
revoke all on function public.puzzle_league_board() from public, anon;
grant execute on function public.puzzle_league_board() to authenticated;

-- 로비: 아직 안 본 퍼즐 리그 상금 → [{ week, place, game, stage, coins, score, timeMs }] (돌려준 줄은 본 것으로 적는다)
create or replace function public.puzzle_league_notices() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); out jsonb;
begin
  if me is null then raise exception 'need login'; end if;
  with seen as (
    update public.pleague_prizes set seen_at = now()
    where user_id = me and seen_at is null and week >= public._league_week(public._kst_today()) - 35
    returning week, place, game, stage, coins, score, time_ms
  )
  select coalesce(jsonb_agg(jsonb_build_object('week', to_char(week, 'YYYY-MM-DD'), 'place', place, 'game', game, 'stage', stage,
    'coins', coins, 'score', score, 'timeMs', time_ms) order by week desc), '[]'::jsonb) into out from seen;
  return out;
end $$;
revoke all on function public.puzzle_league_notices() from public, anon;
grant execute on function public.puzzle_league_notices() to authenticated;

-- ---------- 5. 주 정산 ----------

-- 지난 주 하나 정산 (이번 주 이전만) → 상금을 준 수. 같은 주는 한 번만 (pleague_weeks.settled_at · pleague_prizes 기본 키)
create or replace function public._pleague_settle(p_week date) returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int; given int := 0; coins int; g text;
begin
  if p_week is null or extract(isodow from p_week) <> 1 or p_week >= public._league_week(public._kst_today()) then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('pleague:' || p_week::text));
  if exists (select 1 from public.pleague_weeks where week = p_week and settled_at is not null) then return 0; end if;
  update public.pleague_entries e set final_place = x.place from public._pleague_ranked(p_week) x
    where e.week = p_week and e.user_id = x.user_id;
  for r in select e.user_id, e.game, e.stage, e.score, e.time_ms, e.moves, e.final_place from public.pleague_entries e
    where e.week = p_week and e.final_place between 1 and 3 order by e.final_place loop
    coins := public._league_prize(r.final_place);
    insert into public.pleague_prizes (week, place, user_id, game, stage, score, time_ms, moves, coins)
    values (p_week, r.final_place, r.user_id, r.game, r.stage, r.score, r.time_ms, r.moves, coins)
    on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then
      perform public._ensure_wallet(r.user_id);
      update public.wallets set sia_coins = sia_coins + coins where user_id = r.user_id;
      given := given + 1;
    end if;
  end loop;
  if exists (select 1 from public.pleague_weeks where week = p_week) then
    update public.pleague_weeks set settled_at = now() where week = p_week;
  else
    -- 아무도 읽지 않은 주: 줄만 남긴다 (다음 주의 '지난 주 게임' 이 되게)
    g := public._pleague_pick(p_week, (select w.game from public.pleague_weeks w where w.week = p_week - 7));
    insert into public.pleague_weeks (week, game, stage, seed, picked_by, settled_at)
    values (p_week, g, public._pleague_stage(g, p_week), public._pleague_seed(g, p_week), 'auto', now())
    on conflict on constraint pleague_weeks_pkey do update set settled_at = now();
  end if;
  return given;
end $$;
revoke all on function public._pleague_settle(date) from public, anon, authenticated;

-- cron: 지난 3주 (한 번 빠져도 다음 주에 채운다)
create or replace function public._pleague_settle_due() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; i int; wk date := public._league_week(public._kst_today());
begin
  for i in reverse 3..1 loop
    n := n + public._pleague_settle(wk - 7 * i);
  end loop;
  return n;
end $$;
revoke all on function public._pleague_settle_due() from public, anon, authenticated;

-- 월요일 00:20 KST = 일요일 15:20 UTC (카지노 'sia-league-weekly' 15:15 · 'sia-daily-top' 15:10 뒤)
select cron.schedule('sia-pleague-weekly', '20 15 * * 0', 'select public._pleague_settle_due()');

-- ---------- 6. 관리자 ----------

-- 'auto' | 'off' | 게임 id → 저장한 값. app_settings 'puzzle_league_game' 에는 'auto' | 'off' 만 (끄기는 끌 때까지 계속).
-- 게임을 고르면 이번 주 줄에만 (스테이지 · 시드도 그 게임 것으로). 'auto' 는 이번 주를 해시로 고른 게임으로 되돌린다.
-- 누군가 이번 주 도전을 이미 시작했으면 게임은 바꿀 수 없다 ('league started').
create or replace function public.set_puzzle_league_game(p_value text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); wk date := public._league_week(public._kst_today()); g text; cur_game text; how text;
begin
  if me is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = me and is_admin) then raise exception 'not admin'; end if;
  if p_value is null or not (p_value = any (array['auto', 'off'] || public._pleague_games())) then raise exception 'bad value'; end if;
  perform pg_advisory_xact_lock(hashtext('pleague:' || wk::text));
  perform public._pleague_now();  -- 이번 주 줄을 만들어 둔다
  if p_value <> 'off' then
    g := case when p_value = 'auto'
      then public._pleague_pick(wk, (select w.game from public.pleague_weeks w where w.week = wk - 7)) else p_value end;
    how := case when p_value = 'auto' then 'auto' else 'admin' end;
    select w.game into cur_game from public.pleague_weeks w where w.week = wk and w.settled_at is null for update;
    if cur_game is not null and cur_game is distinct from g
       and exists (select 1 from public.pleague_entries where week = wk) then
      raise exception 'league started';
    end if;
    update public.pleague_weeks set game = g, stage = public._pleague_stage(g, wk), seed = public._pleague_seed(g, wk), picked_by = how
      where week = wk and settled_at is null;
  end if;
  insert into public.app_settings (key, value, updated_at, updated_by)
  values ('puzzle_league_game', to_jsonb(case when p_value = 'off' then 'off' else 'auto' end), now(), me)
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = me;
  return p_value;
end $$;
revoke all on function public.set_puzzle_league_game(text) from public, anon;
grant execute on function public.set_puzzle_league_game(text) to authenticated;

-- 관리자 화면: 지금 값 · 이번 주 게임 · 스테이지 · 자동 고르기(이번 주) · 다음 주 예상 · 도전한 사람 수 · 시작했는지
create or replace function public.puzzle_league_admin_info() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); wk date := public._league_week(public._kst_today()); w public.pleague_weeks;
begin
  if me is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = me and is_admin) then raise exception 'not admin'; end if;
  perform public._pleague_now();
  select * into w from public.pleague_weeks where week = wk;
  return jsonb_build_object(
    'setting', case when coalesce((select value #>> '{}' from public.app_settings where key = 'puzzle_league_game'), 'auto') = 'off' then 'off'
      when w.picked_by = 'admin' then w.game else 'auto' end,
    'started', exists (select 1 from public.pleague_entries where week = wk),
    'week', to_char(wk, 'YYYY-MM-DD'), 'current', w.game, 'stage', w.stage,
    'auto', public._pleague_pick(wk, (select x.game from public.pleague_weeks x where x.week = wk - 7)),
    'next', public._pleague_pick(wk + 7, w.game),
    'participants', (select count(*) from public.pleague_entries where week = wk));
end $$;
revoke all on function public.puzzle_league_admin_info() from public, anon;
grant execute on function public.puzzle_league_admin_info() to authenticated;

-- ---------- 7. 게임마다 판 끝 (리그 갈래) ----------

-- 시아블록: 20261207045257 그대로 + 리그 판 (ru.league) 은 판 줄을 닫은 뒤 _pleague_record 만
create or replace function public.block_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_claimed int, p_log jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.block_runs; k jsonb := public._block_const(); b public.block_bests;
  sc int; ln int; mc int; mv int; ok boolean; got boolean := false; nb boolean := false;
  wk date := public._block_week(); rk int; wrk int; prev int; v_daily jsonb; rec jsonb; v_mis jsonb;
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
  if ru.league is not null then
    -- 퍼즐 주간리그: 서버가 다시 돌린 점수 (기기 점수와 달라도) 를 리그에만
    return jsonb_build_object('score', sc, 'verified', ok, 'best', 0, 'weekBest', 0, 'newBest', false, 'rank', null, 'weekRank', null,
      'gotCoin', false, 'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
      'league', public._pleague_record(p_user, 'block', ru.id, sc, null, null, jsonb_build_object('lines', ln, 'combo', mc)));
  end if;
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
  if ok then
    v_mis := public._block_mission_add(p_user, coalesce(p_result->'stats', jsonb_build_object('runs', 1, 'score', sc, 'lines', ln,
      'runLines', ln, 'maxCombo', mc, 'perfects', coalesce((p_result->>'perfects')::int, 0))));
  end if;
  select * into b from public.block_bests where user_id = p_user;
  -- 순위는 랭킹 뷰 그대로 (관리자는 랭킹에 없어 null)
  select place into rk from public.block_ranking where user_id = p_user;
  select place into wrk from public.block_weekly_ranking where user_id = p_user;
  return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0),
    'weekBest', coalesce((select best from public.block_weekly where week = wk and user_id = p_user), 0),
    'newBest', ok and nb, 'rank', rk, 'weekRank', wrk, 'gotCoin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'daily', v_daily, 'missions', v_mis);
end $$;
revoke all on function public.block_finish_verified(uuid, uuid, jsonb, int, jsonb) from public, anon, authenticated;
grant execute on function public.block_finish_verified(uuid, uuid, jsonb, int, jsonb) to service_role;

-- 시아스와이프: 20261207085547 그대로 (하루 미션 포함) + 리그 갈래 (리그 판은 미션 · 최고 · 주간 · 코인에 넣지 않는다)
create or replace function public.swipe_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_claimed int, p_log text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.swipe_runs; k jsonb := public._swipe_const(); b public.swipe_bests;
  sc int; mv int; mt int; ok boolean; got boolean := false; nb boolean := false;
  wk date := public._swipe_week(); rk int; wrk int; prev int; v_daily jsonb; rec jsonb; v_mis jsonb;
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
  if ru.league is not null then
    -- 퍼즐 주간리그: 서버가 다시 돌린 점수를 리그에만
    select * into b from public.swipe_bests where user_id = p_user;
    return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0), 'weekBest', 0, 'bestTile', coalesce(b.best_tile, 0),
      'newBest', false, 'rank', null, 'weekRank', null, 'gotCoin', false,
      'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
      'league', public._pleague_record(p_user, 'swipe', ru.id, sc, null, null, jsonb_build_object('tile', mt, 'moves', mv)));
  end if;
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
  if ok then
    -- 하루 미션: 다시 돌리며 센 통계 (없으면 — 함수가 아직 옛 판일 때 — 점수 · 숫자로만)
    v_mis := public._mission_add('swipe', p_user, case when jsonb_typeof(p_result->'stats') = 'object' then p_result->'stats'
      else jsonb_build_object('runs', 1, 'score', sc, 'total', sc, 'tile', mt) end);
  end if;
  select * into b from public.swipe_bests where user_id = p_user;
  select place into rk from public.swipe_ranking where user_id = p_user;
  select place into wrk from public.swipe_weekly_ranking where user_id = p_user;
  return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0),
    'weekBest', coalesce((select best from public.swipe_weekly where week = wk and user_id = p_user), 0),
    'bestTile', coalesce(b.best_tile, 0),
    'newBest', ok and nb, 'rank', rk, 'weekRank', wrk, 'gotCoin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'daily', v_daily, 'missions', v_mis);
end $$;
revoke all on function public.swipe_finish_verified(uuid, uuid, jsonb, int, text) from public, anon, authenticated;
grant execute on function public.swipe_finish_verified(uuid, uuid, jsonb, int, text) to service_role;

-- 시아과일: 20261207055342 그대로 + 리그 갈래 (검사를 통과한 판만 기록, 아니면 기록 없이 끝)
create or replace function public.fruit_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_ok boolean, p_log jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.fruit_runs; k jsonb := public._fruit_const(); b public.fruit_bests;
  sc int; dr int; mg int; mc int; tf int; lm bigint; sec numeric; ok boolean; got boolean := false; nb boolean := false;
  wk date := public._fruit_week(); rk int; wrk int; prev int; v_daily jsonb; rec jsonb; v_mis jsonb; mel int := 0;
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
  update public.fruit_runs set finished_at = now(), score = sc, drops = dr, merges = mg, max_chain = mc, top_fruit = tf, verified = ok, log = p_log,
      pops = case when jsonb_typeof(p_result->'pops') = 'array' then p_result->'pops' end
    where id = ru.id;
  if ru.league is not null then
    -- 퍼즐 주간리그: 검사를 통과한 판의 점수만 리그에 (도감 · 미션 · 수박 팡 보너스 없음)
    select * into b from public.fruit_bests where user_id = p_user;
    return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0), 'weekBest', 0, 'topFruit', coalesce(b.top_fruit, 0),
      'newBest', false, 'rank', null, 'weekRank', null, 'gotCoin', false,
      'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
      'league', public._pleague_record(p_user, 'fruit', ru.id, case when ok then sc end, null, null,
        jsonb_build_object('fruit', tf, 'merges', mg, 'ok', ok)));
  end if;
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
  if ok then
    -- 받아들인 수박 팡 수 (fruit-finish 검사 · 없으면 옛 화면 = 0). 마지막 팡이 진짜 시간을 앞서거나 수박이 없으면 0
    if jsonb_typeof(p_result->'melons') = 'number' then mel := least(greatest(floor((p_result->>'melons')::numeric), 0), 100)::int; end if;
    if mel > 0 and (tf < 11 or jsonb_typeof(p_result->'lastPopMs') is distinct from 'number'
                    or (p_result->>'lastPopMs')::numeric / 1000.0 > sec + 2) then mel := 0; end if;
    v_mis := public._fruit_mission_add(p_user, jsonb_build_object('runs', 1, 'total', sc, 'merges', mg, 'melons', mel,
      'score', sc, 'runMerges', mg, 'maxChain', mc, 'top', tf), mel);
  end if;
  select * into b from public.fruit_bests where user_id = p_user;
  select place into rk from public.fruit_ranking where user_id = p_user;
  select place into wrk from public.fruit_weekly_ranking where user_id = p_user;
  return jsonb_build_object('score', sc, 'verified', ok, 'best', coalesce(b.best, 0),
    'weekBest', coalesce((select best from public.fruit_weekly where week = wk and user_id = p_user), 0),
    'topFruit', coalesce(b.top_fruit, 0),
    'newBest', ok and nb, 'rank', rk, 'weekRank', wrk, 'gotCoin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'daily', v_daily, 'missions', v_mis);
end $$;
revoke all on function public.fruit_finish_verified(uuid, uuid, jsonb, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.fruit_finish_verified(uuid, uuid, jsonb, boolean, jsonb) to service_role;

-- 시아팡팡: 20261207085547 그대로 (하루 미션 포함) + 리그 갈래 (별 · 최고 · 깬 판 · 목숨 · 코인 없이 다시 돌린 점수를 리그에만, 깨지 못한 판도 그 점수)
create or replace function public.pang_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_claimed jsonb, p_log jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := p_user; ru public.pang_runs; st public._pang_stages; r public.pang_profiles;
  k jsonb := public._pang_const(); got boolean; n int := 0; cnt int := 0; total int := 0; key text;
  newstars jsonb; newbest jsonb; prev int; back boolean := false; lv record; mx int := (public._pang_lives_const()->>'max')::int;
  v_won boolean; sc int; sw int; ok boolean; v_mis jsonb; ps jsonb;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'bad run'; end if;
  select * into ru from public.pang_runs where id = p_run and user_id = me for update;
  if ru.id is null or ru.finished_at is not null or ru.seed is null or ru.started_at < now() - interval '3 hours' then raise exception 'bad run'; end if;
  select * into st from public._pang_stages where stage = ru.stage;
  if jsonb_typeof(p_result->'won') is distinct from 'boolean' or jsonb_typeof(p_result->'score') is distinct from 'number'
    or jsonb_typeof(p_result->'swaps') is distinct from 'number' or (p_result->>'stage')::int is distinct from ru.stage then
    raise exception 'bad score';
  end if;
  v_won := (p_result->>'won')::boolean; sc := (p_result->>'score')::int; sw := (p_result->>'swaps')::int;
  if sc < 0 or sc > (k->>'maxScore')::int or sw < 1 then raise exception 'bad score'; end if;
  if extract(epoch from (now() - ru.started_at)) < sw * (k->>'secPerSwap')::numeric then raise exception 'too fast'; end if;
  ok := p_claimed is not null and (p_claimed->>'won')::boolean is not distinct from v_won and (p_claimed->>'score')::int is not distinct from sc;
  n := case when not v_won then 0 when sc >= st.star3 then 3 when sc >= st.star2 then 2 else 1 end;
  update public.pang_runs set finished_at = now(), won = v_won, score = sc, swaps = sw, log = p_log, claim_ok = ok where id = ru.id;

  if ru.league is not null then
    -- 퍼즐 주간리그
    r := public._pang_row(me);
    select * into lv from public._pang_refill(me);
    select * into r from public.pang_profiles where user_id = me;
    return jsonb_build_object('stars', coalesce((r.stars->>ru.stage::text)::int, 0), 'best', coalesce((r.best->>ru.stage::text)::int, 0),
      'gotCoin', false, 'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
      'lives', lv.o_lives, 'nextLife', lv.o_next, 'lifeBack', false, 'won', v_won, 'score', sc, 'match', ok,
      'league', public._pleague_record(me, 'pang', ru.id, sc, null, null, jsonb_build_object('won', v_won, 'swaps', sw)));
  end if;

  r := public._pang_row(me);
  select * into lv from public._pang_refill(me);   -- 행을 잠근다
  select * into r from public.pang_profiles where user_id = me for update;
  key := ru.stage::text;
  newstars := r.stars; newbest := r.best;
  if n > 0 then
    prev := coalesce((r.stars->>key)::int, 0);
    back := prev = 0;
    if n > prev then newstars := jsonb_set(r.stars, array[key], to_jsonb(n)); end if;
    if sc > coalesce((r.best->>key)::int, 0) then newbest := jsonb_set(r.best, array[key], to_jsonb(sc)); end if;
  end if;
  select coalesce(sum(value::int), 0), count(*) into total, cnt from jsonb_each_text(newstars);
  update public.pang_profiles set
    stars = newstars, best = newbest,
    stars_at = case when total > r.total_stars then now() else stars_at end,
    total_stars = total, cleared = cnt, plays = plays + 1, updated_at = now(),
    lives = case when back then least(mx, lives + 1) else lives end,
    lives_at = case when back and lives + 1 >= mx then null else lives_at end
  where user_id = me;
  select * into lv from public._pang_refill(me);
  got := public._grant_sia_coin(me, 'pang', 'run:' || ru.id::text);
  -- 하루 미션: 판 수 · 깬 판 · 별 · 처음 깬 스테이지는 여기 값, 강화 정령 · 구슬 · 장애물 · 콤보는 다시 돌리며 센 값
  -- (_shared/pang/missions.ts runStats 와 같은 셈. stats 가 없으면 — 함수가 아직 옛 판일 때 — 그 넷은 0)
  ps := case when jsonb_typeof(p_result->'stats') = 'object' then p_result->'stats' else '{}'::jsonb end;
  v_mis := public._mission_add('pang', me, jsonb_build_object('runs', 1, 'clears', case when n > 0 then 1 else 0 end, 'stars', n,
    'star3', case when n >= 3 then 1 else 0 end, 'fresh', case when back then 1 else 0 end,
    'specials', ps->'specials', 'orbs', ps->'orbs', 'breaks', ps->'breaks', 'combo', ps->'combo'));
  return jsonb_build_object('stars', coalesce((newstars->>key)::int, 0), 'best', coalesce((newbest->>key)::int, 0), 'gotCoin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'lives', lv.o_lives, 'nextLife', lv.o_next, 'lifeBack', back, 'won', v_won, 'score', sc, 'match', ok, 'missions', v_mis);
end $$;
revoke all on function public.pang_finish_verified(uuid, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.pang_finish_verified(uuid, uuid, jsonb, jsonb, jsonb) to service_role;

-- 시아상자: 20261207085547 그대로 (7인자 p_stats · 하루 미션 · 시험 판 밀린 코인 없음) + 리그 판 (test 판 + league) 은 깬 시간(서버 시각) · 걸음을 리그에만.
-- 'run 없이 깬 판' 의 기준 판 찾기에서도 리그 판은 test 라 빠진다 (그대로)
create or replace function public.box_finish_verified(p_user uuid, p_run uuid, p_stage int, p_steps int, p_pushes int, p_log text, p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.box_runs; k jsonb := public._box_const(); cur int; got boolean := false;
  wk date := public._box_week(); rk int; wrk int; t boolean := false; anc public.box_runs; tot bigint; v_mis jsonb;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'no run'; end if;
  if p_stage is null or p_stage < 1 or p_steps is null or p_steps < 1 or p_pushes is null or p_pushes < 0 or p_steps < p_pushes then
    raise exception 'bad result';
  end if;
  -- 같은 사람의 기록은 한 번에 하나씩 (진행 줄을 잠근다)
  insert into public.box_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select stage into cur from public.box_profiles where user_id = p_user for update;
  if p_run is not null then
    select * into ru from public.box_runs where id = p_run and user_id = p_user for update;
    if ru.id is null then raise exception 'no run'; end if;
    if ru.finished_at is not null then raise exception 'already finished'; end if;
    if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
    if ru.stage <> p_stage then raise exception 'wrong stage'; end if;
    if extract(epoch from (now() - ru.started_at)) < p_steps * (k->>'secPerStep')::numeric then raise exception 'too fast'; end if;
    t := ru.test;
  end if;
  if ru.league is not null then
    update public.box_runs set finished_at = now(), steps = p_steps, pushes = p_pushes, log = left(p_log, 20000) where id = ru.id;
    return jsonb_build_object('verified', true, 'test', true, 'stage', cur, 'cleared', cur - 1,
      'rank', null, 'weekRank', null, 'gotCoin', false, 'steps', p_steps, 'pushes', p_pushes,
      'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
      'league', public._pleague_record(p_user, 'box', ru.id, null,
        least(floor(extract(epoch from (now() - ru.started_at)) * 1000), 2000000000)::int, p_steps, jsonb_build_object('pushes', p_pushes)));
  end if;
  if not t then
    if p_stage <> cur then raise exception 'wrong stage'; end if;
    if p_stage > public._box_level_count() then raise exception 'no level'; end if;
  end if;
  if p_run is null then
    -- run 없이 깬 판: 마지막으로 서버에서 시작한 판부터 지금까지, 그 판과 그 뒤 run 없이 깬 판들 + 이번 판 걸음을 걸을 시간이 지났나
    select * into anc from public.box_runs
      where user_id = p_user and not test and not offline and finished_at is not null
      order by finished_at desc limit 1;
    if anc.id is null then raise exception 'too fast'; end if;
    select coalesce(sum(steps), 0) into tot from public.box_runs
      where user_id = p_user and not test and finished_at >= anc.finished_at;
    if extract(epoch from (now() - anc.started_at)) < (tot + p_steps) * (k->>'secPerStep')::numeric then raise exception 'too fast'; end if;
  end if;

  if p_run is not null then
    update public.box_runs set finished_at = now(), steps = p_steps, pushes = p_pushes, log = left(p_log, 20000) where id = ru.id;
  else
    insert into public.box_runs (user_id, stage, offline, finished_at, steps, pushes, log)
      values (p_user, p_stage, true, now(), p_steps, p_pushes, left(p_log, 20000));
  end if;

  if not t then
    update public.box_profiles set stage = p_stage + 1, cleared_at = now() where user_id = p_user;
    cur := p_stage + 1;
    insert into public.box_weekly as w (week, user_id, cleared, cleared_at) values (wk, p_user, 1, now())
      on conflict (week, user_id) do update set cleared = w.cleared + 1, cleared_at = now();
    -- 5주 지난 주간 줄 정리
    delete from public.box_weekly where week <= wk - 35;
    got := public._grant_sia_coin(p_user, 'box', 'stage:' || p_stage);
  end if;
  -- 15초 규칙 · 하루 한도로 앞서 못 준 판 코인 (이번 판 코인을 줬으면 15초 규칙에 걸려 그대로)
  if not got and not t then perform public._box_pay_owed(p_user); end if;
  -- 하루 미션: 깬 판 (시험 판 빼고). 통계는 box-finish 가 판 데이터로 만든 p_stats (없으면 — 함수가 아직 옛 판일 때 — 여기 값으로만)
  if not t then
    v_mis := public._mission_add('box', p_user, case when jsonb_typeof(p_stats) = 'object' then p_stats else jsonb_build_object('clears', 1, 'steps', p_steps, 'pushes', p_pushes) end);
  end if;

  select place into rk from public.box_ranking where user_id = p_user;
  select place into wrk from public.box_weekly_ranking where user_id = p_user;
  return jsonb_build_object('verified', true, 'test', t, 'stage', cur, 'cleared', cur - 1,
    'rank', rk, 'weekRank', wrk, 'gotCoin', got, 'steps', p_steps, 'pushes', p_pushes,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'missions', v_mis);
end $$;
revoke all on function public.box_finish_verified(uuid, uuid, int, int, int, text, jsonb) from public, anon, authenticated;
grant execute on function public.box_finish_verified(uuid, uuid, int, int, int, text, jsonb) to service_role;

-- 시아트래픽: 20261207085547 그대로 (7인자 p_stats · 하루 미션) + 리그 판 (test 판 + league) 은 깬 시간(서버 시각) · 누르기를 리그에만
create or replace function public.traffic_finish_verified(p_user uuid, p_run uuid, p_stage int, p_taps int, p_bumps int, p_log text, p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.traffic_runs; k jsonb := public._traffic_const(); cur int; got boolean := false;
  wk date := public._traffic_week(); rk int; wrk int; t boolean := false; anc public.traffic_runs; tot bigint; v_mis jsonb;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'no run'; end if;
  if p_stage is null or p_stage < 1 or p_taps is null or p_taps < 1 or p_bumps is null or p_bumps < 0 or p_bumps > 2 or p_taps <= p_bumps then
    raise exception 'bad result';
  end if;
  -- 같은 사람의 기록은 한 번에 하나씩 (진행 줄을 잠근다)
  insert into public.traffic_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select stage into cur from public.traffic_profiles where user_id = p_user for update;
  if p_run is not null then
    select * into ru from public.traffic_runs where id = p_run and user_id = p_user for update;
    if ru.id is null then raise exception 'no run'; end if;
    if ru.finished_at is not null then raise exception 'already finished'; end if;
    if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
    if ru.stage <> p_stage then raise exception 'wrong stage'; end if;
    if extract(epoch from (now() - ru.started_at)) < p_taps * (k->>'secPerTap')::numeric then raise exception 'too fast'; end if;
    t := ru.test;
  end if;
  if ru.league is not null then
    update public.traffic_runs set finished_at = now(), taps = p_taps, bumps = p_bumps, log = left(p_log, 20000) where id = ru.id;
    return jsonb_build_object('verified', true, 'test', true, 'stage', cur, 'cleared', cur - 1,
      'rank', null, 'weekRank', null, 'gotCoin', false, 'taps', p_taps, 'bumps', p_bumps,
      'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
      'league', public._pleague_record(p_user, 'traffic', ru.id, null,
        least(floor(extract(epoch from (now() - ru.started_at)) * 1000), 2000000000)::int, p_taps, jsonb_build_object('bumps', p_bumps)));
  end if;
  if not t then
    if p_stage <> cur then raise exception 'wrong stage'; end if;
    if p_stage > public._traffic_level_count() then raise exception 'no level'; end if;
  end if;
  if p_run is null then
    -- run 없이 깬 판: 마지막으로 서버에서 시작한 판부터 지금까지, 그 판과 그 뒤 run 없이 깬 판들 + 이번 판 누르기를 할 시간이 지났나
    select * into anc from public.traffic_runs
      where user_id = p_user and not test and not offline and finished_at is not null
      order by finished_at desc limit 1;
    if anc.id is null then raise exception 'too fast'; end if;
    select coalesce(sum(taps), 0) into tot from public.traffic_runs
      where user_id = p_user and not test and finished_at >= anc.finished_at;
    if extract(epoch from (now() - anc.started_at)) < (tot + p_taps) * (k->>'secPerTap')::numeric then raise exception 'too fast'; end if;
  end if;

  if p_run is not null then
    update public.traffic_runs set finished_at = now(), taps = p_taps, bumps = p_bumps, log = left(p_log, 20000) where id = ru.id;
  else
    insert into public.traffic_runs (user_id, stage, offline, finished_at, taps, bumps, log)
      values (p_user, p_stage, true, now(), p_taps, p_bumps, left(p_log, 20000));
  end if;

  if not t then
    update public.traffic_profiles set stage = p_stage + 1, cleared_at = now() where user_id = p_user;
    cur := p_stage + 1;
    insert into public.traffic_weekly as w (week, user_id, cleared, cleared_at) values (wk, p_user, 1, now())
      on conflict (week, user_id) do update set cleared = w.cleared + 1, cleared_at = now();
    -- 5주 지난 주간 줄 정리
    delete from public.traffic_weekly where week <= wk - 35;
    got := public._grant_sia_coin(p_user, 'traffic', 'stage:' || p_stage);
  end if;
  -- 15초 규칙 · 하루 한도로 앞서 못 준 판 코인 (이번 판 코인을 줬으면 15초 규칙에 걸려 그대로)
  if not got then perform public._traffic_pay_owed(p_user); end if;
  -- 하루 미션: 깬 판 (시험 판 빼고). 통계는 traffic-finish 가 판 데이터로 만든 p_stats (없으면 — 함수가 아직 옛 판일 때 — 여기 값으로만)
  if not t then
    v_mis := public._mission_add('traffic', p_user, case when jsonb_typeof(p_stats) = 'object' then p_stats else jsonb_build_object('clears', 1, 'perfect', case when p_bumps = 0 then 1 else 0 end) end);
  end if;

  select place into rk from public.traffic_ranking where user_id = p_user;
  select place into wrk from public.traffic_weekly_ranking where user_id = p_user;
  return jsonb_build_object('verified', true, 'test', t, 'stage', cur, 'cleared', cur - 1,
    'rank', rk, 'weekRank', wrk, 'gotCoin', got, 'taps', p_taps, 'bumps', p_bumps,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'missions', v_mis);
end $$;
revoke all on function public.traffic_finish_verified(uuid, uuid, int, int, int, text, jsonb) from public, anon, authenticated;
grant execute on function public.traffic_finish_verified(uuid, uuid, int, int, int, text, jsonb) to service_role;

-- ---------- 8. 업적 ----------

-- 20261207085547 그대로 (하루 미션 코인 포함) + 퍼즐 주간리그 상금 (받은 해피코인 · 우승 · 입상은 카지노 · 퍼즐 리그를 합친다)
create or replace function public._ach_stats(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb := '{}'::jsonb;
  q record;
  v bigint;
begin
  -- 판 수: 시아코인을 받은 판 (sia_coin_logs, 115 my_play_counts 와 같은 표). 카지노는 네 게임을 합친다
  begin
    select s || coalesce(jsonb_object_agg('plays_' || g, n), '{}'::jsonb) into s
    from (select case when game in ('poker', 'holdem', 'blackjack', 'roulette') then 'casino' else game end as g, count(*)::bigint as n
          from public.sia_coin_logs where user_id = p_user group by 1) t;
  exception when others then raise warning '_ach_stats plays: %', sqlerrm;
  end;
  for q in
    select * from (values
      ('days', 'select count(*) from public.attendance_logs where user_id = $1'),
      ('streak', 'select max(streak) from public.attendance_logs where user_id = $1'),
      -- 받은 시아코인 = 판마다 받은 것 + 지갑에 바로 더한 보상 (출석 · 연속 보너스 attendance_logs.sia_bonus, 주말 이벤트, 오늘의 도전 1위, 블록 · 과일 하루 미션, 과일 수박 팡, 카지노 · 퍼즐 주간리그 상금)
      ('coins', 'select coalesce((select sum(amount) from public.sia_coin_logs where user_id = $1), 0)
                + coalesce((select sum(sia_bonus) from public.attendance_logs where user_id = $1), 0)
                + coalesce((select sum(coins) from public.weekend_claims where user_id = $1), 0)
                + coalesce((select sum(coins) from public.daily_top_rewards where user_id = $1), 0)
                + coalesce((select sum(coins) from public.block_missions where user_id = $1), 0)
                + coalesce((select sum(coins) from public.league_prizes where user_id = $1), 0)
                + coalesce((select sum(coins) from public.pleague_prizes where user_id = $1), 0)
                + coalesce((select sum(coins + melon_coins) from public.fruit_missions where user_id = $1), 0)
                + coalesce((select sum(coins) from public.game_missions where user_id = $1), 0)
                + coalesce((select sum(coins) from public.mission_coin_totals where user_id = $1), 0)'),
      ('plays', 'select count(*) from public.sia_coin_logs where user_id = $1'),
      ('tried', 'select count(*) from public.game_visits where user_id = $1 and visits > 0'),
      ('shop', 'select count(*) from public.user_cosmetics where user_id = $1'),
      ('tank_wins', 'select wins from public.player_points where user_id = $1'),
      ('target_best', 'select best from public.target_scores where user_id = $1'),
      ('race_plays', 'select plays from public.race_records where user_id = $1'),
      ('race_best_ms', 'select best_ms from public.race_records where user_id = $1'),
      ('volley_wins', 'select wins from public.volleyball_rankings where user_id = $1'),
      ('survival_maps', 'select count(distinct map_id) from public.survival_records where user_id = $1 and cleared'),
      ('defense_cleared', 'select cleared_stages from public.defense_profiles where user_id = $1'),
      ('defense_stars', 'select total_stars from public.defense_profiles where user_id = $1'),
      ('charge_cleared', 'select cleared_stages from public.charge_profiles where user_id = $1'),
      ('charge_stars', 'select total_stars from public.charge_profiles where user_id = $1'),
      ('finger_cleared', 'select cleared_stages from public.finger_profiles where user_id = $1'),
      ('finger_stars', 'select total_stars from public.finger_profiles where user_id = $1'),
      ('twelve_level', 'select max(level) from public.twelve_profiles where user_id = $1'),
      ('tower_floor', 'select best_floor from public.tower_profiles where user_id = $1'),
      ('card_clears', 'select sum(clears) from public.card_heroes where user_id = $1'),
      ('card_mastery', 'select max(best) from public.card_heroes where user_id = $1 and best >= 0'),
      ('pang_cleared', 'select cleared from public.pang_profiles where user_id = $1'),
      ('pang_stars', 'select total_stars from public.pang_profiles where user_id = $1'),
      ('ace_rush', 'select count(*) from public.ace_records where user_id = $1 and mode = ''rush'' and value > 0'),
      ('ace_best', 'select max(value) from public.ace_records where user_id = $1 and mode = ''arcade_normal'''),
      ('block_best', 'select best from public.block_bests where user_id = $1'),
      ('swipe_best', 'select best from public.swipe_bests where user_id = $1'),
      ('swipe_tile', 'select best_tile from public.swipe_bests where user_id = $1'),
      ('fruit_best', 'select best from public.fruit_bests where user_id = $1'),
      ('fruit_top', 'select top_fruit from public.fruit_bests where user_id = $1'),
      ('box_cleared', 'select greatest(stage - 1, 0) from public.box_profiles where user_id = $1'),
      ('traffic_cleared', 'select greatest(stage - 1, 0) from public.traffic_profiles where user_id = $1'),
      ('wall_wins', 'select wins from public.wall_rankings where user_id = $1'),
      ('walk_total', 'select total from public.walk_profiles where user_id = $1'),
      ('bubble_round', 'select greatest(max_round, best_solo_round) from public.bubble_profiles where user_id = $1'),
      ('bubble_best', 'select best_solo from public.bubble_profiles where user_id = $1'),
      ('war_pvp', 'select pvp_wins from public.war_profiles where user_id = $1'),
      ('war_hard', 'select count(*) from public.war_profiles where user_id = $1 and hard_best is not null'),
      ('dungeon_chapter', 'select best_solo_chapter from public.dungeon_profiles where user_id = $1'),
      ('dungeon_best', 'select best_solo from public.dungeon_profiles where user_id = $1'),
      ('village_level', 'select level from public.village_profiles where user_id = $1'),
      ('village_prosperity', 'select prosperity from public.village_profiles where user_id = $1'),
      ('nyang_days', 'select care_days from public.nyang_profiles where user_id = $1'),
      ('ov_dev', 'select dev from public.ov_profiles where user_id = $1'),
      ('league_wins', 'select (select count(*) from public.league_prizes where user_id = $1 and place = 1)
                       + (select count(*) from public.pleague_prizes where user_id = $1 and place = 1)'),
      ('league_top3', 'select (select count(*) from public.league_prizes where user_id = $1)
                       + (select count(*) from public.pleague_prizes where user_id = $1)')
    ) t(k, sql)
  loop
    begin
      execute q.sql into v using p_user;
      if v is not null then s := s || jsonb_build_object(q.k, v); end if;
    exception when others then
      raise warning '_ach_stats %: %', q.k, sqlerrm; -- 그 게임 표를 못 읽으면 그 값만 뺀다 (표 · 열 이름이 바뀌었으면 로그에 남는다)
    end;
  end loop;
  return s || jsonb_build_object('firsts', public._ach_firsts(p_user));
end $$;
revoke all on function public._ach_stats(uuid) from public, anon, authenticated;

-- 20261207050049 그대로 + 퍼즐 주간리그 상금
create or replace function public._ach_active_since(p_user uuid, p_since timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.sia_coin_logs where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.play_marks where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.game_visits where user_id = p_user and last_at >= p_since)
    or exists (select 1 from public.attendance_logs where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.user_cosmetics where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.weekend_claims where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.daily_top_rewards where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.league_prizes where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.pleague_prizes where user_id = p_user and created_at >= p_since)
$$;
revoke all on function public._ach_active_since(uuid, timestamptz) from public, anon, authenticated;

-- ---------- 9. 기록 없이 끝내기 ----------

-- 이번 주 도전을 기록 없이 끝낸다 (트래픽에서 하트를 다 잃었을 때: 끝내지 않은 판이 '이어하기' 로 남아 하트를 새로 받지 않게).
-- 판 줄도 닫는다. 이미 끝난 도전 · 도전이 없으면 아무것도 안 한다. → 내 도전 (_pleague_me)
create or replace function public.puzzle_league_forfeit(p_game text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); wk date := public._league_week(public._kst_today()); e public.pleague_entries;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform pg_advisory_xact_lock(hashtext('pleague:' || wk::text));
  select * into e from public.pleague_entries where week = wk and user_id = me and game = p_game for update;
  if found and e.finished_at is null then
    update public.pleague_entries set finished_at = now() where week = wk and user_id = me;
    if e.game = 'box' then update public.box_runs set finished_at = now() where id = e.run_id and finished_at is null;
    elsif e.game = 'traffic' then update public.traffic_runs set finished_at = now() where id = e.run_id and finished_at is null;
    end if;
  end if;
  return public._pleague_me(wk, me);
end $$;
revoke all on function public.puzzle_league_forfeit(text) from public, anon;
grant execute on function public.puzzle_league_forfeit(text) to authenticated;
