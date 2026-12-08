-- 시아대전 하루 미션 (2026-12-08) — 20261207085547_puzzle_missions_cleanup.sql 의 game_missions 틀 (_mission_add('war', …)).
--
-- 통계는 war-finish 가 판 전체를 다시 돌린 결과로 만든다 (supabase/functions/_shared/war/missions.ts missionStats:
--   runs · wins · strong · battles · regions(최댓값) · turns). 기기가 보낸 통계는 없다.
--   혼자 하기: war_finish_verified 의 새 인자 p_stats → 판 끝마다 _mission_add('war', p_user, p_stats). 결과에 missions (안 센 판은 null).
--   1:1:       war_pvp_report_verified 의 새 인자 p_stats = [청 통계, 홍 통계] → 처음 온 것만 war_pvp_matches.mission_stats 에 남기고,
--              판이 기록될 때(_war_pvp_record: 진 사람의 결과 · 두 사람이 같은 결과 · 기다린 판을 _war_pvp_settle 이) 두 사람 모두에게 더한다.
--              무승부 · 어긋난 판은 기록되지 않으므로 미션도 없다. 결과의 missions = 부른 사람의 오늘 미션 (그 사람이 이 판으로 미션을 받았을 때,
--              gained · newly = 이 호출 동안 늘어난 것), 아니면 null.
-- _mission_const('war') 줄은 다른 마이그레이션(하루 미션 표 모음)이 넣는다. 그 줄이 없으면 _mission_add 가 'bad game' 을 내므로
--   여기서는 _mission_const('war') 가 있을 때만 부른다 (배포 순서와 상관없이 판 기록은 그대로).
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   war_finish_verified      ← 156_war.sql            (인자 p_stats jsonb default null 이 늘어 옛 6인자 함수를 지운다)
--   war_pvp_report_verified  ← 178_war_pvp_match.sql  (인자 p_stats jsonb default null 이 늘어 옛 4인자 함수를 지운다)
--   _war_pvp_record          ← 178_war_pvp_match.sql  (+ 두 사람 미션)
-- 배포는 SQL 이 먼저: 옛 Edge Function 이 p_stats 없이 불러도 새 함수가 받는다 (미션만 안 센다).

alter table public.war_pvp_matches add column if not exists mission_stats jsonb;

-- 1:1 판 하나의 두 사람 미션 (잠근 판, 기록할 때 한 번)
create or replace function public._war_pvp_missions(m public.war_pvp_matches) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public._mission_const('war') is null or m.mission_stats is null or jsonb_typeof(m.mission_stats) <> 'array' then return; end if;
  if jsonb_typeof(m.mission_stats->0) = 'object' then perform public._mission_add('war', m.blue, m.mission_stats->0); end if;
  if jsonb_typeof(m.mission_stats->1) = 'object' then perform public._mission_add('war', m.red, m.mission_stats->1); end if;
end $$;
revoke all on function public._war_pvp_missions(public.war_pvp_matches) from public, anon, authenticated;

