-- 184: 시아열두길 — 판 결과를 서버가 다시 돌려 보고 준다 (twelve-action 의 replay.ts)
--
-- 지금까지 맵 판 끝(finish)은 기기가 보고한 처치 수 · 시간 · 클리어를, 탑 층(tower_floor)은 보고한 시간 · 쓴 물약을 받았다.
-- 판을 하지 않고 숫자만 보내도 경험치(레벨 랭킹) · 엽전 · 드랍 · 시아코인 · 탑 층이 들어갔다.
-- 184 부터 전투(sim.ts, 1/60초 고정 간격 · 엔진마다 같은 삼각함수)를 서버도 돌린다: 기기는 간격마다의 입력을 보내고,
-- Edge Function twelve-action 이 판을 시작할 때 정해 둔 것(장비 능력치 · 물약 · 드랍 판정 상태 + 서버 씨앗)으로 같은 전투를 다시 돌려
-- 그 결과로만 준다. SQL 은 그 전투를 판 줄에 둘 자리(sim)만 더한다 — 규칙의 숫자는 없다 (규칙 판본은 sim.init.v).
--
--   twelve_runs.sim        { init: { v, lo, stock, drops }, ticks, snap }  맵 판: 시작할 때 정한 것 · 다시 돌린 간격 수 · 그때의 전투(글자)
--                          (판이 길면 기기가 3분마다 입력 조각을 보내고(run_chunk) 서버가 거기까지 돌려 둔다. 끝나면 비운다)
--   twelve_tower_runs.sim  { init: { v, lo, stock }, stock, carry }      탑 판: 시작할 때 정한 것 · 다음 층에 들고 가는 물약 · 이어 가는 체력
--
-- 184 전에 시작한 판(sim 이 null)은 규칙이 예전처럼 받는다 — 맵 판은 2시간 뒤 'too late', 탑 판은 시작한 지 2시간 뒤 'old version' 이라
-- 배포 두 시간 뒤에는 그 길이 쓰이지 않는다. 새 판은 언제나 sim 이 있다 (twelve_commit 이 newRun · newTower 의 sim 을 적는다).
--
-- '안 쓰러지고' 별(deaths): 기기가 알려 주던 '다시 도전으로 이어 온 횟수'를 서버가 센다. twelve_load 가 판 줄에 'fails' 로 준다 =
-- 이 판 바로 앞에 같은 맵 · 같은 모드로 이어서 한 판 중 깨지 못한 판 수 (끝나지 않은 판도 — 쓰러지고 끝을 안 보낸 판).
-- 사이에 다른 맵 판이 있거나, 앞 판이 끝난 뒤(끝나지 않았으면 시작한 뒤 1시간) 10분 넘게 지나 시작했으면 거기서 끊긴다.
-- 184 전에 시작한 판은 예전처럼 기기 값을 쓴다.
--
-- 다시 정의: twelve_load (149 → sim · 탑 판 시작 시각 · fails 를 함께), twelve_commit (139 → sim 을 적는다). 나머지는 그대로.

alter table public.twelve_runs add column if not exists sim jsonb;
alter table public.twelve_tower_runs add column if not exists sim jsonb;

