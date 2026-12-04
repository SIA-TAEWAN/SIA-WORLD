-- 201 시아과일 (games/fruit): 과일을 떨어뜨려 같은 과일끼리 합치는 물리 퍼즐 (수박게임 규칙) · 1인용 · 선을 넘을 때까지
--
-- 판은 기기에서 돌아가고, 서버는 시작 · 끝 · 기록을 맡는다 (시아블록 122 · 시아스와이프 142 와 같은 틀).
-- 다만 물리(Matter.js)는 기기와 서버의 계산이 조금씩 달라 서버가 판을 다시 돌리지 않는다 (games/fruit/PRD.md "기록과 검증").
-- 대신 Edge Function fruit-finish 가 supabase/functions/_shared/fruit/verify.ts 로 상식 검사를 한다:
--   과일 단계 순서가 시드로 만든 순서와 같은가 · 점수 / 합친 횟수 / 최고 과일이 떨어뜨린 과일들로 낼 수 있는 한계 안인가.
--   fruit_state()  → { best, bestAt, weekBest, topFruit, siaCoins, weekTop: { name, score } | null }
--   fruit_start()  → { run, seed }   (시드는 서버가 고른다. 닫힌 게임이면 'game closed')
--   fruit_finish_verified(user, run, result, ok, log) : fruit-finish 만 부른다 (service_role 만).
--       result = { score, merges, maxChain, topFruit, drops, lastMs }, ok = 상식 검사를 통과했나
--       → { score, verified, best, weekBest, topFruit, newBest, rank, weekRank, gotCoin, siaCoins }
--       'no run' · 'already finished' · 'too late' · 'bad result'
-- 여기서 더 보는 것: 내 판이고, 안 끝났고, 시작한 지 24시간 안이고,
--       떨어뜨린 횟수 × 0.5초(연속 떨어뜨리기 방지 시간)보다 빨리 끝나지 않았고, 판 안의 시계가 진짜 시간보다 앞서지 않음
--       (supabase/functions/_shared/fruit/config.ts 의 LIMITS 와 같이 고친다 — games/fruit/tests/sql.test.ts).
-- 검사에 걸린 판은 끝내되 기록 · 랭킹 · 도감 · 시아코인에 넣지 않는다 (verified false). 기록(log)은 나중에 살펴볼 수 있게 남긴다.
-- 시아코인: 끝낸 판마다 1개 (게임 id 'fruit', _grant_sia_coin 의 15초 · 하루 100개 제한은 그대로). 멈춤에서 나간 판은 끝을 보내지 않아 없다.
-- 랭킹 (관리자도 넣는다, 132 이후 규칙): fruit_ranking (각자 최고 점수 → 먼저 달성한 순),
--       fruit_weekly_ranking (이번 주, 한국 시간 월요일 시작), fruit_weekly_last_top() (지난주 1~3등).
-- 도감: fruit_bests.top_fruit = 지금까지 나온 가장 높은 과일 단계 (1 체리 ~ 11 수박).
--
-- 테마 (129_block_themes.sql 과 같은 방식, 구매는 게임마다 따로. 상자 배경만 바꾼다):
--   테마 5가지 (games/fruit/src/ui/theme-data.ts 의 THEME_IDS · THEME_PRICE 와 같이 고친다 — tests/sql.test.ts). 'basic' 은 누구나 무료.
--   fruit_themes()            → { owned: [..], current, price, siaCoins }
--   fruit_buy_theme(theme)    → { ok: true, siaCoins, owned, current } | { ok: false, reason: 'owned' | 'coin', owned, current, siaCoins, price }
--                               사면 바로 그 테마를 쓴다. 'bad theme'
--   fruit_set_theme(theme)    → { current }   'bad theme' · 'not owned'

create table if not exists public.fruit_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  seed bigint not null check (seed >= 0),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  score int,
  drops int,
  merges int,
  max_chain int,
  top_fruit int,
  verified boolean,
  log jsonb
);
create index if not exists fruit_runs_user_idx on public.fruit_runs (user_id, started_at desc);
alter table public.fruit_runs enable row level security;
revoke all on public.fruit_runs from anon, authenticated;

-- 각자 최고 기록 하나 (top_fruit 은 최고 점수 판과 상관없이 지금까지 나온 가장 높은 과일)
create table if not exists public.fruit_bests (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  best int not null default 0 check (best >= 0),
  best_at timestamptz,
  top_fruit int not null default 0,
  merges int not null default 0,
  max_chain int not null default 0,
  plays int not null default 0
);
alter table public.fruit_bests enable row level security;
revoke all on public.fruit_bests from anon, authenticated;

