-- 시아벌집 (games/hive): 벌집 판 위에서 한 칸씩 · 베어서 뺏고 또 뺏는 십이지 전술 퍼즐 · 1인용 (시아상자 145_box.sql 과 같은 틀)
--
-- 판은 기기에서 돌아가고, 서버는 진행 (지금 할 판) · 기록 · 랭킹 · 테마를 맡는다. 판 고르기 · 다시 하기 · 건너뛰기 없음.
--   hive_state()           → { stage, cleared, lastStage, siaCoins, weekCleared, weekTop: { name, cleared } | null, isAdmin }
--   hive_start(p_stage)    → { run, stage, test }   판 번호는 서버가 정한다. p_stage 는 관리자만 (시험 판: 진행 · 랭킹 · 해피코인에 안 들어감)
--                            'game closed' · 'all cleared' · 'not admin' · 'no level'. 같은 판의 안 끝난 판(12시간 안)은 같은 run 을 돌려준다.
--   hive_finish_verified(user, run, stage, turns, log, stats) : Edge Function hive-finish 가 supabase/functions/_shared/hive 로
--       그 판을 처음부터 다시 돌려 (내 수 기록 + 정해진 요괴 AI) 요괴가 모두 쓰러졌고 · 내 편이 남았고 · 최대 턴 안인 것만 보낸다 (service_role 만).
--       run 이 null 이면 기기가 앞 판 기록을 못 보낸 채 이어서 깬 판 (시아상자와 같은 시간 검사, 턴 수 × 0.3초).
--       → { verified, test, stage(다음 판), cleared, rank, weekRank, gotCoin, siaCoins, turns, missions, league? }
--       'no run' · 'already finished' · 'too fast' · 'too late' · 'wrong stage' · 'no level' · 'bad result'
-- 확인: 내 판, 안 끝남, 시작한 지 24시간 안, 턴 수 × 0.3초보다 빨리 끝나지 않음 (games/hive/src/net/api.ts LIMITS · _shared/hive/config.ts SEC_PER_TURN — tests/sql.test.ts).
-- 해피코인: 판을 처음 깰 때 1개 (_grant_sia_coin(user, 'hive', 'stage:<n>'), 15초 · 하루 100개 제한 그대로, 못 준 것은 _hive_pay_owed · hive_claim_owed).
-- 랭킹 (관리자 포함): hive_ranking (깬 판 수 → 먼저), hive_weekly_ranking (이번 주, 한국 시간 월요일), hive_weekly_last_top().
-- 테마: hive_themes · hive_buy_theme · hive_set_theme (시아상자와 같은 모양 · 거절 글자, 값 40, 목록은 games/hive/src/ui/theme-data.ts).
-- 하루 미션: _mission_const 에 'hive' 줄 (supabase/functions/_shared/hive/missions.ts), 깬 판(시험 판 빼고)만 _mission_add.
-- 퍼즐 주간리그: 시아상자처럼 시간 게임으로 합류 (판 11~120, 리그 판 = hive_runs 에 test + league, 시간 → 적은 턴 순).
--   다시 정의 (이전 최신): _pleague_games · _pleague_timed · _pleague_stage · _pleague_me · puzzle_league_start · puzzle_league_forfeit
--   ← 20261207094056_puzzle_league.sql, pleague_weeks.game 검사 ← 같은 파일 (hive 더함).
--   닫힌 게임은 주의 게임으로 뽑히지 않으므로(_pleague_pick) 시아벌집이 닫혀 있는 동안 다른 게임의 리그는 그대로다.
-- 주말 이벤트: _weekend_games 에 hive 줄 28 (← 20261208030521_yokai.sql).
-- 업적 전체랭킹 1위 수: _ach_firsts 에 hive_ranking 한 줄 (← 20261208030521_yokai.sql, 로비 BOARDS 와 같은 판).
-- _mission_const ← 20261207085547_puzzle_missions_cleanup.sql (hive 줄 더함).
-- 판을 뒤에 덧붙일 때는 새 마이그레이션에서 _hive_level_count() 만 올린다 (games/hive 의 npm run sqlrows).

