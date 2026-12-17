-- 해피코인을 너무 쉽게 받는 곳 막기 (2026-12-17, 주인: 해피코인 1개 = 100원 값)
--
-- 1. 판당 코인 (_grant_sia_coin): 판 기록이 있는 게임은 "시작부터 끝까지 서버 시간"이 게임별 최소 시간(_coin_min_sec)을 넘어야 준다.
--    (돌격대 · 핑거는 원래 보던 20초 그대로라 코인 간격만 20초가 된다.)
--    시작하자마자 포기 · 항복 · 졌다고 보고한 판으로 15초마다 1개씩 받던 길을 막는다 (산책 · 보글 · 대전 · 피구 · 에이스 · 돌격대 · 핑거 · 블록 · 스와이프 · 공성전).
--    산책 · 보글은 다시 돌린 게임 시간(틱)도 같은 만큼 있어야 한다 (기다리기만 한 빈 기록은 안 된다).
--    이 게임들은 같은 게임의 코인 사이 간격도 15초가 아니라 그 최소 시간 — 판을 여러 개 겹쳐 열어도 빨라지지 않는다 (다른 게임과는 15초 그대로).
--    피구는 진 판 20초, 이긴 판 · 1:1 은 minWinSec(8초). 대전 1:1 은 둘이 모인 때부터 30초.
--    최소 시간에 못 미친 판은 play_marks(주말 이벤트 · 함께 이벤트의 '끝낸 판')에도 적지 않는다.
--    화면에서 뺀 탱크 백발백중(game 'target')은 코인을 주지 않는다 (기록은 그대로 남는다).
-- 2. 밀린 코인(_walk/_bubble/_war_pay_owed): 최소 시간에 못 미친 판은 건너뛴다.
-- 3. 하루 미션: 모든 게임(game_missions · block_missions · fruit_missions + 수박 팡)을 합쳐 하루 _mission_day_cap() = 150 까지.
--    넘는 만큼은 주지 않고(미션은 깬 것으로 남는다) 돌려주는 값에 capped · dayCap 을 붙인다.
--    기기 값을 그대로 받는 게임은 보상 절반: 서바이벌 · 디펜스 미션 5 + 보너스 10 (_mission_pay), 과일 미션 5 · 보너스 10 · 수박 팡 5.
-- 4. 오늘의 도전 1위: 화면에 보이는 도전(_daily_top_games — 지금은 레이스뿐, shared/daily.js DAILY_ON 을 켜면 같이 고친다)만,
--    그날 관리자 아닌 참가자가 _prize_min_players() = 3명 이상일 때만 준다.
-- 5. 카지노 · 퍼즐 주간리그: 순위에 든 사람이 3명 미만인 주는 상금 없음 (순위는 그대로 적는다).
--
-- 바꾼 함수는 모두 가장 나중 정의를 그대로 옮기고 '바뀐 곳' 주석을 단 줄만 고쳤다.
-- 확인: node --experimental-strip-types scripts/pg-coin-limits.ts <pglite 폴더>

-- ---------- 1. 판당 코인의 최소 시간 ----------

-- 게임별 최소 판 시간(초). 없는 게임(null) = 이 파일의 확인을 하지 않는다 (자기 조건이 따로 있거나 판 기록이 없다)
create or replace function public._coin_min_sec(p_game text) returns int
language sql immutable as $$
  select case p_game
    when 'walk' then 20     -- 한 판이 35초쯤이라 짧게
    when 'dodge' then 20    -- 진 판. 이긴 판 · 1:1 은 _dodge_const 의 minWinSec (한 번 맞으면 탈락이라 13초에 끝나기도 한다)
    when 'charge' then 20 when 'finger' then 20   -- 두 게임이 원래 보던 코인 최소 시간과 같게
    when 'bubble' then 30 when 'war' then 30 when 'ace' then 30
    when 'block' then 30 when 'swipe' then 30 when 'siege' then 30
  end
$$;
revoke all on function public._coin_min_sec(text) from public, anon, authenticated;

