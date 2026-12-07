-- 시아과일 수박 팡 보너스 + 하루 미션 (2026-12-07)
--
-- 틀은 시아블록 하루 미션(20261207045257_block_daily_missions.sql)과 같다.
-- 하루 = 판을 끝낸(서버가 받은) 한국 날짜 (_daily_day()). 오늘의 도전 판도 센다.
-- 물리는 서버가 다시 돌리지 않으므로, fruit-finish 의 상식 검사(_shared/fruit/verify.ts)를 통과하고 시간 검사까지 통과한 판(ok)만 센다.
--   판 통계는 받은 결과(점수 · 합친 횟수 · 최대 연쇄 · 최고 과일)와 받아들인 수박 팡 수(p_result.melons)로 여기서 만든다
--   (_shared/fruit/missions.ts runStats 와 같은 값 — games/fruit/tests/missions.test.ts · scripts/pg-check.ts 가 확인).
--
-- 1) 수박 팡 보너스: 수박 + 수박이 합쳐질 때마다 시아코인 10, 하루 최대 3번 (30).
--    fruit-finish 가 팡 시각 목록을 검사해 melons(받아들인 수) · lastPopMs 를 보낸다
--    (k 번째 팡까지 떨어뜨린 과일로 팡 k 번이 가능 · 점수 ≥ 팡 × 2724 · 합치기 ≥ 팡 × 127 · 최고 과일 수박, 아니면 0).
--    여기서는 마지막 팡 시각이 진짜 시간을 앞서지 않는지 · 최고 과일이 수박인지 한 번 더 본다.
-- 2) 하루 미션: 매일 쉬움 · 보통 · 어려움 하나씩 ('fruit-mission:<날짜>:<단계>' 의 FNV-1a, 시아블록의 _block_fnv 를 같이 쓴다).
--    미션 하나 10, 3개 다 깨면 20 더 (하루 최대 50). 깨는 순간(판을 받는 그때) 한 번만 — done · bonus 로 막는다.
-- 두 보상 모두 wallets.sia_coins 에 바로 더하고 fruit_missions.coins (미션) · melon_coins (수박 팡)에 남긴다
--   (sia_coin_logs 에는 쓰지 않는다: '게임 한 판' 기록이 아니다). 잠금 순서: 지갑 줄 → fruit_missions 줄 (_grant_sia_coin 과 같은 순서).
--   판마다 주는 시아코인(_grant_sia_coin)이 15초 간격 · 하루 100개 한도로 빠진 판도 센다 (보상은 하루 최대 80 으로 따로 막혀 있다).
-- 업적 '받은 시아코인'(_ach_stats coins, 20261207050049 정의 그대로)에 fruit_missions.coins + melon_coins 를 더한다.
--
--   fruit_missions() → { day, list: [{ id, tier, stat, need, have, done }], bonus, coins, gained: 0, newly: [], melons, melonMax, melonCoin, melonGained: 0 }   (authenticated)
--   fruit_finish_verified(...) → 예전 값 + missions: 위와 같고 gained = 이 판으로 받은 미션 코인, newly = 이 판으로 깬 미션 id,
--     melonGained = 이 판으로 보너스를 받은 수박 팡 수, melons = 오늘 보너스를 받은 수박 팡 수