-- ---------- 진행 · 기록 ----------

create table if not exists public.hive_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  stage int not null default 1 check (stage >= 1),
  cleared_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.hive_profiles enable row level security;
revoke all on public.hive_profiles from anon, authenticated;

create table if not exists public.hive_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  stage int not null check (stage >= 1),
  test boolean not null default false,
  offline boolean not null default false,
  league date,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  turns int,
  log text
);
create index if not exists hive_runs_user_idx on public.hive_runs (user_id, started_at desc);
alter table public.hive_runs enable row level security;
revoke all on public.hive_runs from anon, authenticated;

create table if not exists public.hive_weekly (
  week date not null check (extract(isodow from week) = 1),
  user_id uuid not null references public.profiles(id) on delete cascade,
  cleared int not null default 0 check (cleared >= 0),
  cleared_at timestamptz not null default now(),
  primary key (week, user_id)
);
create index if not exists hive_weekly_rank_idx on public.hive_weekly (week, cleared desc, cleared_at);
alter table public.hive_weekly enable row level security;
revoke all on public.hive_weekly from anon, authenticated;

-- 한계 (games/hive/src/net/api.ts 의 LIMITS 와 같다)
create or replace function public._hive_const() returns jsonb language sql immutable as $$
  select '{"secPerTurn": 0.3, "maxHours": 24}'::jsonb
$$;
revoke all on function public._hive_const() from public, anon, authenticated;

-- 판 개수 (supabase/functions/_shared/hive/levels.ts 의 LEVELS.length 와 같다 — tests/sql.test.ts, npm run sqlrows)
create or replace function public._hive_level_count() returns int language sql immutable as $$ select 120 $$;
revoke all on function public._hive_level_count() from public, anon, authenticated;

create or replace function public._hive_week() returns date language sql stable as $$
  select date_trunc('week', (now() at time zone 'Asia/Seoul'))::date
$$;
revoke all on function public._hive_week() from public, anon, authenticated;

-- 15초 규칙 · 하루 한도로 못 준 판 코인 하나. 줬으면 true
create or replace function public._hive_pay_owed(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare st int; o int;
begin
  select stage into st from public.hive_profiles where user_id = p_user;
  if st is null or st <= 1 then return false; end if;
  select min(s) into o from generate_series(1, st - 1) s
    where not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'hive' and l.ref = 'stage:' || s);
  if o is null then return false; end if;
  return public._grant_sia_coin(p_user, 'hive', 'stage:' || o);
end $$;
revoke all on function public._hive_pay_owed(uuid) from public, anon, authenticated;

create or replace function public._hive_owed_count(p_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.hive_profiles b, generate_series(1, b.stage - 1) s
  where b.user_id = p_user
    and not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'hive' and l.ref = 'stage:' || s)
$$;
revoke all on function public._hive_owed_count(uuid) from public, anon, authenticated;

create or replace function public.hive_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); st int; wc int; top record; adm boolean;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  select stage into st from public.hive_profiles where user_id = me;
  st := coalesce(st, 1);
  select cleared into wc from public.hive_weekly where week = public._hive_week() and user_id = me;
  select p.nickname, w.cleared into top from public.hive_weekly w join public.profiles p on p.id = w.user_id
    where w.week = public._hive_week() and w.cleared > 0 order by w.cleared desc, w.cleared_at asc, w.user_id limit 1;
  select coalesce(is_admin, false) into adm from public.profiles where id = me;
  return jsonb_build_object(
    'stage', st, 'cleared', st - 1, 'lastStage', public._hive_level_count(), 'weekCleared', coalesce(wc, 0),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'weekTop', case when top.cleared is null then null else jsonb_build_object('name', top.nickname, 'cleared', top.cleared) end,
    'isAdmin', adm);
end $$;
revoke all on function public.hive_state() from public, anon;
grant execute on function public.hive_state() to authenticated;

