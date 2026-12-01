-- 146 시아트래픽 (games/traffic): 꽉 막힌 십이지 친구들을 하나씩 빼내요 · 한 판씩 이어지는 길 비우기 퍼즐 · 1인용
-- (시아상자 145_box.sql 과 같은 모양. 다른 점: 걸음 · 밀기 대신 누른 수(taps) · 부딪힌 수(bumps), 시간 검사 누른 수 × 0.15초)
--
-- 판은 기기에서 돌아가고, 서버는 진행 (지금 할 판) · 기록 · 랭킹 · 테마를 맡는다. 판 고르기 · 다시 하기 · 건너뛰기 없음.
--   traffic_state()           → { stage, cleared, lastStage, siaCoins, weekCleared, weekTop: { name, cleared } | null, isAdmin }
--                           stage = 지금 할 판 (stage > lastStage 이면 모든 판을 깸), lastStage = 판 개수 (_traffic_level_count)
--   traffic_start(p_stage)    → { run, stage, test }   판 번호는 서버가 정한다. p_stage 는 관리자만 (시험 판: 진행 · 랭킹 · 시아코인에 안 들어감)
--                           'all cleared' · 'not admin' · 'no level'
--                           같은 판의 안 끝난 판(12시간 안)이 있으면 새로 만들지 않고 그 판 id 를 돌려준다 ([이어서] 로 깬 판이 '너무 빠름'에 걸리지 않게.
--                           12시간이 넘은 판은 새로 만든다: 다시 쓴 판도 24시간 '너무 늦음'까지 12시간 넘게 남게. 기기는 run 이 같을 때만 누르기 기록을 되살린다)
--   traffic_finish_verified(user, run, stage, taps, bumps, log) : Edge Function traffic-finish 가
--       supabase/functions/_shared/traffic 로 그 판을 처음부터 다시 돌려 하트가 남은 채로 모든 캐릭터가 판 밖으로 나간 것을 확인한 결과만 받는다 (service_role 만).
--       run 이 null 이면 기기가 앞 판 기록을 못 보낸 채 이어서 깬 판 (통신이 끊겼을 때). 지금 판인지 보고, 시간은
--       마지막으로 서버에서 시작한 판(offline 아님)의 시작부터 지금까지가 그 판 + 그 뒤 run 없이 깬 판들 + 이번 판 누른 수 × 0.15초 이상인지 본다.
--       → { verified, test, stage(다음 판), cleared, rank, weekRank, gotCoin, siaCoins, taps, bumps }
--       'no run' · 'already finished' · 'too fast' · 'too late' · 'wrong stage' · 'no level' · 'bad result'
-- 확인: 내 판이고, 안 끝났고, 시작한 지 24시간 안이고, 누른 수 × 0.15초보다 빨리 끝나지 않음
--       (games/traffic/src/net/api.ts 의 LIMITS 와 같이 고친다 — tests/sql.test.ts).
-- 시아코인: 판을 처음 깰 때마다 1개 (ref 'stage:<판>', 깬 판은 다시 못 하므로 판마다 한 번. _grant_sia_coin 의 15초 · 하루 100개 제한은 그대로).
--   앞쪽 판은 15초 안에 깨기도 해서 그때 못 준 판 코인은 다음 traffic_start · traffic_finish_verified 때 하나씩 준다 (_traffic_pay_owed, 112 카드배틀과 같은 방식.
--   traffic_state 는 읽기만: 화면이 자주 부르므로 여기서 주면 15초 규칙이 다른 게임 코인을 막는다).
-- 랭킹 (관리자도 넣는다, 132 이후 규칙): traffic_ranking (깬 판 수 → 먼저 달성한 순), traffic_weekly_ranking (이번 주 깬 판 수, 한국 시간 월요일 시작),
--       traffic_weekly_last_top() (지난주 1~3등).
-- 테마 (129_block_themes.sql 과 같은 모양 · 같은 거절 글자, 구매는 게임마다 따로):
--   traffic_themes() → { owned, current, price, siaCoins } · traffic_buy_theme(theme) · traffic_set_theme(theme)
--   테마 목록 · 값은 games/traffic/src/ui/theme-data.ts 와 같이 고친다 (tests/sql.test.ts).
-- 판을 뒤에 덧붙일 때는 새 마이그레이션에서 _traffic_level_count() 만 올린다 (games/traffic 의 npm run sqlrows 가 줄을 찍어 준다).