-- 178 그대로 + 두 사람 미션
create or replace function public._war_pvp_record(p_room text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.war_pvp_matches; c int; w uuid; l uuid; out jsonb;
begin
  select * into m from public.war_pvp_matches where room_key = p_room;
  c := coalesce(m.claim_blue, m.claim_red);
  if m.room_key is null or m.state <> 'open' or c is null or c not in (0, 1) or coalesce(m.claim_red, c) <> c then return null; end if;
  w := case c when 0 then m.blue else m.red end;
  l := case c when 0 then m.red else m.blue end;
  out := public.war_pvp_record_verified(m.room_key, w, l, m.turns);
  update public.war_pvp_matches set state = 'recorded' where room_key = p_room;
  -- 하루 미션: 판이 기록될 때 한 번, 두 사람 모두
  perform public._war_pvp_missions(m);
  return out;
end $$;
revoke all on function public._war_pvp_record(text) from public, anon, authenticated;

drop function if exists public.war_finish_verified(uuid, uuid, text, text, int, jsonb);

-- 156 그대로 + 인자 p_stats + 하루 미션 (판 끝마다, 지갑 값을 읽기 전에)
create or replace function public.war_finish_verified(p_user uuid, p_run uuid, p_result text, p_why text, p_turns int, p_log jsonb,
  p_stats jsonb default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._war_const(); ru public.war_runs; r public.war_profiles; newstar boolean := false; newrec boolean := false; got boolean;
  v_mis jsonb;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'no run'; end if;
  if p_result is null or p_result not in ('win', 'lose', 'draw') or p_why is null or p_why not in ('capital', 'wipe', 'regions', 'resign')
     or p_turns is null or p_turns < 1 or p_turns > (k->>'turns')::int
     or (p_why = 'resign' and p_result = 'win') or (p_result = 'draw' and p_why <> 'regions') then
    raise exception 'bad result';
  end if;
  r := public._war_row(p_user);
  perform 1 from public.war_profiles where user_id = p_user for update;   -- 같은 사람의 기록은 하나씩
  select * into ru from public.war_runs where id = p_run and user_id = p_user for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.started_at < now() - make_interval(days => (k->>'maxDays')::int) then raise exception 'too late'; end if;
  if p_result = 'win' and extract(epoch from (now() - ru.started_at)) < (k->>'minWinSec')::int then raise exception 'too fast'; end if;

  update public.war_runs set finished_at = now(), result = p_result, why = p_why, turns = p_turns,
    log = case when length(coalesce(p_log, 'null'::jsonb)::text) <= (k->>'logChars')::int then p_log end
  where id = ru.id;

  select * into r from public.war_profiles where user_id = p_user;
  if p_result = 'win' then
    newstar := not (ru.difficulty = any(r.stars));
    newrec := ru.difficulty = 'hard' and (r.hard_best is null or p_turns < r.hard_best);
    update public.war_profiles set
      solo_wins = solo_wins + 1,
      stars = case when newstar then array_append(stars, ru.difficulty) else stars end,
      hard_best = case when newrec then p_turns else hard_best end,
      hard_at = case when newrec then now() else hard_at end,
      plays = plays + 1, updated_at = now()
    where user_id = p_user;
  else
    update public.war_profiles set plays = plays + 1, updated_at = now() where user_id = p_user;
  end if;

  got := public._grant_sia_coin(p_user, 'war', 'run:' || ru.id::text);
  if not got then perform public._war_pay_owed(p_user); end if;
  -- 하루 미션: 다시 돌린 판의 통계 (p_stats 가 없으면 = 옛 Edge Function, 세지 않는다)
  if jsonb_typeof(p_stats) = 'object' and public._mission_const('war') is not null then
    v_mis := public._mission_add('war', p_user, p_stats);
  end if;
  select * into r from public.war_profiles where user_id = p_user;
  return jsonb_build_object('verified', true, 'result', p_result, 'why', p_why, 'turns', p_turns, 'difficulty', ru.difficulty,
    'stars', to_jsonb(r.stars), 'newStar', newstar, 'soloWins', r.solo_wins, 'hardBest', r.hard_best, 'newRecord', newrec,
    'gotCoin', got, 'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0), 'missions', v_mis)
    || public._war_ranks(p_user);
end $$;
revoke all on function public.war_finish_verified(uuid, uuid, text, text, int, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.war_finish_verified(uuid, uuid, text, text, int, jsonb, jsonb) to service_role;

drop function if exists public.war_pvp_report_verified(text, uuid, int, int);

-- 178 그대로 + 인자 p_stats (처음 온 두 사람 통계를 남긴다) + 결과에 부른 사람의 missions
create or replace function public.war_pvp_report_verified(p_room text, p_user uuid, p_claim int, p_turns int, p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.war_pvp_matches; side int; mine int; other int; w uuid; l uuid; cref text := 'pvp:' || p_room;
  d date := public._daily_day(); b_coins int; b_done text[]; gm public.game_missions; v_mis jsonb;
begin
  select * into m from public.war_pvp_matches where room_key = p_room for update;
  if m.room_key is null or p_user not in (m.blue, m.red) then raise exception 'no game'; end if;
  if m.joined_at is null then raise exception 'not joined'; end if;
  if p_claim is null or p_claim not in (-1, 0, 1)
     or (p_turns is not null and (p_turns < 1 or p_turns > (public._war_const()->>'turns')::int)) then
    raise exception 'bad result';
  end if;
  -- 하루 미션: 이 호출 전 부른 사람의 오늘 줄 (이 호출로 받은 것만 알리려고)
  select coins, done into b_coins, b_done from public.game_missions where user_id = p_user and game = 'war' and day = d;
  if m.mission_stats is null and jsonb_typeof(p_stats) = 'array' and jsonb_array_length(p_stats) = 2 then
    update public.war_pvp_matches set mission_stats = p_stats where room_key = p_room;
    m.mission_stats := p_stats;
  end if;
  side := case when p_user = m.blue then 0 else 1 end;
  mine := case side when 0 then m.claim_blue else m.claim_red end;
  if mine is null then
    -- 처음 보낸 결과만 남긴다
    if side = 0 then update public.war_pvp_matches set claim_blue = p_claim where room_key = p_room;
    else update public.war_pvp_matches set claim_red = p_claim where room_key = p_room; end if;
  end if;
  other := case side when 0 then m.claim_red else m.claim_blue end;
  if m.state = 'open' then
    if mine is not null and mine <> p_claim then
      -- 같은 사람이 다른 결과를 또 보냈다 (기다리는 '내가 이김' 뒤에 '내가 짐' 등): 이 판은 남기지 않는다
      update public.war_pvp_matches set state = 'disputed' where room_key = p_room;
      m.state := 'disputed';
    elsif other is not null and other <> p_claim then
      update public.war_pvp_matches set state = 'disputed' where room_key = p_room;
      m.state := 'disputed';
    elsif p_claim = -1 then
      -- 무승부는 기록하지 않는다: 두 사람이 다 무승부면 닫고, 아니면 상대 결과를 기다린다 (어긋나면 disputed)
      if other = -1 then
        update public.war_pvp_matches set state = 'draw' where room_key = p_room;
        m.state := 'draw';
      end if;
    elsif other = p_claim or p_claim <> side then
      -- 두 사람이 같은 결과 · 또는 보낸 사람이 진 사람 (이 사람의 처음 결과가 지금 결과다)
      update public.war_pvp_matches set turns = p_turns where room_key = p_room;
      perform public._war_pvp_record(p_room);
    else
      -- 이긴 사람만 보냈다: 상대를 잠깐 기다린다
      update public.war_pvp_matches set turns = p_turns, claim_at = coalesce(claim_at, now()) where room_key = p_room;
    end if;
  end if;
  perform public._war_pvp_settle(p_user);
  -- 기다리던 이 판을 settle 이 기록했을 수도 있다
  select state into m.state from public.war_pvp_matches where room_key = p_room;
  if p_claim in (0, 1) then
    w := case p_claim when 0 then m.blue else m.red end;
    l := case p_claim when 0 then m.red else m.blue end;
  end if;
  -- 하루 미션: 이 호출 동안 (이 판 · settle 이 기록한 다른 판으로) 부른 사람의 오늘 줄이 바뀌었으면 그 모양
  if public._mission_const('war') is not null then
    select * into gm from public.game_missions where user_id = p_user and game = 'war' and day = d;
    if gm.user_id is not null and (b_coins is null or gm.coins <> b_coins or gm.done <> b_done
        or m.state = 'recorded') then
      v_mis := public._mission_view('war', d, gm.stats, gm.done, gm.bonus, gm.coins, gm.coins - coalesce(b_coins, 0),
        coalesce((select array_agg(x) from unnest(gm.done) x where not (x = any (coalesce(b_done, '{}'::text[])))), '{}'::text[]));
    end if;
  end if;
  return jsonb_build_object(
    'recorded', m.state = 'recorded',
    'pending', m.state = 'open' and p_claim in (0, 1),
    'disputed', m.state = 'disputed',
    'winnerWins', case when w is null then null else (select pvp_wins from public.war_profiles where user_id = w) end,
    'gotCoin', exists (select 1 from public.sia_coin_logs where user_id = p_user and game = 'war' and ref = cref),
    'missions', v_mis);
end $$;
revoke all on function public.war_pvp_report_verified(text, uuid, int, int, jsonb) from public, anon, authenticated;
grant execute on function public.war_pvp_report_verified(text, uuid, int, int, jsonb) to service_role;
