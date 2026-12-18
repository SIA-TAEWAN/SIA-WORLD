-- 2026-12-18 전체검사 반영 (돈 · 보상이 실제 플레이 없이 나가던 길)
--  1. 시아과일 판당 코인: 같은 게임 코인 사이 30초 + 판 길이 30초 (_coin_min_sec 에 fruit — 12-17 목록에서 빠져 있었다.
--     ref 가 'run:<uuid>' 라 _coin_play_ok 의 run 갈래가 fruit_runs 의 서버 시간을 본다)
--  2. 새 계정 보상 잠금의 '10판'에서 오픈빌리지 알바를 뺀다 (기기가 보낸 점수만으로 끝나는 판)
--  3. 시아배구 1:1: 둘이 모인 지 30초 안에 상대가 나간 판은 남은 사람에게 코인 · 판 수 · 미션 없음 (승패 기록은 그대로)
--  4. 시아대전 1:1: 둘이 모인 지 30초 안에 끝난 판은 하루 미션에 세지 않는다 (판당 코인은 12-17 에 이미 같은 조건)
--  6. 룰렛: 어느 칸이 나와도 돈을 받는 베팅은 판당 코인 없음
--  7. 친구 초대: 초대한 사람도 보상 잠금이 풀린 뒤에 둘에게 준다
--  5. 맞고 AI 자리: 한 판(가장 작은 승리 7점)을 감당할 돈이 없으면 바꾼다 (_ai_min 맞고 1배 → 7배, 리그의 최소 칩과 같은 기준)

-- ---------- 1. 판당 코인 간격 (20261217070732_survival_defense_coin_time.sql + fruit) ----------
create or replace function public._coin_min_sec(p_game text) returns int
language sql immutable as $$
  select case p_game
    when 'walk' then 20     -- 한 판이 35초쯤이라 짧게
    when 'dodge' then 20    -- 진 판. 이긴 판 · 1:1 은 _dodge_const 의 minWinSec (한 번 맞으면 탈락이라 13초에 끝나기도 한다)
    when 'charge' then 20 when 'finger' then 20   -- 두 게임이 원래 보던 코인 최소 시간과 같게
    when 'bubble' then 30 when 'war' then 30 when 'ace' then 30
    when 'block' then 30 when 'swipe' then 30 when 'siege' then 30
    when 'fruit' then 30    -- 서버가 물리를 다시 돌리지 않는 게임: 과일 하나만 떨어뜨리고 끝낸 판으로 15초마다 받던 길 막기
    -- 서버가 다시 돌려 보지 않는 두 게임: 코인 한 개에 실제 60초 (판을 여러 개 열어 두고 15초마다 받는 것 방지).
    -- 판 번호가 'run:' 꼴이 아니라 _coin_play_ok 는 그대로 통과하고(60초는 각 finish 가 이미 본다) 같은 게임 코인 사이 간격만 60초가 된다
    when 'survival' then 60 when 'defense' then 60
  end
$$;
revoke all on function public._coin_min_sec(text) from public, anon, authenticated;