-- ---------- 진행 · 기록 ----------

create table if not exists public.traffic_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  stage int not null default 1 check (stage >= 1),
  cleared_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.traffic_profiles enable row level security;
revoke all on public.traffic_profiles from anon, authenticated;

create table if not exists public.traffic_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  stage int not null check (stage >= 1),
  test boolean not null default false,
  offline boolean not null default false,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  taps int,
  bumps int,
  log text
);
create index if not exists traffic_runs_user_idx on public.traffic_runs (user_id, started_at desc);
alter table public.traffic_runs enable row level security;
revoke all on public.traffic_runs from anon, authenticated;

-- (주, 사람)마다 그 주에 깬 판 수. 주 = 한국 시간 월요일
create table if not exists public.traffic_weekly (
  week date not null check (extract(isodow from week) = 1),
  user_id uuid not null references public.profiles(id) on delete cascade,
  cleared int not null default 0 check (cleared >= 0),
  cleared_at timestamptz not null default now(),
  primary key (week, user_id)
);
create index if not exists traffic_weekly_rank_idx on public.traffic_weekly (week, cleared desc, cleared_at);
alter table public.traffic_weekly enable row level security;
revoke all on public.traffic_weekly from anon, authenticated;

-- 한계 (games/traffic/src/net/api.ts 의 LIMITS 와 같다)
create or replace function public._traffic_const() returns jsonb language sql immutable as $$
  select '{"secPerTap": 0.15, "maxHours": 24}'::jsonb
$$;
revoke all on function public._traffic_const() from public, anon, authenticated;

-- 판 개수 (supabase/functions/_shared/traffic/levels.ts 의 LEVELS.length 와 같다 — tests/sql.test.ts, npm run sqlrows)
create or replace function public._traffic_level_count() returns int language sql immutable as $$ select 200 $$;
revoke all on function public._traffic_level_count() from public, anon, authenticated;

-- 이번 주 월요일 (한국 날짜)
create or replace function public._traffic_week() returns date language sql stable as $$
  select date_trunc('week', (now() at time zone 'Asia/Seoul'))::date
$$;
revoke all on function public._traffic_week() from public, anon, authenticated;

-- 15초 규칙 · 하루 한도로 못 준 판 코인 하나 (깬 판 = 지금 판보다 앞 판 전부). 줬으면 true
create or replace function public._traffic_pay_owed(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare st int; o int;
begin
  select stage into st from public.traffic_profiles where user_id = p_user;
  if st is null or st <= 1 then return false; end if;
  select min(s) into o from generate_series(1, st - 1) s
    where not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'traffic' and l.ref = 'stage:' || s);
  if o is null then return false; end if;
  return public._grant_sia_coin(p_user, 'traffic', 'stage:' || o);
end $$;
revoke all on function public._traffic_pay_owed(uuid) from public, anon, authenticated;

create or replace function public.traffic_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); st int; wc int; top record; adm boolean;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  select stage into st from public.traffic_profiles where user_id = me;
  st := coalesce(st, 1);
  select cleared into wc from public.traffic_weekly where week = public._traffic_week() and user_id = me;
  select p.nickname, w.cleared into top from public.traffic_weekly w join public.profiles p on p.id = w.user_id
    where w.week = public._traffic_week() and w.cleared > 0 order by w.cleared desc, w.cleared_at asc, w.user_id limit 1;
  select coalesce(is_admin, false) into adm from public.profiles where id = me;
  return jsonb_build_object(
    'stage', st, 'cleared', st - 1, 'lastStage', public._traffic_level_count(), 'weekCleared', coalesce(wc, 0),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'weekTop', case when top.cleared is null then null else jsonb_build_object('name', top.nickname, 'cleared', top.cleared) end,
    'isAdmin', adm);
end $$;
revoke all on function public.traffic_state() from public, anon;
grant execute on function public.traffic_state() to authenticated;

