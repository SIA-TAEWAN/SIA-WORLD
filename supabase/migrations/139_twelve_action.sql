-- 139: 시아열두길 — 규칙을 한 벌로 (Edge Function twelve-action)
--
-- 지금까지 열두길의 규칙은 두 벌이었다: 화면 · 로컬 모드의 TypeScript(games/twelve/src/game)와 이 폴더의 PL/pgSQL RPC(twelve_finish …).
-- 이제 규칙은 supabase/functions/_shared/twelve/ 하나이고(progress · drops · rules · tower + data), 서버에서는 Edge Function
-- twelve-action 이 그것을 서버 시각으로 돌린다 (137 시아집사와 같은 방식):
--   1) twelve_load(user, run, tower)            → { state, version }
--        state = { profile(_twelve_state_json 과 같은 모양), now(ms), cat(고양이를 샀는지), rand(새 판 씨앗 후보),
--                  run(끝내려는 맵 판) · near(그 앞뒤에 끝난 판 — 겹침 검사), tower(보고하는 탑 판) }
--        판 씨앗 · 시작 시각처럼 화면에 보내지 않던 것은 여기에만 있다 (이 함수는 service_role 만 부른다)
--   2) 함수가 규칙(action.ts 의 runAction)으로 새 상태를 만든다 (거절은 예전 raise exception 글자 그대로)
--   3) twelve_commit(user, version, t, state, grants, entry) → { state, version, ids, run, tower, sia }
--        version 이 그사이 바뀌었으면 'conflict' (함수가 처음부터 다시 한다 — 낙관적 잠금)
--        표에 쓰기: 프로필 · 장비(새 장비는 표의 번호를 받는다 → ids = { 규칙이 붙인 임시 번호: 표의 번호 }) · 맵 기록 · 열쇠 ·
--        확정 보정 · 얻어 본 것 · 탑 기록 · 맵 판(끝냄 / 새 판 → run) · 탑 판(층 / 끝냄 / 새 판 → tower, 앞 판은 끝난 것으로)
--        규칙 밖의 일만 여기서 한다: 시아코인(_grant_sia_coin, 예전과 같은 기록 번호 — 맵 판 번호 · '탑 판 번호:층') ·
--        대원 검사(_twelve_check_hero — 071 의 _check_character 포함, 규칙이 이미 본 것을 한 번 더) · 레벨 랭킹 시각(level_at) ·
--        깬 맵 수(cleared_maps) · 관리자 계정의 엽전 · 강화석 · 시아코인 1만(들어올 때, 102 · 103 과 같다)
-- 두 함수는 service_role(Edge Function)만 부른다. 랭킹 뷰 · 고양이 구매(071) · 표 함수(_twelve_maps …)는 그대로다.
--
-- 예전 RPC(twelve_state · twelve_finish …)는 이미 열려 있는 옛 화면을 위해 잠시 그대로 둔다 (다음 마이그레이션에서 지운다).
-- 옛 RPC 가 바꾼 것을 새 길이 덮어쓰지 않도록, 옛 RPC 가 모두 거치는 _twelve_profile_row 가 version 을 올린다.

alter table public.twelve_profiles add column if not exists version bigint not null default 0 check (version >= 0);