-- ---------- 2. 잠금의 판 수 (20261217070732 그대로 + openvillage) ----------
create or replace function public._reward_lock(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pr public.profiles; plays int; need_days int := 3; need_plays int := 10;
begin
  select * into pr from public.profiles where id = p_user;
  if not found or pr.is_admin or pr.created_at < public._reward_lock_from() then return null; end if;
  select count(*) into plays from (
    select l.game, l.ref from public.sia_coin_logs l where l.user_id = p_user
    union
    select m.game, m.ref from public.play_marks m where m.user_id = p_user) x
  -- 서버가 판을 다시 돌려 확인하지 않는 게임은 세지 않는다 (기기가 보낸 결과만으로 '끝낸 판'이 되는 게임)
  where x.game not in ('survival', 'defense', 'dodge', 'fruit', 'openvillage');
  if plays >= need_plays and now() >= pr.created_at + make_interval(days => need_days) then return null; end if;
  return jsonb_build_object('plays', least(plays, need_plays), 'needPlays', need_plays, 'needDays', need_days,
    'unlockAt', pr.created_at + make_interval(days => need_days));
end $$;
revoke all on function public._reward_lock(uuid) from public, anon, authenticated;

-- ---------- 3. 시아배구 1:1 (20261208070754_volleyball_missions.sql 그대로 + 'leave' 의 30초 확인) ----------
create or replace function public._volleyball_finish(p_id uuid, p_left int, p_right int, p_winner_side int, p_reason text, p_leaver_side int) returns void
language plpgsql security definer set search_path = public as $$
declare
  m public.volleyball_matches; t timestamptz := clock_timestamp();
  w uuid; l uuid; wc text; lc text;          -- normal: 이긴 사람·진 사람
  stayer uuid; sc text; leaver uuid; vc text; -- leave: 남은 사람·나간 사람
  stay_won boolean;
begin
  select * into m from public.volleyball_matches where id = p_id for update;
  if not found or m.status <> 'live' then return; end if;

  if p_reason = 'leave' then
    if p_leaver_side = 0 then
      leaver := m.left_user_id; vc := m.left_character; stayer := m.right_user_id; sc := m.right_character;
    else
      leaver := m.right_user_id; vc := m.right_character; stayer := m.left_user_id; sc := m.left_character;
    end if;
    -- 남은 사람이 AI(나간 사람의 캐릭터)를 이겼는가
    stay_won := p_winner_side <> p_leaver_side;
    update public.volleyball_matches
      set status = 'done', left_score = p_left, right_score = p_right, winner_id = case when stay_won then stayer else null end,
          ended_reason = 'leave', leaver_id = leaver, done_at = t
      where id = p_id;
    -- 남은 사람: AI를 이기면 승 +1, 지면 패 +1
    if stayer is not null then
      if stay_won then
        insert into public.volleyball_rankings as r (user_id, wins, losses, last_character, reached_at, updated_at)
        values (stayer, 1, 0, sc, t, t)
        on conflict (user_id) do update set wins = r.wins + 1, last_character = excluded.last_character, reached_at = excluded.reached_at, updated_at = excluded.updated_at;
      else
        insert into public.volleyball_rankings as r (user_id, wins, losses, last_character, reached_at, updated_at)
        values (stayer, 0, 1, sc, t, t)
        on conflict (user_id) do update set losses = r.losses + 1, last_character = excluded.last_character, updated_at = excluded.updated_at;
      end if;
      -- (review 12-18) 시작하자마자 상대가 나간 판은 보상 없음: 둘이 모인 때(live_at)부터 30초가 지난 판만 코인 · 판 수 · 미션
      if t - coalesce(m.live_at, t) >= interval '30 seconds' then
        -- 시아코인: 끝까지 한 사람(남은 사람)에게만
        perform public._grant_sia_coin(stayer, 'volleyball', m.id::text);
        -- 고양이 구매 조건(30판): 코인을 받는 사람(남은 사람)만. 경기는 status = 'live' 확인 뒤 한 번만 확정된다
        perform public._count_play(stayer, 'volleyball');
        -- 하루 미션: 끝까지 한 사람(남은 사람)만. 점수는 기록하는 점수 (남은 사람 자리의 점수 : 나간 사람 자리의 점수)
        perform public._volleyball_mission(stayer,
          case when p_leaver_side = 0 then p_right else p_left end, case when p_leaver_side = 0 then p_left else p_right end, stay_won);
      end if;
    end if;
    -- 나간 사람: 항상 패 +1 (AI가 이겨도 승이 아니다)
    if leaver is not null then
      insert into public.volleyball_rankings as r (user_id, wins, losses, last_character, reached_at, updated_at)
      values (leaver, 0, 1, vc, t, t)
      on conflict (user_id) do update set losses = r.losses + 1, last_character = excluded.last_character, updated_at = excluded.updated_at;
    end if;
    return;
  end if;

  if p_winner_side = 0 then
    w := m.left_user_id; wc := m.left_character; l := m.right_user_id; lc := m.right_character;
  else
    w := m.right_user_id; wc := m.right_character; l := m.left_user_id; lc := m.left_character;
  end if;
  update public.volleyball_matches
    set status = 'done', left_score = p_left, right_score = p_right, winner_id = w, ended_reason = 'normal', leaver_id = null, done_at = t
    where id = p_id;
  -- 이긴 사람: 승 +1, 지금 승수에 도달한 시각 갱신
  if w is not null then
    insert into public.volleyball_rankings as r (user_id, wins, losses, last_character, reached_at, updated_at)
    values (w, 1, 0, wc, t, t)
    on conflict (user_id) do update set wins = r.wins + 1, last_character = excluded.last_character, reached_at = excluded.reached_at, updated_at = excluded.updated_at;
  end if;
  -- 진 사람: 패 +1 (승수는 그대로라 도달 시각도 그대로)
  if l is not null then
    insert into public.volleyball_rankings as r (user_id, wins, losses, last_character, reached_at, updated_at)
    values (l, 0, 1, lc, t, t)
    on conflict (user_id) do update set losses = r.losses + 1, last_character = excluded.last_character, updated_at = excluded.updated_at;
  end if;
  -- 시아코인: 끝까지 한 두 사람 모두. 이미 준 판·15초 안 중복은 _grant_sia_coin 이 알아서 false
  perform public._grant_sia_coin(m.left_user_id, 'volleyball', m.id::text);
  perform public._grant_sia_coin(m.right_user_id, 'volleyball', m.id::text);
  -- 고양이 구매 조건(30판): 끝까지 한 두 사람 모두 (나중에 무효로 되돌려도 코인처럼 그대로 둔다)
  if m.left_user_id is not null then perform public._count_play(m.left_user_id, 'volleyball'); end if;
  if m.right_user_id is not null then perform public._count_play(m.right_user_id, 'volleyball'); end if;
  -- 하루 미션: 끝까지 한 두 사람 모두 (각자 자기 자리의 점수)
  perform public._volleyball_mission(m.left_user_id, p_left, p_right, p_winner_side = 0);
  perform public._volleyball_mission(m.right_user_id, p_right, p_left, p_winner_side = 1);
end $$;
revoke all on function public._volleyball_finish(uuid, int, int, int, text, int) from public, anon, authenticated;

-- ---------- 4. 시아대전 1:1 (20261208070407_war_missions.sql 그대로 + 30초 확인) ----------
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
  -- 하루 미션: 판이 기록될 때 한 번, 두 사람 모두.
  -- (review 12-18) 둘이 모인 지 _coin_min_sec('war') 초가 안 된 판(바로 항복)은 세지 않는다 — 판당 코인(_coin_play_ok)과 같은 기준
  if now() - coalesce(m.joined_at, m.created_at) >= make_interval(secs => public._coin_min_sec('war')) then
    perform public._war_pvp_missions(m);
  end if;
  return out;
end $$;
revoke all on function public._war_pvp_record(text) from public, anon, authenticated;

-- ---------- 5. 맞고 AI 자리의 최소 돈 (20261213040548_ai_bankroll.sql: 맞고 1배 → 7배) ----------
-- 맞고는 앤티가 없고 가장 작은 승리가 7점 × 기본 단위라, 그보다 적은 AI 는 져도 다 못 내고 이기면 다 받았다
create or replace function public._ai_min(p_game text, p_base int) returns bigint
language sql immutable set search_path = public as $$
  select (case p_game when 'holdem' then 2 when 'matgo' then 7 else 1 end)::bigint * greatest(p_base, 1);
$$;
revoke all on function public._ai_min(text, int) from public, anon, authenticated;

-- ---------- 6. 룰렛 (033_sia_coin.sql 그대로 + 전부 덮은 베팅은 코인 없음) ----------
create or replace function public.roulette_pay(p_room uuid, p_round int, p_spin int, p_result int)
returns int language plpgsql security definer set search_path = public as $$
declare b public.roulette_bets; pay bigint; n int := 0;
begin
  if p_result is null or p_result < 0 or p_result > 11 then raise exception 'bad result'; end if;
  perform pg_advisory_xact_lock(hashtext('roulette:' || p_room || ':' || p_round || ':' || p_spin));
  -- 스핀을 닫는다 (이후 확정 베팅은 거절). 이미 닫혔으면 그 결과를 쓴다
  insert into public.roulette_spins (room_id, round_no, spin_no, result) values (p_room, p_round, p_spin, p_result)
  on conflict do nothing;
  select result into p_result from public.roulette_spins where room_id = p_room and round_no = p_round and spin_no = p_spin;
  for b in select * from public.roulette_bets
           where room_id = p_room and round_no = p_round and spin_no = p_spin and payout is null for update loop
    pay := public._roulette_payout(b.bets, p_result);
    update public.roulette_bets set result = p_result, payout = pay
    where room_id = b.room_id and round_no = b.round_no and spin_no = b.spin_no and user_id = b.user_id;
    if pay > 0 then
      perform public._ensure_wallet(b.user_id);
      update public.wallets set chips = chips + pay where user_id = b.user_id;
      insert into public.wallet_logs (user_id, currency, amount, reason, game_id)
      values (b.user_id, 'chips', pay, 'game', 'roulette:' || p_room || ':' || p_round || ':' || p_spin);
    end if;
    -- (review 12-18) 어느 칸이 나와도 돈을 받는 베팅(음양 양쪽 등 전부 덮기)은 잃을 일이 없는 스핀이라 해피코인이 없다
    if exists (select 1 from generate_series(0, 11) r where public._roulette_payout(b.bets, r) = 0) then
      perform public._grant_sia_coin(b.user_id, 'roulette', p_room || ':' || p_round || ':' || p_spin);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.roulette_pay(uuid, int, int, int) from public, anon, authenticated;
grant execute on function public.roulette_pay(uuid, int, int, int) to service_role;

-- ---------- 7. 친구 초대 정산 (20261218004232_invite_event.sql 그대로 + 초대한 사람의 잠금) ----------
create or replace function public._invite_settle(p_user uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._invite_const();
  r record;
  n int := 0;
  give_a int; give_b int;
begin
  for r in
    select i.invitee, i.inviter from public.invites i
    where (i.invitee = p_user or i.inviter = p_user) and i.paid_at is null
    order by i.created_at, i.invitee
    for update
  loop
    continue when public._reward_lock(r.invitee) is not null;
    -- (review 12-18) 초대한 사람도 아직 잠긴 새 계정이면 기다린다 (새 계정끼리 줄줄이 초대해 받는 것 방지)
    continue when public._reward_lock(r.inviter) is not null;
    -- 한도 줄을 잠그고 다시 센다 (지금까지 받은 수가 max 면 초대한 사람 몫은 없다 — invite_accept 가 막으므로 평소엔 오지 않는다)
    perform public._invite_code(r.inviter);
    perform 1 from public.invite_codes where user_id = r.inviter for update;
    give_a := case when (select paid from public.invite_codes where user_id = r.inviter) < (k->>'max')::int
                   then (k->>'inviter')::int else 0 end;
    give_b := (k->>'invitee')::int;
    perform public._ensure_wallet(r.inviter);
    perform public._ensure_wallet(r.invitee);
    -- 두 지갑은 언제나 id 순서로 잠근다 (서로 엇갈려 기다리지 않게)
    perform 1 from public.wallets where user_id in (r.inviter, r.invitee) order by user_id for update;
    update public.wallets set sia_coins = sia_coins + give_a where user_id = r.inviter;
    update public.wallets set sia_coins = sia_coins + give_b where user_id = r.invitee;
    update public.invite_codes set paid = paid + 1 where user_id = r.inviter and give_a > 0;
    update public.invites set paid_at = now(), inviter_coins = give_a, invitee_coins = give_b where invitee = r.invitee;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._invite_settle(uuid) from public, anon, authenticated;
