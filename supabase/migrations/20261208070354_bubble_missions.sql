-- 시아보글 하루 미션 (2026-12-08, 20261207085547_puzzle_missions_cleanup.sql 의 game_missions 틀)
--
-- 조각마다(bubble_finish_verified) 서버가 다시 돌린 그 조각의 통계를 판에 있는 사람마다 _mission_add('bubble', 사람, 통계) 로 더한다.
-- 통계는 bubble-finish 가 조각을 다시 돌리며 틱마다 사건을 세어 만든 새 인자 p_stats = [1P 통계, 2P 통계]
-- (supabase/functions/_shared/bubble/missions.ts MissionTally: runs · kills · pops · chain(최댓값) · letters · eats · rounds · bosses · score(최댓값)).
--   둘이 하기: 사람이 한 일(터뜨림 · 글자 · 먹기)은 그 사람만, 라운드 · 대장은 그때 목숨이 남아 있던 사람만 — 해금 · 해피코인처럼 방장 한 번으로 두 사람 모두.
--   판 수 · 한 판 점수는 끝 조각에만. 같은 조각을 다시 보내면 'stale seq' 로 막혀 두 번 더하지 않는다.
-- p_stats 가 없으면 (옛 Edge Function) 끝 조각에서 판 수 · 점수로만. 결과에 missions(방장) · players[].missions 를 더한다 (안 센 조각은 null).
-- _mission_const('bubble') 줄은 공용 마이그레이션이 더한다 — 그 전에는 미션을 건너뛴다.
-- bubble_finish_verified 는 인자 p_stats jsonb default null 이 늘어 옛 8인자 함수를 지운다
-- (배포는 SQL 이 먼저: 옛 Edge Function 이 8개 이름으로 불러도 새 함수가 받는다).
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   bubble_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb) ← 20261207063222_bubble_max_round.sql (지우고 jsonb 인자 하나 더한 9인자로)

