-- 시아공성전 1:1: 시작하자마자 항복한 판은 엽전 · 해피코인을 주지 않는다 (2026-12-16 전체검사).
--   혼자하기(siege_finish_verified)는 30초(600틱) 안에 그만둔 판에 보상을 주지 않는데 1:1 은 그 확인이 없어,
--   둘이 방을 열고 바로 항복하는 판을 되풀이하면 몇 초마다 엽전 · 해피코인(15초 · 하루 100 한도 안)이 들어왔다.
--   승패 · 점수(Elo) · 영웅 사용 기록은 그대로 남긴다. 하루 미션은 기기 · 서버가 같이 쓰는 missions.ts 가 이미 0 으로 센다.
--   바탕: 20261208070414_siege_missions.sql 의 정의 (인자 그대로).

create or replace function public.siege_pvp_verified(p_match bigint, p_reporter uuid, p_result jsonb, p_decks jsonb, p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.siege_matches; k jsonb := public._siege_const(); e jsonb := k->'econ';
  w int; side int; rec boolean := false; ra int; rb int; d int := 0; s numeric; c0 int; c1 int; g0 boolean; g1 boolean; h text;
  quick boolean; early boolean; v_mis jsonb; v_m0 jsonb; v_m1 jsonb;
begin
  select * into m from public.siege_matches where id = p_match for update;
  if m.id is null then raise exception 'no match'; end if;
  if p_reporter is null or p_reporter not in (m.host, m.guest) then raise exception 'not player'; end if;
  if m.joined_at is null then raise exception 'not joined'; end if;
  side := case when p_reporter = m.host then 0 else 1 end;
  if m.status <> 'done' then
    w := (p_result->>'winner')::int;
    if w is null or w not in (-1, 0, 1) or p_decks is null or jsonb_typeof(p_decks) <> 'array' or jsonb_array_length(p_decks) <> 2 then
      raise exception 'bad result';
    end if;
    quick := m.mode = 'quick';
    -- 시작하자마자(30초 = 600틱 안) 항복한 판: 엽전 · 해피코인 없음 (혼자하기 siege_finish_verified 의 quick 과 같은 기준)
    early := (p_result->>'quitBy') is not null and coalesce((p_result->>'ticks')::int, 0) < 600;
    perform public._siege_profile(m.host);
    perform public._siege_profile(m.guest);
    -- 두 줄을 같은 순서로 잠근다
    perform 1 from public.siege_profiles where user_id in (m.host, m.guest) order by user_id for update;
    if quick then
      select rating into ra from public.siege_profiles where user_id = m.host;
      select rating into rb from public.siege_profiles where user_id = m.guest;
      s := case w when 0 then 1 when 1 then 0 else 0.5 end;
      d := round((e->>'eloK')::int * (s - 1 / (1 + power(10::numeric, (rb - ra)::numeric / 400))))::int;
      update public.siege_profiles set rating = rating + d, rating_at = now(),
        wins = wins + (case when w = 0 then 1 else 0 end), losses = losses + (case when w = 1 then 1 else 0 end),
        draws = draws + (case when w = -1 then 1 else 0 end), updated_at = now()
        where user_id = m.host;
      update public.siege_profiles set rating = rating - d, rating_at = now(),
        wins = wins + (case when w = 1 then 1 else 0 end), losses = losses + (case when w = 0 then 1 else 0 end),
        draws = draws + (case when w = -1 then 1 else 0 end), updated_at = now()
        where user_id = m.guest;
      -- 자주 쓴 영웅
      for h in select jsonb_array_elements_text(p_decks->0) loop
        update public.siege_profiles set hero_use = hero_use || jsonb_build_object(h, coalesce((hero_use->>h)::int, 0) + 1) where user_id = m.host;
      end loop;
      for h in select jsonb_array_elements_text(p_decks->1) loop
        update public.siege_profiles set hero_use = hero_use || jsonb_build_object(h, coalesce((hero_use->>h)::int, 0) + 1) where user_id = m.guest;
      end loop;
    end if;
    if early then
      c0 := 0; c1 := 0; g0 := false; g1 := false;
    else
      c0 := public._siege_pvp_coins(m.host, (e->>(case w when 0 then 'pvpWin' when 1 then 'pvpLose' else 'pvpDraw' end))::int);
      c1 := public._siege_pvp_coins(m.guest, (e->>(case w when 1 then 'pvpWin' when 0 then 'pvpLose' else 'pvpDraw' end))::int);
      g0 := public._grant_sia_coin(m.host, 'siege', 'pvp:' || m.id::text);
      g1 := public._grant_sia_coin(m.guest, 'siege', 'pvp:' || m.id::text);
    end if;
    update public.siege_matches set status = 'done', winner = w, decks = p_decks, ended_at = now(), recorded_by = p_reporter,
      result = p_result - 'heroes',
      deltas = jsonb_build_array(
        jsonb_build_object('delta', case when quick then d else 0 end, 'coins', c0, 'sia', g0),
        jsonb_build_object('delta', case when quick then -d else 0 end, 'coins', c1, 'sia', g1))
      where id = m.id;
    rec := true;
    -- 하루 미션: 처음 기록하는 보고에서 두 사람 모두 (p_stats = [방장 0편, 손님 1편]). 'siege' 미션 표가 아직 없으면 건너뛴다
    if jsonb_typeof(p_stats) = 'array' and jsonb_array_length(p_stats) = 2 and public._mission_const('siege') is not null then
      if jsonb_typeof(p_stats->0) = 'object' then v_m0 := public._mission_add('siege', m.host, p_stats->0); end if;
      if jsonb_typeof(p_stats->1) = 'object' then v_m1 := public._mission_add('siege', m.guest, p_stats->1); end if;
      v_mis := case when side = 0 then v_m0 else v_m1 end;
    end if;
    select * into m from public.siege_matches where id = p_match;
  end if;
  return jsonb_build_object('ok', true, 'winner', m.winner, 'recorded', rec,
    'rating', (select rating from public.siege_profiles where user_id = p_reporter),
    'delta', (m.deltas->side->>'delta')::int, 'coins', (m.deltas->side->>'coins')::int, 'gotCoin', (m.deltas->side->>'sia')::boolean,
    'state', public._siege_state(p_reporter), 'missions', v_mis);
end $$;
revoke all on function public.siege_pvp_verified(bigint, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.siege_pvp_verified(bigint, uuid, jsonb, jsonb, jsonb) to service_role;
