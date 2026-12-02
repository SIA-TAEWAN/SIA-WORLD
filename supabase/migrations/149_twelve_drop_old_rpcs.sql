-- 149: 시아열두길 — 옛 RPC · 규칙 표 지우기 (규칙 한 벌 전환 2단계)
--
-- 139 부터 열두길의 모든 서버 호출은 Edge Function twelve-action(supabase/functions/_shared/twelve/action.ts)이
-- twelve_load → 규칙 → twelve_commit 으로 한다. 139 앞에 열려 있던 화면을 위해 남겨 둔 옛 RPC(078 · 094 · 101 · 102 · 103 · 107)와
-- 그 RPC 만 읽던 규칙 함수 · 표 함수(npm run sqlgen 이 채우던 _twelve_maps · _twelve_levels · _twelve_items …)를 지운다.
-- 이제 SQL 은 저장 · 권한 · 돈만 한다.
--
-- 남는 것 (마지막 정의):
--   표 twelve_profiles · twelve_items · twelve_maps · twelve_keys · twelve_pity · twelve_codex · twelve_tower (078 + 139 의 version 열)
--      twelve_runs · twelve_tower_runs (078 — twelve_load 가 판 씨앗 · 겹침 검사에 읽고 twelve_commit 이 쓴다)
--   twelve_load · twelve_commit (139, twelve_load 는 아래에서 다시 정의) · _twelve_state_json (078) · _twelve_profile_init (139 → 아래)
--   _twelve_check_hero (078 → 아래) · _cat_progress_twelve (078 → 아래, 071 의 buy_character · character_progress 가 찾아 부른다)
--   뷰 twelve_level_ranking · twelve_tower_ranking (132) — 표만 읽는다
--   099 · 138 의 마을 기념물 조건은 표(twelve_keys · twelve_maps · twelve_tower)만 읽는다
--
-- 남는 함수가 부르던 표 함수는 값을 그 자리에 적는다 (규칙 파일의 값과 같은지 games/twelve/tests/sql.test.ts 가 본다):
--   _twelve_const('bag_size') = BAG.size 40 · _twelve_starter() = STARTER_ITEMS · _twelve_starter_potions() = POTION.start
--   _twelve_const('max_time') = LIMITS.maxTime 3600 · _twelve_heroes() = HEROES (합류 지형, 고양이 -1)
--   _twelve_joined · _twelve_normal_done · _twelve_cleared 는 twelve_maps 를 바로 읽는 한 줄로

-- ---------- 1. 남는 함수: 지울 표 함수를 부르지 않게 다시 정의 ----------