-- 078 의 _twelve_profile_row 앞부분: 프로필 줄이 없으면 처음 장비 · 물약과 함께 만든다 (잠그지 않는다)
create or replace function public._twelve_profile_init(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int; b text; first_id bigint; last_id bigint; new_id bigint;
begin
  insert into public.twelve_profiles (user_id, bag, potions)
  values (p_user, public._twelve_const('bag_size')::int, public._twelve_starter_potions())
  on conflict (user_id) do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    foreach b in array public._twelve_starter() loop
      insert into public.twelve_items (user_id, base) values (p_user, b) returning id into new_id;
      first_id := coalesce(first_id, new_id);
      last_id := new_id;
    end loop;
    update public.twelve_profiles set eq_weapon = first_id, eq_armor = last_id where user_id = p_user;
  end if;
end $$;
revoke all on function public._twelve_profile_init(uuid) from public, anon, authenticated;

-- 078 의 _twelve_profile_row 그대로 + 줄을 잠그면서 version 을 올린다 (예전에는 select … for update)
create or replace function public._twelve_profile_row(p_user uuid) returns public.twelve_profiles
language plpgsql security definer set search_path = public as $$
declare r public.twelve_profiles;
begin
  perform public._twelve_profile_init(p_user);
  update public.twelve_profiles set version = version + 1 where user_id = p_user returning * into r;
  return r;
end $$;
revoke all on function public._twelve_profile_row(uuid) from public, anon, authenticated;

-- 읽기: 처음이면 프로필 줄을 만든다 (_twelve_profile_row 와 같다). 시각은 서버 시각 (규칙은 이 now 로 돈다)
-- p_run = 끝내려는 맵 판 (twelve_finish), p_tower = 보고하는 탑 판 (twelve_tower_floor · _end). 남의 판이면 없는 것으로 (→ 'no run')
create or replace function public.twelve_load(p_user uuid, p_run uuid default null, p_tower uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v bigint;
  rn public.twelve_runs;
  tr public.twelve_tower_runs;
  j_run jsonb := null;
  j_near jsonb := '[]'::jsonb;
  j_tower jsonb := null;
  win int := public._twelve_const('max_time')::int + 60;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'need login'; end if;
  perform public._twelve_profile_init(p_user);
  select p.version into v from public.twelve_profiles p where p.user_id = p_user;
  if p_run is not null then
    select * into rn from public.twelve_runs r where r.id = p_run and r.user_id = p_user;
    if found then
      j_run := jsonb_build_object('id', rn.id, 'map', rn.map_id, 'mode', rn.mode, 'hero', rn.hero, 'seed', rn.seed, 'level', rn.level, 'coinPct', rn.coin_pct,
        'startedAt', floor(extract(epoch from rn.started_at) * 1000)::bigint, 'done', rn.finished_at is not null);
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
        'played', tr.played, 'at', floor(extract(epoch from tr.floor_at) * 1000)::bigint, 'done', tr.finished_at is not null);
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

-- 저장: 규칙이 만든 상태를 표에 쓴다. 값 확인은 규칙이 이미 했다 (표의 check 제약이 마지막 그물)
--   p_t      규칙이 쓴 서버 시각 (ms, twelve_load 의 now) — 판을 끝낸 · 시작한 시각
--   p_grants 줄 시아코인의 기록 번호 (_grant_sia_coin(user, 'twelve', 번호) — 중복 · 15초 · 하루 한도는 그 안에서)
--   p_entry  게임에 들어올 때(twelve_state) — 관리자 계정이면 엽전 · 강화석 · 시아코인을 1만으로 (102 · 103)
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
      exp = (x ->> 'exp')::int, coins = (x ->> 'coins')::int, report = x -> 'report'
    where id = (x ->> 'id')::uuid and user_id = p_user and finished_at is null;
  end if;
  -- 새 맵 판
  x := p_state -> 'newRun';
  if jsonb_typeof(x) = 'object' then
    insert into public.twelve_runs (user_id, map_id, mode, hero, seed, level, coin_pct, started_at)
    values (p_user, x ->> 'map', x ->> 'mode', x ->> 'hero', (x ->> 'seed')::int, (x ->> 'level')::int, (x ->> 'coinPct')::int, t_at)
    returning id into run_id;
  end if;
  -- 탑 판: 층 보고 · 끝냄
  x := p_state -> 'tower';
  if jsonb_typeof(x) = 'object' then
    update public.twelve_tower_runs set floor = (x ->> 'floor')::int, played = (x ->> 'played')::int,
      floor_at = to_timestamp((x ->> 'at')::bigint / 1000.0),
      finished_at = case when (x ->> 'done')::boolean then coalesce(finished_at, t_at) else finished_at end
    where id = (x ->> 'id')::uuid and user_id = p_user;
  end if;
  -- 새 탑 판 (한 번에 한 판: 끝내지 않은 앞 판은 여기서 끝난다)
  x := p_state -> 'newTower';
  if jsonb_typeof(x) = 'object' then
    update public.twelve_tower_runs set finished_at = t_at where user_id = p_user and finished_at is null;
    insert into public.twelve_tower_runs (user_id, hero, seed, coin_pct, start_floor, floor, base_time, played, started_at, floor_at)
    values (p_user, x ->> 'hero', (x ->> 'seed')::int, (x ->> 'coinPct')::int, (x ->> 'floor')::int + 1, (x ->> 'floor')::int,
      (x ->> 'base')::int, (x ->> 'played')::int, t_at, t_at)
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
