-- 시아블스 (games/bls): 색 구덩이를 끌어 같은 색 솜뭉치를 모두 담는 퍼즐 · 시간 제한 없음 · 1인용 (시아벌집 20261208035024_hive.sql 과 같은 틀)
--
-- 판은 기기에서 돌아가고, 서버는 진행 (지금 할 판) · 기록 · 랭킹 · 테마를 맡는다. 판 고르기 · 다시 하기 · 건너뛰기 · 아이템 없음.
--   bls_state()           → { stage, cleared, lastStage, siaCoins, weekCleared, weekTop: { name, cleared } | null, isAdmin }
--   bls_start(p_stage)    → { run, stage, test }   판 번호는 서버가 정한다. p_stage 는 관리자만 (시험 판: 진행 · 랭킹 · 해피코인에 안 들어감)
--   bls_finish_verified(user, run, stage, moves, log, stats) : Edge Function bls-finish 가 supabase/functions/_shared/bls 로
--       그 판을 처음부터 다시 돌려 솜뭉치를 모두 담은 것만 보낸다 (service_role 만). run null = 기기가 앞 판 기록을 못 보낸 채 이어서 깬 판.
-- 확인: 내 판, 안 끝남, 시작한 지 24시간 안, 움직임 수 × 0.15초보다 빨리 끝나지 않음 (games/bls/src/net/api.ts LIMITS — tests/sql.test.ts).
-- 해피코인: 판을 처음 깰 때 1개 (_grant_sia_coin, 15초 · 하루 100개 제한 그대로, 못 준 것은 _bls_pay_owed · bls_claim_owed).
-- 랭킹 (관리자 빼고, rank_profiles): bls_ranking · bls_weekly_ranking · bls_weekly_last_top(). 테마 값 40, 목록은 games/bls/src/ui/theme-data.ts.
-- 판을 뒤에 덧붙일 때는 새 마이그레이션에서 _bls_level_count() 만 올린다 (games/bls 의 npm run sqlrows).
--
-- 다시 정의하는 함수와 이전 최신 정의 (모두 bls 줄만 더함):
--   _mission_const ← 20261208081846_missions_all_games.sql
--   pleague_weeks.game 검사 · _pleague_games · _pleague_timed · _pleague_stage (11~100판) · _pleague_me · puzzle_league_start · puzzle_league_forfeit · _weekend_games (29) ← 20261208035024_hive.sql
--   _ach_firsts ← 20261210133708_ranking_no_admin.sql · lobby_feed ← 20261210091739_feed_reactions.sql

-- ---------- 진행 · 기록 ----------

create table if not exists public.bls_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  stage int not null default 1 check (stage >= 1),
  cleared_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.bls_profiles enable row level security;
revoke all on public.bls_profiles from anon, authenticated;

create table if not exists public.bls_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  stage int not null check (stage >= 1),
  test boolean not null default false,
  offline boolean not null default false,
  league date,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  moves int,
  log text
);
create index if not exists bls_runs_user_idx on public.bls_runs (user_id, started_at desc);
alter table public.bls_runs enable row level security;
revoke all on public.bls_runs from anon, authenticated;

create table if not exists public.bls_weekly (
  week date not null check (extract(isodow from week) = 1),
  user_id uuid not null references public.profiles(id) on delete cascade,
  cleared int not null default 0 check (cleared >= 0),
  cleared_at timestamptz not null default now(),
  primary key (week, user_id)
);
create index if not exists bls_weekly_rank_idx on public.bls_weekly (week, cleared desc, cleared_at);
alter table public.bls_weekly enable row level security;
revoke all on public.bls_weekly from anon, authenticated;

-- 한계 (games/bls/src/net/api.ts 의 LIMITS 와 같다)
create or replace function public._bls_const() returns jsonb language sql immutable as $$
  select '{"secPerMove": 0.15, "maxHours": 24}'::jsonb
$$;
revoke all on function public._bls_const() from public, anon, authenticated;

-- 판 개수 (supabase/functions/_shared/bls/levels.ts 의 LEVELS.length 와 같다 — tests/sql.test.ts, npm run sqlrows)
create or replace function public._bls_level_count() returns int language sql immutable as $$ select 200 $$;
revoke all on function public._bls_level_count() from public, anon, authenticated;

create or replace function public._bls_week() returns date language sql stable as $$
  select date_trunc('week', (now() at time zone 'Asia/Seoul'))::date
$$;
revoke all on function public._bls_week() from public, anon, authenticated;

-- 15초 규칙 · 하루 한도로 못 준 판 코인 하나. 줬으면 true
create or replace function public._bls_pay_owed(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare st int; o int;
begin
  select stage into st from public.bls_profiles where user_id = p_user;
  if st is null or st <= 1 then return false; end if;
  select min(s) into o from generate_series(1, st - 1) s
    where not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'bls' and l.ref = 'stage:' || s);
  if o is null then return false; end if;
  return public._grant_sia_coin(p_user, 'bls', 'stage:' || o);
