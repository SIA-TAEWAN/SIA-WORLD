-- 하루 미션: 시아팡팡 · 시아스와이프 · 시아상자 · 시아트래픽 + 미션 기록 정리 (2026-12-07)
--
-- 1) 하루 미션 (시아블록 20261207045257 · 시아과일 20261207055342 과 같은 규칙, 네 게임은 한 틀을 같이 쓴다)
--    매일(한국 날짜, _daily_day()) 게임마다 쉬움 · 보통 · 어려움 하나씩. 고르기는 '<게임>-mission:<날짜>:<단계>' 의 FNV-1a (_block_fnv) —
--    화면 · 서버가 같은 3개 (표 · 고르기 · 셈은 supabase/functions/_shared/missions.ts + _shared/<게임>/missions.ts 와 같다:
--    게임마다 tests/missions.test.ts · scripts/pg-missions.ts 가 확인).
--    진행도는 서버가 확인한 판의 통계만 그날 줄(game_missions)에 더한다:
--      팡팡    pang_finish_verified  — 다시 돌린 판 모두 (판 수 · 깬 판 · 별 · 별 3개 · 처음 깬 스테이지는 여기서, 강화 정령 · 구슬 · 장애물 · 콤보는 p_result.stats)
--      스와이프 swipe_finish_verified — 기기 점수 = 다시 돌린 점수인 판 (ok, 오늘의 도전 판도). 통계는 p_result.stats (없으면 점수 · 숫자로만)
--      상자    box_finish_verified    — 깬 판 (시험 판 빼고). 통계는 새 인자 p_stats (box-finish 가 판 데이터로 만든다. 없으면 걸음 · 밀기로만)
--      트래픽  traffic_finish_verified — 깬 판 (시험 판 빼고). 통계는 새 인자 p_stats (없으면 깬 판 · 부딪힘으로만)
--    판마다 주는 시아코인(_grant_sia_coin)이 15초 간격 · 하루 100개 한도로 빠진 판도 센다 (미션 보상은 하루 최대 50 으로 따로 막혀 있다).
--    보상: 미션 하나 10, 3개 다 깨면 20 더 (게임마다 하루 최대 50). 깨는 순간 한 번만 — done · bonus 로 막는다.
--    wallets.sia_coins 에 바로 더하고 game_missions.coins 에 남긴다 (sia_coin_logs 에는 쓰지 않는다). 잠금 순서: 지갑 줄 → game_missions 줄.
--      mission_today(game) → { day, list: [{ id, tier, stat, need, have, done }], bonus, coins, gained: 0, newly: [] }   (authenticated)
--      <game>_finish_verified(...) → 예전 값 + missions: 위와 같고 gained = 이 판으로 받은 코인, newly = 이 판으로 깬 미션 id (안 센 판은 null)
--    box_finish_verified · traffic_finish_verified 는 인자 p_stats jsonb default null 이 늘어 옛 6인자 함수를 지운다
--    (배포는 SQL 이 먼저: 옛 Edge Function 이 6개 이름으로 불러도 새 함수가 받는다).
--
-- 2) 미션 기록 정리: block_missions · fruit_missions · game_missions 는 날마다 줄이 쌓인다.
--    pg_cron 'sia-mission-cleanup' 매일 04:45 KST(19:45 UTC)에 _mission_cleanup(35): 35일 지난 줄의 코인을 사람 · 게임별 합계
--    (mission_coin_totals, 과일은 coins + melon_coins)에 더한 뒤 그 줄을 지운다 (한 트랜잭션).
--    업적 '받은 시아코인'(_ach_stats coins)은 남은 줄 합계 + mission_coin_totals 를 읽는다 → 정리 전후 같은 값.
--    다른 정리 일정: sia-world-cron-log-cleanup 04:00 · sia-bubble-diag-cleanup 04:30 · sia-daily-top 00:10 · sia-league-weekly 월 00:15 (KST).
--
-- 3) _ach_stats: 20261207063222_bubble_max_round 정의 그대로 + coins 에 game_missions.coins · mission_coin_totals.coins.

create table if not exists public.game_missions (
  user_id uuid not null references public.profiles(id) on delete cascade,
  game text not null,
  day date not null,
  stats jsonb not null default '{}'::jsonb,
  done text[] not null default '{}',
  bonus boolean not null default false,
  coins int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, game, day)
);
create index if not exists game_missions_day_idx on public.game_missions (day);
alter table public.game_missions enable row level security;
revoke all on public.game_missions from anon, authenticated;