-- (주, 사람)마다 그 주 최고 점수 하나. 주 = 한국 시간 월요일
create table if not exists public.fruit_weekly (
  week date not null check (extract(isodow from week) = 1),
  user_id uuid not null references public.profiles(id) on delete cascade,
  best int not null check (best >= 0),
  best_at timestamptz not null default now(),
  plays int not null default 1,
  primary key (week, user_id)
);
create index if not exists fruit_weekly_rank_idx on public.fruit_weekly (week, best desc, best_at);
alter table public.fruit_weekly enable row level security;
revoke all on public.fruit_weekly from anon, authenticated;

-- 한계 (supabase/functions/_shared/fruit/config.ts 의 LIMITS 와 같다)
create or replace function public._fruit_const() returns jsonb language sql immutable as $$
  select '{"secPerDrop": 0.5, "maxHours": 24}'::jsonb
$$;
revoke all on function public._fruit_const() from public, anon, authenticated;

-- 이번 주 월요일 (한국 날짜)
create or replace function public._fruit_week() returns date language sql stable as $$
  select date_trunc('week', (now() at time zone 'Asia/Seoul'))::date
$$;
revoke all on function public._fruit_week() from public, anon, authenticated;

create or replace function public.fruit_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); b public.fruit_bests; wb int; top record;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  select * into b from public.fruit_bests where user_id = me;
  select best into wb from public.fruit_weekly where week = public._fruit_week() and user_id = me;
  select p.nickname, w.best into top from public.fruit_weekly w join public.profiles p on p.id = w.user_id
    where w.week = public._fruit_week() order by w.best desc, w.best_at asc, w.user_id limit 1;
  return jsonb_build_object(
    'best', coalesce(b.best, 0), 'bestAt', b.best_at, 'weekBest', coalesce(wb, 0), 'topFruit', coalesce(b.top_fruit, 0),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'weekTop', case when top.best is null then null else jsonb_build_object('name', top.nickname, 'score', top.best) end);
end $$;
revoke all on function public.fruit_state() from public, anon;
grant execute on function public.fruit_state() to authenticated;

create or replace function public.fruit_start() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; sd bigint := floor(random() * 2147483647)::bigint;
begin
  perform public._require_open('fruit');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- 끝을 보내지 않은 오래된 판 정리
  delete from public.fruit_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  insert into public.fruit_runs (user_id, seed) values (me, sd) returning fruit_runs.id into rid;
  return jsonb_build_object('run', rid, 'seed', sd);
end $$;
revoke all on function public.fruit_start() from public, anon;
grant execute on function public.fruit_start() to authenticated;