end $$;
revoke all on function public._bls_pay_owed(uuid) from public, anon, authenticated;

create or replace function public._bls_owed_count(p_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.bls_profiles b, generate_series(1, b.stage - 1) s
  where b.user_id = p_user
    and not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'bls' and l.ref = 'stage:' || s)
$$;
revoke all on function public._bls_owed_count(uuid) from public, anon, authenticated;

create or replace function public.bls_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); st int; wc int; top record; adm boolean;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  select stage into st from public.bls_profiles where user_id = me;
  st := coalesce(st, 1);
  select cleared into wc from public.bls_weekly where week = public._bls_week() and user_id = me;
  select p.nickname, w.cleared into top from public.bls_weekly w join public.rank_profiles p on p.id = w.user_id
    where w.week = public._bls_week() and w.cleared > 0 order by w.cleared desc, w.cleared_at asc, w.user_id limit 1;
  select coalesce(is_admin, false) into adm from public.profiles where id = me;
  return jsonb_build_object(
    'stage', st, 'cleared', st - 1, 'lastStage', public._bls_level_count(), 'weekCleared', coalesce(wc, 0),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'weekTop', case when top.cleared is null then null else jsonb_build_object('name', top.nickname, 'cleared', top.cleared) end,
    'isAdmin', adm);
end $$;
revoke all on function public.bls_state() from public, anon;
grant execute on function public.bls_state() to authenticated;