create table if not exists public.fruit_missions (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  stats jsonb not null default '{}'::jsonb,
  done text[] not null default '{}',
  bonus boolean not null default false,
  coins int not null default 0,
  melons int not null default 0,
  melon_coins int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.fruit_missions enable row level security;
-- 판의 수박 팡 시각 (fruit-finish 가 받은 그대로, 나중에 살펴보기용 — 보상은 검사를 통과한 수 melons 만)
alter table public.fruit_runs add column if not exists pops jsonb;
revoke all on public.fruit_missions from anon, authenticated;

-- 미션 표 (missions.ts missionConst() 와 같게)
create or replace function public._fruit_mission_const() returns jsonb language sql immutable as $$
  select '{"reward":10,"bonus":20,"melonCoin":10,"melonMax":3,"stats":["runs","total","merges","melons","score","runMerges","maxChain","top"],"max":["score","runMerges","maxChain","top"],"pool":[["runs2",0,"runs",2],["score2k",0,"score",2000],["merges150",0,"merges",150],["melon",0,"top",9],["chain5",0,"maxChain",5],["score3500",1,"score",3500],["total8k",1,"total",8000],["pineapple",1,"top",10],["chain8",1,"maxChain",8],["runMerges250",1,"runMerges",250],["watermelon",2,"top",11],["score4500",2,"score",4500],["total15k",2,"total",15000],["chain10",2,"maxChain",10],["pop1",2,"melons",1]]}'::jsonb
$$;
revoke all on function public._fruit_mission_const() from public, anon, authenticated;

-- 그날의 미션 3개 [{ id, tier, stat, need }] (단계마다 표 순서에서 fnv('fruit-mission:<날짜>:<단계>') % 개수 번째)
create or replace function public._fruit_missions_of(p_day date) returns jsonb language plpgsql stable set search_path = public as $$
declare k jsonb := public._fruit_mission_const(); res jsonb := '[]'::jsonb; t int; lst jsonb; e jsonb;
begin
  for t in 0 .. 2 loop
    select coalesce(jsonb_agg(x order by o), '[]'::jsonb) into lst
      from jsonb_array_elements(k->'pool') with ordinality p(x, o) where (x->>1)::int = t;
    e := lst -> (public._block_fnv('fruit-mission:' || to_char(p_day, 'YYYY-MM-DD') || ':' || t) % jsonb_array_length(lst))::int;
    res := res || jsonb_build_array(jsonb_build_object('id', e->>0, 'tier', (e->>1)::int, 'stat', e->>2, 'need', (e->>3)::int));
  end loop;
  return res;
end $$;
revoke all on function public._fruit_missions_of(date) from public, anon, authenticated;

-- 화면에 보낼 모양
create or replace function public._fruit_mission_view(p_day date, p_stats jsonb, p_done text[], p_bonus boolean, p_coins int, p_gained int, p_newly text[],
  p_melons int, p_melon_gained int)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('day', to_char(p_day, 'YYYY-MM-DD'),
    'list', (select jsonb_agg(jsonb_build_object('id', m->>'id', 'tier', (m->>'tier')::int, 'stat', m->>'stat', 'need', (m->>'need')::int,
               'have', coalesce((p_stats->>(m->>'stat'))::bigint, 0), 'done', (m->>'id') = any (p_done)) order by o)
             from jsonb_array_elements(public._fruit_missions_of(p_day)) with ordinality t(m, o)),
    'bonus', p_bonus, 'coins', p_coins, 'gained', p_gained, 'newly', to_jsonb(p_newly),
    'melons', p_melons, 'melonMax', (public._fruit_mission_const()->>'melonMax')::int,
    'melonCoin', (public._fruit_mission_const()->>'melonCoin')::int, 'melonGained', p_melon_gained)
$$;
revoke all on function public._fruit_mission_view(date, jsonb, text[], boolean, int, int, text[], int, int) from public, anon, authenticated;

-- 확인된 판 하나의 통계를 오늘 줄에 더하고, 새로 깬 미션 · 수박 팡을 보상한다 (fruit_finish_verified 만 부른다)
-- p_pops = 이 판에서 받아들인 수박 팡 수
create or replace function public._fruit_mission_add(p_user uuid, p_stats jsonb, p_pops int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._fruit_mission_const(); d date := public._daily_day(); fm public.fruit_missions;
  st jsonb; key text; a bigint; b bigint; m jsonb; gain int := 0; newly text[] := '{}'; mpay int; mgain int;
begin
  perform public._ensure_wallet(p_user);
  perform 1 from public.wallets where user_id = p_user for update;
  insert into public.fruit_missions (user_id, day) values (p_user, d) on conflict do nothing;
  select * into fm from public.fruit_missions where user_id = p_user and day = d for update;
  st := fm.stats;
  for key in select jsonb_array_elements_text(k->'stats') loop
    a := greatest(0, coalesce((st->>key)::bigint, 0));
    -- 숫자가 아니면 0, 판 하나에서 나올 수 없는 큰 값은 잘라 낸다
    b := case when jsonb_typeof(p_stats->key) = 'number' then least(greatest(0, floor((p_stats->>key)::numeric)), 1000000000)::bigint else 0 end;
    st := st || jsonb_build_object(key, case when k->'max' ? key then greatest(a, b) else a + b end);
  end loop;
  for m in select jsonb_array_elements(public._fruit_missions_of(d)) loop
    if not ((m->>'id') = any (fm.done)) and coalesce((st->>(m->>'stat'))::bigint, 0) >= (m->>'need')::int then
      fm.done := fm.done || (m->>'id');
      newly := newly || (m->>'id');
      gain := gain + (k->>'reward')::int;
    end if;
  end loop;
  if cardinality(fm.done) >= 3 and not fm.bonus then
    fm.bonus := true;
    gain := gain + (k->>'bonus')::int;
  end if;
  -- 수박 팡: 하루 melonMax 번까지
  mpay := greatest(0, least(coalesce(p_pops, 0), (k->>'melonMax')::int - fm.melons));
  mgain := mpay * (k->>'melonCoin')::int;
  if gain + mgain > 0 then
    update public.wallets set sia_coins = sia_coins + gain + mgain where user_id = p_user;
  end if;
  update public.fruit_missions set stats = st, done = fm.done, bonus = fm.bonus, coins = fm.coins + gain,
      melons = fm.melons + mpay, melon_coins = fm.melon_coins + mgain, updated_at = now()
    where user_id = p_user and day = d;
  return public._fruit_mission_view(d, st, fm.done, fm.bonus, fm.coins + gain, gain, newly, fm.melons + mpay, mpay);
end $$;
revoke all on function public._fruit_mission_add(uuid, jsonb, int) from public, anon, authenticated;

-- 홈 카드: 오늘 미션 + 내 진행 + 오늘 받은 수박 팡 보너스
create or replace function public.fruit_missions() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); d date := public._daily_day(); fm public.fruit_missions;
begin
  if me is null then raise exception 'need login'; end if;
  select * into fm from public.fruit_missions where user_id = me and day = d;
  return public._fruit_mission_view(d, coalesce(fm.stats, '{}'::jsonb), coalesce(fm.done, '{}'::text[]), coalesce(fm.bonus, false),
    coalesce(fm.coins, 0), 0, '{}'::text[], coalesce(fm.melons, 0), 0);
end $$;
revoke all on function public.fruit_missions() from public, anon;
grant execute on function public.fruit_missions() to authenticated;

-- 20261207020549 그대로 + 확인된 판(ok)이면 하루 미션 · 수박 팡 보너스 (_fruit_mission_add, 지갑 값을 읽기 전에)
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

-- 20261207050049_casino_weekly_league.sql 의 _ach_stats 그대로 + 받은 시아코인(coins)에 과일 하루 미션 · 수박 팡 보상 (fruit_missions.coins + melon_coins)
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
                + coalesce((select sum(coins + melon_coins) from public.fruit_missions where user_id = $1), 0)'),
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
      ('bubble_round', 'select best_solo_round from public.bubble_profiles where user_id = $1'),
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
