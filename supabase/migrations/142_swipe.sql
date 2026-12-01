-- 142 시아스와이프 (games/swipe): 4×4 숫자 합치기 퍼즐 (Threes 규칙) · 1인용 · 더 밀 수 없을 때까지
--
-- 판은 기기에서 돌아가고, 서버는 시작 · 끝 · 기록을 맡는다 (시아블록 122 와 같은 방식).
--   swipe_state()  → { best, bestAt, bestTile, weekBest, siaCoins, weekTop: { name, score } | null }
--   swipe_start()  → { run, seed }   (시드는 서버가 고른다)
--   swipe_finish_verified(user, run, result, claimed, log) : Edge Function swipe-finish 가
--       supabase/functions/_shared/swipe 로 시드부터 밀기 기록을 다시 돌려 얻은 결과만 받는다 (service_role 만).
--       → { score, verified, best, weekBest, bestTile, newBest, rank, weekRank, gotCoin, siaCoins }
--       'no run' · 'already finished' · 'too fast' · 'too late' · 'bad result'
-- 확인: 내 판이고, 안 끝났고, 시작한 지 24시간 안이고, 민 횟수 × 0.12초보다 빨리 끝나지 않음
--       (games/swipe/src/net/api.ts 의 LIMITS 와 같이 고친다 — tests/sql.test.ts).
-- 기기가 보낸 점수가 서버 계산과 다르면 판은 끝내되 기록 · 랭킹 · 시아코인에 넣지 않는다 (verified false).
-- 시아코인: 끝낸 판마다 1개 (게임 id 'swipe', _grant_sia_coin 의 15초 · 하루 100개 제한은 그대로). 멈춤에서 나간 판은 끝을 보내지 않아 없다.
-- 랭킹 (관리자도 넣는다, 132 이후 규칙): swipe_ranking (각자 최고 점수 → 먼저 달성한 순),
--       swipe_weekly_ranking (이번 주, 한국 시간 월요일 시작), swipe_weekly_last_top() (지난주 1~3등).
--
-- 테마 (129_block_themes.sql 과 같은 방식, 구매는 게임마다 따로):
--   테마 5가지 (games/swipe/src/ui/theme-data.ts 의 THEME_IDS · THEME_PRICE 와 같이 고친다 — tests/sql.test.ts). 'basic' 은 누구나 무료.
--   swipe_themes()            → { owned: [..], current, price, siaCoins }
--   swipe_buy_theme(theme)    → { ok: true, siaCoins, owned, current } | { ok: false, reason: 'owned' | 'coin', owned, current, siaCoins, price }
--                               사면 바로 그 테마를 쓴다. 'bad theme'
--   swipe_set_theme(theme)    → { current }   'bad theme' · 'not owned'

create table if not exists public.swipe_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  seed bigint not null check (seed >= 0),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  score int,
  moves int,
  max_tile int,
  verified boolean,
  log text
);
create index if not exists swipe_runs_user_idx on public.swipe_runs (user_id, started_at desc);
alter table public.swipe_runs enable row level security;
revoke all on public.swipe_runs from anon, authenticated;

-- 각자 최고 기록 하나 (best_tile 은 최고 점수 판과 상관없이 지금까지 만든 가장 큰 숫자)
create table if not exists public.swipe_bests (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  best int not null default 0 check (best >= 0),
  best_at timestamptz,
  best_tile int not null default 0,
  max_tile int not null default 0,
  moves int not null default 0,
  plays int not null default 0
);
alter table public.swipe_bests enable row level security;
revoke all on public.swipe_bests from anon, authenticated;

-- (주, 사람)마다 그 주 최고 점수 하나. 주 = 한국 시간 월요일
create table if not exists public.swipe_weekly (
  week date not null check (extract(isodow from week) = 1),
  user_id uuid not null references public.profiles(id) on delete cascade,
  best int not null check (best >= 0),
  best_at timestamptz not null default now(),
  max_tile int not null default 0,
  plays int not null default 1,
  primary key (week, user_id)
);
create index if not exists swipe_weekly_rank_idx on public.swipe_weekly (week, best desc, best_at);
alter table public.swipe_weekly enable row level security;
revoke all on public.swipe_weekly from anon, authenticated;