create or replace function public.bls_start(p_stage int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; st int; t boolean := p_stage is not null;
begin
  perform public._require_open('bls');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  delete from public.bls_runs where user_id = me and finished_at is null and league is null and started_at < now() - interval '2 days';
  if t then
    if not coalesce((select is_admin from public.profiles where id = me), false) then raise exception 'not admin'; end if;
    if p_stage < 1 or p_stage > public._bls_level_count() then raise exception 'no level'; end if;
    st := p_stage;
  else
    select stage into st from public.bls_profiles where user_id = me;
    st := coalesce(st, 1);
    if st > public._bls_level_count() then raise exception 'all cleared'; end if;
    perform public._bls_pay_owed(me);
    select id into rid from public.bls_runs
      where user_id = me and stage = st and not test and finished_at is null and started_at > now() - interval '12 hours'
      order by started_at desc limit 1;
    if rid is not null then return jsonb_build_object('run', rid, 'stage', st, 'test', false); end if;
  end if;
  insert into public.bls_runs (user_id, stage, test) values (me, st, t) returning bls_runs.id into rid;
  return jsonb_build_object('run', rid, 'stage', st, 'test', t);
end $$;
revoke all on function public.bls_start(int) from public, anon;
grant execute on function public.bls_start(int) to authenticated;

create or replace view public.bls_ranking as
  select b.user_id, p.nickname, (b.stage - 1) as cleared, b.cleared_at as achieved_at,
    (row_number() over (order by b.stage desc, b.cleared_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.bls_profiles b join public.rank_profiles p on p.id = b.user_id
  where b.stage > 1;
revoke all on public.bls_ranking from anon, authenticated;
grant select on public.bls_ranking to anon, authenticated;

create or replace view public.bls_weekly_ranking as
  select w.user_id, p.nickname, w.cleared, w.cleared_at as achieved_at,
    (row_number() over (order by w.cleared desc, w.cleared_at asc, w.user_id))::int as place,
    (count(*) over ())::int as total,
    w.week
  from public.bls_weekly w join public.rank_profiles p on p.id = w.user_id
  where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.cleared > 0;
revoke all on public.bls_weekly_ranking from anon, authenticated;
grant select on public.bls_weekly_ranking to anon, authenticated;

create or replace function public.bls_finish_verified(p_user uuid, p_run uuid, p_stage int, p_moves int, p_log text, p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.bls_runs; k jsonb := public._bls_const(); cur int; got boolean := false;
  wk date := public._bls_week(); rk int; wrk int; t boolean := false; anc public.bls_runs; tot bigint; v_mis jsonb;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'no run'; end if;
  if p_stage is null or p_stage < 1 or p_moves is null or p_moves < 1 then raise exception 'bad result'; end if;
  insert into public.bls_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select stage into cur from public.bls_profiles where user_id = p_user for update;
  if p_run is not null then
    select * into ru from public.bls_runs where id = p_run and user_id = p_user for update;
    if ru.id is null then raise exception 'no run'; end if;
    if ru.finished_at is not null then raise exception 'already finished'; end if;
    if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
    if ru.stage <> p_stage then raise exception 'wrong stage'; end if;
    if extract(epoch from (now() - ru.started_at)) < p_moves * (k->>'secPerMove')::numeric then raise exception 'too fast'; end if;
    t := ru.test;
  end if;
  -- 퍼즐 주간리그 판: 판 줄을 닫고 리그에만 (깬 시간 = 서버 시각, 동점은 적은 움직임)
  if ru.league is not null then
    update public.bls_runs set finished_at = now(), moves = p_moves, log = left(p_log, 12000) where id = ru.id;
    return jsonb_build_object('verified', true, 'test', true, 'stage', cur, 'cleared', cur - 1,
      'rank', null, 'weekRank', null, 'gotCoin', false, 'moves', p_moves,
      'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
      'league', public._pleague_record(p_user, 'bls', ru.id, null,
        least(floor(extract(epoch from (now() - ru.started_at)) * 1000), 2000000000)::int, p_moves, null));
  end if;
  if not t then
    if p_stage <> cur then raise exception 'wrong stage'; end if;
    if p_stage > public._bls_level_count() then raise exception 'no level'; end if;
  end if;
  if p_run is null then
    select * into anc from public.bls_runs
      where user_id = p_user and not test and not offline and finished_at is not null
      order by finished_at desc limit 1;
    if anc.id is null then raise exception 'too fast'; end if;
    select coalesce(sum(moves), 0) into tot from public.bls_runs
      where user_id = p_user and not test and finished_at >= anc.finished_at;
    if extract(epoch from (now() - anc.started_at)) < (tot + p_moves) * (k->>'secPerMove')::numeric then raise exception 'too fast'; end if;
  end if;

  if p_run is not null then
    update public.bls_runs set finished_at = now(), moves = p_moves, log = left(p_log, 12000) where id = ru.id;
  else
    insert into public.bls_runs (user_id, stage, offline, finished_at, moves, log)
      values (p_user, p_stage, true, now(), p_moves, left(p_log, 12000));
  end if;

  if not t then
    update public.bls_profiles set stage = p_stage + 1, cleared_at = now() where user_id = p_user;
    cur := p_stage + 1;
    insert into public.bls_weekly as w (week, user_id, cleared, cleared_at) values (wk, p_user, 1, now())
      on conflict (week, user_id) do update set cleared = w.cleared + 1, cleared_at = now();
    delete from public.bls_weekly where week <= wk - 35;
    got := public._grant_sia_coin(p_user, 'bls', 'stage:' || p_stage);
    if not got then perform public._bls_pay_owed(p_user); end if;
    v_mis := public._mission_add('bls', p_user, case when jsonb_typeof(p_stats) = 'object' then p_stats else jsonb_build_object('clears', 1) end);
  end if;

  select place into rk from public.bls_ranking where user_id = p_user;
  select place into wrk from public.bls_weekly_ranking where user_id = p_user;
  return jsonb_build_object('verified', true, 'test', t, 'stage', cur, 'cleared', cur - 1,
    'rank', rk, 'weekRank', wrk, 'gotCoin', got, 'moves', p_moves,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'missions', v_mis);
end $$;
revoke all on function public.bls_finish_verified(uuid, uuid, int, int, text, jsonb) from public, anon, authenticated;
grant execute on function public.bls_finish_verified(uuid, uuid, int, int, text, jsonb) to service_role;

create or replace function public.bls_weekly_last_top() returns jsonb
language sql stable security definer set search_path = public as $$
  with ranked as (
    select p.nickname, w.cleared,
      row_number() over (order by w.cleared desc, w.cleared_at asc, w.user_id) as place
    from public.bls_weekly w join public.rank_profiles p on p.id = w.user_id
    where w.week = public._bls_week() - 7 and w.cleared > 0
  )
  select jsonb_build_object(
    'today', (now() at time zone 'Asia/Seoul')::date,
    'top', coalesce((select jsonb_agg(jsonb_build_object('place', place, 'nickname', nickname, 'cleared', cleared) order by place) from ranked where place <= 3), '[]'::jsonb))
$$;
revoke all on function public.bls_weekly_last_top() from public;
grant execute on function public.bls_weekly_last_top() to anon, authenticated;

-- 다 깬 뒤 밀린 판 코인 하나씩 (150_box_pay_owed.sql box_claim_owed 와 같다) → { paid, owed, siaCoins }
create or replace function public.bls_claim_owed() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); st int; paid boolean := false;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  select stage into st from public.bls_profiles where user_id = me;
  if coalesce(st, 1) > public._bls_level_count() then
    paid := public._bls_pay_owed(me);
  end if;
  return jsonb_build_object('paid', paid,
    'owed', case when coalesce(st, 1) > public._bls_level_count() then public._bls_owed_count(me) else 0 end,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0));
end $$;
revoke all on function public.bls_claim_owed() from public, anon;
grant execute on function public.bls_claim_owed() to authenticated;

-- 처음에는 닫힘 (관리자가 로비 관리자 줄에서 연다)
insert into public.app_settings (key, value) values ('game_open:bls', 'false'::jsonb) on conflict (key) do nothing;

-- ---------- 테마 (145_box.sql 과 같은 모양) ----------

create or replace function public._bls_theme_ids() returns text[]
language sql immutable as $$ select array['jelly', 'gem', 'wood', 'neon', 'xmas']::text[] $$;
revoke all on function public._bls_theme_ids() from public, anon, authenticated;

create or replace function public._bls_theme_price() returns int
language sql immutable as $$ select 40 $$;
revoke all on function public._bls_theme_price() from public, anon, authenticated;

create table if not exists public.bls_owned_themes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  theme text not null,
  price int not null check (price >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id, theme)
);
alter table public.bls_owned_themes enable row level security;
revoke all on public.bls_owned_themes from anon, authenticated;

create table if not exists public.bls_theme_pick (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  theme text not null default 'basic'
);
alter table public.bls_theme_pick enable row level security;
revoke all on public.bls_theme_pick from anon, authenticated;

create or replace function public._bls_theme_json(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'owned', coalesce((select jsonb_agg(theme order by created_at) from public.bls_owned_themes where user_id = p_user), '[]'::jsonb),
    'current', coalesce((select theme from public.bls_theme_pick where user_id = p_user), 'basic'),
    'price', public._bls_theme_price(),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0))