create or replace function public.fruit_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_ok boolean, p_log jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.fruit_runs; k jsonb := public._fruit_const(); b public.fruit_bests;
  sc int; dr int; mg int; mc int; tf int; lm bigint; sec numeric; ok boolean; got boolean := false; nb boolean := false;
  wk date := public._fruit_week(); rk int; wrk int; prev int;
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
  if ok then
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
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0));
end $$;
revoke all on function public.fruit_finish_verified(uuid, uuid, jsonb, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.fruit_finish_verified(uuid, uuid, jsonb, boolean, jsonb) to service_role;

-- 랭킹 (관리자도 넣는다 — 132_admin_in_ranking.sql 이후 규칙)
create or replace view public.fruit_ranking as
  select b.user_id, p.nickname, b.best, b.top_fruit, b.merges, b.max_chain, b.best_at as achieved_at,
    (row_number() over (order by b.best desc, b.best_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.fruit_bests b join public.profiles p on p.id = b.user_id
  where b.best > 0;
revoke all on public.fruit_ranking from anon, authenticated;
grant select on public.fruit_ranking to anon, authenticated;

create or replace view public.fruit_weekly_ranking as
  select w.user_id, p.nickname, w.best, w.best_at as achieved_at, w.plays,
    (row_number() over (order by w.best desc, w.best_at asc, w.user_id))::int as place,
    (count(*) over ())::int as total,
    w.week
  from public.fruit_weekly w join public.profiles p on p.id = w.user_id
  -- 이번 주 (_fruit_week() 와 같은 식. 뷰는 보는 사람 권한으로 함수를 불러 여기서는 직접 쓴다)
  where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.best > 0;
revoke all on public.fruit_weekly_ranking from anon, authenticated;
grant select on public.fruit_weekly_ranking to anon, authenticated;

-- 지난주 1~3등 → { today, top: [{ place, nickname, best }] }
create or replace function public.fruit_weekly_last_top() returns jsonb
language sql stable security definer set search_path = public as $$
  with ranked as (
    select p.nickname, w.best,
      row_number() over (order by w.best desc, w.best_at asc, w.user_id) as place
    from public.fruit_weekly w join public.profiles p on p.id = w.user_id
    where w.week = public._fruit_week() - 7 and w.best > 0
  )
  select jsonb_build_object(
    'today', (now() at time zone 'Asia/Seoul')::date,
    'top', coalesce((select jsonb_agg(jsonb_build_object('place', place, 'nickname', nickname, 'best', best) order by place) from ranked where place <= 3), '[]'::jsonb))
$$;
revoke all on function public.fruit_weekly_last_top() from public;
grant execute on function public.fruit_weekly_last_top() to anon, authenticated;

-- ---------- 테마 ----------
create or replace function public._fruit_theme_ids() returns text[]
language sql immutable as $$ select array['jelly', 'gem', 'wood', 'neon', 'xmas']::text[] $$;
revoke all on function public._fruit_theme_ids() from public, anon, authenticated;

create or replace function public._fruit_theme_price() returns int
language sql immutable as $$ select 40 $$;
revoke all on function public._fruit_theme_price() from public, anon, authenticated;

create table if not exists public.fruit_owned_themes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  theme text not null,
  price int not null check (price >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id, theme)
);
alter table public.fruit_owned_themes enable row level security;
revoke all on public.fruit_owned_themes from anon, authenticated;

create table if not exists public.fruit_theme_pick (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  theme text not null default 'basic'
);
alter table public.fruit_theme_pick enable row level security;
revoke all on public.fruit_theme_pick from anon, authenticated;

create or replace function public._fruit_theme_json(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'owned', coalesce((select jsonb_agg(theme order by created_at) from public.fruit_owned_themes where user_id = p_user), '[]'::jsonb),
    'current', coalesce((select theme from public.fruit_theme_pick where user_id = p_user), 'basic'),
    'price', public._fruit_theme_price(),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0))
$$;
revoke all on function public._fruit_theme_json(uuid) from public, anon, authenticated;

create or replace function public.fruit_themes() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  return public._fruit_theme_json(me);
end $$;
revoke all on function public.fruit_themes() from public, anon;
grant execute on function public.fruit_themes() to authenticated;

create or replace function public.fruit_buy_theme(p_theme text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); price int := public._fruit_theme_price(); bal bigint;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_theme is null or not (p_theme = any(public._fruit_theme_ids())) then raise exception 'bad theme'; end if;
  perform public._ensure_wallet(me);
  -- 지갑 줄을 먼저 잠가서 두 번 눌러도 한 번만 빠진다
  select sia_coins into bal from public.wallets where user_id = me for update;
  if exists (select 1 from public.fruit_owned_themes where user_id = me and theme = p_theme) then
    return public._fruit_theme_json(me) || jsonb_build_object('ok', false, 'reason', 'owned');
  end if;
  if bal < price then
    return public._fruit_theme_json(me) || jsonb_build_object('ok', false, 'reason', 'coin');
  end if;
  perform public._spend_sia_coin(me, price, 'fruit', 'theme:' || p_theme);
  insert into public.fruit_owned_themes (user_id, theme, price) values (me, p_theme, price);
  insert into public.fruit_theme_pick (user_id, theme) values (me, p_theme)
    on conflict (user_id) do update set theme = excluded.theme;
  return public._fruit_theme_json(me) || jsonb_build_object('ok', true);
end $$;
revoke all on function public.fruit_buy_theme(text) from public, anon;
grant execute on function public.fruit_buy_theme(text) to authenticated;

create or replace function public.fruit_set_theme(p_theme text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_theme is null or not (p_theme = 'basic' or p_theme = any(public._fruit_theme_ids())) then raise exception 'bad theme'; end if;
  if p_theme <> 'basic' and not exists (select 1 from public.fruit_owned_themes where user_id = me and theme = p_theme) then
    raise exception 'not owned';
  end if;
  insert into public.fruit_theme_pick (user_id, theme) values (me, p_theme)
    on conflict (user_id) do update set theme = excluded.theme;
  return jsonb_build_object('current', p_theme);
end $$;
revoke all on function public.fruit_set_theme(text) from public, anon;
grant execute on function public.fruit_set_theme(text) to authenticated;

-- 닫힌 채로 시작한다 (관리자가 로비에서 연다)
insert into public.app_settings (key, value) values ('game_open:fruit', 'false'::jsonb) on conflict (key) do nothing;
