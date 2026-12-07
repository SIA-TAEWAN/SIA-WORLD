-- 시아블록 하루 미션 (2026-12-07)
--
-- 매일(한국 날짜, _daily_day()) 쉬움 · 보통 · 어려움 미션 하나씩. 고르기는 날짜 글자의 FNV-1a — 화면 · 서버가 같은 3개
--   (표와 고르기는 supabase/functions/_shared/block/missions.ts 와 같다: games/block/tests/missions.test.ts · scripts/pg-check.ts 가 확인).
-- 진행도는 서버가 다시 돌려 확인한 판(block_finish_verified 의 ok = 기기 점수와 서버 점수가 같음)의 통계만 그날 줄(block_missions)에 더한다.
--   p_result.stats = block-finish 가 다시 돌리며 센 통계 (없으면 — 함수가 아직 옛 판일 때 — score · lines · maxCombo · perfects 로만 센다).
--   오늘의 도전 판도 센다. 하루는 판을 끝낸(서버가 받은) 날.
--   판마다 주는 시아코인(_grant_sia_coin)이 15초 간격 · 하루 100개 한도로 빠진 판도 미션은 센다 (일부러: 확인된 판이면 진행.
--   미션 보상은 하루 최대 50 으로 따로 막혀 있고, 판 하나는 놓기 × 0.3초보다 빨리 끝낼 수 없다).
-- 보상: 미션 하나 깨면 시아코인 10, 3개 다 깨면 20 더 (하루 최대 50). 깨는 순간(판을 받는 그때) 한 번만 — done · bonus 로 막는다.
--   wallets.sia_coins 에 바로 더하고 block_missions.coins 에 남긴다 (sia_coin_logs 에는 쓰지 않는다: '게임 한 판' 기록이 아니다).
--   잠금 순서: 지갑 줄 → block_missions 줄 (_grant_sia_coin 과 같은 순서).
-- 업적 '받은 시아코인'(_ach_stats coins, 20261207023636 정의 그대로)에 block_missions.coins 합계를 더한다.
--   check_achievements 의 '새 활동' 판단(20261207025351)은 그대로: 미션 보상은 늘 끝낸 판(sia_coin_logs · play_marks)과 함께 온다.
--
--   block_missions() → { day, list: [{ id, tier, stat, need, have, done }], bonus, coins, gained: 0, newly: [] }   (authenticated)
--   block_finish_verified(...) → 예전 값 + missions: 위와 같고 gained = 이 판으로 받은 코인, newly = 이 판으로 깬 미션 id