-- 한계 (games/swipe/src/net/api.ts 의 LIMITS 와 같다)
create or replace function public._swipe_const() returns jsonb language sql immutable as $$
  select '{"secPerMove": 0.12, "maxHours": 24}'::jsonb
$$;
revoke all on function public._swipe_const() from public, anon, authenticated;

-- 이번 주 월요일 (한국 날짜)
create or replace function public._swipe_week() returns date language sql stable as $$
  select date_trunc('week', (now() at time zone 'Asia/Seoul'))::date
$$;
revoke all on function public._swipe_week() from public, anon, authenticated;

create or replace function public.swipe_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); b public.swipe_bests; wb int; top record;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  select * into b from public.swipe_bests where user_id = me;
  select best into wb from public.swipe_weekly where week = public._swipe_week() and user_id = me;
  select p.nickname, w.best into top from public.swipe_weekly w join public.profiles p on p.id = w.user_id
    where w.week = public._swipe_week() order by w.best desc, w.best_at asc, w.user_id limit 1;
  return jsonb_build_object(
    'best', coalesce(b.best, 0), 'bestAt', b.best_at, 'bestTile', coalesce(b.best_tile, 0), 'weekBest', coalesce(wb, 0),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'weekTop', case when top.best is null then null else jsonb_build_object('name', top.nickname, 'score', top.best) end);
end $$;
revoke all on function public.swipe_state() from public, anon;
grant execute on function public.swipe_state() to authenticated;

create or replace function public.swipe_start() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; sd bigint := floor(random() * 2147483647)::bigint;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- 끝을 보내지 않은 오래된 판 정리
  delete from public.swipe_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  insert into public.swipe_runs (user_id, seed) values (me, sd) returning swipe_runs.id into rid;
  return jsonb_build_object('run', rid, 'seed', sd);
end $$;
revoke all on function public.swipe_start() from public, anon;
grant execute on function public.swipe_start() to authenticated;

create or replace function public.swipe_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_claimed int, p_log text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.swipe_runs; k jsonb := public._swipe_const(); b public.swipe_bests;
  sc int; mv int; mt int; ok boolean; got boolean := false; nb boolean := false;
  wk date := public._swipe_week(); rk int; wrk int; prev int;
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
  if ok then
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
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0));
end $$;
revoke all on function public.swipe_finish_verified(uuid, uuid, jsonb, int, text) from public, anon, authenticated;
grant execute on function public.swipe_finish_verified(uuid, uuid, jsonb, int, text) to service_role;