$$;
revoke all on function public._bls_theme_json(uuid) from public, anon, authenticated;

create or replace function public.bls_themes() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  return public._bls_theme_json(me);
end $$;
revoke all on function public.bls_themes() from public, anon;
grant execute on function public.bls_themes() to authenticated;

create or replace function public.bls_buy_theme(p_theme text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); price int := public._bls_theme_price(); bal bigint;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_theme is null or not (p_theme = any(public._bls_theme_ids())) then raise exception 'bad theme'; end if;
  perform public._ensure_wallet(me);
  select sia_coins into bal from public.wallets where user_id = me for update;
  if exists (select 1 from public.bls_owned_themes where user_id = me and theme = p_theme) then
    return public._bls_theme_json(me) || jsonb_build_object('ok', false, 'reason', 'owned');
  end if;
  if bal < price then
    return public._bls_theme_json(me) || jsonb_build_object('ok', false, 'reason', 'coin');
  end if;
  perform public._spend_sia_coin(me, price, 'bls', 'theme:' || p_theme);
  insert into public.bls_owned_themes (user_id, theme, price) values (me, p_theme, price);
  insert into public.bls_theme_pick (user_id, theme) values (me, p_theme)
    on conflict (user_id) do update set theme = excluded.theme;
  return public._bls_theme_json(me) || jsonb_build_object('ok', true);
end $$;
revoke all on function public.bls_buy_theme(text) from public, anon;
grant execute on function public.bls_buy_theme(text) to authenticated;