create table if not exists public.block_missions (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  stats jsonb not null default '{}'::jsonb,
  done text[] not null default '{}',
  bonus boolean not null default false,
  coins int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.block_missions enable row level security;
revoke all on public.block_missions from anon, authenticated;

-- 미션 표 (missions.ts missionConst() 와 같게)
create or replace function public._block_mission_const() returns jsonb language sql immutable as $$
  select '{"reward":10,"bonus":20,"stats":["runs","lines","cells","multi2","multi3","sq3","perfects","score","maxCombo","runLines"],"max":["score","maxCombo","runLines"],"pool":[["runs3",0,"runs",3],["lines20",0,"lines",20],["score2k",0,"score",2000],["cells200",0,"cells",200],["multi2x2",0,"multi2",2],["score6k",1,"score",6000],["lines60",1,"lines",60],["combo6",1,"maxCombo",6],["multi2x8",1,"multi2",8],["sq3x5",1,"sq3",5],["score15k",2,"score",15000],["multi3x3",2,"multi3",3],["perfect1",2,"perfects",1],["combo12",2,"maxCombo",12],["runLines40",2,"runLines",40]]}'::jsonb
$$;
revoke all on function public._block_mission_const() from public, anon, authenticated;

-- FNV-1a 32비트 (missions.ts fnv 와 같다. 글자는 ASCII 만 쓴다)
create or replace function public._block_fnv(p text) returns bigint language plpgsql stable set search_path = public as $$
declare h bigint := 2166136261; bs bytea := convert_to(p, 'UTF8');
begin
  for i in 0 .. length(bs) - 1 loop
    h := ((h # get_byte(bs, i)) * 16777619) % 4294967296;
  end loop;
  return h;
end $$;
revoke all on function public._block_fnv(text) from public, anon, authenticated;

-- 그날의 미션 3개 [{ id, tier, stat, need }] (단계마다 표 순서에서 fnv('block-mission:<날짜>:<단계>') % 개수 번째)
create or replace function public._block_missions_of(p_day date) returns jsonb language plpgsql stable set search_path = public as $$
declare k jsonb := public._block_mission_const(); res jsonb := '[]'::jsonb; t int; lst jsonb; e jsonb;
begin
  for t in 0 .. 2 loop
    select coalesce(jsonb_agg(x order by o), '[]'::jsonb) into lst
      from jsonb_array_elements(k->'pool') with ordinality p(x, o) where (x->>1)::int = t;
    e := lst -> (public._block_fnv('block-mission:' || to_char(p_day, 'YYYY-MM-DD') || ':' || t) % jsonb_array_length(lst))::int;
    res := res || jsonb_build_array(jsonb_build_object('id', e->>0, 'tier', (e->>1)::int, 'stat', e->>2, 'need', (e->>3)::int));
  end loop;
  return res;
end $$;
revoke all on function public._block_missions_of(date) from public, anon, authenticated;

-- 화면에 보낼 모양
create or replace function public._block_mission_view(p_day date, p_stats jsonb, p_done text[], p_bonus boolean, p_coins int, p_gained int, p_newly text[])
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('day', to_char(p_day, 'YYYY-MM-DD'),
    'list', (select jsonb_agg(jsonb_build_object('id', m->>'id', 'tier', (m->>'tier')::int, 'stat', m->>'stat', 'need', (m->>'need')::int,
               'have', coalesce((p_stats->>(m->>'stat'))::bigint, 0), 'done', (m->>'id') = any (p_done)) order by o)
             from jsonb_array_elements(public._block_missions_of(p_day)) with ordinality t(m, o)),
    'bonus', p_bonus, 'coins', p_coins, 'gained', p_gained, 'newly', to_jsonb(p_newly))
$$;
revoke all on function public._block_mission_view(date, jsonb, text[], boolean, int, int, text[]) from public, anon, authenticated;

-- 확인된 판 하나의 통계를 오늘 줄에 더하고, 새로 깬 미션을 보상한다 (block_finish_verified 만 부른다)
create or replace function public._block_mission_add(p_user uuid, p_stats jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._block_mission_const(); d date := public._daily_day(); bm public.block_missions;
  st jsonb; key text; a bigint; b bigint; m jsonb; gain int := 0; newly text[] := '{}';
begin
  perform public._ensure_wallet(p_user);
  perform 1 from public.wallets where user_id = p_user for update;
  insert into public.block_missions (user_id, day) values (p_user, d) on conflict do nothing;
  select * into bm from public.block_missions where user_id = p_user and day = d for update;
  st := bm.stats;
  for key in select jsonb_array_elements_text(k->'stats') loop
    a := greatest(0, coalesce((st->>key)::bigint, 0));
    -- 숫자가 아니면 0, 판 하나에서 나올 수 없는 큰 값은 잘라 낸다
    b := case when jsonb_typeof(p_stats->key) = 'number' then least(greatest(0, floor((p_stats->>key)::numeric)), 1000000000)::bigint else 0 end;
    st := st || jsonb_build_object(key, case when k->'max' ? key then greatest(a, b) else a + b end);
  end loop;
  for m in select jsonb_array_elements(public._block_missions_of(d)) loop
    if not ((m->>'id') = any (bm.done)) and coalesce((st->>(m->>'stat'))::bigint, 0) >= (m->>'need')::int then
      bm.done := bm.done || (m->>'id');
      newly := newly || (m->>'id');
      gain := gain + (k->>'reward')::int;
    end if;
  end loop;
  if cardinality(bm.done) >= 3 and not bm.bonus then
    bm.bonus := true;
    gain := gain + (k->>'bonus')::int;
  end if;
  if gain > 0 then
    update public.wallets set sia_coins = sia_coins + gain where user_id = p_user;
  end if;
  update public.block_missions set stats = st, done = bm.done, bonus = bm.bonus, coins = bm.coins + gain, updated_at = now()
    where user_id = p_user and day = d;
  return public._block_mission_view(d, st, bm.done, bm.bonus, bm.coins + gain, gain, newly);
end $$;
revoke all on function public._block_mission_add(uuid, jsonb) from public, anon, authenticated;

-- 홈 카드: 오늘 미션 + 내 진행
create or replace function public.block_missions() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); d date := public._daily_day(); bm public.block_missions;
begin
  if me is null then raise exception 'need login'; end if;
  select * into bm from public.block_missions where user_id = me and day = d;
  return public._block_mission_view(d, coalesce(bm.stats, '{}'::jsonb), coalesce(bm.done, '{}'::text[]), coalesce(bm.bonus, false),
    coalesce(bm.coins, 0), 0, '{}'::text[]);
end $$;
revoke all on function public.block_missions() from public, anon;
grant execute on function public.block_missions() to authenticated;

-- 20261207020549 그대로 + 확인된 판(ok)이면 하루 미션 (_block_mission_add, 지갑 값을 읽기 전에)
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

-- 20261207023636 의 _ach_stats 그대로 + 받은 시아코인(coins)에 블록 하루 미션 보상 (block_missions.coins)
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
      -- 받은 시아코인 = 판마다 받은 것 + 지갑에 바로 더한 보상 (출석 · 연속 보너스 attendance_logs.sia_bonus, 주말 이벤트, 오늘의 도전 1위, 블록 하루 미션)
      ('coins', 'select coalesce((select sum(amount) from public.sia_coin_logs where user_id = $1), 0)
                + coalesce((select sum(sia_bonus) from public.attendance_logs where user_id = $1), 0)
                + coalesce((select sum(coins) from public.weekend_claims where user_id = $1), 0)
                + coalesce((select sum(coins) from public.daily_top_rewards where user_id = $1), 0)
                + coalesce((select sum(coins) from public.block_missions where user_id = $1), 0)'),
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
      ('ov_dev', 'select dev from public.ov_profiles where user_id = $1')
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