create or replace function public.traffic_start(p_stage int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; st int; t boolean := p_stage is not null;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- 끝을 보내지 않은 오래된 판 정리
  delete from public.traffic_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  if t then
    if not coalesce((select is_admin from public.profiles where id = me), false) then raise exception 'not admin'; end if;
    if p_stage < 1 or p_stage > public._traffic_level_count() then raise exception 'no level'; end if;
    st := p_stage;
  else
    select stage into st from public.traffic_profiles where user_id = me;
    st := coalesce(st, 1);
    if st > public._traffic_level_count() then raise exception 'all cleared'; end if;
    perform public._traffic_pay_owed(me);
    -- 하던 판 이어하기: 같은 판의 안 끝난 판(12시간 안)이 있으면 그 판을 그대로 (처음 시작한 때를 지켜 '너무 빠름'에 걸리지 않게.
    -- 12시간 안이라 24시간 '너무 늦음'까지 12시간 넘게 남는다)
    select id into rid from public.traffic_runs
      where user_id = me and stage = st and not test and finished_at is null and started_at > now() - interval '12 hours'
      order by started_at desc limit 1;
    if rid is not null then return jsonb_build_object('run', rid, 'stage', st, 'test', false); end if;
  end if;
  insert into public.traffic_runs (user_id, stage, test) values (me, st, t) returning traffic_runs.id into rid;
  return jsonb_build_object('run', rid, 'stage', st, 'test', t);
end $$;
revoke all on function public.traffic_start(int) from public, anon;
grant execute on function public.traffic_start(int) to authenticated;

create or replace function public.traffic_finish_verified(p_user uuid, p_run uuid, p_stage int, p_taps int, p_bumps int, p_log text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.traffic_runs; k jsonb := public._traffic_const(); cur int; got boolean := false;
  wk date := public._traffic_week(); rk int; wrk int; t boolean := false; anc public.traffic_runs; tot bigint;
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

  select place into rk from public.traffic_ranking where user_id = p_user;
  select place into wrk from public.traffic_weekly_ranking where user_id = p_user;
  return jsonb_build_object('verified', true, 'test', t, 'stage', cur, 'cleared', cur - 1,
    'rank', rk, 'weekRank', wrk, 'gotCoin', got, 'taps', p_taps, 'bumps', p_bumps,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0));
end $$;

create or replace view public.traffic_ranking as
  select b.user_id, p.nickname, (b.stage - 1) as cleared, b.cleared_at as achieved_at,
    (row_number() over (order by b.stage desc, b.cleared_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.traffic_profiles b join public.profiles p on p.id = b.user_id
  where b.stage > 1;
revoke all on public.traffic_ranking from anon, authenticated;
grant select on public.traffic_ranking to anon, authenticated;

create or replace view public.traffic_weekly_ranking as
  select w.user_id, p.nickname, w.cleared, w.cleared_at as achieved_at,
    (row_number() over (order by w.cleared desc, w.cleared_at asc, w.user_id))::int as place,
    (count(*) over ())::int as total,
    w.week
  from public.traffic_weekly w join public.profiles p on p.id = w.user_id
  -- 이번 주 (_traffic_week() 와 같은 식. 뷰는 보는 사람 권한으로 함수를 불러 여기서는 직접 쓴다)
  where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.cleared > 0;
revoke all on public.traffic_weekly_ranking from anon, authenticated;
grant select on public.traffic_weekly_ranking to anon, authenticated;

-- traffic_finish_verified 는 뷰를 읽으므로 뷰 다음에 권한을 정한다
revoke all on function public.traffic_finish_verified(uuid, uuid, int, int, int, text) from public, anon, authenticated;
grant execute on function public.traffic_finish_verified(uuid, uuid, int, int, int, text) to service_role;

-- 지난주 1~3등 → { today, top: [{ place, nickname, cleared }] }
create or replace function public.traffic_weekly_last_top() returns jsonb
language sql stable security definer set search_path = public as $$
  with ranked as (
    select p.nickname, w.cleared,
      row_number() over (order by w.cleared desc, w.cleared_at asc, w.user_id) as place
    from public.traffic_weekly w join public.profiles p on p.id = w.user_id
    where w.week = public._traffic_week() - 7 and w.cleared > 0
  )
  select jsonb_build_object(
    'today', (now() at time zone 'Asia/Seoul')::date,
    'top', coalesce((select jsonb_agg(jsonb_build_object('place', place, 'nickname', nickname, 'cleared', cleared) order by place) from ranked where place <= 3), '[]'::jsonb))
$$;
revoke all on function public.traffic_weekly_last_top() from public;
grant execute on function public.traffic_weekly_last_top() to anon, authenticated;

insert into public.app_settings (key, value) values ('game_open:traffic', 'false'::jsonb) on conflict (key) do nothing;

-- ---------- 테마 (129_block_themes.sql 과 같은 모양) ----------

create or replace function public._traffic_theme_ids() returns text[]
language sql immutable as $$ select array['jelly', 'gem', 'wood', 'neon', 'xmas']::text[] $$;
revoke all on function public._traffic_theme_ids() from public, anon, authenticated;

create or replace function public._traffic_theme_price() returns int
language sql immutable as $$ select 50 $$;
revoke all on function public._traffic_theme_price() from public, anon, authenticated;

create table if not exists public.traffic_owned_themes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  theme text not null,
  price int not null check (price >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id, theme)
);
alter table public.traffic_owned_themes enable row level security;
revoke all on public.traffic_owned_themes from anon, authenticated;

create table if not exists public.traffic_theme_pick (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  theme text not null default 'basic'
);
alter table public.traffic_theme_pick enable row level security;
revoke all on public.traffic_theme_pick from anon, authenticated;

create or replace function public._traffic_theme_json(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'owned', coalesce((select jsonb_agg(theme order by created_at) from public.traffic_owned_themes where user_id = p_user), '[]'::jsonb),
    'current', coalesce((select theme from public.traffic_theme_pick where user_id = p_user), 'basic'),
    'price', public._traffic_theme_price(),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0))
$$;
revoke all on function public._traffic_theme_json(uuid) from public, anon, authenticated;

create or replace function public.traffic_themes() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  return public._traffic_theme_json(me);
end $$;
revoke all on function public.traffic_themes() from public, anon;
grant execute on function public.traffic_themes() to authenticated;

create or replace function public.traffic_buy_theme(p_theme text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); price int := public._traffic_theme_price(); bal bigint;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_theme is null or not (p_theme = any(public._traffic_theme_ids())) then raise exception 'bad theme'; end if;
  perform public._ensure_wallet(me);
  -- 지갑 줄을 먼저 잠가서 두 번 눌러도 한 번만 빠진다
  select sia_coins into bal from public.wallets where user_id = me for update;
  if exists (select 1 from public.traffic_owned_themes where user_id = me and theme = p_theme) then
    return public._traffic_theme_json(me) || jsonb_build_object('ok', false, 'reason', 'owned');
  end if;
  if bal < price then
    return public._traffic_theme_json(me) || jsonb_build_object('ok', false, 'reason', 'coin');
  end if;
  perform public._spend_sia_coin(me, price, 'traffic', 'theme:' || p_theme);
  insert into public.traffic_owned_themes (user_id, theme, price) values (me, p_theme, price);
  insert into public.traffic_theme_pick (user_id, theme) values (me, p_theme)
    on conflict (user_id) do update set theme = excluded.theme;
  return public._traffic_theme_json(me) || jsonb_build_object('ok', true);
end $$;
revoke all on function public.traffic_buy_theme(text) from public, anon;
grant execute on function public.traffic_buy_theme(text) to authenticated;

create or replace function public.traffic_set_theme(p_theme text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_theme is null or not (p_theme = 'basic' or p_theme = any(public._traffic_theme_ids())) then raise exception 'bad theme'; end if;
  if p_theme <> 'basic' and not exists (select 1 from public.traffic_owned_themes where user_id = me and theme = p_theme) then
    raise exception 'not owned';
  end if;
  insert into public.traffic_theme_pick (user_id, theme) values (me, p_theme)
    on conflict (user_id) do update set theme = excluded.theme;
  return jsonb_build_object('current', p_theme);
end $$;
revoke all on function public.traffic_set_theme(text) from public, anon;
grant execute on function public.traffic_set_theme(text) to authenticated;