create or replace function public.hive_start(p_stage int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; st int; t boolean := p_stage is not null;
begin
  perform public._require_open('hive');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  delete from public.hive_runs where user_id = me and finished_at is null and league is null and started_at < now() - interval '2 days';
  if t then
    if not coalesce((select is_admin from public.profiles where id = me), false) then raise exception 'not admin'; end if;
    if p_stage < 1 or p_stage > public._hive_level_count() then raise exception 'no level'; end if;
    st := p_stage;
  else
    select stage into st from public.hive_profiles where user_id = me;
    st := coalesce(st, 1);
    if st > public._hive_level_count() then raise exception 'all cleared'; end if;
    perform public._hive_pay_owed(me);
    select id into rid from public.hive_runs
      where user_id = me and stage = st and not test and finished_at is null and started_at > now() - interval '12 hours'
      order by started_at desc limit 1;
    if rid is not null then return jsonb_build_object('run', rid, 'stage', st, 'test', false); end if;
  end if;
  insert into public.hive_runs (user_id, stage, test) values (me, st, t) returning hive_runs.id into rid;
  return jsonb_build_object('run', rid, 'stage', st, 'test', t);
end $$;
revoke all on function public.hive_start(int) from public, anon;
grant execute on function public.hive_start(int) to authenticated;

create or replace view public.hive_ranking as
  select b.user_id, p.nickname, (b.stage - 1) as cleared, b.cleared_at as achieved_at,
    (row_number() over (order by b.stage desc, b.cleared_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.hive_profiles b join public.profiles p on p.id = b.user_id
  where b.stage > 1;
revoke all on public.hive_ranking from anon, authenticated;
grant select on public.hive_ranking to anon, authenticated;

create or replace view public.hive_weekly_ranking as
  select w.user_id, p.nickname, w.cleared, w.cleared_at as achieved_at,
    (row_number() over (order by w.cleared desc, w.cleared_at asc, w.user_id))::int as place,
    (count(*) over ())::int as total,
    w.week
  from public.hive_weekly w join public.profiles p on p.id = w.user_id
  where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.cleared > 0;
revoke all on public.hive_weekly_ranking from anon, authenticated;
grant select on public.hive_weekly_ranking to anon, authenticated;

create or replace function public.hive_finish_verified(p_user uuid, p_run uuid, p_stage int, p_turns int, p_log text, p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.hive_runs; k jsonb := public._hive_const(); cur int; got boolean := false;
  wk date := public._hive_week(); rk int; wrk int; t boolean := false; anc public.hive_runs; tot bigint; v_mis jsonb;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'no run'; end if;
  if p_stage is null or p_stage < 1 or p_turns is null or p_turns < 1 then raise exception 'bad result'; end if;
  insert into public.hive_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select stage into cur from public.hive_profiles where user_id = p_user for update;
  if p_run is not null then
    select * into ru from public.hive_runs where id = p_run and user_id = p_user for update;
    if ru.id is null then raise exception 'no run'; end if;
    if ru.finished_at is not null then raise exception 'already finished'; end if;
    if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
    if ru.stage <> p_stage then raise exception 'wrong stage'; end if;
    if extract(epoch from (now() - ru.started_at)) < p_turns * (k->>'secPerTurn')::numeric then raise exception 'too fast'; end if;
    t := ru.test;
  end if;
  -- 퍼즐 주간리그 판: 판 줄을 닫고 리그에만 (깬 시간 = 서버 시각, 동점은 적은 턴)
  if ru.league is not null then
    update public.hive_runs set finished_at = now(), turns = p_turns, log = left(p_log, 4000) where id = ru.id;
    return jsonb_build_object('verified', true, 'test', true, 'stage', cur, 'cleared', cur - 1,
      'rank', null, 'weekRank', null, 'gotCoin', false, 'turns', p_turns,
      'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
      'league', public._pleague_record(p_user, 'hive', ru.id, null,
        least(floor(extract(epoch from (now() - ru.started_at)) * 1000), 2000000000)::int, p_turns, null));
  end if;
  if not t then
    if p_stage <> cur then raise exception 'wrong stage'; end if;
    if p_stage > public._hive_level_count() then raise exception 'no level'; end if;
  end if;
  if p_run is null then
    select * into anc from public.hive_runs
      where user_id = p_user and not test and not offline and finished_at is not null
      order by finished_at desc limit 1;
    if anc.id is null then raise exception 'too fast'; end if;
    select coalesce(sum(turns), 0) into tot from public.hive_runs
      where user_id = p_user and not test and finished_at >= anc.finished_at;
    if extract(epoch from (now() - anc.started_at)) < (tot + p_turns) * (k->>'secPerTurn')::numeric then raise exception 'too fast'; end if;
  end if;

  if p_run is not null then
    update public.hive_runs set finished_at = now(), turns = p_turns, log = left(p_log, 4000) where id = ru.id;
  else
    insert into public.hive_runs (user_id, stage, offline, finished_at, turns, log)
      values (p_user, p_stage, true, now(), p_turns, left(p_log, 4000));
  end if;

  if not t then
    update public.hive_profiles set stage = p_stage + 1, cleared_at = now() where user_id = p_user;
    cur := p_stage + 1;
    insert into public.hive_weekly as w (week, user_id, cleared, cleared_at) values (wk, p_user, 1, now())
      on conflict (week, user_id) do update set cleared = w.cleared + 1, cleared_at = now();
    delete from public.hive_weekly where week <= wk - 35;
    got := public._grant_sia_coin(p_user, 'hive', 'stage:' || p_stage);
    if not got then perform public._hive_pay_owed(p_user); end if;
    v_mis := public._mission_add('hive', p_user, case when jsonb_typeof(p_stats) = 'object' then p_stats else jsonb_build_object('clears', 1) end);
  end if;

  select place into rk from public.hive_ranking where user_id = p_user;
  select place into wrk from public.hive_weekly_ranking where user_id = p_user;
  return jsonb_build_object('verified', true, 'test', t, 'stage', cur, 'cleared', cur - 1,
    'rank', rk, 'weekRank', wrk, 'gotCoin', got, 'turns', p_turns,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'missions', v_mis);
end $$;
revoke all on function public.hive_finish_verified(uuid, uuid, int, int, text, jsonb) from public, anon, authenticated;
grant execute on function public.hive_finish_verified(uuid, uuid, int, int, text, jsonb) to service_role;

create or replace function public.hive_weekly_last_top() returns jsonb
language sql stable security definer set search_path = public as $$
  with ranked as (
    select p.nickname, w.cleared,
      row_number() over (order by w.cleared desc, w.cleared_at asc, w.user_id) as place
    from public.hive_weekly w join public.profiles p on p.id = w.user_id
    where w.week = public._hive_week() - 7 and w.cleared > 0
  )
  select jsonb_build_object(
    'today', (now() at time zone 'Asia/Seoul')::date,
    'top', coalesce((select jsonb_agg(jsonb_build_object('place', place, 'nickname', nickname, 'cleared', cleared) order by place) from ranked where place <= 3), '[]'::jsonb))
$$;
revoke all on function public.hive_weekly_last_top() from public;
grant execute on function public.hive_weekly_last_top() to anon, authenticated;

-- 다 깬 뒤 밀린 판 코인 하나씩 (150_box_pay_owed.sql box_claim_owed 와 같다) → { paid, owed, siaCoins }
create or replace function public.hive_claim_owed() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); st int; paid boolean := false;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  select stage into st from public.hive_profiles where user_id = me;
  if coalesce(st, 1) > public._hive_level_count() then
    paid := public._hive_pay_owed(me);
  end if;
  return jsonb_build_object('paid', paid,
    'owed', case when coalesce(st, 1) > public._hive_level_count() then public._hive_owed_count(me) else 0 end,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0));
end $$;
revoke all on function public.hive_claim_owed() from public, anon;
grant execute on function public.hive_claim_owed() to authenticated;

-- 처음에는 닫힘 (관리자가 로비 관리자 줄에서 연다)
insert into public.app_settings (key, value) values ('game_open:hive', 'false'::jsonb) on conflict (key) do nothing;

-- ---------- 테마 (145_box.sql 과 같은 모양) ----------

create or replace function public._hive_theme_ids() returns text[]
language sql immutable as $$ select array['honey', 'jelly', 'gem', 'neon', 'xmas']::text[] $$;
revoke all on function public._hive_theme_ids() from public, anon, authenticated;

create or replace function public._hive_theme_price() returns int
language sql immutable as $$ select 40 $$;
revoke all on function public._hive_theme_price() from public, anon, authenticated;

create table if not exists public.hive_owned_themes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  theme text not null,
  price int not null check (price >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id, theme)
);
alter table public.hive_owned_themes enable row level security;
revoke all on public.hive_owned_themes from anon, authenticated;

create table if not exists public.hive_theme_pick (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  theme text not null default 'basic'
);
alter table public.hive_theme_pick enable row level security;
revoke all on public.hive_theme_pick from anon, authenticated;

create or replace function public._hive_theme_json(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'owned', coalesce((select jsonb_agg(theme order by created_at) from public.hive_owned_themes where user_id = p_user), '[]'::jsonb),
    'current', coalesce((select theme from public.hive_theme_pick where user_id = p_user), 'basic'),
    'price', public._hive_theme_price(),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0))
