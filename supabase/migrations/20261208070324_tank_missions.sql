-- 시아탱크 하루 미션 (2026-12-08, 틀은 20261207085547_puzzle_missions_cleanup.sql 의 game_missions · _mission_add)
--
-- 표는 supabase/functions/_shared/tank/missions.ts (missionConst(MISSIONS) = _mission_const('tank') 줄 — 그 줄은 여러 게임을 모은
-- _mission_const 마이그레이션이 따로 넣는다. 그 줄이 없으면 아래는 미션을 건너뛴다: _mission_const('tank') is not null 로 막는다).
-- 판 통계는 tank-finish 가 다시 돌린 판에서 그 사람 자리로 만든 새 인자 p_stats (missionStats: runs · wins · damage · best · healthy).
-- 서버가 확인한 판만 센다:
--   온라인 방: tank_match_report_verified 가 처음 보낸 결과와 함께 p_stats 를 tank_matches.mission_stats 에 남기고,
--             판이 기록되어 그 사람에게 해피코인 · 판 수를 줄 때(_tank_match_pay, 판마다 한 번 — cron 으로 늦게 기록돼도) _mission_add('tank').
--             백발백중 방(practice)은 세지 않는다.
--   AI 1:1:   ai_match_finish_verified 가 이기거나 진 탱크 판(무승부 · 관리자 판 빼고)에 _mission_add('tank'). 배구는 p_stats 가 없어 그대로.
-- 결과에 missions 를 더한다 (안 센 판은 null). 온라인은 이번 호출로 미션이 더해졌을 때만 그 사람의 오늘 미션.
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   _tank_match_pay(uuid, uuid)                       ← 185_tank_verify.sql
--   tank_match_report_verified(…, p_stats)            ← 185_tank_verify.sql (인자가 늘어 옛 5인자 함수를 지운다)
--   ai_match_finish_verified(…, p_stats)              ← 187_tank_ai_verify.sql (인자가 늘어 옛 3인자 함수를 지운다; 배구 volleyball-finish 는 이름으로 불러 그대로 된다)

alter table public.tank_matches add column if not exists mission_stats jsonb not null default '{}'::jsonb;