-- 이 판(game, ref)이 코인을 받을 만큼 길었나. 판을 찾지 못하면(다른 모양의 ref) 막지 않는다
create or replace function public._coin_play_ok(p_user uuid, p_game text, p_ref text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare need int := public._coin_min_sec(p_game); rid text; secs numeric; tk int; won boolean;
begin
  if need is null then return true; end if;
  if p_game = 'dodge' and p_ref like 'pvp:%' then
    -- 1:1 = 'pvp:<방>:<판 번호>' : 첫 알림(줄이 생긴 때)부터 정산까지.
    -- (두 기기 모두 시작 알림이 빠지고 보고로 줄이 생긴 드문 경기는 그 사이가 짧아 코인이 없다)
    select extract(epoch from (coalesce(m.settled_at, now()) - m.created_at)) into secs from public.dodge_pvp m
      where m.room = substring(p_ref from '^pvp:(.*):[0-9]+$') and m.match = substring(p_ref from ':([0-9]+)$')::int
        and p_user in (m.host, m.guest)
      order by m.settled_at desc nulls last limit 1;
    need := (public._dodge_const()->>'minWinSec')::int;
  elsif p_game = 'war' and p_ref like 'pvp:%' then
    -- 대전 1:1 = 'pvp:<방 열쇠>' : 둘이 모인 때부터 결과를 적은 때까지 (밀린 코인으로 다시 와도 같은 값)
    select extract(epoch from (coalesce(r.created_at, now()) - coalesce(m.joined_at, m.created_at))) into secs
      from public.war_pvp_matches m left join public.war_pvp_results r on r.room_key = m.room_key
      where m.room_key = substr(p_ref, 5);
  elsif p_game = 'dodge' and p_ref like 'run:%' then
    select extract(epoch from (coalesce(d.finished_at, now()) - d.started_at)), d.won into secs, won
      from public.dodge_runs d where d.id = substr(p_ref, 5)::uuid;
    if won then need := (public._dodge_const()->>'minWinSec')::int; end if;
  elsif p_ref like 'run:%' or p_game in ('charge', 'finger') then
    rid := case when p_ref like 'run:%' then substr(p_ref, 5) else p_ref end;
    execute format('select extract(epoch from (coalesce(finished_at, now()) - started_at)), %s from public.%I where id = $1::%s',
      case when p_game in ('walk', 'bubble') then 'coalesce(ticks, 0)' else 'null::int' end,
      p_game || '_runs', case when p_game = 'siege' then 'bigint' else 'uuid' end)
      into secs, tk using rid;
  end if;
  if secs is null then return true; end if;
  return secs >= need and (tk is null or tk >= need * 60);
exception when invalid_text_representation or numeric_value_out_of_range then
  return true;   -- 판 번호 모양이 아닌 ref
end $$;
revoke all on function public._coin_play_ok(uuid, text, text) from public, anon, authenticated;

-- 20261207025351 의 정의에 세 곳을 더했다: 백발백중 거절 · 최소 판 시간 · 그 게임의 코인 간격
create or replace function public._grant_sia_coin(p_user uuid, p_game text, p_ref text) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int; gap interval;
begin
  if p_user is null or p_game is null or p_ref is null then return false; end if;
  if not exists (select 1 from public.profiles where id = p_user) then return false; end if;
  -- 화면에서 뺀 탱크 백발백중: 코인 없음
  if p_game = 'target' then return false; end if;
  -- 너무 짧게 끝난 판: 코인도 '끝낸 판' 표시도 없음
  if not public._coin_play_ok(p_user, p_game, p_ref) then return false; end if;
  -- 간격: 어느 게임이든 15초, 최소 시간이 있는 게임은 같은 게임의 앞 코인과 그 시간만큼
  gap := make_interval(secs => greatest(15, coalesce(public._coin_min_sec(p_game), 0)));
  perform public._ensure_wallet(p_user);
  -- 같은 사람의 요청은 한 번에 하나씩 (아래 확인이 겹치지 않게)
  perform 1 from public.wallets where user_id = p_user for update;
  if exists (select 1 from public.sia_coin_logs where user_id = p_user
      and (created_at > now() - interval '15 seconds' or (game = p_game and created_at > now() - gap))) then
    perform public._mark_play(p_user, p_game, p_ref);
    return false;
  end if;
  -- 하루(한국 시간) 100개까지
  select count(*) into n from public.sia_coin_logs
  where user_id = p_user and created_at >= (public._kst_today()::timestamp at time zone 'Asia/Seoul');
  if n >= 100 then
    perform public._mark_play(p_user, p_game, p_ref);
    return false;
  end if;
  insert into public.sia_coin_logs (user_id, game, ref) values (p_user, p_game, p_ref) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then return false; end if;
  update public.wallets set sia_coins = sia_coins + 1 where user_id = p_user;
  return true;
end $$;
revoke all on function public._grant_sia_coin(uuid, text, text) from public, anon, authenticated;

-- ---------- 2. 밀린 코인 주기: 최소 시간에 못 미친 판은 건너뛴다 ----------

-- 152_walk.sql 의 정의에서 표시한 곳만 바꿨다
create or replace function public._walk_pay_owed(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select r.id into o from public.walk_runs r
    where r.user_id = p_user and r.finished_at is not null and r.finished_at > now() - interval '3 days'
      and r.finished_at - r.started_at >= make_interval(secs => public._coin_min_sec('walk'))   -- 바뀐 곳
      and coalesce(r.ticks, 0) >= public._coin_min_sec('walk') * 60                              -- 바뀐 곳
      and not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'walk' and l.ref = 'run:' || r.id::text)
    order by r.finished_at limit 1;
  if o is null then return false; end if;
  return public._grant_sia_coin(p_user, 'walk', 'run:' || o::text);
end $$;

-- 153_bubble.sql 의 정의에서 표시한 곳만 바꿨다
create or replace function public._bubble_pay_owed(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  select r.id into rid from public.bubble_runs r
    where (r.host = p_user or r.guest = p_user) and r.finished_at is not null and r.finished_at > now() - interval '7 days'
      and r.finished_at - r.started_at >= make_interval(secs => public._coin_min_sec('bubble'))   -- 바뀐 곳
      and r.ticks >= public._coin_min_sec('bubble') * 60                                           -- 바뀐 곳
      and not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'bubble' and l.ref = 'run:' || r.id)
    order by r.finished_at asc limit 1;
  if rid is null then return false; end if;
  return public._grant_sia_coin(p_user, 'bubble', 'run:' || rid);
end $$;

-- 169_war_pvp_owed.sql 의 정의에서 표시한 곳만 바꿨다
create or replace function public._war_pay_owed(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare o uuid; k text;
begin
  select r.id into o from public.war_runs r
    where r.user_id = p_user and r.finished_at is not null and r.finished_at > now() - interval '3 days'
      and r.finished_at - r.started_at >= make_interval(secs => public._coin_min_sec('war'))   -- 바뀐 곳
      and not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'war' and l.ref = 'run:' || r.id::text)
    order by r.finished_at limit 1;
  if o is not null then return public._grant_sia_coin(p_user, 'war', 'run:' || o::text); end if;
  select p.room_key into k from public.war_pvp_results p
    where (p.winner = p_user or p.loser = p_user) and p.created_at > now() - interval '3 days'
      and public._coin_play_ok(p_user, 'war', 'pvp:' || p.room_key)   -- 바뀐 곳
      and not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'war' and l.ref = 'pvp:' || p.room_key)
    order by p.created_at limit 1;
  if k is null then return false; end if;
  return public._grant_sia_coin(p_user, 'war', 'pvp:' || k);
