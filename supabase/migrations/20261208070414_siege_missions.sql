-- 시아공성전 하루 미션 (2026-12-08) — 20261207085547_puzzle_missions_cleanup.sql 의 game_missions 틀
--
-- siege-finish 가 다시 돌린 결과로 만든 통계(supabase/functions/_shared/siege/missions.ts missionStats)를 새 인자 p_stats 로 받아
-- _mission_add('siege', …) 에 더한다. 결과에 missions (안 센 판 · 나중 보고는 null — 화면은 mission_today 로 다시 받는다).
--   혼자하기 siege_finish_verified: 바로(30초 안) 그만둔 판(quick)은 세지 않는다.
--   1:1 siege_pvp_verified: 처음 기록하는 보고 하나에서 p_stats = [방장(0편), 손님(1편)] 을 두 사람에게 각각 (두 번 세지 않는다).
--   AI 연습은 서버에 오지 않아 세지 않는다.
-- _mission_const('siege') 줄은 다른 파일(여러 게임을 묶은 _mission_const)에서 온다 → 그 줄이 없으면 미션만 건너뛴다 (판 기록은 그대로).
-- 미션은 판의 해피코인(_grant_sia_coin) 뒤에 더한다 (지갑 줄 잠금 순서).
--
-- 다시 정의하는 함수 (이전 최신 정의 20261208022333_siege.sql 그대로 + 미션 부분):
--   siege_finish_verified(bigint, jsonb) → (bigint, jsonb, jsonb)
--   siege_pvp_verified(bigint, uuid, jsonb, jsonb) → (bigint, uuid, jsonb, jsonb, jsonb)
-- 인자가 늘어 옛 함수를 지운다 (배포는 SQL 이 먼저: 옛 Edge Function 이 p_stats 없이 불러도 새 함수가 받는다).

drop function if exists public.siege_finish_verified(bigint, jsonb);
drop function if exists public.siege_pvp_verified(bigint, uuid, jsonb, jsonb);