drop function if exists public.bubble_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb);
create or replace function public.bubble_finish_verified(p_user uuid, p_run uuid, p_seq int, p_ticks int, p_state jsonb, p_log text, p_final boolean, p_result jsonb,
  p_stats jsonb default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._bubble_const(); r public.bubble_runs; mask int := 0; reg jsonb; rd int; sc int[]; users uuid[]; u uuid; i int;
  out jsonb := '[]'::jsonb; got boolean; pr public.bubble_profiles; rk int; total int; ending text; lo uuid; hi uuid;
  mis jsonb := '[]'::jsonb; st jsonb;
begin
  select * into r from public.bubble_runs where id = p_run for update;
  if r.id is null then raise exception 'no run'; end if;
  if r.host <> p_user then raise exception 'not host'; end if;
  if r.finished_at is not null then raise exception 'already finished'; end if;
  if r.mode = 'duo' and r.guest is null then raise exception 'no partner'; end if;
  if p_seq is null or p_seq <> r.seq then raise exception 'stale seq'; end if;
  if r.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
  if p_ticks is null or p_ticks < r.ticks or p_ticks > (k->>'runTicks')::int then raise exception 'bad result'; end if;
  if p_ticks::numeric / 60 > extract(epoch from (now() - r.started_at)) + 60 then raise exception 'too fast'; end if;
  if p_result is null or jsonb_typeof(p_result->'scores') <> 'array' or jsonb_typeof(p_result->'regionsCleared') <> 'array' then raise exception 'bad result'; end if;
  select array_agg(least(greatest(v::int, 0), 2000000000) order by o) into sc from jsonb_array_elements_text(p_result->'scores') with ordinality t(v, o);
  if coalesce(array_length(sc, 1), 0) <> (case when r.mode = 'duo' then 2 else 1 end) then raise exception 'bad result'; end if;
  for reg in select * from jsonb_array_elements(p_result->'regionsCleared') loop
    rd := (reg #>> '{}')::int;
    if rd between 1 and 12 then mask := mask | (1 << (rd - 1)); end if;
  end loop;
  rd := coalesce((p_result->>'round')::int, r.start_region * 8 - 7);
  ending := coalesce(p_result->>'ending', 'none');

  update public.bubble_runs set seq = seq + 1, ticks = p_ticks, state = p_state, round = rd, scores = sc,
    result = p_result, finished_at = case when p_final then now() end
  where id = r.id;
  insert into public.bubble_run_logs (run_id, seq, log) values (r.id, p_seq, left(coalesce(p_log, ''), 200000));

  users := case when r.mode = 'duo' then array[r.host, r.guest] else array[r.host] end;
  -- 깬 지역 해금: 판에 있는 사람 모두 (조각마다 — 끝을 못 보내도 깬 지역은 남는다)
  if mask <> 0 then
    foreach u in array users loop perform public._bubble_unlock(u, mask); end loop;
  end if;

  -- 하루 미션: bubble-finish 가 이 조각을 다시 돌리며 사람마다 센 통계 (p_stats[i] = users[i], 판 수 · 한 판 점수는 끝 조각에만).
  -- 없으면 (옛 Edge Function) 끝 조각에서 판 수 · 점수로만. _mission_const('bubble') 줄이 아직 없으면(공용 마이그레이션 전) 건너뛴다.
  -- 판 끝 지갑 값(siaCoins)을 읽기 전에
  if public._mission_const('bubble') is not null then
    for i in 1..array_length(users, 1) loop
      st := case when jsonb_typeof(p_stats) = 'array' and jsonb_typeof(p_stats->(i - 1)) = 'object' then p_stats->(i - 1)
        when p_final then jsonb_build_object('runs', 1, 'score', sc[i]) end;
      mis := mis || jsonb_build_array(case when st is not null then public._mission_add('bubble', users[i], st) end);
    end loop;
  end if;

  if p_final then
    total := (select coalesce(sum(x), 0) from unnest(sc) x);
    for i in 1..array_length(users, 1) loop
      u := users[i];
      pr := public._bubble_profile(u);
      update public.bubble_profiles set plays = plays + 1,
        normal_ending = normal_ending or ending in ('normal', 'true'), true_ending = true_ending or ending = 'true',
        -- 혼자 하기에서 가 본 가장 높은 라운드 (점수와 상관없이 — 업적 · 마을 기념물이 읽는다)
        max_round = case when r.mode = 'solo' then greatest(max_round, rd) else max_round end
      where user_id = u;
      if r.mode = 'solo' and sc[i] > pr.best_solo then
        update public.bubble_profiles set best_solo = sc[i], best_solo_round = rd, best_solo_at = now() where user_id = u;
      end if;
      if r.mode = 'duo' and total > pr.best_duo then
        update public.bubble_profiles set best_duo = total where user_id = u;
      end if;
      got := public._grant_sia_coin(u, 'bubble', 'run:' || r.id);
      if not got then perform public._bubble_pay_owed(u); end if;
      select place into rk from public.bubble_solo_ranking where user_id = u;
      out := out || jsonb_build_object('user', u, 'score', sc[i], 'gotCoin', got,
        'best', (select case when r.mode = 'solo' then best_solo else best_duo end from public.bubble_profiles where user_id = u), 'rank', rk,
        'siaCoins', coalesce((select sia_coins from public.wallets where user_id = u), 0), 'missions', mis->(i - 1));
    end loop;
    if r.mode = 'duo' then
      lo := least(r.host, r.guest); hi := greatest(r.host, r.guest);
      insert into public.bubble_duo_best as d (user_a, user_b, score, round, run_id, achieved_at) values (lo, hi, total, rd, r.id, now())
        on conflict (user_a, user_b) do update set score = excluded.score, round = excluded.round, run_id = excluded.run_id, achieved_at = excluded.achieved_at
        where excluded.score > d.score;
    end if;
  else
    -- 조각만: 밀린 코인 하나
    perform public._bubble_pay_owed(p_user);
  end if;

  return jsonb_build_object('seq', p_seq + 1, 'ticks', p_ticks, 'final', coalesce(p_final, false), 'round', rd, 'players', out, 'missions', mis->0,
    'unlockedRegion', (select unlocked_region from public.bubble_profiles where user_id = p_user),
    'duoRank', case when r.mode = 'duo' and p_final then (select place from public.bubble_duo_ranking where user_a = least(r.host, r.guest) and user_b = greatest(r.host, r.guest)) end);
end $$;
-- 뷰를 읽으므로 뷰 다음에 권한을 정한다
revoke all on function public.bubble_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.bubble_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb, jsonb) to service_role;