-- 랭킹 (관리자도 넣는다 — 132_admin_in_ranking.sql 이후 규칙)
create or replace view public.swipe_ranking as
  select b.user_id, p.nickname, b.best, b.max_tile, b.best_tile, b.moves, b.best_at as achieved_at,
    (row_number() over (order by b.best desc, b.best_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.swipe_bests b join public.profiles p on p.id = b.user_id
  where b.best > 0;
revoke all on public.swipe_ranking from anon, authenticated;
grant select on public.swipe_ranking to anon, authenticated;

create or replace view public.swipe_weekly_ranking as
  select w.user_id, p.nickname, w.best, w.max_tile, w.best_at as achieved_at, w.plays,
    (row_number() over (order by w.best desc, w.best_at asc, w.user_id))::int as place,
    (count(*) over ())::int as total,
    w.week
  from public.swipe_weekly w join public.profiles p on p.id = w.user_id
  -- 이번 주 (_swipe_week() 와 같은 식. 뷰는 보는 사람 권한으로 함수를 불러 여기서는 직접 쓴다)
  where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.best > 0;
revoke all on public.swipe_weekly_ranking from anon, authenticated;
grant select on public.swipe_weekly_ranking to anon, authenticated;

-- 지난주 1~3등 → { today, top: [{ place, nickname, best }] }
create or replace function public.swipe_weekly_last_top() returns jsonb
language sql stable security definer set search_path = public as $$
  with ranked as (
    select p.nickname, w.best,
      row_number() over (order by w.best desc, w.best_at asc, w.user_id) as place
    from public.swipe_weekly w join public.profiles p on p.id = w.user_id
    where w.week = public._swipe_week() - 7 and w.best > 0
  )
  select jsonb_build_object(
    'today', (now() at time zone 'Asia/Seoul')::date,
    'top', coalesce((select jsonb_agg(jsonb_build_object('place', place, 'nickname', nickname, 'best', best) order by place) from ranked where place <= 3), '[]'::jsonb))
$$;
revoke all on function public.swipe_weekly_last_top() from public;
grant execute on function public.swipe_weekly_last_top() to anon, authenticated;

-- ---------- 테마 ----------
create or replace function public._swipe_theme_ids() returns text[]
language sql immutable as $$ select array['jelly', 'gem', 'wood', 'neon', 'xmas']::text[] $$;
revoke all on function public._swipe_theme_ids() from public, anon, authenticated;

create or replace function public._swipe_theme_price() returns int
language sql immutable as $$ select 50 $$;
revoke all on function public._swipe_theme_price() from public, anon, authenticated;

create table if not exists public.swipe_owned_themes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  theme text not null,
  price int not null check (price >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id, theme)
);
alter table public.swipe_owned_themes enable row level security;
revoke all on public.swipe_owned_themes from anon, authenticated;

create table if not exists public.swipe_theme_pick (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  theme text not null default 'basic'
);
alter table public.swipe_theme_pick enable row level security;
revoke all on public.swipe_theme_pick from anon, authenticated;

create or replace function public._swipe_theme_json(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'owned', coalesce((select jsonb_agg(theme order by created_at) from public.swipe_owned_themes where user_id = p_user), '[]'::jsonb),
    'current', coalesce((select theme from public.swipe_theme_pick where user_id = p_user), 'basic'),
    'price', public._swipe_theme_price(),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0))
$$;
revoke all on function public._swipe_theme_json(uuid) from public, anon, authenticated;

create or replace function public.swipe_themes() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  return public._swipe_theme_json(me);
end $$;
revoke all on function public.swipe_themes() from public, anon;
grant execute on function public.swipe_themes() to authenticated;

create or replace function public.swipe_buy_theme(p_theme text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); price int := public._swipe_theme_price(); bal bigint;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_theme is null or not (p_theme = any(public._swipe_theme_ids())) then raise exception 'bad theme'; end if;
  perform public._ensure_wallet(me);
  -- 지갑 줄을 먼저 잠가서 두 번 눌러도 한 번만 빠진다
  select sia_coins into bal from public.wallets where user_id = me for update;
  if exists (select 1 from public.swipe_owned_themes where user_id = me and theme = p_theme) then
    return public._swipe_theme_json(me) || jsonb_build_object('ok', false, 'reason', 'owned');
  end if;
  if bal < price then
    return public._swipe_theme_json(me) || jsonb_build_object('ok', false, 'reason', 'coin');
  end if;
  perform public._spend_sia_coin(me, price, 'swipe', 'theme:' || p_theme);
  insert into public.swipe_owned_themes (user_id, theme, price) values (me, p_theme, price);
  insert into public.swipe_theme_pick (user_id, theme) values (me, p_theme)
    on conflict (user_id) do update set theme = excluded.theme;
  return public._swipe_theme_json(me) || jsonb_build_object('ok', true);
end $$;
revoke all on function public.swipe_buy_theme(text) from public, anon;
grant execute on function public.swipe_buy_theme(text) to authenticated;

create or replace function public.swipe_set_theme(p_theme text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_theme is null or not (p_theme = 'basic' or p_theme = any(public._swipe_theme_ids())) then raise exception 'bad theme'; end if;
  if p_theme <> 'basic' and not exists (select 1 from public.swipe_owned_themes where user_id = me and theme = p_theme) then
    raise exception 'not owned';
  end if;
  insert into public.swipe_theme_pick (user_id, theme) values (me, p_theme)
    on conflict (user_id) do update set theme = excluded.theme;
  return jsonb_build_object('current', p_theme);
end $$;
revoke all on function public.swipe_set_theme(text) from public, anon;
grant execute on function public.swipe_set_theme(text) to authenticated;

insert into public.app_settings (key, value) values ('game_open:swipe', 'false'::jsonb) on conflict (key) do nothing;