end $$;

-- ---------- 3. 하루 미션: 모든 게임을 합친 하루 상한 ----------

create or replace function public._mission_day_cap() returns int
language sql immutable as $$ select 150 $$;
revoke all on function public._mission_day_cap() from public, anon, authenticated;

-- 오늘 미션으로 더 받을 수 있는 해피코인 (지갑 줄을 잠근 뒤에 부른다)
create or replace function public._mission_day_left(p_user uuid, p_day date) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, public._mission_day_cap()
    - coalesce((select sum(coins) from public.game_missions where user_id = p_user and day = p_day), 0)::int
    - coalesce((select coins from public.block_missions where user_id = p_user and day = p_day), 0)
    - coalesce((select coins + melon_coins from public.fruit_missions where user_id = p_user and day = p_day), 0))
$$;
revoke all on function public._mission_day_left(uuid, date) from public, anon, authenticated;

-- 게임별 미션 보상. 서버가 판을 다시 돌리지 않는 게임(서바이벌 · 디펜스)은 절반 (화면: games/<game>/src/ui/missions.ts 의 MIS_PAY)
create or replace function public._mission_pay(p_game text) returns jsonb
language sql stable set search_path = public as $$
  select case when p_game in ('survival', 'defense') then '{"reward":5,"bonus":10}'::jsonb
    else jsonb_build_object('reward', (public._mission_const(p_game)->>'reward')::int, 'bonus', (public._mission_const(p_game)->>'bonus')::int) end
