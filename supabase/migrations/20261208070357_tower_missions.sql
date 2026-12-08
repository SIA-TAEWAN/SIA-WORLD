-- 시아의탑 하루 미션 (하루 미션 틀: 20261207085547_puzzle_missions_cleanup.sql 의 game_missions · _mission_add · mission_today).
--   미션 표는 supabase/functions/_shared/tower/missions.ts (missionConst(MISSIONS) = _mission_const('tower') — 그 줄은 공용 마이그레이션이 넣는다.
--   그 줄이 아직 없으면 미션은 세지 않는다: _mission_const('tower') 이 null 이면 _mission_add 를 부르지 않는다).
--   tower-finish 가 한 층 기록을 다시 돌린 결과로 통계를 센다 (floorStats: 깬 층 · 요괴 · 보스 · 상자 · 구슬 스킬 · 안 맞고 깬 층) → p_stats.
--   층이 끝난 기록(clear · dead)에만 _mission_add('tower') — save(층 안 저장)는 같은 층을 처음부터 다시 돌린 것이라 세지 않는다.
--   잠금 순서: tower_profiles 줄 → 지갑 줄 (_grant_sia_coin · _mark_play 와 같다).
--
-- 다시 정의하는 함수 (이전 최신 정의):
--   tower_finish_verified — 20261207051823_tower_play_mark.sql 그대로 + 인자 p_stats jsonb default null + 하루 미션 + 결과에 missions.
--     옛 6인자 함수는 지운다 (배포는 SQL 이 먼저: 옛 Edge Function 이 6개 이름으로 불러도 새 함수가 받는다 → 깬 층만 센다).

drop function if exists public.tower_finish_verified(uuid, bigint, text, int, jsonb, int);
create or replace function public.tower_finish_verified(p_user uuid, p_run bigint, p_end text, p_ticks int, p_data jsonb, p_cleared int, p_stats jsonb default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.tower_profiles; best int; got boolean := false; miss int; saved_at timestamptz; seed bigint; nxt jsonb := null; v_mis jsonb := null;
begin
  select * into r from public.tower_profiles where user_id = p_user for update;
  if not found then raise exception 'no run'; end if;
  if not r.run_open or r.run_no <> p_run then raise exception 'stale run'; end if;
  if p_end not in ('clear', 'dead', 'save') or p_ticks is null or p_ticks < 0 then raise exception 'bad result'; end if;
  -- 실제 시간보다 빨리 돈 기록은 안 된다 (멈춤 · 메뉴는 시간만 더 든다. 기기 화면은 1/60초씩만 돌린다)
  if clock_timestamp() < r.run_at + make_interval(secs => p_ticks / 60.0 * 0.95 - 2) then raise exception 'too fast'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or length(p_data::text) > 32768
    or not public._tower_int_ok(p_data, 'level', 1, 99)
    or not public._tower_int_ok(p_data, 'exp', 0, 1e12)
    or not public._tower_int_ok(p_data, 'coins', 0, 1e12)
    or not public._tower_int_ok(p_data, 'floor', 1, 100)
    or not public._tower_int_ok(p_data, 'checkpoint', 1, 91)
    or not public._tower_int_ok(p_data, 'best', 0, 100) then
    raise exception 'bad result';
  end if;
  if (p_end = 'clear') <> (p_cleared is not null) or (p_cleared is not null and (p_cleared < 1 or p_cleared > 100 or p_cleared > r.best_floor + 1)) then
    raise exception 'bad result';
  end if;
  best := greatest(r.best_floor, coalesce(p_cleared, 0));

  update public.tower_profiles set
    data = p_data,
    level = (p_data->>'level')::int,
    best_floor = best,
    best_at = case when best > r.best_floor then now() else best_at end,
    updated_at = now()
  where user_id = p_user
  returning updated_at into saved_at;
  -- 층이 끝났으면 다음 판을 연다 (다음 층 · 쓰러진 층 처음부터 — 기기는 이 씨앗으로 바로 이어 오른다)
  if p_end in ('clear', 'dead') then
    seed := floor(random() * 2147483647)::bigint;
    update public.tower_profiles set run_no = run_no + 1, run_seed = seed, run_data = p_data, run_at = now(), run_open = true
    where user_id = p_user returning run_no into p_run;
    nxt := jsonb_build_object('runNo', p_run, 'seed', seed);
  end if;
  -- 시아코인: 층마다 평생 한 번 (107 그대로 — 15초 간격 · 하루 한도로 못 받은 층은 다음 저장 때 하나씩)
  if p_cleared is not null then
    got := public._grant_sia_coin(p_user, 'tower', 'floor:' || p_cleared::text);
  end if;
  if not got and best > 0 then
    select f into miss from generate_series(1, best) f
    where not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'tower' and l.ref = 'floor:' || f::text)
    order by f limit 1;
    if miss is not null then got := public._grant_sia_coin(p_user, 'tower', 'floor:' || miss::text); end if;
  end if;
  -- 판을 끝낸 표시 (층이 끝난 판마다 한 번 — 깬 층 다시 오르기 · 쓰러짐도). 시아코인은 층마다 평생 한 번이라
  -- 그것만으로는 주말 이벤트 판정 · 업적 새 활동 확인이 이 판을 못 본다. ref = 'run:<판 번호>' (sia_coin_logs 의 'floor:N' 과 겹치지 않는다)
  -- 잠금 순서는 _grant_sia_coin 과 같게: 지갑 줄 다음에 play_marks
  if p_end in ('clear', 'dead') then
    perform public._ensure_wallet(p_user);
    perform 1 from public.wallets where user_id = p_user for update;
    perform public._mark_play(p_user, 'tower', 'run:' || r.run_no::text);
    -- 하루 미션: 층이 끝난 기록만 (tower-finish 가 다시 돌린 결과로 센 통계. 없으면 깬 층만). 표(_mission_const 'tower')가 아직 없으면 세지 않는다
    if public._mission_const('tower') is not null then
      v_mis := public._mission_add('tower', p_user,
        case when jsonb_typeof(p_stats) = 'object' then p_stats else jsonb_build_object('floors', case when p_end = 'clear' then 1 else 0 end) end);
    end if;
  end if;
  return jsonb_build_object('bestFloor', best, 'gotCoin', got, 'siaCoins', public._tower_sia(p_user), 'data', p_data, 'run', nxt,
    'savedAt', floor(extract(epoch from saved_at) * 1000)::bigint, 'missions', v_mis);
end $$;
revoke all on function public.tower_finish_verified(uuid, bigint, text, int, jsonb, int, jsonb) from public, anon, authenticated;
grant execute on function public.tower_finish_verified(uuid, bigint, text, int, jsonb, int, jsonb) to service_role;