-- 139 의 _twelve_profile_init 그대로, 처음 가방 · 물약 · 장비만 값으로 (data/economy.ts 의 BAG.size · POTION.start, progress.ts 의 STARTER_ITEMS:
-- 첫 번째 = 드는 무기, 마지막 = 입는 갑옷)
create or replace function public._twelve_profile_init(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int; b text; first_id bigint; last_id bigint; new_id bigint;
begin
  insert into public.twelve_profiles (user_id, bag, potions)
  values (p_user, 40, '[[5,0,0],[3,0,0]]'::jsonb)
  on conflict (user_id) do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    foreach b in array array['w-sword-0', 'w-spear-0', 'w-bow-0', 'w-fan-0', 'a-0']::text[] loop
      insert into public.twelve_items (user_id, base) values (p_user, b) returning id into new_id;
      first_id := coalesce(first_id, new_id);
      last_id := new_id;
    end loop;
    update public.twelve_profiles set eq_weapon = first_id, eq_armor = last_id where user_id = p_user;
  end if;
end $$;
revoke all on function public._twelve_profile_init(uuid) from public, anon, authenticated;

-- 139 의 twelve_load 그대로, 겹침 검사 범위의 판 최대 시간만 값으로 (progress.ts 의 LIMITS.maxTime 3600 + 60)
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

-- 078 의 _twelve_check_hero 그대로, 대원 표(_twelve_heroes)와 합류 검사(_twelve_joined)만 그 자리에
-- (data/heroes.ts 의 HEROES: 합류 지형 0 = 처음부터, 1~9 = 그 지형 보스(N-8)를 보통 · 어려움 어느 쪽에서든 처음 잡으면, -1 = 시아코인으로 여는 고양이)
-- twelve_commit(139)이 대표 대원을 바꿀 때 · 새 판을 시작할 때 부른다. 고양이는 071 의 _check_character 가 본다
create or replace function public._twelve_check_hero(p_user uuid, p_hero text) returns void
language plpgsql stable security definer set search_path = public as $$
declare j int;
begin
  select h.join_region into j from (values
    ('rat', 0),
    ('ox', 0),
    ('tiger', 0),
    ('rabbit', 1),
    ('dragon', 2),
    ('snake', 3),
    ('horse', 4),
    ('sheep', 5),
    ('monkey', 6),
    ('rooster', 7),
    ('dog', 8),
    ('pig', 9),
    ('cat', -1)
  ) as h(id, join_region) where h.id = p_hero;
  if not found then raise exception 'bad hero'; end if;
  perform public._check_character(p_user, p_hero, 'twelve');
  if j > 0 and not exists (
    select 1 from public.twelve_maps m where m.user_id = p_user and m.map_id = j::text || '-8' and m.clears > 0
  ) then raise exception 'hero locked'; end if;
end $$;
revoke all on function public._twelve_check_hero(uuid, text) from public, anon, authenticated;

-- 078 의 _cat_progress_twelve 그대로, _twelve_normal_done(보통 모드 최종보스맵 'final' 클리어)만 그 자리에
create or replace function public._cat_progress_twelve(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('have', case when exists (
    select 1 from public.twelve_maps m where m.user_id = p_user and m.mode = 'normal' and m.map_id = 'final' and m.clears > 0
  ) then 1 else 0 end, 'need', 1)
$$;
revoke all on function public._cat_progress_twelve(uuid) from public, anon, authenticated;

-- ---------- 2. 옛 RPC (화면이 부르던 것) ----------

drop function if exists public.twelve_state();
drop function if exists public.twelve_start(text, text, text);
drop function if exists public.twelve_finish(uuid, jsonb);
drop function if exists public.twelve_set_hero(text);
drop function if exists public.twelve_set_mode(text);
drop function if exists public.twelve_equip(bigint);
drop function if exists public.twelve_unequip(text);
drop function if exists public.twelve_lock(bigint, boolean);
drop function if exists public.twelve_claim(bigint[]);
drop function if exists public.twelve_sell(bigint[]);
drop function if exists public.twelve_scrap(bigint[]);
drop function if exists public.twelve_enhance(bigint);
drop function if exists public.twelve_buy(text, int);
drop function if exists public.twelve_tower_start(int, text);
drop function if exists public.twelve_tower_floor(uuid, int, int, jsonb);
drop function if exists public.twelve_tower_end(uuid, jsonb);

-- ---------- 3. 옛 RPC 만 쓰던 도우미 ----------

drop function if exists public._twelve_profile_row(uuid);
drop function if exists public._twelve_bag_count(uuid);
drop function if exists public._twelve_grant(uuid, text);
drop function if exists public._twelve_check_loose(uuid, bigint[]);
drop function if exists public._twelve_use_potions(uuid, int[]);
drop function if exists public._twelve_potion_grid(jsonb);
drop function if exists public._twelve_tower_kind(int);
drop function if exists public._twelve_roll(bigint, int, int);
drop function if exists public._twelve_shop_tier(uuid);
drop function if exists public._twelve_map_open(uuid, text, int, int);
drop function if exists public._twelve_region_open(uuid, text, int);
drop function if exists public._twelve_normal_done(uuid);
drop function if exists public._twelve_joined(uuid, int);
drop function if exists public._twelve_cleared(uuid, text, text);

-- ---------- 4. 규칙 표 함수 (npm run sqlgen 이 채우던 것 — 규칙의 값은 supabase/functions/_shared/twelve/data 에만) ----------

drop function if exists public._twelve_const(text);
drop function if exists public._twelve_maps();
drop function if exists public._twelve_levels();
drop function if exists public._twelve_exp_penalty();
drop function if exists public._twelve_items();
drop function if exists public._twelve_tier_level(int);
drop function if exists public._twelve_regions();
drop function if exists public._twelve_enhance();
drop function if exists public._twelve_bag_prices();
drop function if exists public._twelve_potions();
drop function if exists public._twelve_heroes();
drop function if exists public._twelve_starter();
drop function if exists public._twelve_starter_potions();
drop function if exists public._twelve_gear();
drop function if exists public._twelve_acc();
