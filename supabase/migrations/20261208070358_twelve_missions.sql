-- 시아열두길 하루 미션 (하루 미션 틀: 20261207085547_puzzle_missions_cleanup.sql 의 game_missions · _mission_add · mission_today).
--   미션 표는 supabase/functions/_shared/twelve/missions.ts (missionConst(MISSIONS) = _mission_const('twelve') — 그 줄은 공용 마이그레이션이 넣는다.
--   그 줄이 아직 없으면 미션은 세지 않는다: _mission_const('twelve') 이 null 이면 _mission_add 를 부르지 않는다).
--   twelve-action 이 판 결과를 정하는 동작에서 통계를 센다 (_shared/twelve/action.ts → missions.ts):
--     finish (맵 판 끝, 입력을 다시 돌린 전투) · tower_floor (탑 한 층) · tower_end (마지막 층 — 요괴만). 184 전에 시작한 판은 세지 않는다.
--   그 통계를 새 인자 p_missions 로 받아, 같은 저장 안에서 _mission_add('twelve') 하고 답에 missions 로 준다
--   (버전이 어긋나 'conflict' 로 다시 하면 이 트랜잭션은 통째로 없던 일이 되어 두 번 세지 않는다).
--
-- 다시 정의하는 함수 (이전 최신 정의):
--   twelve_commit — 20261207074528_twelve_play_mark.sql 그대로 + 인자 p_missions jsonb default null + 하루 미션 + 답에 missions.
--     옛 6인자 함수는 지운다 (배포는 SQL 이 먼저: 옛 Edge Function 이 6개 이름으로 불러도 새 함수가 받는다 → 미션은 세지 않음).

