-- 시아벽바둑 하루 미션 (하루 미션 틀: 20261207085547_puzzle_missions_cleanup.sql 의 game_missions · _mission_add · mission_today).
--   미션 표는 supabase/functions/_shared/wall/missions.ts (missionConst(MISSIONS) = _mission_const('wall') — 그 줄은 공용 마이그레이션이 넣는다.
--   그 줄이 아직 없으면 미션은 세지 않는다: _mission_const('wall') 이 null 이면 _mission_add 를 부르지 않는다).
--   통계는 wall-action 이 서버가 둔 판(wall_games.state)으로 센다 (_shared/wall/missions.ts recordStats) → p_stats = { "<사람 id>": 통계 }.
--   해피코인을 받는 사람(기록하는 판에서 끝까지 남은 사람)에게만 _mission_add('wall') — 짧은 판 · 무승부 · AI 쉬움 · AI 하루 30판 넘김 ·
--   나가거나 시간을 3번 넘겨 진 사람은 세지 않는다. 통계가 없으면(옛 Edge Function · 기록 다시 하기에서 판을 못 읽음) 판 1 · 이겼으면 승 1 만.
--
-- 다시 정의하는 함수 (이전 최신 정의):
--   wall_record — 20261207052116_wall_timeout_no_coin.sql 그대로 + 인자 p_stats jsonb default null + 하루 미션 + 결과에 missions { 사람 id: 오늘 미션 }.
--     옛 1인자 함수는 지운다 (배포는 SQL 이 먼저: 옛 Edge Function 이 p_id 만 이름 붙여 불러도 새 함수가 받는다).

-- 한 사람의 미션 통계: p_stats 에 그 사람 객체가 있으면 그것 (값 검사 · 상한은 _mission_add), 없으면 판 · 승만
create or replace function public._wall_mission_stats(p_stats jsonb, p_user uuid, p_win boolean) returns jsonb
language sql immutable as $$
  select case when jsonb_typeof(p_stats -> p_user::text) = 'object' then p_stats -> p_user::text
    else jsonb_build_object('games', 1, 'wins', case when p_win then 1 else 0 end) end
$$;
revoke all on function public._wall_mission_stats(jsonb, uuid, boolean) from public, anon, authenticated;

drop function if exists public.wall_record(uuid);
create or replace function public.wall_record(p_id uuid, p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  g public.wall_games; t timestamptz := clock_timestamp(); res jsonb; win int; reason text;
  players uuid[]; seat int; uid uuid; n int; ok boolean := true; coins jsonb := '{}'::jsonb; got boolean;
  mis jsonb := '{}'::jsonb; on_mis boolean := public._mission_const('wall') is not null;
begin
  select * into g from public.wall_games where id = p_id for update;
  if not found or g.status <> 'done' or g.recorded then return jsonb_build_object('status', 'none'); end if;
  update public.wall_games set recorded = true, updated_at = t where id = p_id;
  res := g.state->'result';
  if res is null or g.started_at is null then return jsonb_build_object('status', 'none'); end if;
  if coalesce(g.done_at, t) - g.started_at < interval '20 seconds' then return jsonb_build_object('status', 'short'); end if;
  win := case when jsonb_typeof(res->'winner') = 'number' then (res->>'winner')::int else null end;
  if win is null then return jsonb_build_object('status', 'draw'); end if;
  if g.kind = 'ai' and g.level not in ('normal', 'hard') then return jsonb_build_object('status', 'easy'); end if;
  reason := coalesce(res->>'reason', '');
  players := array[g.host, g.guest];

  if g.kind = 'ai' then
    -- 하루(한국 시간) 30판까지 (시아탱크 AI 대전과 같다)
    perform pg_advisory_xact_lock(hashtext('wall-ai:' || g.host::text));
    select count(*) into n from public.wall_games
    where host = g.host and kind = 'ai' and counted and done_at >= (public._kst_today()::timestamp at time zone 'Asia/Seoul');
    ok := n < 30;
    if not ok then return jsonb_build_object('status', 'limit'); end if;
    update public.wall_games set counted = true where id = p_id;
    perform public._wall_add(g.host, win = 0, t);
    -- 나가거나 시간을 3번 넘겨 진 사람은 패만 (AI 는 나가지도 시간을 넘기지도 않는다)
    if not (reason in ('leave', 'timeout') and win <> 0) then
      got := public._grant_sia_coin(g.host, 'wall', 'ai:' || g.id::text);
      coins := jsonb_build_object(g.host::text, got);
      perform public._count_play(g.host, 'wall');
      -- 하루 미션 (wall-action 이 서버가 둔 판에서 센 통계, 없으면 판 · 승만)
      if on_mis then
        mis := jsonb_build_object(g.host::text, public._mission_add('wall', g.host, public._wall_mission_stats(p_stats, g.host, win = 0)));
      end if;
    end if;
    return jsonb_build_object('status', 'done', 'coins', coins, 'missions', mis);
  end if;

  update public.wall_games set counted = true where id = p_id;
  for seat in 0..1 loop
    uid := players[seat + 1];
    continue when uid is null;
    perform public._wall_add(uid, win = seat, t);
    -- 나가거나 시간을 3번 넘겨 진 사람은 시아코인 · 판 수 없이 패만
    continue when reason in ('leave', 'timeout') and win <> seat;
    got := public._grant_sia_coin(uid, 'wall', 'pvp:' || g.id::text);
    coins := coins || jsonb_build_object(uid::text, got);
    perform public._count_play(uid, 'wall');
    if on_mis then
      mis := mis || jsonb_build_object(uid::text, public._mission_add('wall', uid, public._wall_mission_stats(p_stats, uid, win = seat)));
    end if;
  end loop;
  return jsonb_build_object('status', 'done', 'coins', coins, 'missions', mis);
end $$;
revoke all on function public.wall_record(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.wall_record(uuid, jsonb) to service_role;