-- 끝까지 한 사람(결과를 보낸 사람)에게 시아코인 · 고양이 판 수 (판마다 한 번) + 하루 미션
create or replace function public._tank_match_pay(p_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.tank_matches;
begin
  select * into m from public.tank_matches where id = p_id;
  if m.id is null or p_user = any(m.paid) then return; end if;
  update public.tank_matches set paid = paid || p_user where id = p_id;
  -- 예전 end_game 과 같은 ref (방:판 번호) — 이미 준 판 · 15초 안 중복 · 하루 한도는 _grant_sia_coin 이 본다
  perform public._grant_sia_coin(p_user, 'tank', m.room_id || ':' || m.game_no);
  perform public._count_play(p_user, 'tank');
  -- 하루 미션: 그 사람이 보낸 판 통계 (tank-finish 가 다시 돌린 판에서 만든 것)
  if not m.practice and jsonb_typeof(m.mission_stats->p_user::text) = 'object' and public._mission_const('tank') is not null then
    perform public._mission_add('tank', p_user, m.mission_stats->p_user::text);
  end if;
end $$;
revoke all on function public._tank_match_pay(uuid, uuid) from public, anon, authenticated;

-- ---------- tank-finish (service_role): 한 사람이 다시 돌려 본 결과 ----------
-- p_claim: 이긴 팀 0 · 1, 무승부 -1 (백발백중 방은 null). p_score: 백발백중 방에서 보낸 사람의 점수. p_stats: 하루 미션 판 통계
drop function if exists public.tank_match_report_verified(uuid, uuid, int, int, int);
create or replace function public.tank_match_report_verified(p_match uuid, p_user uuid, p_claim int, p_turns int, p_score int default null,
  p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.tank_matches; me_team int; mine int; others int; humans int; claimed int; c int;
  b int; n int; best int;
  was_paid boolean; gm0 public.game_missions; gm1 public.game_missions; v_mis jsonb := null; d date := public._daily_day();
begin
  select * into m from public.tank_matches where id = p_match for update;
  if m.id is null then raise exception 'no game'; end if;
  select (e->>'team')::int into me_team from jsonb_array_elements(m.players) e where e->>'id' = p_user::text limit 1;
  if me_team is null then raise exception 'no game'; end if;
  if clock_timestamp() < m.created_at + make_interval(secs => public._tank_const('min_sec')) then raise exception 'too fast'; end if;
  if p_turns is null or p_turns < 1 or p_turns > 400 then raise exception 'bad result'; end if;

  if m.practice then
    -- 백발백중 방: 보낸 사람의 점수를 한 번만 (점수는 보낸 사람이 쏜 기록으로 정해진다)
    if p_score is null or p_score < 0 or p_score > 2500 then raise exception 'bad result'; end if;
    if p_user = any(m.paid) then
      select ts.best into best from public.target_scores ts where ts.user_id = p_user;
      return jsonb_build_object('recorded', true, 'pending', false, 'disputed', false, 'score', (m.claims->>p_user::text)::int, 'best', coalesce(best, 0));
    end if;
    update public.tank_matches set paid = paid || p_user, claims = claims || jsonb_build_object(p_user::text, p_score), turns = p_turns where id = p_match;
    insert into public.target_scores as ts (user_id, best, plays) values (p_user, p_score, 1)
    on conflict (user_id) do update set best = greatest(ts.best, excluded.best), plays = ts.plays + 1, updated_at = now()
    returning ts.best, ts.plays into b, n;
    perform public._grant_sia_coin(p_user, 'target', n::text);
    perform public._count_play(p_user, 'tank');
    return jsonb_build_object('recorded', true, 'pending', false, 'disputed', false, 'score', p_score, 'best', b);
  end if;

  if p_claim is null or p_claim not in (-1, 0, 1) then raise exception 'bad result'; end if;
  was_paid := p_user = any(m.paid);
  select * into gm0 from public.game_missions where user_id = p_user and game = 'tank' and day = d;
  mine := (m.claims->>p_user::text)::int;
  if mine is null then
    m.claims := m.claims || jsonb_build_object(p_user::text, p_claim);
    update public.tank_matches set claims = m.claims,
      -- 하루 미션: 처음 보낸 결과와 함께 판 통계를 남긴다 (판이 기록되어 _tank_match_pay 가 줄 때 더한다)
      mission_stats = case when jsonb_typeof(p_stats) = 'object' then mission_stats || jsonb_build_object(p_user::text, p_stats) else mission_stats end
      where id = p_match;
  end if;
  if m.state = 'open' then
    select count(*) into others from jsonb_each_text(m.claims) where key <> p_user::text and value::int <> p_claim;
    select count(*) into humans from jsonb_array_elements(m.players) e
      where (e->>'id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
    select count(*) into claimed from jsonb_each_text(m.claims);
    if (mine is not null and mine <> p_claim) or others > 0 then
      -- 같은 사람이 다른 결과를 또 보냈거나, 사람마다 결과가 다르다: 이 판은 남기지 않는다
      update public.tank_matches set state = 'disputed' where id = p_match;
      m.state := 'disputed';
    elsif p_claim = -1 then
      -- 무승부는 기록하지 않는다 (모두 무승부를 보내면 닫는다)
      if claimed >= humans then
        update public.tank_matches set state = 'draw', turns = p_turns where id = p_match;
        m.state := 'draw';
      end if;
    elsif p_claim <> me_team or claimed >= humans then
      -- 진 팀 사람이 보냈거나, 모두 같은 결과를 보냈다
      update public.tank_matches set turns = p_turns where id = p_match;
      perform public._tank_match_record(p_match, p_claim);
      m.state := 'recorded';
    else
      -- 이긴 팀만 보냈다: 다른 사람의 결과를 잠깐 기다린다
      update public.tank_matches set turns = p_turns, claim_at = coalesce(claim_at, now()) where id = p_match;
    end if;
  elsif m.state = 'recorded' and p_claim = m.winner and coalesce(mine, p_claim) = p_claim then
    -- 기록된 뒤에 같은 결과를 보낸 사람 (끝까지 남은 사람): 시아코인 · 판 수
    perform public._tank_match_pay(p_match, p_user);
  end if;
  perform public._tank_match_settle(p_user);
  select state, winner into m.state, c from public.tank_matches where id = p_match;
  -- 하루 미션: 이번 호출로 그 사람에게 판이 주어졌으면 (_tank_match_pay 가 더했다) 오늘 미션 + 이번에 받은 코인 · 깬 미션
  if not was_paid and exists (select 1 from public.tank_matches where id = p_match and p_user = any(paid))
     and public._mission_const('tank') is not null then
    select * into gm1 from public.game_missions where user_id = p_user and game = 'tank' and day = d;
    if gm1.user_id is not null then
      v_mis := public._mission_view('tank', d, gm1.stats, gm1.done, gm1.bonus, gm1.coins, gm1.coins - coalesce(gm0.coins, 0),
        array(select x from unnest(gm1.done) x where not (x = any (coalesce(gm0.done, '{}'::text[])))));
    end if;
  end if;
  return jsonb_build_object(
    'recorded', m.state = 'recorded',
    'pending', m.state = 'open' and p_claim in (0, 1),
    'disputed', m.state = 'disputed',
    'winner', c,
    'gotCoin', exists (select 1 from public.sia_coin_logs where user_id = p_user and game = 'tank' and ref = m.room_id || ':' || m.game_no),
    'missions', v_mis);
end $$;
revoke all on function public.tank_match_report_verified(uuid, uuid, int, int, int, jsonb) from public, anon, authenticated;
grant execute on function public.tank_match_report_verified(uuid, uuid, int, int, int, jsonb) to service_role;

-- ---------- 다시 돌려 정한 결과로 마감 (service_role 만 · 탱크 187, 배구 188) + 탱크 하루 미션 ----------

-- 072 ai_match_finish 와 같은 일을 p_user 로 한다. p_won null = 무승부(탱크만): 기록 · 시아코인 없이 마감 → { status: 'draw' }.
-- 거절: 'no match' · 'already finished' · 'too early' · 'too late' · 'bad result' (ai_match_finish 와 같은 말).
-- p_stats: 탱크 하루 미션 판 통계 (tank-finish). 관리자 판(setup.admin) · 배구는 세지 않는다
drop function if exists public.ai_match_finish_verified(uuid, uuid, boolean);
create or replace function public.ai_match_finish_verified(p_user uuid, p_id uuid, p_won boolean, p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t timestamptz := clock_timestamp(); m public.ai_matches;
  age numeric; n int; ok boolean; coin boolean := false; w int := 0; l int := 0; v_mis jsonb := null;
begin
  if p_user is null then raise exception 'no match'; end if;
  select * into m from public.ai_matches where id = p_id;
  if not found or m.user_id <> p_user then raise exception 'no match'; end if;
  perform pg_advisory_xact_lock(hashtext('ai-match:' || p_user::text || ':' || m.game));
  select * into m from public.ai_matches where id = p_id for update;
  if not found then raise exception 'no match'; end if;
  if m.finished_at is not null then raise exception 'already finished'; end if;
  age := extract(epoch from (t - m.started_at));
  if age > public._ai_match_const('max_sec') then raise exception 'too late'; end if;
  if p_won is null then
    -- 무승부: 탱크만 (058 ai_match_draw 와 같다 — 최소 시간 없이)
    if m.game <> 'tank' then raise exception 'bad result'; end if;
    update public.ai_matches set finished_at = t, won = null, counted = false where id = m.id;
    return jsonb_build_object('status', 'draw');
  end if;
  if age < public._ai_match_const(m.game || '_min_sec') then raise exception 'too early'; end if;

  ok := public._ai_match_close(m, p_won, t);
  n := public._ai_match_today(p_user, m.game);
  if ok then
    coin := public._grant_sia_coin(p_user, m.game, 'ai:' || m.id::text);
    perform public._count_play(p_user, m.game);
  end if;
  -- 하루 미션: 탱크 판 (하루 전적 한도와 상관없이 이기거나 진 판), 관리자 판 빼고
  if m.game = 'tank' and jsonb_typeof(p_stats) = 'object' and not coalesce((m.setup->>'admin')::boolean, false)
     and public._mission_const('tank') is not null then
    v_mis := public._mission_add('tank', p_user, p_stats);
  end if;
  if m.game = 'tank' then
    select pp.wins, pp.losses into w, l from public.player_points pp where pp.user_id = p_user;
  else
    select r.wins, r.losses into w, l from public.volleyball_rankings r where r.user_id = p_user;
  end if;
  return jsonb_build_object('status', 'done', 'counted', ok, 'coin', coin,
    'wins', coalesce(w, 0), 'losses', coalesce(l, 0), 'today', n, 'per_day', public._ai_match_const('per_day'), 'missions', v_mis);
end $$;
revoke all on function public.ai_match_finish_verified(uuid, uuid, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.ai_match_finish_verified(uuid, uuid, boolean, jsonb) to service_role;