$$;
revoke all on function public._hive_theme_json(uuid) from public, anon, authenticated;

create or replace function public.hive_themes() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  return public._hive_theme_json(me);
end $$;
revoke all on function public.hive_themes() from public, anon;
grant execute on function public.hive_themes() to authenticated;

create or replace function public.hive_buy_theme(p_theme text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); price int := public._hive_theme_price(); bal bigint;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_theme is null or not (p_theme = any(public._hive_theme_ids())) then raise exception 'bad theme'; end if;
  perform public._ensure_wallet(me);
  select sia_coins into bal from public.wallets where user_id = me for update;
  if exists (select 1 from public.hive_owned_themes where user_id = me and theme = p_theme) then
    return public._hive_theme_json(me) || jsonb_build_object('ok', false, 'reason', 'owned');
  end if;
  if bal < price then
    return public._hive_theme_json(me) || jsonb_build_object('ok', false, 'reason', 'coin');
  end if;
  perform public._spend_sia_coin(me, price, 'hive', 'theme:' || p_theme);
  insert into public.hive_owned_themes (user_id, theme, price) values (me, p_theme, price);
  insert into public.hive_theme_pick (user_id, theme) values (me, p_theme)
    on conflict (user_id) do update set theme = excluded.theme;
  return public._hive_theme_json(me) || jsonb_build_object('ok', true);