-- 정리로 지운 줄의 미션 코인 (사람 · 게임별 누적, 업적 '받은 시아코인'이 읽는다)
create table if not exists public.mission_coin_totals (
  user_id uuid not null references public.profiles(id) on delete cascade,
  game text not null,
  coins bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, game)
);
alter table public.mission_coin_totals enable row level security;
revoke all on public.mission_coin_totals from anon, authenticated;

create index if not exists block_missions_day_idx on public.block_missions (day);
create index if not exists fruit_missions_day_idx on public.fruit_missions (day);

-- 미션 표 (게임마다 _shared/<게임>/missions.ts missionConst(MISSIONS) 와 같게). 모르는 게임이면 null
create or replace function public._mission_const(p_game text) returns jsonb language sql immutable as $$
  select case p_game
    when 'pang' then '{"reward":10,"bonus":20,"stats":["runs","clears","stars","star3","fresh","specials","orbs","breaks","combo"],"max":["combo"],"pool":[["runs3",0,"runs",3],["clears3",0,"clears",3],["stars6",0,"stars",6],["specials10",0,"specials",10],["breaks30",0,"breaks",30],["clears6",1,"clears",6],["star3x3",1,"star3",3],["combo6",1,"combo",6],["orbs1",1,"orbs",1],["specials25",1,"specials",25],["clears12",2,"clears",12],["star3x7",2,"star3",7],["combo9",2,"combo",9],["fresh4",2,"fresh",4],["orbs4",2,"orbs",4]]}'::jsonb
    when 'swipe' then '{"reward":10,"bonus":20,"stats":["runs","total","merges","storms","score","tile"],"max":["score","tile"],"pool":[["runs2",0,"runs",2],["total1200",0,"total",1200],["merges100",0,"merges",100],["score500",0,"score",500],["runs3",1,"runs",3],["total2000",1,"total",2000],["merges180",1,"merges",180],["tile96",1,"tile",96],["score800",1,"score",800],["storm3",1,"storms",3],["total6000",2,"total",6000],["merges450",2,"merges",450],["tile192",2,"tile",192],["score2500",2,"score",2500],["storm10",2,"storms",10]]}'::jsonb
    when 'box' then '{"reward":10,"bonus":20,"stats":["clears","steps","pushes","boxes","bestPush","bestStep","lean"],"max":[],"pool":[["clears2",0,"clears",2],["steps120",0,"steps",120],["pushes30",0,"pushes",30],["boxes6",0,"boxes",6],["bestPush1",0,"bestPush",1],["clears5",1,"clears",5],["steps300",1,"steps",300],["boxes15",1,"boxes",15],["bestPush4",1,"bestPush",4],["lean2",1,"lean",2],["clears15",2,"clears",15],["steps800",2,"steps",800],["boxes40",2,"boxes",40],["bestStep3",2,"bestStep",3],["lean6",2,"lean",6]]}'::jsonb
    when 'traffic' then '{"reward":10,"bonus":20,"stats":["clears","exits","big","perfect"],"max":[],"pool":[["clears3",0,"clears",3],["exits30",0,"exits",30],["big10",0,"big",10],["perfect2",0,"perfect",2],["clears10",1,"clears",10],["exits120",1,"exits",120],["big40",1,"big",40],["perfect7",1,"perfect",7],["clears30",2,"clears",30],["exits400",2,"exits",400],["big120",2,"big",120],["perfect25",2,"perfect",25]]}'::jsonb
  end
$$;
revoke all on function public._mission_const(text) from public, anon, authenticated;

-- 그날의 미션 3개 [{ id, tier, stat, need }] (단계마다 표 순서에서 fnv('<게임>-mission:<날짜>:<단계>') % 개수 번째)
create or replace function public._missions_of(p_game text, p_day date) returns jsonb language plpgsql stable set search_path = public as $$
declare k jsonb := public._mission_const(p_game); res jsonb := '[]'::jsonb; t int; lst jsonb; e jsonb;
begin
  if k is null then raise exception 'bad game'; end if;
  for t in 0 .. 2 loop
    select coalesce(jsonb_agg(x order by o), '[]'::jsonb) into lst
      from jsonb_array_elements(k->'pool') with ordinality p(x, o) where (x->>1)::int = t;
    e := lst -> (public._block_fnv(p_game || '-mission:' || to_char(p_day, 'YYYY-MM-DD') || ':' || t) % jsonb_array_length(lst))::int;
    res := res || jsonb_build_array(jsonb_build_object('id', e->>0, 'tier', (e->>1)::int, 'stat', e->>2, 'need', (e->>3)::int));
  end loop;
  return res;
end $$;
revoke all on function public._missions_of(text, date) from public, anon, authenticated;

