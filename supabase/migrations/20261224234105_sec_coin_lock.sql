-- 보안 점검 (2026-12-25): 해피코인 (1개 = 100원 값)
--
-- 1. knights_pay (← 20261215090237_knights_coin.sql): 이미 쓴 주문 번호를 다른 값으로 다시 부르면 ok:true 가 나왔다.
--    이제 그때 낸 값과 다르면 ok:false · reason 'ref' (같은 값이면 전처럼 ok:true, 다시 빠지지 않는다).
-- 2. 서버가 판을 다시 돌려 보지 않는 게임의 판당 코인 (서바이벌 · 디펜스 · 피구 · 과일 · 오픈빌리지 알바 · 해피에이스 3D):
--    함수만 부르는 스크립트로 새 계정을 여러 개 돌려 받을 수 있었다.
--    a. _grant_sia_coin: 이 게임들은 새 계정 보상 잠금(_reward_lock)이 풀릴 때까지 코인을 주지 않는다
--       (판은 전처럼 '끝낸 판'(play_marks)으로 남는다. 잠금 판 수에는 원래 세지 않는 게임들이다).
--    b. _coin_min_sec: 피구 진 판 20초 → 60초 (이긴 판 · 1:1 은 그대로 minWinSec, 같은 게임 코인 사이 간격도 60초가 된다).
--    c. dodge_league_begin: 새 리그 경기를 시작하면 끝내지 않은 내 다른 리그 경기는 진 것으로 닫는다
--       (전에는 6시간 지난 것만 — 판을 여러 개 열어 두고 하나씩 끝낼 수 있었다).
-- 3. 순위 상금 (오늘의 도전 1위 · 카지노 주간리그 · 퍼즐 주간리그): 혼자 만든 새 계정들로 '3명 이상'을 채울 수 있었다.
--    참가자 수를 셀 때와 상금을 줄 때 보상 잠금이 풀린 계정(_reward_lock 이 null)만 본다. 순위표는 그대로다.
--      · 주간리그: 잠긴 계정이 1~3등이면 그 등수의 상금은 없다 (아래 등수로 넘기지 않는다).
--      · 오늘의 도전: 잠기지 않은 사람 가운데 가장 높은 기록이 받는다.
--
-- 바꾼 함수는 모두 가장 나중 정의를 그대로 옮기고 '바뀐 곳' 주석을 단 줄만 고쳤다.
-- 확인: node --experimental-strip-types scripts/pg-sec-accounts.ts <pglite 폴더>

-- ---------- 1. knights_pay: 같은 주문 번호 · 다른 값 ----------

