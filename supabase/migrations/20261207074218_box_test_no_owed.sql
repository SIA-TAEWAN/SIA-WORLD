-- 시아상자: 관리자 시험 판(test)을 깼을 때는 밀린 판 코인(_box_pay_owed)을 주지 않는다.
--   145_box.sql 의 box_finish_verified 그대로 + 맨 아래 pay_owed 를 시험 판이 아닐 때만.
--   (시험 판은 진행 · 랭킹 · 판 코인이 없는데, 밀린 코인만 시험 판으로 받아 가던 것)
create or replace function public.box_finish_verified(p_user uuid, p_run uuid, p_stage int, p_steps int, p_pushes int, p_log text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.box_runs; k jsonb := public._box_const(); cur int; got boolean := false;
  wk date := public._box_week(); rk int; wrk int; t boolean := false; anc public.box_runs; tot bigint;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'no run'; end if;
  if p_stage is null or p_stage < 1 or p_steps is null or p_steps < 1 or p_pushes is null or p_pushes < 0 or p_steps < p_pushes then
    raise exception 'bad result';
  end if;
  -- 같은 사람의 기록은 한 번에 하나씩 (진행 줄을 잠근다)
  insert into public.box_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select stage into cur from public.box_profiles where user_id = p_user for update;
  if p_run is not null then
    select * into ru from public.box_runs where id = p_run and user_id = p_user for update;
    if ru.id is null then raise exception 'no run'; end if;
    if ru.finished_at is not null then raise exception 'already finished'; end if;
    if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
    if ru.stage <> p_stage then raise exception 'wrong stage'; end if;
    if extract(epoch from (now() - ru.started_at)) < p_steps * (k->>'secPerStep')::numeric then raise exception 'too fast'; end if;
    t := ru.test;
  end if;
  if not t then
    if p_stage <> cur then raise exception 'wrong stage'; end if;
    if p_stage > public._box_level_count() then raise exception 'no level'; end if;
  end if;
  if p_run is null then
    -- run 없이 깬 판: 마지막으로 서버에서 시작한 판부터 지금까지, 그 판과 그 뒤 run 없이 깬 판들 + 이번 판 걸음을 걸을 시간이 지났나
    select * into anc from public.box_runs
      where user_id = p_user and not test and not offline and finished_at is not null
      order by finished_at desc limit 1;
    if anc.id is null then raise exception 'too fast'; end if;
    select coalesce(sum(steps), 0) into tot from public.box_runs
      where user_id = p_user and not test and finished_at >= anc.finished_at;
    if extract(epoch from (now() - anc.started_at)) < (tot + p_steps) * (k->>'secPerStep')::numeric then raise exception 'too fast'; end if;
  end if;

  if p_run is not null then
    update public.box_runs set finished_at = now(), steps = p_steps, pushes = p_pushes, log = left(p_log, 20000) where id = ru.id;
  else
    insert into public.box_runs (user_id, stage, offline, finished_at, steps, pushes, log)
      values (p_user, p_stage, true, now(), p_steps, p_pushes, left(p_log, 20000));
  end if;

  if not t then
    update public.box_profiles set stage = p_stage + 1, cleared_at = now() where user_id = p_user;
    cur := p_stage + 1;
    insert into public.box_weekly as w (week, user_id, cleared, cleared_at) values (wk, p_user, 1, now())
      on conflict (week, user_id) do update set cleared = w.cleared + 1, cleared_at = now();
    -- 5주 지난 주간 줄 정리
    delete from public.box_weekly where week <= wk - 35;
    got := public._grant_sia_coin(p_user, 'box', 'stage:' || p_stage);
  end if;
  -- 15초 규칙 · 하루 한도로 앞서 못 준 판 코인 (이번 판 코인을 줬으면 15초 규칙에 걸려 그대로)
  if not got and not t then perform public._box_pay_owed(p_user); end if;

  select place into rk from public.box_ranking where user_id = p_user;
  select place into wrk from public.box_weekly_ranking where user_id = p_user;
  return jsonb_build_object('verified', true, 'test', t, 'stage', cur, 'cleared', cur - 1,
    'rank', rk, 'weekRank', wrk, 'gotCoin', got, 'steps', p_steps, 'pushes', p_pushes,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0));
end $$;

revoke all on function public.box_finish_verified(uuid, uuid, int, int, int, text) from public, anon, authenticated;
grant execute on function public.box_finish_verified(uuid, uuid, int, int, int, text) to service_role;