create or replace function public.bls_set_theme(p_theme text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_theme is null or not (p_theme = 'basic' or p_theme = any(public._bls_theme_ids())) then raise exception 'bad theme'; end if;
  if p_theme <> 'basic' and not exists (select 1 from public.bls_owned_themes where user_id = me and theme = p_theme) then
    raise exception 'not owned';
  end if;
  insert into public.bls_theme_pick (user_id, theme) values (me, p_theme)
    on conflict (user_id) do update set theme = excluded.theme;
  return jsonb_build_object('current', p_theme);
end $$;
revoke all on function public.bls_set_theme(text) from public, anon;
grant execute on function public.bls_set_theme(text) to authenticated;

-- ---------- 하루 미션: _mission_const 에 bls 줄 ----------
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
    when 'race' then '{"reward":10,"bonus":20,"stats":["runs","jumps","slides","boosts","dodged","clean","fast","rocket"],"max":[],"pool":[["runs2",0,"runs",2],["jumps20",0,"jumps",20],["slides8",0,"slides",8],["boosts5",0,"boosts",5],["dodged20",0,"dodged",20],["runs5",1,"runs",5],["jumps60",1,"jumps",60],["boosts15",1,"boosts",15],["clean1",1,"clean",1],["fast2",1,"fast",2],["runs10",2,"runs",10],["slides40",2,"slides",40],["dodged120",2,"dodged",120],["clean3",2,"clean",3],["rocket1",2,"rocket",1]]}'::jsonb
    when 'charge' then '{"reward":10,"bonus":20,"stats":["runs","clears","stars","star3","kills","peak","far"],"max":["peak","far"],"pool":[["runs2",0,"runs",2],["clears1",0,"clears",1],["stars3",0,"stars",3],["kills150",0,"kills",150],["peak300",0,"peak",300],["runs5",1,"runs",5],["clears4",1,"clears",4],["stars9",1,"stars",9],["kills600",1,"kills",600],["far500",1,"far",500],["clears8",2,"clears",8],["star3x5",2,"star3",5],["kills2000",2,"kills",2000],["peak1000",2,"peak",1000],["far1500",2,"far",1500]]}'::jsonb
    when 'finger' then '{"reward":10,"bonus":20,"stats":["runs","clears","stars","star3","kills","combos","specials","floors"],"max":["floors"],"pool":[["runs2",0,"runs",2],["clears1",0,"clears",1],["kills10",0,"kills",10],["combos8",0,"combos",8],["specials3",0,"specials",3],["runs4",1,"runs",4],["clears3",1,"clears",3],["stars8",1,"stars",8],["kills30",1,"kills",30],["floors5",1,"floors",5],["clears6",2,"clears",6],["star3x4",2,"star3",4],["kills60",2,"kills",60],["combos60",2,"combos",60],["floors15",2,"floors",15]]}'::jsonb
    when 'tower' then '{"reward":10,"bonus":20,"stats":["floors","kills","bosses","chests","skills","flawless"],"max":[],"pool":[["floors2",0,"floors",2],["kills30",0,"kills",30],["chests2",0,"chests",2],["skills10",0,"skills",10],["floors5",1,"floors",5],["kills100",1,"kills",100],["chests5",1,"chests",5],["skills40",1,"skills",40],["flawless1",1,"flawless",1],["floors12",2,"floors",12],["kills250",2,"kills",250],["chests12",2,"chests",12],["flawless3",2,"flawless",3],["bosses1",2,"bosses",1]]}'::jsonb
    when 'twelve' then '{"reward":10,"bonus":20,"stats":["runs","clears","kills","elites","bosses","stars","floors"],"max":[],"pool":[["runs2",0,"runs",2],["clears1",0,"clears",1],["kills50",0,"kills",50],["elites2",0,"elites",2],["floors2",0,"floors",2],["clears4",1,"clears",4],["kills150",1,"kills",150],["elites6",1,"elites",6],["stars6",1,"stars",6],["floors5",1,"floors",5],["clears10",2,"clears",10],["kills400",2,"kills",400],["bosses2",2,"bosses",2],["stars15",2,"stars",15],["floors12",2,"floors",12]]}'::jsonb
    when 'wall' then '{"reward":10,"bonus":20,"stats":["games","wins","cells","walls","breaks","hard","best"],"max":["best"],"pool":[["games2",0,"games",2],["wins1",0,"wins",1],["cells30",0,"cells",30],["walls20",0,"walls",20],["breaks1",0,"breaks",1],["games5",1,"games",5],["wins3",1,"wins",3],["cells80",1,"cells",80],["walls50",1,"walls",50],["best25",1,"best",25],["games10",2,"games",10],["wins6",2,"wins",6],["cells180",2,"cells",180],["best30",2,"best",30],["hard2",2,"hard",2]]}'::jsonb
    when 'war' then '{"reward":10,"bonus":20,"stats":["runs","wins","strong","battles","regions","turns"],"max":["regions"],"pool":[["runs1",0,"runs",1],["battles5",0,"battles",5],["regions9",0,"regions",9],["turns6",0,"turns",6],["runs2",1,"runs",2],["wins1",1,"wins",1],["battles12",1,"battles",12],["regions11",1,"regions",11],["turns15",1,"turns",15],["wins3",2,"wins",3],["strong2",2,"strong",2],["battles25",2,"battles",25],["regions13",2,"regions",13],["turns30",2,"turns",30]]}'::jsonb
    when 'siege' then '{"reward":10,"bonus":20,"stats":["runs","wins","stars","kills","summons","castle","bosses"],"max":[],"pool":[["runs2",0,"runs",2],["wins1",0,"wins",1],["kills40",0,"kills",40],["summons30",0,"summons",30],["castle1500",0,"castle",1500],["runs5",1,"runs",5],["wins3",1,"wins",3],["stars6",1,"stars",6],["kills150",1,"kills",150],["bosses1",1,"bosses",1],["wins6",2,"wins",6],["stars15",2,"stars",15],["kills400",2,"kills",400],["castle12000",2,"castle",12000],["bosses3",2,"bosses",3]]}'::jsonb
    when 'tank' then '{"reward":10,"bonus":20,"stats":["runs","wins","damage","best","healthy"],"max":["best"],"pool":[["runs2",0,"runs",2],["wins1",0,"wins",1],["damage1000",0,"damage",1000],["best400",0,"best",400],["runs4",1,"runs",4],["wins3",1,"wins",3],["damage3000",1,"damage",3000],["best600",1,"best",600],["healthy1",1,"healthy",1],["runs8",2,"runs",8],["wins6",2,"wins",6],["damage8000",2,"damage",8000],["best800",2,"best",800],["healthy3",2,"healthy",3]]}'::jsonb
    when 'bubble' then '{"reward":10,"bonus":20,"stats":["runs","kills","pops","chain","letters","eats","rounds","bosses","score"],"max":["chain","score"],"pool":[["runs2",0,"runs",2],["kills20",0,"kills",20],["pops60",0,"pops",60],["rounds4",0,"rounds",4],["eats20",0,"eats",20],["runs4",1,"runs",4],["kills80",1,"kills",80],["chain3",1,"chain",3],["letters5",1,"letters",5],["rounds12",1,"rounds",12],["bosses1",1,"bosses",1],["kills200",2,"kills",200],["chain5",2,"chain",5],["rounds30",2,"rounds",30],["bosses3",2,"bosses",3],["score200k",2,"score",200000]]}'::jsonb
    when 'dungeon' then '{"reward":10,"bonus":20,"stats":["runs","kills","bosses","chapters","levels","damage"],"max":[],"pool":[["kills30",0,"kills",30],["chapters1",0,"chapters",1],["bosses1",0,"bosses",1],["levels2",0,"levels",2],["damage3k",0,"damage",3000],["kills100",1,"kills",100],["chapters3",1,"chapters",3],["bosses3",1,"bosses",3],["levels5",1,"levels",5],["damage10k",1,"damage",10000],["runs1",2,"runs",1],["kills250",2,"kills",250],["chapters6",2,"chapters",6],["bosses6",2,"bosses",6],["damage25k",2,"damage",25000]]}'::jsonb
    when 'yokai' then '{"reward":10,"bonus":20,"stats":["runs","clears","kills","treasure","bosses","nodeath","time","score"],"max":["score"],"pool":[["runs2",0,"runs",2],["clears1",0,"clears",1],["kills15",0,"kills",15],["treasure3",0,"treasure",3],["time180",0,"time",180],["runs5",1,"runs",5],["clears2",1,"clears",2],["kills50",1,"kills",50],["bosses2",1,"bosses",2],["score15k",1,"score",15000],["clears4",2,"clears",4],["kills150",2,"kills",150],["bosses4",2,"bosses",4],["nodeath1",2,"nodeath",1],["score25k",2,"score",25000]]}'::jsonb
    when 'volleyball' then '{"reward":10,"bonus":20,"stats":["matches","wins","points","sweeps"],"max":[],"pool":[["matches2",0,"matches",2],["wins1",0,"wins",1],["points4",0,"points",4],["matches4",1,"matches",4],["wins2",1,"wins",2],["points10",1,"points",10],["sweeps1",1,"sweeps",1],["matches8",2,"matches",8],["wins5",2,"wins",5],["points24",2,"points",24],["sweeps3",2,"sweeps",3]]}'::jsonb
    when 'survival' then '{"reward":10,"bonus":20,"stats":["runs","clears","kills","bosses","cakes","time","long"],"max":["long"],"pool":[["runs2",0,"runs",2],["kills300",0,"kills",300],["time300",0,"time",300],["cakes3",0,"cakes",3],["long120",0,"long",120],["runs4",1,"runs",4],["kills1000",1,"kills",1000],["bosses2",1,"bosses",2],["clears1",1,"clears",1],["long240",1,"long",240],["kills3000",2,"kills",3000],["bosses5",2,"bosses",5],["clears3",2,"clears",3],["time1200",2,"time",1200],["cakes12",2,"cakes",12]]}'::jsonb
    when 'defense' then '{"reward":10,"bonus":20,"stats":["runs","clears","stars","star3","kills","time"],"max":[],"pool":[["runs2",0,"runs",2],["clears1",0,"clears",1],["stars3",0,"stars",3],["kills120",0,"kills",120],["time360",0,"time",360],["runs4",1,"runs",4],["clears3",1,"clears",3],["stars7",1,"stars",7],["star3x1",1,"star3",1],["kills350",1,"kills",350],["clears6",2,"clears",6],["stars15",2,"stars",15],["star3x4",2,"star3",4],["kills900",2,"kills",900],["time1500",2,"time",1500]]}'::jsonb
    when 'bls' then '{"reward":10,"bonus":20,"stats":["clears","fluffs","pits","lean","best","combo"],"max":["combo"],"pool":[["clears2",0,"clears",2],["fluffs40",0,"fluffs",40],["pits6",0,"pits",6],["combo5",0,"combo",5],["clears5",1,"clears",5],["fluffs120",1,"fluffs",120],["pits20",1,"pits",20],["lean3",1,"lean",3],["combo8",1,"combo",8],["clears12",2,"clears",12],["fluffs350",2,"fluffs",350],["pits60",2,"pits",60],["lean8",2,"lean",8],["best3",2,"best",3]]}'::jsonb
  end
$$;
revoke all on function public._mission_const(text) from public, anon, authenticated;

-- ---------- 퍼즐 주간리그 (← 20261208035024_hive.sql, bls 더함) ----------
alter table public.pleague_weeks drop constraint if exists pleague_weeks_game_check;
alter table public.pleague_weeks add constraint pleague_weeks_game_check check (game in ('pang', 'block', 'box', 'fruit', 'swipe', 'traffic', 'hive', 'bls'));

create or replace function public._pleague_games() returns text[]
language sql immutable as $$ select array['pang', 'block', 'box', 'fruit', 'swipe', 'traffic', 'hive', 'bls']::text[] $$;
revoke all on function public._pleague_games() from public, anon, authenticated;

create or replace function public._pleague_timed(p_game text) returns boolean
language sql immutable as $$ select p_game in ('box', 'traffic', 'hive', 'bls') $$;
revoke all on function public._pleague_timed(text) from public, anon, authenticated;

create or replace function public._pleague_stage(p_game text, p_week date) returns int
language plpgsql stable security definer set search_path = public as $$
declare lo int; hi int;
begin
  if p_game = 'pang' then lo := 11; hi := least(120, public._pang_last());
  elsif p_game = 'box' then lo := 11; hi := least(60, public._box_level_count());
  elsif p_game = 'traffic' then lo := 11; hi := least(100, public._traffic_level_count());
  elsif p_game = 'hive' then lo := 11; hi := least(120, public._hive_level_count());
  elsif p_game = 'bls' then lo := 11; hi := least(100, public._bls_level_count());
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
  -- 상자 · 트래픽 · 벌집 · 블스: 끝내지 않은 그 판을 이어서 할 수 있나 (판 줄의 '너무 늦음' 24시간 전까지)
  if e.finished_at is null and public._pleague_timed(e.game) then
    if e.game = 'box' then
      res := exists (select 1 from public.box_runs where id = e.run_id and finished_at is null and started_at > now() - interval '23 hours');
    elsif e.game = 'hive' then
      res := exists (select 1 from public.hive_runs where id = e.run_id and finished_at is null and started_at > now() - interval '23 hours');
    elsif e.game = 'bls' then
      res := exists (select 1 from public.bls_runs where id = e.run_id and finished_at is null and started_at > now() - interval '23 hours');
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
    -- 상자 · 트래픽 · 벌집 · 블스: 끝내지 않은 그 판 이어하기 (시간은 처음부터 계속)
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
  elsif p_game = 'bls' then
    insert into public.bls_runs (user_id, stage, test, league) values (me, cur.stage, true, cur.week) returning id into rid;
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
    elsif e.game = 'bls' then update public.bls_runs set finished_at = now() where id = e.run_id and finished_at is null;
    end if;
  end if;
  return public._pleague_me(wk, me);
end $$;
revoke all on function public.puzzle_league_forfeit(text) from public, anon;
grant execute on function public.puzzle_league_forfeit(text) to authenticated;

-- ---------- 주말 이벤트 (← 20261208035024_hive.sql, bls 더함) ----------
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
    ('hive', array['hive'], 28), ('bls', array['bls'], 29)
  ) as t(id, plays, ord)
