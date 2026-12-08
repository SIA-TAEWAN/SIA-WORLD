-- 시아배구 하루 미션 (2026-12-08, 공용 틀 20261207085547_puzzle_missions_cleanup.sql: game_missions · _missions_of · _mission_add · mission_today)
--
-- 표 = supabase/functions/_shared/volleyball/missions.ts missionConst(MISSIONS) (matches · wins · points · sweeps).
-- _mission_const 의 'volleyball' 줄은 여러 게임을 모은 공용 마이그레이션이 더한다. 그 줄이 아직 없으면 미션을 세지 않고 넘어간다
-- (_volleyball_mission 이 null — 경기 기록 · 해피코인은 그대로).
-- 서버가 정한 경기 결과로만 센다 (matchStats 와 같은 셈: 끝까지 한 경기 1 · 이기면 1 · 내 점수 · 3:0 으로 이기면 1):
--   온라인 대전  _volleyball_finish — 'normal'(두 몫을 다시 돌린 경기 · 방장 몫만 + 방장 패)은 두 사람 모두,
--                'leave'(상대가 나가 AI 와 마무리)는 남은 사람만 (나간 사람은 세지 않는다). 무효 · 나간 사람 혼자 패(forfeit_solo)는 세지 않는다.
--   AI 대전      ai_match_finish_verified — volleyball-finish 가 내 조작 기록을 다시 돌린 점수로 만든 새 인자 p_stats.
--                전적에 반영된 판(counted, 하루 30판)만. 도중에 나간 판은 p_stats 가 null 이라 세지 않는다. 답에 missions (안 센 판은 null).
--                p_stats jsonb default null 이 늘어 옛 3인자 함수를 지운다 (tank-finish 의 3개 이름 호출도 그대로 받는다).
--                탱크 판은 20261208070324_tank_missions.sql 의 탱크 미션 줄을 그대로 옮겨 함께 둔다 (이 파일이 더 늦어 이 정의가 최신).
-- 온라인 대전의 결과 화면은 기록이 끝난 뒤 mission_today('volleyball') 를 다시 읽어 이번 경기로 깬 미션을 보인다 (결과 함수 모양은 그대로).
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   _volleyball_finish(uuid, int, int, int, text, int)  ← 072_cat_versus.sql (그대로 + 미션)
--   ai_match_finish_verified(uuid, uuid, boolean)       ← 187_tank_ai_verify.sql (지우고 p_stats 를 더한 4인자로, 그대로 + 미션)
-- 새 함수: _volleyball_mission(uuid, int, int, boolean)

-- 끝까지 한 경기 하나를 p_user 의 하루 미션에 더한다 (_shared/volleyball/missions.ts matchStats 와 같은 셈). 표가 없거나 사람이 없으면 null
create or replace function public._volleyball_mission(p_user uuid, p_my int, p_opp int, p_won boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare my int := least(greatest(coalesce(p_my, 0), 0), 3); opp int := least(greatest(coalesce(p_opp, 0), 0), 3);
begin
  if p_user is null or public._mission_const('volleyball') is null then return null; end if;
  return public._mission_add('volleyball', p_user, jsonb_build_object(
    'matches', 1, 'wins', case when p_won then 1 else 0 end, 'points', my, 'sweeps', case when p_won and opp = 0 then 1 else 0 end));
end $$;
revoke all on function public._volleyball_mission(uuid, int, int, boolean) from public, anon, authenticated;

-- ---------- 온라인 대전 확정 (072 그대로 + 하루 미션) ----------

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
      -- 시아코인: 끝까지 한 사람(남은 사람)에게만
      perform public._grant_sia_coin(stayer, 'volleyball', m.id::text);
      -- 고양이 구매 조건(30판): 코인을 받는 사람(남은 사람)만. 경기는 status = 'live' 확인 뒤 한 번만 확정된다
      perform public._count_play(stayer, 'volleyball');
      -- 하루 미션: 끝까지 한 사람(남은 사람)만. 점수는 기록하는 점수 (남은 사람 자리의 점수 : 나간 사람 자리의 점수)
      perform public._volleyball_mission(stayer,
        case when p_leaver_side = 0 then p_right else p_left end, case when p_leaver_side = 0 then p_left else p_right end, stay_won);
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

-- ---------- AI 대전 마감 (187 그대로 + p_stats · 하루 미션) ----------

drop function if exists public.ai_match_finish_verified(uuid, uuid, boolean);

-- 072 ai_match_finish 와 같은 일을 p_user 로 한다. p_won null = 무승부(탱크만): 기록 · 시아코인 없이 마감 → { status: 'draw' }.
-- 거절: 'no match' · 'already finished' · 'too early' · 'too late' · 'bad result' (ai_match_finish 와 같은 말).
-- p_stats: 배구 하루 미션 통계 (volleyball-finish 가 다시 돌린 점수로 만든다, 끝까지 한 판만). 전적에 반영된 배구 판만 센다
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
    -- 하루 미션 (배구만): volleyball-finish 가 다시 돌린 점수로 만든 통계 그대로 (이상한 값은 _mission_add 가 0 · 상한으로)
    if m.game = 'volleyball' and jsonb_typeof(p_stats) = 'object' and public._mission_const('volleyball') is not null then
      v_mis := public._mission_add('volleyball', p_user, p_stats);
    end if;
  end if;
  -- 하루 미션 (탱크, ← 20261208070324_tank_missions.sql 의 같은 함수와 합침): 이기거나 진 판(하루 전적 한도와 상관없이), 관리자 판 빼고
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
