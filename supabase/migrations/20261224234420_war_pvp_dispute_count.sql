-- 보안 점검 12-25: 시아대전 1:1 — 결과가 어긋나 기록되지 않은 판(disputed)을 사람별로 센다 (20261224234417_pvp_disputes.sql).
--
-- 진 사람이 다른 결과를 올리면 판이 disputed 가 되어 패배가 남지 않는다. 두 기록만으로 누가 고쳤는지는 가릴 수 없다:
--   · 기록(DuelAct)의 전투는 ['b', 1, 청 조작, 홍 조작] 으로 방장 기기가 손님의 조작을 받아 틱마다 계산한 것이다 (NOTES.md 3).
--     손님 기기에는 '방장이 어느 틱에 내 조작을 적용했는지'가 따로 없어, 각자 자기 조작만 믿고 판을 다시 짤 수 없다.
--   · 명령(act)도 서버를 거치지 않아, 자기 수를 나중에 고쳐 올린 사람과 상대 수를 지어낸 사람이 구별되지 않는다.
-- 그래서 결과는 전처럼 남기지 않고(확인되지 않은 결과에는 해피코인도 없다) 횟수만 센다: 한 사람이 말을 바꾼 것이면 그 사람,
-- 두 사람의 결과가 다르면 두 사람 모두. 이긴 사람만 보낸 결과를 기다리는 시간(settle_min 720분)은 그대로다.
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   war_pvp_report_verified(text, uuid, int, int, jsonb) ← 20261208070407_war_missions.sql (그대로 + _pvp_dispute_add 두 줄)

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
      perform public._pvp_dispute_add('war', array[p_user], p_room);
    elsif other is not null and other <> p_claim then
      update public.war_pvp_matches set state = 'disputed' where room_key = p_room;
      m.state := 'disputed';
      -- 누가 고쳤는지는 가릴 수 없다: 두 사람 모두 한 번 센다
      perform public._pvp_dispute_add('war', array[m.blue, m.red], p_room);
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