$$;
revoke all on function public._weekend_games() from public, anon, authenticated;

-- ---------- 전체랭킹 1위 수 (업적) ----------
create or replace function public._ach_firsts(p_user uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare
  n int := 0;
  b record;
  hit boolean;
begin
  if exists (select 1 from public.profiles where id = p_user and coalesce(is_admin, false)) then return 0; end if; -- 관리자는 랭킹에 없다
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
      ('bls', 'select 1 from public.bls_ranking where place = 1 and user_id = $1'),
      -- 탱크 승수: 로비와 같은 순서 (승수 → 승률, wallet.js tankWinRanking). 둘 다 같으면 함께 1등
      ('tank', 'select 1 from public.player_points m where m.user_id = $1 and m.wins > 0 and not exists (select 1 from public.player_points o
                join public.rank_profiles op on op.id = o.user_id
                where o.wins > m.wins or (o.wins = m.wins and o.wins::numeric / greatest(o.wins + o.losses, 1) > m.wins::numeric / greatest(m.wins + m.losses, 1)))'),
      ('tank', 'select 1 from public.target_scores where user_id = $1 and best > 0 and best = (select max(t.best) from public.target_scores t join public.rank_profiles tp on tp.id = t.user_id)'),
      ('casino', 'select 1 from public.wallets where user_id = $1 and chips > 10000 and chips = (select max(w.chips) from public.wallets w join public.rank_profiles wp on wp.id = w.user_id)'),
      ('matgo', 'select 1 from public.wallets where user_id = $1 and nyang > 10000 and nyang = (select max(w.nyang) from public.wallets w join public.rank_profiles wp on wp.id = w.user_id)')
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

-- ---------- 친구 소식: 깬 판 ----------
create or replace function public.lobby_feed(p_limit int default 20) returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid() as id),
  who as (
    select p.id, p.nickname from public.profiles p, me
    where me.id is not null and p.id <> me.id and not p.is_admin
  ),
  ach as (
    select a.user_id, a.ach_id, a.achieved_at,
           row_number() over (partition by a.user_id order by a.achieved_at desc, a.ach_id) as rn,
           count(*) over (partition by a.user_id) as cnt
    from public.user_achievements a
    where a.achieved_at > now() - interval '7 days'
  ),
  ev as (
    select 'ach'::text as k, ach_id as g, user_id, null::bigint as v, achieved_at as at, null::boolean as b, (cnt - 1)::int as more
      from ach where rn = 1
    union all
    select 'stage', 'pang', t.user_id, t.cleared::bigint, t.stars_at,
           t.cleared > (select m.cleared from public.pang_profiles m, me where m.user_id = me.id and m.cleared > 0), 0
      from public.pang_profiles t where t.cleared > 0
    union all
    select 'stage', 'traffic', t.user_id, (t.stage - 1)::bigint, t.cleared_at,
           t.stage > (select m.stage from public.traffic_profiles m, me where m.user_id = me.id and m.stage > 1), 0
      from public.traffic_profiles t where t.stage > 1
    union all
    select 'stage', 'box', t.user_id, (t.stage - 1)::bigint, t.cleared_at,
           t.stage > (select m.stage from public.box_profiles m, me where m.user_id = me.id and m.stage > 1), 0
      from public.box_profiles t where t.stage > 1
    union all
    select 'stage', 'hive', t.user_id, (t.stage - 1)::bigint, t.cleared_at,
           t.stage > (select m.stage from public.hive_profiles m, me where m.user_id = me.id and m.stage > 1), 0
      from public.hive_profiles t where t.stage > 1
    union all
    select 'stage', 'bls', t.user_id, (t.stage - 1)::bigint, t.cleared_at,
           t.stage > (select m.stage from public.bls_profiles m, me where m.user_id = me.id and m.stage > 1), 0
      from public.bls_profiles t where t.stage > 1
    union all
    select 'best', 'block', t.user_id, t.best::bigint, t.best_at,
           t.best > (select m.best from public.block_bests m, me where m.user_id = me.id and m.best > 0), 0
      from public.block_bests t where t.best > 0
    union all
    select 'best', 'swipe', t.user_id, t.best::bigint, t.best_at,
           t.best > (select m.best from public.swipe_bests m, me where m.user_id = me.id and m.best > 0), 0
      from public.swipe_bests t where t.best > 0
    union all
    select 'best', 'fruit', t.user_id, t.best::bigint, t.best_at,
           t.best > (select m.best from public.fruit_bests m, me where m.user_id = me.id and m.best > 0), 0
      from public.fruit_bests t where t.best > 0
    union all
    select 'best', 'tower', t.user_id, t.best_floor::bigint, t.best_at,
           t.best_floor > (select m.best_floor from public.tower_profiles m, me where m.user_id = me.id and m.best_floor > 0), 0
      from public.tower_profiles t where t.best_floor > 0
    union all
    select 'best', 'walk', t.user_id, t.endless_best::bigint, t.endless_at,
           t.endless_best > (select m.endless_best from public.walk_profiles m, me where m.user_id = me.id and m.endless_best > 0), 0
      from public.walk_profiles t where t.endless_best > 0
    union all
    select 'prize', 'league:' || t.game, t.user_id, t.place::bigint, t.created_at, null, 0
      from public.league_prizes t
    union all
    select 'prize', 'pleague:' || t.game, t.user_id, t.place::bigint, t.created_at, null, 0
      from public.pleague_prizes t
    union all
    select 'hot', l.game, l.user_id, count(*)::bigint, max(l.created_at), null, 0
      from public.sia_coin_logs l
      where l.created_at >= (date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')
      group by l.game, l.user_id having count(*) >= 10
  ),
  mine as (
    select e.*, w.nickname, row_number() over (partition by e.user_id order by e.at desc, e.k, e.g) as urn
    from ev e join who w on w.id = e.user_id
    where e.at is not null and e.at > now() - interval '7 days'
  ),
  top as (
    select m.*,
           case m.k when 'ach' then ''
                    when 'stage' then m.v::text
                    when 'best' then m.v::text
                    else to_char((m.at at time zone 'Asia/Seoul')::date, 'YYYY-MM-DD') end as ref
    from mine m where m.urn <= 3 order by m.at desc, m.k, m.g limit greatest(1, least(coalesce(p_limit, 20), 50))
  )
  select coalesce(jsonb_agg(jsonb_build_object('k', x.k, 'g', x.g, 'n', x.nickname, 'v', x.v, 'at', x.at, 'b', coalesce(x.b, false), 'more', x.more,
                                               'u', x.user_id, 'r', x.ref)
                            || public._feed_react_line((select id from me), x.user_id, x.k, x.g, x.ref)
                            order by x.at desc, x.k, x.g), '[]'::jsonb)
  from top x;
$$;
revoke all on function public.lobby_feed(int) from public, anon;
grant execute on function public.lobby_feed(int) to authenticated;