end $$;
revoke all on function public.hive_buy_theme(text) from public, anon;
grant execute on function public.hive_buy_theme(text) to authenticated;

create or replace function public.hive_set_theme(p_theme text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_theme is null or not (p_theme = 'basic' or p_theme = any(public._hive_theme_ids())) then raise exception 'bad theme'; end if;
  if p_theme <> 'basic' and not exists (select 1 from public.hive_owned_themes where user_id = me and theme = p_theme) then
    raise exception 'not owned';
  end if;
  insert into public.hive_theme_pick (user_id, theme) values (me, p_theme)
    on conflict (user_id) do update set theme = excluded.theme;
  return jsonb_build_object('current', p_theme);
end $$;
revoke all on function public.hive_set_theme(text) from public, anon;
grant execute on function public.hive_set_theme(text) to authenticated;

-- ---------- 하루 미션: _mission_const 에 hive 줄 (← 20261207085547_puzzle_missions_cleanup.sql) ----------
create or replace function public._mission_const(p_game text) returns jsonb language sql immutable as $$
  select case p_game
    when 'pang' then '{"reward":10,"bonus":20,"stats":["runs","clears","stars","star3","fresh","specials","orbs","breaks","combo"],"max":["combo"],"pool":[["runs3",0,"runs",3],["clears3",0,"clears",3],["stars6",0,"stars",6],["specials10",0,"specials",10],["breaks30",0,"breaks",30],["clears6",1,"clears",6],["star3x3",1,"star3",3],["combo6",1,"combo",6],["orbs1",1,"orbs",1],["specials25",1,"specials",25],["clears12",2,"clears",12],["star3x7",2,"star3",7],["combo9",2,"combo",9],["fresh4",2,"fresh",4],["orbs4",2,"orbs",4]]}'::jsonb
    when 'swipe' then '{"reward":10,"bonus":20,"stats":["runs","total","merges","storms","score","tile"],"max":["score","tile"],"pool":[["runs2",0,"runs",2],["total1200",0,"total",1200],["merges100",0,"merges",100],["score500",0,"score",500],["runs3",1,"runs",3],["total2000",1,"total",2000],["merges180",1,"merges",180],["tile96",1,"tile",96],["score800",1,"score",800],["storm3",1,"storms",3],["total6000",2,"total",6000],["merges450",2,"merges",450],["tile192",2,"tile",192],["score2500",2,"score",2500],["storm10",2,"storms",10]]}'::jsonb
    when 'box' then '{"reward":10,"bonus":20,"stats":["clears","steps","pushes","boxes","bestPush","bestStep","lean"],"max":[],"pool":[["clears2",0,"clears",2],["steps120",0,"steps",120],["pushes30",0,"pushes",30],["boxes6",0,"boxes",6],["bestPush1",0,"bestPush",1],["clears5",1,"clears",5],["steps300",1,"steps",300],["boxes15",1,"boxes",15],["bestPush4",1,"bestPush",4],["lean2",1,"lean",2],["clears15",2,"clears",15],["steps800",2,"steps",800],["boxes40",2,"boxes",40],["bestStep3",2,"bestStep",3],["lean6",2,"lean",6]]}'::jsonb
    when 'traffic' then '{"reward":10,"bonus":20,"stats":["clears","exits","big","perfect"],"max":[],"pool":[["clears3",0,"clears",3],["exits30",0,"exits",30],["big10",0,"big",10],["perfect2",0,"perfect",2],["clears10",1,"clears",10],["exits120",1,"exits",120],["big40",1,"big",40],["perfect7",1,"perfect",7],["clears30",2,"clears",30],["exits400",2,"exits",400],["big120",2,"big",120],["perfect25",2,"perfect",25]]}'::jsonb
    when 'ace' then '{"reward":10,"bonus":20,"stats":["runs","kills","bosses","clears","total","score","time"],"max":["score"],"pool":[["runs2",0,"runs",2],["kills150",0,"kills",150],["total200k",0,"total",200000],["score100k",0,"score",100000],["time180",0,"time",180],["runs4",1,"runs",4],["kills500",1,"kills",500],["bosses2",1,"bosses",2],["clears3",1,"clears",3],["total800k",1,"total",800000],["kills1500",2,"kills",1500],["bosses6",2,"bosses",6],["clears8",2,"clears",8],["total3m",2,"total",3000000],["score1m",2,"score",1000000]]}'::jsonb
    when 'walk' then '{"reward":10,"bonus":20,"stats":["runs","clears","stars","star3","pouches","jumps","walked","far"],"max":["far"],"pool":[["runs2",0,"runs",2],["clears1",0,"clears",1],["jumps60",0,"jumps",60],["pouches6",0,"pouches",6],["walked300",0,"walked",300],["runs5",1,"runs",5],["stars6",1,"stars",6],["jumps200",1,"jumps",200],["pouches20",1,"pouches",20],["far120",1,"far",120],["clears6",2,"clears",6],["star3x3",2,"star3",3],["jumps500",2,"jumps",500],["walked1500",2,"walked",1500],["far250",2,"far",250]]}'::jsonb
    when 'card' then '{"reward":10,"bonus":20,"stats":["runs","floors","wins","elites","bosses","kills","cards","damage","turn"],"max":["turn"],"pool":[["runs1",0,"runs",1],["floors10",0,"floors",10],["wins5",0,"wins",5],["cards60",0,"cards",60],["damage400",0,"damage",400],["floors25",1,"floors",25],["elites2",1,"elites",2],["bosses1",1,"bosses",1],["kills20",1,"kills",20],["turn50",1,"turn",50],["floors60",2,"floors",60],["elites4",2,"elites",4],["bosses3",2,"bosses",3],["damage3000",2,"damage",3000],["turn100",2,"turn",100]]}'::jsonb
    when 'hive' then '{"reward":10,"bonus":20,"stats":["clears","taken","big","flawless","best"],"max":[],"pool":[["clears2",0,"clears",2],["taken15",0,"taken",15],["big1",0,"big",1],["flawless1",0,"flawless",1],["clears5",1,"clears",5],["taken40",1,"taken",40],["big4",1,"big",4],["flawless3",1,"flawless",3],["best2",1,"best",2],["clears12",2,"clears",12],["taken120",2,"taken",120],["big12",2,"big",12],["flawless8",2,"flawless",8],["best6",2,"best",6]]}'::jsonb
  end
$$;
revoke all on function public._mission_const(text) from public, anon, authenticated;

-- ---------- 퍼즐 주간리그 (← 20261207094056_puzzle_league.sql, hive 더함) ----------
alter table public.pleague_weeks drop constraint if exists pleague_weeks_game_check;
alter table public.pleague_weeks add constraint pleague_weeks_game_check check (game in ('pang', 'block', 'box', 'fruit', 'swipe', 'traffic', 'hive'));

create or replace function public._pleague_games() returns text[]
language sql immutable as $$ select array['pang', 'block', 'box', 'fruit', 'swipe', 'traffic', 'hive']::text[] $$;
revoke all on function public._pleague_games() from public, anon, authenticated;

create or replace function public._pleague_timed(p_game text) returns boolean
language sql immutable as $$ select p_game in ('box', 'traffic', 'hive') $$;
revoke all on function public._pleague_timed(text) from public, anon, authenticated;

create or replace function public._pleague_stage(p_game text, p_week date) returns int
language plpgsql stable security definer set search_path = public as $$
declare lo int; hi int;
begin
  if p_game = 'pang' then lo := 11; hi := least(120, public._pang_last());
  elsif p_game = 'box' then lo := 11; hi := least(60, public._box_level_count());
  elsif p_game = 'traffic' then lo := 11; hi := least(100, public._traffic_level_count());
  elsif p_game = 'hive' then lo := 11; hi := least(120, public._hive_level_count());
  else return null;
  end if;
  return lo + (public._daily_seed('pleague-stage:' || p_game, p_week) % (hi - lo + 1))::int;
end $$;
revoke all on function public._pleague_stage(text, date) from public, anon, authenticated;

create or replace function public._pleague_me(p_week date, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e public.pleague_entries; pl bigint; n int; res boolean := false;
begin
  select * into e from public.pleague_entries where week = p_week and user_id = p_user;
  if not found then return null; end if;
  select count(*) into n from public._pleague_ranked(p_week);
  select r.place into pl from public._pleague_ranked(p_week) r where r.user_id = p_user;
  -- 상자 · 트래픽 · 벌집: 끝내지 않은 그 판을 이어서 할 수 있나 (판 줄의 '너무 늦음' 24시간 전까지)
  if e.finished_at is null and public._pleague_timed(e.game) then
    if e.game = 'box' then
      res := exists (select 1 from public.box_runs where id = e.run_id and finished_at is null and started_at > now() - interval '23 hours');
    elsif e.game = 'hive' then
      res := exists (select 1 from public.hive_runs where id = e.run_id and finished_at is null and started_at > now() - interval '23 hours');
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
  elsif p_game = 'hive' then
    insert into public.hive_runs (user_id, stage, test, league) values (me, cur.stage, true, cur.week) returning id into rid;
  else
    insert into public.traffic_runs (user_id, stage, test, league) values (me, cur.stage, true, cur.week) returning id into rid;
  end if;
  insert into public.pleague_entries (week, user_id, game, stage, run_id, started_at) values (cur.week, me, p_game, cur.stage, rid, st);
  return jsonb_build_object('run', rid, 'seed', cur.seed, 'stage', cur.stage, 'week', to_char(cur.week, 'YYYY-MM-DD'),
    'game', p_game, 'resume', false, 'startedAt', st);
end $$;
revoke all on function public.puzzle_league_start(text) from public, anon;
grant execute on function public.puzzle_league_start(text) to authenticated;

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
    elsif e.game = 'hive' then update public.hive_runs set finished_at = now() where id = e.run_id and finished_at is null;
    end if;
  end if;
  return public._pleague_me(wk, me);
end $$;
revoke all on function public.puzzle_league_forfeit(text) from public, anon;
grant execute on function public.puzzle_league_forfeit(text) to authenticated;

-- ---------- 주말 이벤트 (← 20261208012054_dodge.sql, hive 더함) ----------
create or replace function public._weekend_games() returns table (id text, plays text[], ord int)
language sql immutable as $$
  select t.id, t.plays, t.ord::int from (values
    ('tank', array['tank', 'target'], 1), ('matgo', array['matgo'], 2), ('casino', array['poker', 'holdem', 'blackjack', 'roulette'], 3),
    ('race', array['race'], 4), ('volleyball', array['volleyball'], 5), ('survival', array['survival'], 6), ('defense', array['defense'], 7),
    ('charge', array['charge'], 8), ('finger', array['finger'], 9), ('twelve', array['twelve'], 10), ('tower', array['tower'], 11),
    ('card', array['card'], 12), ('pang', array['pang'], 13), ('ace', array['ace'], 14), ('block', array['block'], 15),
    ('swipe', array['swipe'], 16), ('fruit', array['fruit'], 17), ('box', array['box'], 18), ('traffic', array['traffic'], 19),
    ('wall', array['wall'], 20), ('walk', array['walk'], 21), ('bubble', array['bubble'], 22), ('war', array['war'], 23),
    ('dungeon', array['dungeon'], 24), ('dodge', array['dodge'], 25), ('siege', array['siege'], 26), ('yokai', array['yokai'], 27),
    ('hive', array['hive'], 28)
  ) as t(id, plays, ord)
$$;
revoke all on function public._weekend_games() from public, anon, authenticated;

-- ---------- 전체랭킹 1위 수 (업적): 로비 getOverallRanking BOARDS 와 같은 판 — 벌집 깬 판 수 추가 ----------
-- (20261208030521_yokai.sql 정의 위에 hive 한 줄)
create or replace function public._ach_firsts(p_user uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare
  n int := 0;
  b record;
  hit boolean;
begin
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
                where o.wins > m.wins or (o.wins = m.wins and o.wins::numeric / greatest(o.wins + o.losses, 1) > m.wins::numeric / greatest(m.wins + m.losses, 1)))'),
      ('tank', 'select 1 from public.target_scores where user_id = $1 and best > 0 and best = (select max(best) from public.target_scores)'),
      ('casino', 'select 1 from public.wallets where user_id = $1 and chips > 10000 and chips = (select max(chips) from public.wallets)'),
      ('matgo', 'select 1 from public.wallets where user_id = $1 and nyang > 10000 and nyang = (select max(nyang) from public.wallets)')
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

-- ---------- 퍼즐 주간리그 관리자 '자동' 되돌리기 (← 20261207094056_puzzle_league.sql) ----------
-- 누가 이미 시작한 주에 '끄기 → 자동' 으로 돌리면, 고르기 목록에 벌집이 늘어 해시가 다른 게임을 골라도 그 주 게임을 그대로 둔다
-- (전에는 'league started' 로 막혔다. 관리자가 직접 다른 게임을 고르는 것은 그대로 막는다)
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
      -- 자동으로 되돌릴 때는 이미 시작한 주의 게임을 그대로 둔다 (고르기 목록이 바뀌어 해시가 다른 게임을 골라도)
      if p_value = 'auto' then g := cur_game; how := (select w.picked_by from public.pleague_weeks w where w.week = wk);
      else raise exception 'league started'; end if;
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