create or replace function public.knights_pay(p_ref uuid, p_amount int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  bal bigint;
  done int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._require_open('knights');
  if p_ref is null or p_amount is null or p_amount < 1 or p_amount > 1000 then raise exception 'bad order'; end if;
  perform public._ensure_wallet(me);
  -- 지갑 줄을 먼저 잠가서 같은 주문이 동시에 두 번 와도 한 번만 빠진다
  select sia_coins into bal from public.wallets where user_id = me for update;
  select amount into done from public.sia_coin_spends where user_id = me and game = 'knights' and ref = p_ref::text;
  if done is null then
    if bal < p_amount then return jsonb_build_object('ok', false, 'reason', 'coin', 'coins', bal); end if;
    perform public._spend_sia_coin(me, p_amount, 'knights', p_ref::text);
    bal := bal - p_amount;
    done := p_amount;
  elsif done is distinct from p_amount then
    -- 바뀐 곳: 이미 다른 값으로 낸 주문 번호 — 낸 것으로 쳐 주지 않는다 (그때 낸 값은 paid 로 알려 준다)
    return jsonb_build_object('ok', false, 'reason', 'ref', 'coins', bal, 'paid', done);
  end if;
  return jsonb_build_object('ok', true, 'coins', bal, 'paid', done);
end $$;
revoke all on function public.knights_pay(uuid, int) from public, anon, authenticated;
grant execute on function public.knights_pay(uuid, int) to authenticated;

-- ---------- 2. 다시 돌려 보지 않는 게임의 판당 코인 ----------

-- 서버가 판을 다시 돌려 확인하지 않는 게임 (_reward_lock 이 판 수에서 빼는 목록과 같다)
create or replace function public._coin_unverified_games() returns text[]
language sql immutable as $$ select array['survival', 'defense', 'dodge', 'fruit', 'openvillage', 'ace3d']::text[] $$;
revoke all on function public._coin_unverified_games() from public, anon, authenticated;

-- ← 20261223091817_ace3d.sql, 피구만 바꿨다
create or replace function public._coin_min_sec(p_game text) returns int
language sql immutable as $$
  select case p_game
    when 'walk' then 20     -- 한 판이 35초쯤이라 짧게
    when 'dodge' then 60    -- 바뀐 곳(20 → 60): 진 판. 서버가 다시 돌려 보지 않는 게임이라 다른 그런 게임과 같게. 이긴 판 · 1:1 은 _dodge_const 의 minWinSec
    when 'charge' then 20 when 'finger' then 20   -- 두 게임이 원래 보던 코인 최소 시간과 같게
    when 'bubble' then 30 when 'war' then 30 when 'ace' then 30
    when 'block' then 30 when 'swipe' then 30 when 'siege' then 30
    when 'fruit' then 30    -- 서버가 물리를 다시 돌리지 않는 게임: 과일 하나만 떨어뜨리고 끝낸 판으로 15초마다 받던 길 막기
    -- 서버가 다시 돌려 보지 않는 두 게임: 코인 한 개에 실제 60초 (판을 여러 개 열어 두고 15초마다 받는 것 방지).
    -- 판 번호가 'run:' 꼴이 아니라 _coin_play_ok 는 그대로 통과하고(60초는 각 finish 가 이미 본다) 같은 게임 코인 사이 간격만 60초가 된다
    when 'survival' then 60 when 'defense' then 60
    when 'hduel' then 60    -- 해피듀얼: 서버가 다시 돌린 판, 서버 시간 60초 이상 (hduel_runs 의 시작 · 끝, _coin_play_ok 의 run 갈래)
    when 'ace3d' then 60    -- 해피에이스 3D: 서버가 다시 돌려 보지 않는 게임, 서버 시간 60초 이상 (ace3d_runs 의 시작 · 끝)
  end
$$;
revoke all on function public._coin_min_sec(text) from public, anon, authenticated;

-- ← 20261217031117_coin_economy_limits.sql, 한 곳을 더했다: 다시 돌려 보지 않는 게임은 새 계정 잠금 동안 코인 없음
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
  -- 바뀐 곳: 서버가 다시 돌려 보지 않는 게임은 새 계정 보상 잠금이 풀린 뒤부터 (판은 끝낸 판으로 남긴다)
  if p_game = any (public._coin_unverified_games()) and public._reward_lock(p_user) is not null then
    perform public._mark_play(p_user, p_game, p_ref);
    return false;
  end if;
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

-- ← 20261223112415_dodge_fun.sql, 표시한 곳만 바꿨다
create or replace function public.dodge_league_begin(p_level text, p_stage int, p_team text[], p_sets int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.dodge_profiles; adm boolean; lv jsonb; cl int; gm int; rid uuid; sd int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._require_open('dodge');
  if p_level is null or public._dodge_level_no(p_level) is null then raise exception 'bad level'; end if;
  if p_stage is null or p_stage < 1 or p_stage > (public._dodge_const()->>'stages')::int then raise exception 'bad stage'; end if;
  if p_sets is null or p_sets not in (1, 2) then raise exception 'bad sets'; end if;
  perform public._dodge_row(me);
  select * into r from public.dodge_profiles where user_id = me for update;
  adm := public._dodge_is_admin(me);
  lv := public._dodge_lv(r.league, p_level);
  cl := (lv->>'cleared')::int;
  if not adm and p_stage > cl + 1 then raise exception 'locked stage'; end if;
  perform public._dodge_check_team(me, p_team, adm, r.league_wins);
  -- 우승한 단계를 1판부터 다시 → 새 도전 (이긴 팀 · 경기 수 0 부터, 우승 횟수는 그대로)
  if p_stage = 1 and cl >= 8 then
    lv := jsonb_set(jsonb_set(lv, '{cleared}', '0'::jsonb), '{games}', '0'::jsonb);
  end if;
  gm := (lv->>'games')::int;
  lv := jsonb_set(lv, '{games}', to_jsonb(gm + 1));
  update public.dodge_profiles set league = public._dodge_league_all(r.league) || jsonb_build_object(p_level, lv), updated_at = now()
    where user_id = me;
  -- 끝을 보내지 않고 6시간이 지난 판은 진 것으로 닫는다 (연승전 판이면 그 연승전도)
  update public.dodge_streaks set ended_at = now()
    where user_id = me and ended_at is null and run in (select id from public.dodge_runs
      where user_id = me and finished_at is null and started_at < now() - make_interval(hours => (public._dodge_const()->>'maxHours')::int));
  -- 바뀐 곳: 끝내지 않은 내 다른 리그 경기는 바로 진 것으로 닫는다 (한 번에 한 경기 — 연승전 판은 전처럼 6시간 지난 것만)
  update public.dodge_runs set finished_at = now(), won = false
    where user_id = me and finished_at is null
      and (streak is null or started_at < now() - make_interval(hours => (public._dodge_const()->>'maxHours')::int));
  sd := 1 + floor(random() * 2147483646)::int;
  insert into public.dodge_runs (user_id, level, stage, team, seed, sets) values (me, p_level, p_stage, p_team, sd, p_sets) returning id into rid;
  return jsonb_build_object('run', rid, 'seed', sd);
end $$;
revoke all on function public.dodge_league_begin(text, int, text[], int) from public, anon;
grant execute on function public.dodge_league_begin(text, int, text[], int) to authenticated;

-- ---------- 3. 순위 상금: 보상 잠금이 풀린 계정만 ----------

-- ← 20261217031117_coin_economy_limits.sql, 표시한 곳만 바꿨다
create or replace function public._daily_top_settle(p_day date) returns int
language plpgsql security definer set search_path = public as $$
declare g text; top record; n int; given int := 0; coins int := public._daily_top_coins();
begin
  -- 이 기능을 넣은 날(2026-12-07)부터의 날만
  if p_day is null or p_day >= public._daily_day() or p_day < date '2026-12-07' then return 0; end if;
  foreach g in array public._daily_top_games() loop   -- 화면에 보이는 도전만
    -- _daily_record 와 같은 잠금: 정산하는 동안 그날 기록이 바뀌지 않게
    perform pg_advisory_xact_lock(hashtext('daily-top:' || g || ':' || p_day::text));
    if exists (select 1 from public.daily_top_rewards where game = g and day = p_day) then continue; end if;
    -- 관리자는 빼고 (관리자 모드 · 시험 판이 보상을 가져가지 않게)
    select s.user_id, s.score into top from public.daily_scores s join public.profiles p on p.id = s.user_id
      where s.game = g and s.day = p_day and not coalesce(p.is_admin, false)
        and s.best_at < public._daily_top_cutoff(p_day)   -- 마감 뒤에 올라온 기록은 보지 않는다
        and public._reward_lock(s.user_id) is null        -- 바뀐 곳: 보상 잠금이 풀린 계정만
      order by s.score desc, s.best_at asc, s.user_id limit 1;
    if top.user_id is null then continue; end if;
    -- 그날 겨룬 사람이 모자라면 보상 없음 (바뀐 곳: 보상 잠금이 풀린 계정만 센다)
    if (select count(*) from public.daily_scores s join public.profiles p on p.id = s.user_id
        where s.game = g and s.day = p_day and not coalesce(p.is_admin, false) and s.best_at < public._daily_top_cutoff(p_day)
          and public._reward_lock(s.user_id) is null) < public._prize_min_players() then continue; end if;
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

-- ← 20261217031117_coin_economy_limits.sql, 표시한 곳만 바꿨다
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
      and public._reward_lock(e.user_id) is null   -- 바뀐 곳: 보상 잠금이 풀린 계정만 받는다 (순위는 그대로 남는다)
      -- 순위에 든 사람이 모자란 주는 상금 없음 (바뀐 곳: 보상 잠금이 풀린 계정만 센다)
      and (select count(*) from public.league_entries c where c.week = p_week and c.final_place is not null
             and public._reward_lock(c.user_id) is null) >= public._prize_min_players()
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

-- ← 20261217031117_coin_economy_limits.sql, 표시한 곳만 바꿨다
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
      and public._reward_lock(e.user_id) is null   -- 바뀐 곳: 보상 잠금이 풀린 계정만 받는다 (순위는 그대로 남는다)
      -- 순위에 든 사람이 모자란 주는 상금 없음 (바뀐 곳: 보상 잠금이 풀린 계정만 센다)
      and (select count(*) from public.pleague_entries c where c.week = p_week and c.final_place is not null
             and public._reward_lock(c.user_id) is null) >= public._prize_min_players()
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
revoke all on function public._daily_top_settle(date) from public, anon, authenticated;
revoke all on function public._league_settle(date) from public, anon, authenticated;
revoke all on function public._pleague_settle(date) from public, anon, authenticated;