$$;
revoke all on function public._mission_pay(text) from public, anon, authenticated;

-- 20261207085547_puzzle_missions_cleanup.sql 의 정의에서 표시한 곳만 바꿨다
create or replace function public._mission_add(p_game text, p_user uuid, p_stats jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._mission_const(p_game); d date := public._daily_day(); gm public.game_missions;
  st jsonb; key text; a bigint; b bigint; m jsonb; gain int := 0; newly text[] := '{}';
  pay jsonb := public._mission_pay(p_game); left_ int; capped boolean;   -- 바뀐 곳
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
      gain := gain + (pay->>'reward')::int;   -- 바뀐 곳
    end if;
  end loop;
  if cardinality(gm.done) >= 3 and not gm.bonus then
    gm.bonus := true;
    gain := gain + (pay->>'bonus')::int;   -- 바뀐 곳
  end if;
  -- 바뀐 곳: 모든 게임을 합친 하루 상한
  left_ := public._mission_day_left(p_user, d);
  capped := gain > left_;
  gain := least(gain, left_);
  if gain > 0 then
    update public.wallets set sia_coins = sia_coins + gain where user_id = p_user;
  end if;
  update public.game_missions set stats = st, done = gm.done, bonus = gm.bonus, coins = gm.coins + gain, updated_at = now()
    where user_id = p_user and game = p_game and day = d;
  return public._mission_view(p_game, d, st, gm.done, gm.bonus, gm.coins + gain, gain, newly)
    || jsonb_build_object('capped', capped, 'dayCap', public._mission_day_cap());   -- 바뀐 곳
end $$;

-- 20261207045257_block_daily_missions.sql 의 정의에서 표시한 곳만 바꿨다
create or replace function public._block_mission_add(p_user uuid, p_stats jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._block_mission_const(); d date := public._daily_day(); bm public.block_missions;
  st jsonb; key text; a bigint; b bigint; m jsonb; gain int := 0; newly text[] := '{}'; left_ int; capped boolean;   -- 바뀐 곳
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
  -- 바뀐 곳: 모든 게임을 합친 하루 상한
  left_ := public._mission_day_left(p_user, d);
  capped := gain > left_;
  gain := least(gain, left_);
  if gain > 0 then
    update public.wallets set sia_coins = sia_coins + gain where user_id = p_user;
  end if;
  update public.block_missions set stats = st, done = bm.done, bonus = bm.bonus, coins = bm.coins + gain, updated_at = now()
    where user_id = p_user and day = d;
  return public._block_mission_view(d, st, bm.done, bm.bonus, bm.coins + gain, gain, newly)
    || jsonb_build_object('capped', capped, 'dayCap', public._mission_day_cap());   -- 바뀐 곳
end $$;

-- 20261207055342_fruit_melon_missions.sql 의 정의에서 표시한 곳만 바꿨다
create or replace function public._fruit_mission_add(p_user uuid, p_stats jsonb, p_pops int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._fruit_mission_const(); d date := public._daily_day(); fm public.fruit_missions;
  st jsonb; key text; a bigint; b bigint; m jsonb; gain int := 0; newly text[] := '{}'; mpay int; mgain int; left_ int; capped boolean;   -- 바뀐 곳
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
  -- 바뀐 곳: 모든 게임을 합친 하루 상한 (미션 먼저, 남은 만큼 수박 팡. 코인을 못 준 팡은 세지 않는다)
  left_ := public._mission_day_left(p_user, d);
  capped := gain + mpay * (k->>'melonCoin')::int > left_;
  gain := least(gain, left_);
  mpay := least(mpay, (left_ - gain) / (k->>'melonCoin')::int);
  mgain := mpay * (k->>'melonCoin')::int;
  if gain + mgain > 0 then
    update public.wallets set sia_coins = sia_coins + gain + mgain where user_id = p_user;
  end if;
  update public.fruit_missions set stats = st, done = fm.done, bonus = fm.bonus, coins = fm.coins + gain,
      melons = fm.melons + mpay, melon_coins = fm.melon_coins + mgain, updated_at = now()
    where user_id = p_user and day = d;
  return public._fruit_mission_view(d, st, fm.done, fm.bonus, fm.coins + gain, gain, newly, fm.melons + mpay, mpay)
    || jsonb_build_object('capped', capped, 'dayCap', public._mission_day_cap());   -- 바뀐 곳
end $$;

-- 시아과일: 물리를 다시 돌리지 않는 게임이라 보상을 절반으로 (미션 5 · 보너스 10 · 수박 팡 5 → 하루 최대 40)

-- 20261207072049_fruit_mission_total4k.sql 의 정의에서 표시한 곳만 바꿨다
create or replace function public._fruit_mission_const() returns jsonb language sql immutable as $$
  select '{"reward":5,"bonus":10,"melonCoin":5,"melonMax":3,"stats":["runs","total","merges","melons","score","runMerges","maxChain","top"],"max":["score","runMerges","maxChain","top"],"pool":[["runs2",0,"runs",2],["score2k",0,"score",2000],["merges150",0,"merges",150],["melon",0,"top",9],["chain5",0,"maxChain",5],["score3500",1,"score",3500],["total8k",1,"total",4000],["pineapple",1,"top",10],["chain8",1,"maxChain",8],["runMerges250",1,"runMerges",250],["watermelon",2,"top",11],["score4500",2,"score",4500],["total15k",2,"total",15000],["chain10",2,"maxChain",10],["pop1",2,"melons",1]]}'::jsonb
$$;

-- ---------- 4 · 5. 오늘의 도전 1위 · 주간리그: 겨룬 사람이 모자라면 보상 없음 ----------

-- 순위 보상을 주는 최소 참가자 수 (관리자 제외)
create or replace function public._prize_min_players() returns int
language sql immutable as $$ select 3 $$;
revoke all on function public._prize_min_players() from public, anon, authenticated;

-- 1위 보상을 주는 오늘의 도전 = 화면에 보이는 것 (shared/daily.js DAILY_ON 이 꺼져 있는 동안은 레이스뿐. 켜면 _daily_games() 로 되돌린다)
create or replace function public._daily_top_games() returns text[]
language sql immutable as $$ select array['running']::text[] $$;
revoke all on function public._daily_top_games() from public, anon, authenticated;

-- 그날 기록 마감 = 첫 정산 시각(다음 날 00:10 KST). 보상 줄이 없는 날(3명 미만)은 _daily_record 가 늦은 기록을 막지 않으므로,
-- 사흘 치를 다시 보는 정산이 마감 뒤에 올라온 기록으로 뒤늦게 보상하지 않게 한다
create or replace function public._daily_top_cutoff(p_day date) returns timestamptz
language sql immutable as $$ select ((p_day + 1)::timestamp + interval '10 minutes') at time zone 'Asia/Seoul' $$;
revoke all on function public._daily_top_cutoff(date) from public, anon, authenticated;

-- 20261207020550_daily_top_reward.sql 의 정의에서 표시한 곳만 바꿨다
create or replace function public._daily_top_settle(p_day date) returns int
language plpgsql security definer set search_path = public as $$
declare g text; top record; n int; given int := 0; coins int := public._daily_top_coins();
begin
  -- 이 기능을 넣은 날(2026-12-07)부터의 날만
  if p_day is null or p_day >= public._daily_day() or p_day < date '2026-12-07' then return 0; end if;
  foreach g in array public._daily_top_games() loop   -- 바뀐 곳: 화면에 보이는 도전만
    -- _daily_record 와 같은 잠금: 정산하는 동안 그날 기록이 바뀌지 않게
    perform pg_advisory_xact_lock(hashtext('daily-top:' || g || ':' || p_day::text));
    if exists (select 1 from public.daily_top_rewards where game = g and day = p_day) then continue; end if;
    -- 관리자는 빼고 (관리자 모드 · 시험 판이 보상을 가져가지 않게)
    select s.user_id, s.score into top from public.daily_scores s join public.profiles p on p.id = s.user_id
      where s.game = g and s.day = p_day and not coalesce(p.is_admin, false)
        and s.best_at < public._daily_top_cutoff(p_day)   -- 바뀐 곳: 마감 뒤에 올라온 기록은 보지 않는다
      order by s.score desc, s.best_at asc, s.user_id limit 1;
    if top.user_id is null then continue; end if;
    -- 바뀐 곳: 그날 겨룬 사람이 모자라면 보상 없음
    if (select count(*) from public.daily_scores s join public.profiles p on p.id = s.user_id
        where s.game = g and s.day = p_day and not coalesce(p.is_admin, false) and s.best_at < public._daily_top_cutoff(p_day)) < public._prize_min_players() then continue; end if;
    insert into public.daily_top_rewards (game, day, user_id, score, coins) values (g, p_day, top.user_id, top.score, coins)
    on conflict (game, day) do nothing;
    get diagnostics n = row_count;
    if n > 0 then
      perform public._ensure_wallet(top.user_id);
      update public.wallets set sia_coins = sia_coins + coins where user_id = top.user_id;
      given := given + 1;
    end if;
  end loop;
  return given;
end $$;

-- 20261207050049_casino_weekly_league.sql 의 정의에서 표시한 곳만 바꿨다
create or replace function public._league_settle(p_week date) returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int; given int := 0; coins int;
begin
  if p_week is null or extract(isodow from p_week) <> 1 or p_week >= public._league_week(public._kst_today()) then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('league:' || p_week::text));
  if exists (select 1 from public.league_weeks where week = p_week and settled_at is not null) then return 0; end if;
  -- 참가자 현황 정리: 관리자를 뺀 최종 순위 (한 판 이상)
  update public.league_entries e set final_place = r2.place
  from (
    select x.user_id, row_number() over (order by x.chips desc, x.plays, x.reached_at, x.user_id) as place
    from public.league_entries x join public.profiles p on p.id = x.user_id
    where x.week = p_week and x.plays > 0 and not coalesce(p.is_admin, false)
  ) r2
  where e.week = p_week and e.user_id = r2.user_id;
  for r in select e.user_id, e.game, e.chips, e.plays, e.final_place from public.league_entries e
    where e.week = p_week and e.final_place between 1 and 3
      -- 바뀐 곳: 순위에 든 사람이 모자란 주는 상금 없음 (순위는 그대로 남는다)
      and (select count(*) from public.league_entries c where c.week = p_week and c.final_place is not null) >= public._prize_min_players()
    order by e.final_place loop
    coins := public._league_prize(r.final_place);
    insert into public.league_prizes (week, place, user_id, game, chips, plays, coins)
    values (p_week, r.final_place, r.user_id, r.game, r.chips, r.plays, coins)
    on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then
      perform public._ensure_wallet(r.user_id);
      update public.wallets set sia_coins = sia_coins + coins where user_id = r.user_id;
      given := given + 1;
    end if;
  end loop;
  insert into public.league_weeks (week, game, picked_by, settled_at) values (p_week, public._league_auto_game(p_week), 'auto', now())
  on conflict on constraint league_weeks_pkey do update set settled_at = now();
  -- 다 끝난 주의 대기 중인 리그 방은 치운다 (판 중인 방은 판이 끝나면 정산 없이 대기로 → 다음 정리 때)
  delete from public.game_rooms where league_week is not null and league_week <= p_week and status = 'waiting';
  return given;
end $$;

-- 20261207094056_puzzle_league.sql 의 정의에서 표시한 곳만 바꿨다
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
    where e.week = p_week and e.final_place between 1 and 3
      -- 바뀐 곳: 순위에 든 사람이 모자란 주는 상금 없음 (순위는 그대로 남는다)
      and (select count(*) from public.pleague_entries c where c.week = p_week and c.final_place is not null) >= public._prize_min_players()
    order by e.final_place loop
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

-- 다시 정의한 함수의 권한 (그대로: 아무도 직접 부르지 못한다)
revoke all on function public._walk_pay_owed(uuid) from public, anon, authenticated;
revoke all on function public._bubble_pay_owed(uuid) from public, anon, authenticated;
revoke all on function public._war_pay_owed(uuid) from public, anon, authenticated;
revoke all on function public._mission_add(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public._block_mission_add(uuid, jsonb) from public, anon, authenticated;
revoke all on function public._fruit_mission_add(uuid, jsonb, int) from public, anon, authenticated;
revoke all on function public._fruit_mission_const() from public, anon, authenticated;
revoke all on function public._daily_top_settle(date) from public, anon, authenticated;
revoke all on function public._league_settle(date) from public, anon, authenticated;
revoke all on function public._pleague_settle(date) from public, anon, authenticated;