-- 149 의 twelve_load 그대로, 판 줄의 sim 과 탑 판의 시작 시각(startedAt)을 더해 읽어 준다 (화면에 가는 답에는 넣지 않는다 — action.ts 의 buildReply)
create or replace function public.twelve_load(p_user uuid, p_run uuid default null, p_tower uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v bigint;
  rn public.twelve_runs;
  tr public.twelve_tower_runs;
  j_run jsonb := null;
  j_near jsonb := '[]'::jsonb;
  j_tower jsonb := null;
  win int := 3600 + 60;
  pr public.twelve_runs;
  fails int := 0;
  chain timestamptz;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'need login'; end if;
  perform public._twelve_profile_init(p_user);
  select p.version into v from public.twelve_profiles p where p.user_id = p_user;
  if p_run is not null then
    select * into rn from public.twelve_runs r where r.id = p_run and r.user_id = p_user;
    if found then
      j_run := jsonb_build_object('id', rn.id, 'map', rn.map_id, 'mode', rn.mode, 'hero', rn.hero, 'seed', rn.seed, 'level', rn.level, 'coinPct', rn.coin_pct,
        'startedAt', floor(extract(epoch from rn.started_at) * 1000)::bigint, 'done', rn.finished_at is not null, 'sim', rn.sim);
      -- 이 판 앞에 이어서 깨지 못한 같은 맵 판 수 ('안 쓰러지고' 별 — action.ts 가 sim 이 있는 판에만 쓴다)
      chain := rn.started_at;
      for pr in select * from public.twelve_runs r where r.user_id = p_user and r.id <> rn.id and r.started_at < rn.started_at
        order by r.started_at desc limit 50 loop
        exit when pr.map_id <> rn.map_id or pr.mode <> rn.mode or coalesce(pr.cleared, false)
          or (pr.finished_at is not null and pr.finished_at < chain - interval '10 minutes')
          or (pr.finished_at is null and pr.started_at < chain - make_interval(secs => 3600 + 600));
        fails := fails + 1;
        chain := pr.started_at;
      end loop;
      j_run := j_run || jsonb_build_object('fails', fails);
      -- 겹침 검사(101)에 쓰는, 이 판 앞뒤에 끝난 판 (판 시간은 max_time 을 넘지 않으니 그 범위 밖은 볼 필요가 없다)
      select coalesce(jsonb_agg(jsonb_build_object('startedAt', floor(extract(epoch from o.started_at) * 1000)::bigint, 'time', coalesce(o.time, 0)) order by o.started_at), '[]'::jsonb)
      into j_near from public.twelve_runs o
      where o.user_id = p_user and o.id <> rn.id and o.finished_at is not null
        and o.started_at between rn.started_at - make_interval(secs => win) and rn.started_at + make_interval(secs => win);
    end if;
  end if;
  if p_tower is not null then
    select * into tr from public.twelve_tower_runs r where r.id = p_tower and r.user_id = p_user;
    if found then
      j_tower := jsonb_build_object('id', tr.id, 'hero', tr.hero, 'seed', tr.seed, 'coinPct', tr.coin_pct, 'floor', tr.floor, 'base', tr.base_time,
        'played', tr.played, 'at', floor(extract(epoch from tr.floor_at) * 1000)::bigint, 'done', tr.finished_at is not null,
        'startedAt', floor(extract(epoch from tr.started_at) * 1000)::bigint, 'sim', tr.sim);
    end if;
  end if;
  return jsonb_build_object('version', v, 'state', jsonb_build_object(
    'profile', public._twelve_state_json(p_user),
    'now', floor(extract(epoch from now()) * 1000)::bigint,
    'cat', exists (select 1 from public.owned_characters c where c.user_id = p_user and c.game = 'twelve' and c.character_id = 'cat'),
    -- 새 판의 드랍 씨앗 (예전 twelve_start · twelve_tower_start 와 같은 식)
    'rand', floor(random() * 2147483647)::int,
    'run', j_run, 'near', j_near, 'tower', j_tower, 'newRun', null, 'newTower', null));
end $$;
revoke all on function public.twelve_load(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.twelve_load(uuid, uuid, uuid) to service_role;

-- 139 의 twelve_commit 그대로, 판 줄 · 탑 판 줄의 sim 을 적는다:
--   새 맵 판 · 새 탑 판 = 규칙이 정한 sim, 끝내지 않은 맵 판 = 입력 조각까지 다시 돌린 sim, 끝낸 판 = 비운다
create or replace function public.twelve_commit(p_user uuid, p_version bigint, p_t bigint, p_state jsonb, p_grants text[], p_entry boolean) returns jsonb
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

  -- 102 · 103: 관리자 계정(시험용)은 들어올 때마다 엽전 · 강화석 · 시아코인을 1만으로
  if p_entry and exists (select 1 from public.profiles where id = p_user and is_admin) then
    update public.twelve_profiles set coins = 10000, stones = 10000 where user_id = p_user;
    perform public._ensure_wallet(p_user);
    update public.wallets set sia_coins = 10000 where user_id = p_user;
  end if;

  return jsonb_build_object('state', public._twelve_state_json(p_user), 'version', (select t.version from public.twelve_profiles t where t.user_id = p_user),
    'ids', ids, 'run', run_id, 'tower', tower_id, 'sia', sia);
end $$;
revoke all on function public.twelve_commit(uuid, bigint, bigint, jsonb, text[], boolean) from public, anon, authenticated;
grant execute on function public.twelve_commit(uuid, bigint, bigint, jsonb, text[], boolean) to service_role;