-- siege-finish (service_role): 다시 돌린 결과 p_result = { winner, ticks, stars, foesSeen, … }
create or replace function public.siege_finish_verified(p_run bigint, p_result jsonb, p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.siege_runs; k jsonb := public._siege_const(); e jsonb := k->'econ';
  w int; st int; tk int; win boolean; reg int; sub int; prev int; fc boolean := false; ns int := 0; c int;
  newhero text; got boolean; quick boolean; f text; cx jsonb; cnew text[] := '{}'; p public.siege_profiles;
  v_mis jsonb;
begin
  select * into ru from public.siege_runs where id = p_run for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.done then raise exception 'done'; end if;
  if ru.started_at < now() - make_interval(hours => (k->>'runHours')::int) then raise exception 'too late'; end if;
  w := (p_result->>'winner')::int; st := (p_result->>'stars')::int; tk := (p_result->>'ticks')::int;
  if w is null or w not in (-1, 0, 1) or st is null or st not between 0 and 3 or tk is null or tk < 0 then raise exception 'bad result'; end if;
  -- 혼자하기는 2배속까지: 판 시간의 절반보다 (5초 여유) 빨리 끝날 수 없다
  if extract(epoch from (now() - ru.started_at)) + 5 < tk::numeric / ((k->>'tps')::int * 2) then raise exception 'too fast'; end if;
  win := w = 0;
  if not win then st := 0; end if;
  reg := split_part(ru.stage, '-', 1)::int; sub := split_part(ru.stage, '-', 2)::int;

  p := public._siege_profile(ru.user_id);
  select * into p from public.siege_profiles where user_id = ru.user_id for update;
  select stars into prev from public.siege_stages where user_id = ru.user_id and stage = ru.stage for update;
  if win then
    fc := prev is null;
    ns := greatest(0, st - coalesce(prev, 0));
    insert into public.siege_stages as s (user_id, stage, stars) values (ru.user_id, ru.stage, st)
    on conflict (user_id, stage) do update set
      best_at = case when excluded.stars > s.stars then now() else s.best_at end,
      stars = greatest(s.stars, excluded.stars);
  end if;
  -- 엽전 = data.ts soloCoins (엽전 강화는 판을 시작할 때의 단계)
  c := case when win then (e->>'winBase')::int + (e->>'winPerRegion')::int * (reg - 1) else (e->>'lose')::int end;
  if win and fc then c := c + (e->>'firstBase')::int + (e->>'firstPerRegion')::int * (reg - 1); end if;
  if win then c := c + (e->>'newStar')::int * ns; end if;
  c := (c * (100 + (e->>'coinUpgradePct')::int * coalesce((ru.upgrades->>'coin')::int, 0))) / 100;
  -- 30초(600틱) 안에 그만둔 판은 엽전 · 해피코인 없음 (시작 → 바로 그만두기로 모으지 못하게)
  quick := not win and (p_result->>'quitBy') = '0' and coalesce((p_result->>'ticks')::int, 0) < 600;
  if quick then c := 0; end if;

  -- 보스 성을 처음 깨면 그 지역 영웅
  if win and fc and sub = 3 then
    newhero := k->'regionUnlock'->>reg::text;
    if newhero is not null and newhero = any(p.unlocked) then newhero := null; end if;
  end if;

  -- 도감: 처음 본 요괴 · 보스
  cx := p.codex;
  if jsonb_typeof(p_result->'foesSeen') = 'array' then
    for f in select x from jsonb_array_elements_text(p_result->'foesSeen') with ordinality as y(x, i) order by i loop
      if k->'bosses' ? f then
        if not (cx->'bosses' ? f) then cx := jsonb_set(cx, '{bosses}', (cx->'bosses') || to_jsonb(f)); cnew := cnew || f; end if;
      elsif k->'foes' ? f then
        if not (cx->'foes' ? f) then cx := jsonb_set(cx, '{foes}', (cx->'foes') || to_jsonb(f)); cnew := cnew || f; end if;
      end if;
    end loop;
  end if;

  update public.siege_profiles set
    coins = coins + c,
    total_stars = total_stars + ns,
    cleared = cleared + (case when fc then 1 else 0 end),
    stars_at = case when ns > 0 or fc then now() else stars_at end,
    unlocked = case when newhero is null then unlocked else unlocked || newhero end,
    codex = cx,
    updated_at = now()
  where user_id = ru.user_id;
  update public.siege_runs set done = true, finished_at = now(), winner = w, stars = st, coins = c, result = p_result where id = ru.id;
  got := case when quick then false else public._grant_sia_coin(ru.user_id, 'siege', 'run:' || ru.id::text) end;
  -- 하루 미션: 바로 그만둔 판 빼고. 'siege' 미션 표(_mission_const)가 아직 없으면 건너뛴다
  if not quick and jsonb_typeof(p_stats) = 'object' and public._mission_const('siege') is not null then
    v_mis := public._mission_add('siege', ru.user_id, p_stats);
  end if;
  return jsonb_build_object('ok', true, 'winner', w, 'stars', st, 'newStars', ns, 'coins', c, 'firstClear', fc,
    'unlocked', newhero, 'codexNew', to_jsonb(cnew), 'gotCoin', got, 'state', public._siege_state(ru.user_id), 'missions', v_mis);
end $$;
revoke all on function public.siege_finish_verified(bigint, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.siege_finish_verified(bigint, jsonb, jsonb) to service_role;

-- siege-finish (service_role): p_reporter 가 보낸 양쪽 입력을 다시 돌린 결과. 처음 온 보고 하나만 기록한다
create or replace function public.siege_pvp_verified(p_match bigint, p_reporter uuid, p_result jsonb, p_decks jsonb, p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.siege_matches; k jsonb := public._siege_const(); e jsonb := k->'econ';
  w int; side int; rec boolean := false; ra int; rb int; d int := 0; s numeric; c0 int; c1 int; g0 boolean; g1 boolean; h text;
  quick boolean; v_mis jsonb; v_m0 jsonb; v_m1 jsonb;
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
    c0 := public._siege_pvp_coins(m.host, (e->>(case w when 0 then 'pvpWin' when 1 then 'pvpLose' else 'pvpDraw' end))::int);
    c1 := public._siege_pvp_coins(m.guest, (e->>(case w when 1 then 'pvpWin' when 0 then 'pvpLose' else 'pvpDraw' end))::int);
    g0 := public._grant_sia_coin(m.host, 'siege', 'pvp:' || m.id::text);
    g1 := public._grant_sia_coin(m.guest, 'siege', 'pvp:' || m.id::text);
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