drop function if exists public.twelve_commit(uuid, bigint, bigint, jsonb, text[], boolean);
create or replace function public.twelve_commit(p_user uuid, p_version bigint, p_t bigint, p_state jsonb, p_grants text[], p_entry boolean, p_missions jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pr public.twelve_profiles;
  p jsonb := p_state -> 'profile';
  t_at timestamptz := to_timestamp(p_t / 1000.0);
  x jsonb; m text; ref text;
  have bigint[]; keep bigint[]; new_id bigint;
  ids jsonb := '{}'::jsonb;
  run_id uuid := null; tower_id uuid := null; sia boolean := false;
  lv int;
  ended boolean;
  run_done text := null; tower_done text := null;
  v_mis jsonb := null;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'bad state'; end if;
  select * into pr from public.twelve_profiles where user_id = p_user for update;
  if not found then raise exception 'need login'; end if;
  if pr.version <> p_version then raise exception 'conflict'; end if;

  -- 대원 검사 (규칙이 이미 본 것을 SQL 로 한 번 더 — 고양이는 071 의 _check_character): 대표 대원을 바꿨거나 새 판을 시작할 때
  if p ->> 'hero' is distinct from pr.hero then perform public._twelve_check_hero(p_user, p ->> 'hero'); end if;
  if jsonb_typeof(p_state -> 'newRun') = 'object' then perform public._twelve_check_hero(p_user, p_state #>> '{newRun,hero}'); end if;
  if jsonb_typeof(p_state -> 'newTower') = 'object' then perform public._twelve_check_hero(p_user, p_state #>> '{newTower,hero}'); end if;

  -- 장비: 상태에 없는 줄은 지운다(팔기 · 분해), 있는 줄은 고치고(강화 · 잠금 · 보관함), 표에 없는 번호는 새 장비 → 표의 번호를 받는다
  select coalesce(array_agg(i.id), '{}') into have from public.twelve_items i where i.user_id = p_user;
  select coalesce(array_agg((e ->> 'id')::bigint), '{}') into keep
  from jsonb_array_elements(coalesce(p -> 'items', '[]'::jsonb)) e where (e ->> 'id')::bigint = any(have);
  if exists (select 1 from jsonb_array_elements(coalesce(p -> 'items', '[]'::jsonb)) e join public.twelve_items i on i.id = (e ->> 'id')::bigint
    where i.user_id = p_user and i.base <> e ->> 'base') then raise exception 'bad state'; end if;
  delete from public.twelve_items where user_id = p_user and not (id = any(keep));
  update public.twelve_items i set plus = (e ->> 'plus')::int, locked = (e ->> 'lock')::boolean, box = (e ->> 'box')::boolean
  from jsonb_array_elements(coalesce(p -> 'items', '[]'::jsonb)) e
  where i.user_id = p_user and i.id = (e ->> 'id')::bigint
    and (i.plus, i.locked, i.box) is distinct from ((e ->> 'plus')::int, (e ->> 'lock')::boolean, (e ->> 'box')::boolean);
  -- 새 장비는 규칙이 붙인 순서(임시 번호 순)대로 넣는다 — 예전 _twelve_grant 처럼 번호가 받은 순서로 오른다
  for x in select e from jsonb_array_elements(coalesce(p -> 'items', '[]'::jsonb)) e
    where not ((e ->> 'id')::bigint = any(have)) order by (e ->> 'id')::bigint loop
    insert into public.twelve_items (user_id, base, plus, locked, box)
    values (p_user, x ->> 'base', (x ->> 'plus')::int, (x ->> 'lock')::boolean, (x ->> 'box')::boolean) returning id into new_id;
    ids := ids || jsonb_build_object(x ->> 'id', new_id::text);
  end loop;

  -- 맵 기록 · 열쇠 · 확정 보정 (모드마다)
  foreach m in array array['normal', 'hard'] loop
    insert into public.twelve_maps as o (user_id, mode, map_id, stars, clears, best)
    select p_user, m, e.key, (e.value ->> 'stars')::int, (e.value ->> 'clears')::int, (e.value ->> 'best')::int
    from jsonb_each(coalesce(p #> array['maps', m], '{}'::jsonb)) e
    on conflict (user_id, mode, map_id) do update set stars = excluded.stars, clears = excluded.clears, best = excluded.best
    where (o.stars, o.clears, o.best) is distinct from (excluded.stars, excluded.clears, excluded.best);
    insert into public.twelve_keys (user_id, mode, region)
    select p_user, m, e::int from jsonb_array_elements_text(coalesce(p #> array['keys', m], '[]'::jsonb)) e
    on conflict do nothing;
    -- 확정 보정: 모두 0 인 줄은 상태에 없다 (_twelve_state_json 이 빼고 준다) → 표에서도 지운다
    delete from public.twelve_pity t where t.user_id = p_user and t.mode = m
      and not (coalesce(p #> array['pity', m], '{}'::jsonb) ? t.region::text);
    insert into public.twelve_pity as o (user_id, mode, region, elite, boss, key)
    select p_user, m, e.key::int, (e.value ->> 'elite')::int, (e.value ->> 'boss')::int, (e.value ->> 'key')::int
    from jsonb_each(coalesce(p #> array['pity', m], '{}'::jsonb)) e
    on conflict (user_id, mode, region) do update set elite = excluded.elite, boss = excluded.boss, key = excluded.key
    where (o.elite, o.boss, o.key) is distinct from (excluded.elite, excluded.boss, excluded.key);
  end loop;
  insert into public.twelve_codex (user_id, base)
  select p_user, e from jsonb_array_elements_text(coalesce(p -> 'codex', '[]'::jsonb)) e on conflict do nothing;

  -- 프로필 (장비 번호는 새 장비면 표의 번호로)
  lv := (p ->> 'level')::int;
  update public.twelve_profiles set
    level = lv, exp = (p ->> 'exp')::bigint, coins = (p ->> 'coins')::bigint, stones = (p ->> 'stones')::int,
    mode = p ->> 'mode', hero = p ->> 'hero', bag = (p ->> 'bag')::int, potions = p -> 'potions',
    eq_weapon = coalesce(ids ->> (p #>> '{eq,weapon}'), p #>> '{eq,weapon}')::bigint,
    eq_armor = coalesce(ids ->> (p #>> '{eq,armor}'), p #>> '{eq,armor}')::bigint,
    eq_acc = coalesce(ids ->> (p #>> '{eq,acc}'), p #>> '{eq,acc}')::bigint,
    cleared_maps = (select count(*) from public.twelve_maps t where t.user_id = p_user),
    level_at = case when lv <> pr.level then now() else level_at end,
    updated_at = now(),
    version = version + 1
  where user_id = p_user;

  -- 끝없는 탑 기록 (들어가면 생긴다)
  x := p -> 'tower';
  if jsonb_typeof(x) = 'object' then
    insert into public.twelve_tower as o (user_id, best_floor, best_time, level, hero, achieved_at, cps)
    values (p_user, (x ->> 'floor')::int, (x ->> 'time')::int, (x ->> 'level')::int, x ->> 'hero',
      coalesce(nullif(x ->> 'at', '')::timestamptz, now()), coalesce(x -> 'cps', '{}'::jsonb))
    on conflict (user_id) do update set best_floor = excluded.best_floor, best_time = excluded.best_time, level = excluded.level,
      hero = excluded.hero, achieved_at = excluded.achieved_at, cps = excluded.cps
    where (o.best_floor, o.best_time, o.level, o.hero, o.achieved_at, o.cps)
      is distinct from (excluded.best_floor, excluded.best_time, excluded.level, excluded.hero, excluded.achieved_at, excluded.cps);
  end if;

  -- 맵 판: 끝냈다 (예전 twelve_finish 의 마지막 update)
  x := p_state -> 'run';
  if jsonb_typeof(x) = 'object' and (x ->> 'done')::boolean then
    update public.twelve_runs set finished_at = t_at, time = (x ->> 'time')::int, cleared = (x ->> 'cleared')::boolean,
      exp = (x ->> 'exp')::int, coins = (x ->> 'coins')::int, report = x -> 'report', sim = null
    where id = (x ->> 'id')::uuid and user_id = p_user and finished_at is null;
    -- 이번에 끝난 맵 판 (아래 시아코인 다음에 '판 끝냄' 표시)
    if found then run_done := (x ->> 'id'); end if;
  elsif jsonb_typeof(x) = 'object' and jsonb_typeof(x -> 'sim') = 'object' then
    -- 184: 입력 조각(run_chunk)을 다시 돌린 데까지의 전투
    update public.twelve_runs set sim = x -> 'sim'
    where id = (x ->> 'id')::uuid and user_id = p_user and finished_at is null;
  end if;
  -- 새 맵 판
  x := p_state -> 'newRun';
  if jsonb_typeof(x) = 'object' then
    insert into public.twelve_runs (user_id, map_id, mode, hero, seed, level, coin_pct, started_at, sim)
    values (p_user, x ->> 'map', x ->> 'mode', x ->> 'hero', (x ->> 'seed')::int, (x ->> 'level')::int, (x ->> 'coinPct')::int, t_at, x -> 'sim')
    returning id into run_id;
  end if;
  -- 탑 판: 층 보고 · 끝냄
  x := p_state -> 'tower';
  if jsonb_typeof(x) = 'object' then
    -- 이번 요청으로 끝나는 탑 판인가 (앞서 끝나 있던 판은 아님)
    ended := (x ->> 'done')::boolean and exists (select 1 from public.twelve_tower_runs
      where id = (x ->> 'id')::uuid and user_id = p_user and finished_at is null);
    if ended then tower_done := (x ->> 'id'); end if;
    update public.twelve_tower_runs set floor = (x ->> 'floor')::int, played = (x ->> 'played')::int,
      floor_at = to_timestamp((x ->> 'at')::bigint / 1000.0),
      finished_at = case when (x ->> 'done')::boolean then coalesce(finished_at, t_at) else finished_at end,
      -- 184: 다음 층에 들고 가는 물약 · 이어 가는 체력 (끝난 판은 비운다)
      sim = case when (x ->> 'done')::boolean then null when jsonb_typeof(x -> 'sim') = 'object' then x -> 'sim' else sim end
    where id = (x ->> 'id')::uuid and user_id = p_user;
  end if;
  -- 새 탑 판 (한 번에 한 판: 끝내지 않은 앞 판은 여기서 끝난다)
  x := p_state -> 'newTower';
  if jsonb_typeof(x) = 'object' then
    update public.twelve_tower_runs set finished_at = t_at, sim = null where user_id = p_user and finished_at is null;
    insert into public.twelve_tower_runs (user_id, hero, seed, coin_pct, start_floor, floor, base_time, played, started_at, floor_at, sim)
    values (p_user, x ->> 'hero', (x ->> 'seed')::int, (x ->> 'coinPct')::int, (x ->> 'floor')::int + 1, (x ->> 'floor')::int,
      (x ->> 'base')::int, (x ->> 'played')::int, t_at, t_at, x -> 'sim')
    returning id into tower_id;
  end if;

  -- 시아코인 (맵: 판 번호 · 탑: '판 번호:층' — 예전과 같은 기록 번호)
  foreach ref in array coalesce(p_grants, '{}'::text[]) loop
    sia := public._grant_sia_coin(p_user, 'twelve', ref) or sia;
  end loop;
  -- 판 끝냄 표시 (주말 이벤트 · 업적 새 활동): 쓰러졌거나 짧은 맵 판 · 보스 층 없이 끝난 탑 판도 한 판으로 본다.
  -- 맵 판은 시아코인과 같은 기록 번호(판 번호)라 코인을 받은 판에는 따로 적히지 않는다 (_mark_play 가 sia_coin_logs 를 본다)
  if run_done is not null then perform public._mark_play(p_user, 'twelve', run_done); end if;
  if tower_done is not null then perform public._mark_play(p_user, 'twelve', 'tower:' || tower_done); end if;
  -- 하루 미션: twelve-action 이 다시 돌린 판 결과에서 센 통계 (맵 판 끝 · 탑 층 · 탑 끝). 표(_mission_const 'twelve')가 아직 없으면 세지 않는다.
  -- 잠금 순서: twelve_profiles 줄 → 지갑 줄 (_grant_sia_coin 과 같다)
  if jsonb_typeof(p_missions) = 'object' and public._mission_const('twelve') is not null then
    v_mis := public._mission_add('twelve', p_user, p_missions);
  end if;

  -- 102 · 103: 관리자 계정(시험용)은 들어올 때마다 엽전 · 강화석 · 시아코인을 1만으로
  if p_entry and exists (select 1 from public.profiles where id = p_user and is_admin) then
    update public.twelve_profiles set coins = 10000, stones = 10000 where user_id = p_user;
    perform public._ensure_wallet(p_user);
    update public.wallets set sia_coins = 10000 where user_id = p_user;
  end if;

  return jsonb_build_object('state', public._twelve_state_json(p_user), 'version', (select t.version from public.twelve_profiles t where t.user_id = p_user),
    'ids', ids, 'run', run_id, 'tower', tower_id, 'sia', sia, 'missions', v_mis);
end $$;
revoke all on function public.twelve_commit(uuid, bigint, bigint, jsonb, text[], boolean, jsonb) from public, anon, authenticated;
grant execute on function public.twelve_commit(uuid, bigint, bigint, jsonb, text[], boolean, jsonb) to service_role;