-- 화면에 보낼 모양
create or replace function public._mission_view(p_game text, p_day date, p_stats jsonb, p_done text[], p_bonus boolean, p_coins int, p_gained int, p_newly text[])
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('day', to_char(p_day, 'YYYY-MM-DD'),
    'list', (select jsonb_agg(jsonb_build_object('id', m->>'id', 'tier', (m->>'tier')::int, 'stat', m->>'stat', 'need', (m->>'need')::int,
               'have', coalesce((p_stats->>(m->>'stat'))::bigint, 0), 'done', (m->>'id') = any (p_done)) order by o)
             from jsonb_array_elements(public._missions_of(p_game, p_day)) with ordinality t(m, o)),
    'bonus', p_bonus, 'coins', p_coins, 'gained', p_gained, 'newly', to_jsonb(p_newly))
$$;
revoke all on function public._mission_view(text, date, jsonb, text[], boolean, int, int, text[]) from public, anon, authenticated;

-- 확인된 판 하나의 통계를 오늘 줄에 더하고, 새로 깬 미션을 보상한다 (각 게임 finish_verified 만 부른다)
create or replace function public._mission_add(p_game text, p_user uuid, p_stats jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._mission_const(p_game); d date := public._daily_day(); gm public.game_missions;
  st jsonb; key text; a bigint; b bigint; m jsonb; gain int := 0; newly text[] := '{}';
begin
  if k is null then raise exception 'bad game'; end if;
  perform public._ensure_wallet(p_user);
  perform 1 from public.wallets where user_id = p_user for update;
  insert into public.game_missions (user_id, game, day) values (p_user, p_game, d) on conflict do nothing;
  select * into gm from public.game_missions where user_id = p_user and game = p_game and day = d for update;
  st := gm.stats;
  for key in select jsonb_array_elements_text(k->'stats') loop
    a := greatest(0, coalesce((st->>key)::bigint, 0));
    -- 숫자가 아니면 0, 판 하나에서 나올 수 없는 큰 값은 잘라 낸다
    b := case when jsonb_typeof(p_stats->key) = 'number' then least(greatest(0, floor((p_stats->>key)::numeric)), 1000000000)::bigint else 0 end;
    st := st || jsonb_build_object(key, case when k->'max' ? key then greatest(a, b) else a + b end);
  end loop;
  for m in select jsonb_array_elements(public._missions_of(p_game, d)) loop
    if not ((m->>'id') = any (gm.done)) and coalesce((st->>(m->>'stat'))::bigint, 0) >= (m->>'need')::int then
      gm.done := gm.done || (m->>'id');
      newly := newly || (m->>'id');
      gain := gain + (k->>'reward')::int;
    end if;
  end loop;
  if cardinality(gm.done) >= 3 and not gm.bonus then
    gm.bonus := true;
    gain := gain + (k->>'bonus')::int;
  end if;
  if gain > 0 then
    update public.wallets set sia_coins = sia_coins + gain where user_id = p_user;
  end if;
  update public.game_missions set stats = st, done = gm.done, bonus = gm.bonus, coins = gm.coins + gain, updated_at = now()
    where user_id = p_user and game = p_game and day = d;
  return public._mission_view(p_game, d, st, gm.done, gm.bonus, gm.coins + gain, gain, newly);
end $$;
revoke all on function public._mission_add(text, uuid, jsonb) from public, anon, authenticated;

-- 홈 카드: 오늘 미션 + 내 진행
create or replace function public.mission_today(p_game text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); d date := public._daily_day(); gm public.game_missions;
begin
  if me is null then raise exception 'need login'; end if;
  if public._mission_const(p_game) is null then raise exception 'bad game'; end if;
  select * into gm from public.game_missions where user_id = me and game = p_game and day = d;
  return public._mission_view(p_game, d, coalesce(gm.stats, '{}'::jsonb), coalesce(gm.done, '{}'::text[]), coalesce(gm.bonus, false),
    coalesce(gm.coins, 0), 0, '{}'::text[]);
end $$;
revoke all on function public.mission_today(text) from public, anon;
grant execute on function public.mission_today(text) to authenticated;

-- 미션 기록 정리: p_keep 일 지난 줄의 코인을 mission_coin_totals 에 더하고 지운다 → { block, fruit, games } 지운 줄 수
create or replace function public._mission_cleanup(p_keep int default 35) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cut date := public._daily_day() - greatest(coalesce(p_keep, 35), 7); nb int; nf int; ng int;
begin
  with gone as (delete from public.block_missions where day < cut returning user_id, coins),
       s as (select user_id, sum(coins)::bigint c, count(*)::int n from gone group by user_id),
       ins as (insert into public.mission_coin_totals as t (user_id, game, coins)
               select user_id, 'block', c from s where c <> 0
               on conflict (user_id, game) do update set coins = t.coins + excluded.coins, updated_at = now())
  select coalesce(sum(n), 0) into nb from s;
  with gone as (delete from public.fruit_missions where day < cut returning user_id, coins + melon_coins as coins),
       s as (select user_id, sum(coins)::bigint c, count(*)::int n from gone group by user_id),
       ins as (insert into public.mission_coin_totals as t (user_id, game, coins)
               select user_id, 'fruit', c from s where c <> 0
               on conflict (user_id, game) do update set coins = t.coins + excluded.coins, updated_at = now())
  select coalesce(sum(n), 0) into nf from s;
  with gone as (delete from public.game_missions where day < cut returning user_id, game, coins),
       s as (select user_id, game, sum(coins)::bigint c, count(*)::int n from gone group by user_id, game),
       ins as (insert into public.mission_coin_totals as t (user_id, game, coins)
               select user_id, game, c from s where c <> 0
               on conflict (user_id, game) do update set coins = t.coins + excluded.coins, updated_at = now())
  select coalesce(sum(n), 0) into ng from s;
  return jsonb_build_object('block', nb, 'fruit', nf, 'games', ng, 'before', to_char(cut, 'YYYY-MM-DD'));
end $$;
revoke all on function public._mission_cleanup(int) from public, anon, authenticated;

-- 같은 이름이면 새 일정으로 바뀐다
select cron.schedule('sia-mission-cleanup', '45 19 * * *', 'select public._mission_cleanup(35)');

-- ================= 시아팡팡 =================
-- 179_pang_verify.sql 그대로 + 하루 미션 (_mission_add('pang'), 지갑 값을 읽기 전에)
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

-- ================= 시아스와이프 =================
-- 20261207020549 그대로 + 확인된 판(ok)이면 하루 미션 (_mission_add('swipe'), 지갑 값을 읽기 전에)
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

-- ================= 시아상자 =================
-- 20261207074218_box_test_no_owed.sql 그대로 (시험 판엔 밀린 코인 없음) + 인자 p_stats + 깬 판(시험 판 빼고)이면 하루 미션 (_mission_add('box'), 지갑 값을 읽기 전에).
-- 옛 6인자 함수는 지운다 (이름 붙인 6개 인자로 부르면 새 함수가 받는다: p_stats 는 null)
drop function if exists public.box_finish_verified(uuid, uuid, int, int, int, text);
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

-- ================= 시아트래픽 =================
-- 146_traffic.sql 그대로 + 인자 p_stats + 깬 판(시험 판 빼고)이면 하루 미션 (_mission_add('traffic'), 지갑 값을 읽기 전에).
-- 옛 6인자 함수는 지운다 (이름 붙인 6개 인자로 부르면 새 함수가 받는다: p_stats 는 null)
drop function if exists public.traffic_finish_verified(uuid, uuid, int, int, int, text);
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

-- ================= 업적 '받은 시아코인' =================
-- 20261207063222_bubble_max_round 의 _ach_stats 그대로 + coins 에 팡팡 · 스와이프 · 상자 · 트래픽 하루 미션(game_missions.coins)과
-- 정리로 옮긴 누적(mission_coin_totals.coins: 블록 · 과일 · 네 게임). 한 문장 안의 합이라 정리와 겹쳐도 한 시점 값을 읽는다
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
      -- 받은 시아코인 = 판마다 받은 것 + 지갑에 바로 더한 보상 (출석 · 연속 보너스 attendance_logs.sia_bonus, 주말 이벤트, 오늘의 도전 1위, 블록 · 과일 하루 미션, 과일 수박 팡, 주간리그 상금)
      ('coins', 'select coalesce((select sum(amount) from public.sia_coin_logs where user_id = $1), 0)
                + coalesce((select sum(sia_bonus) from public.attendance_logs where user_id = $1), 0)
                + coalesce((select sum(coins) from public.weekend_claims where user_id = $1), 0)
                + coalesce((select sum(coins) from public.daily_top_rewards where user_id = $1), 0)
                + coalesce((select sum(coins) from public.block_missions where user_id = $1), 0)
                + coalesce((select sum(coins) from public.league_prizes where user_id = $1), 0)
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
      ('league_wins', 'select count(*) from public.league_prizes where user_id = $1 and place = 1'),
      ('league_top3', 'select count(*) from public.league_prizes where user_id = $1')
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
