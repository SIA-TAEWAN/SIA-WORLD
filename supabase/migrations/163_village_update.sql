-- 163: 시아마을 업데이트 (games/village/PRD-fruit-seori.md) — 저장 · 권한 · 돈만. 규칙(수치 · 건물 · 레시피 · 부탁 · 서리)은 supabase/functions/_shared/village/ 에만 있다.
--
-- 이 파일은 단계마다 이어 붙인다 (PRD 8장 순서. 아직 배포 전이라 _village_json · village_commit 은 한 번만 — 단계마다 칸을 더한다). 지금 들어 있는 것:
--   1. 과일 · 건물 제한 완화 · 엽전 조정 (1 · 3 · 4장)
--        새 자원 과일(fruit): 새 마을의 자원 기본값(= START_RES, tests/sql.test.ts) · 있는 마을에 fruit 0 · 0 이상 제약
--        장터의 과일·물고기 한도(그날 장터 한도의 50%)로 번 엽전: village_profiles.market_side_sold
--        장독대에서 고른 레시피(된장 · 과일청): village_buildings.recipe
--        과일 부탁의 과일 이름표: village_requests.content 의 item
--      _village_json · village_commit 을 다시 정의한다 (138 의 정의에 위 칸들만 더했다):
--        자원은 규칙이 보낸 칸을 모두 저장한다 (있던 칸에 덮어쓴다 — 새 자원이 생겨도 이 함수를 고치지 않아도 되고,
--        배포 중에 새 칸을 모르는 옛 함수가 저장해도 그 칸은 지워지지 않는다)
--   새 건물 종류(과수원 · 수박밭 · 감나무 · 원두막 · 소품)는 SQL 에 목록이 없어 고칠 것이 없다 (village_buildings.type 에 제약 없음, 148 에서 _village_types 를 지움).
--   2. 서리 (2장)
--        내가 서리한 날 · 그날 서리한 마을들(사용자 id 목록) · 성공 누적: village_profiles.seori_day · seori_done · seori_wins
--        서리당한 날 · 그날 당한 횟수: raid_day · raid_n · 마을 소식(최근 30개, 새것이 앞): news (jsonb 목록 — 읽을 때 한꺼번에 쓰는 값이라 표 대신 칸 하나)
--        _village_json: 위 칸들 + 주인의 닉네임(nickname, 소식에 남긴다) · _village_visit_json: 서리 성공 누적(칭호)
--        village_load_target (service_role): 서리당하는 마을 읽기 (없는 마을이면 null — village_load 처럼 새 마을을 만들지 않는다)
--        village_seori_commit (service_role): 두 마을을 한 거래로 저장 — 두 줄을 작은 user_id 부터 잠그고, 두 version 을 다 보고('conflict' → 함수가 다시 한다),
--          상대 마을 · 내 마을을 village_commit 으로. 서리 성공을 가르는 값은 Edge Function 이 crypto 로 뽑는다 (기기가 정하지 않는다)
--   3. 호수와 낚시 (5장)
--        새 자원 물고기(fish): 새 마을의 자원 기본값 · 있는 마을에 fish 0 · 0 이상 제약 (호수 · 낚시 상 장식물은 건물 종류라 SQL 에 고칠 것 없음)
--        낚시 기력 · 그 시각(ms) · 도감 · 던진 찌(물고기 · 입질 시각 — 서버만 읽는다, Edge Function 이 답에서 물고기를 뺀다):
--          village_profiles.fish_n · fish_at · fish_dex · fish_cast. 잡힐 물고기 · 입질 시각은 Edge Function 이 crypto 로 뽑는다
--        _village_visit_json: 도감 칸 수(fishDex, 칭호 강태공)
--   4. 특산품 여러 가지 (6장)
--        된장은 예전 특산품 special 그대로 (id 를 바꾸지 않는다). 새 특산품 여섯: jam · charcoal · gulbi · makgeolli · pottery · yakgwa —
--          자원 기본값 · 0 이상 제약 · _village_json 이 0 으로 채운다 (있는 마을은 backfill 없이 읽을 때 0). 새 가공 건물 다섯은 건물 종류라 고칠 것 없음
--        특산품 도감(한 번씩 만든 특산품): village_profiles.spec_dex · _village_visit_json: 그 칸 수(specDex, 칭호 팔도 명인)

-- ---------- 1. 과일 · 건물 제한 완화 · 엽전 조정 ----------

alter table public.village_profiles alter column resources set default '{"rice":50,"wood":50,"stone":0,"cake":0,"fruit":0,"fish":0,"coin":0,"jam":0,"charcoal":0,"gulbi":0,"makgeolli":0,"pottery":0,"yakgwa":0}'::jsonb;
update public.village_profiles set resources = resources || '{"fruit":0}'::jsonb where not (resources ? 'fruit');
alter table public.village_profiles drop constraint if exists village_profiles_fruit_ok;
alter table public.village_profiles add constraint village_profiles_fruit_ok check (coalesce((resources->>'fruit')::bigint, 0) >= 0);

alter table public.village_profiles add column if not exists market_side_sold int not null default 0 check (market_side_sold >= 0);

alter table public.village_buildings add column if not exists recipe text;
alter table public.village_buildings drop constraint if exists village_buildings_recipe_check;
alter table public.village_buildings add constraint village_buildings_recipe_check check (recipe is null or recipe ~ '^[a-z_]{1,20}$');

-- ---------- 2. 서리 (칸만. 함수는 아래 _village_json · village_commit · 끝의 village_load_target · village_seori_commit) ----------

alter table public.village_profiles add column if not exists seori_day int not null default 0;
alter table public.village_profiles add column if not exists seori_done jsonb not null default '[]'::jsonb;
alter table public.village_profiles add column if not exists seori_wins int not null default 0;
alter table public.village_profiles add column if not exists raid_day int not null default 0;
alter table public.village_profiles add column if not exists raid_n int not null default 0;
alter table public.village_profiles add column if not exists news jsonb not null default '[]'::jsonb;
alter table public.village_profiles drop constraint if exists village_profiles_seori_ok;
alter table public.village_profiles add constraint village_profiles_seori_ok check (
  seori_wins >= 0 and raid_n >= 0 and jsonb_typeof(seori_done) = 'array' and jsonb_array_length(seori_done) <= 10
  and jsonb_typeof(news) = 'array' and jsonb_array_length(news) <= 30);

-- ---------- 3. 호수와 낚시 (칸만) ----------

update public.village_profiles set resources = resources || '{"fish":0}'::jsonb where not (resources ? 'fish');
alter table public.village_profiles drop constraint if exists village_profiles_fish_ok;
alter table public.village_profiles add constraint village_profiles_fish_ok check (coalesce((resources->>'fish')::bigint, 0) >= 0);
alter table public.village_profiles add column if not exists fish_n int not null default 10;
alter table public.village_profiles add column if not exists fish_at bigint not null default 0;
alter table public.village_profiles add column if not exists fish_dex jsonb not null default '[]'::jsonb;
alter table public.village_profiles add column if not exists fish_cast jsonb;
alter table public.village_profiles drop constraint if exists village_profiles_fishing_ok;
alter table public.village_profiles add constraint village_profiles_fishing_ok check (
  fish_n >= 0 and fish_at >= 0 and jsonb_typeof(fish_dex) = 'array' and jsonb_array_length(fish_dex) <= 6
  and (fish_cast is null or jsonb_typeof(fish_cast) = 'object'));

-- ---------- 4. 특산품 여러 가지 (칸만) ----------

alter table public.village_profiles drop constraint if exists village_profiles_specialty_ok;
alter table public.village_profiles add constraint village_profiles_specialty_ok check (
  coalesce((resources->>'jam')::bigint, 0) >= 0 and coalesce((resources->>'charcoal')::bigint, 0) >= 0 and coalesce((resources->>'gulbi')::bigint, 0) >= 0
  and coalesce((resources->>'makgeolli')::bigint, 0) >= 0 and coalesce((resources->>'pottery')::bigint, 0) >= 0 and coalesce((resources->>'yakgwa')::bigint, 0) >= 0);
alter table public.village_profiles add column if not exists spec_dex jsonb not null default '[]'::jsonb;
alter table public.village_profiles drop constraint if exists village_profiles_spec_dex_ok;
alter table public.village_profiles add constraint village_profiles_spec_dex_ok check (jsonb_typeof(spec_dex) = 'array' and jsonb_array_length(spec_dex) <= 7);

-- 화면에 보내는 마을 모양 (138 + 과일 · 과일·물고기 한도 · 고른 레시피 · 서리 칸 · 주인 닉네임)
create or replace function public._village_json(p_user uuid, p_now timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb;
begin
  select jsonb_build_object(
    'now', public._village_ms(p_now),
    'admin', public._village_admin(p_user),
    'sia', coalesce((select w.sia_coins from public.wallets w where w.user_id = p_user), 0),
    'catOwned', public._village_cat_owned(p_user),
    'nickname', coalesce((select x.nickname from public.profiles x where x.id = p_user), ''),
    'profile', jsonb_build_object(
      'name', p.village_name, 'level', p.level, 'exp', p.exp,
      'resources', jsonb_build_object('special', 0, 'fruit', 0, 'fish', 0, 'jam', 0, 'charcoal', 0, 'gulbi', 0, 'makgeolli', 0, 'pottery', 0, 'yakgwa', 0) || p.resources, 'landStage', p.land_stage,
      'prosperity', p.prosperity, 'prosperityAt', public._village_ms(p.prosperity_at), 'praiseCount', p.praise_count,
      'praised', coalesce((select jsonb_agg(x.to_user_id order by x.created_at, x.to_user_id) from public.village_praises x
                           where x.from_user_id = p_user and x.day = public._village_kst_day(p_now)), '[]'::jsonb),
      'goal', p.goal, 'goalProgress', p.goal_progress,
      'marketDay', p.market_day, 'marketSold', p.market_sold, 'marketSideSold', p.market_side_sold,
      'feastFrom', coalesce(public._village_ms(p.feast_from), 0), 'feastUntil', coalesce(public._village_ms(p.feast_until), 0), 'feastPct', p.feast_pct,
      'reqSeq', p.req_seq, 'dailyDay', p.daily_day, 'dailyBonusDay', p.daily_bonus_day, 'roosterDay', p.rooster_day,
      'seoriDay', p.seori_day, 'seoriDone', p.seori_done, 'seoriWins', p.seori_wins, 'raidDay', p.raid_day, 'raidN', p.raid_n, 'news', p.news,
      'fishN', p.fish_n, 'fishAt', p.fish_at, 'fishDex', p.fish_dex, 'fishCast', p.fish_cast, 'specDex', p.spec_dex),
    'buildings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'type', b.type, 'level', b.level, 'x', coalesce(b.x, 0), 'y', coalesce(b.y, 0), 'state', b.state,
        'finishAt', public._village_ms(b.finish_at), 'startAt', public._village_ms(b.started_at),
        'collectedAt', public._village_ms(b.last_collected_at), 'jobN', b.job_n, 'banked', b.banked,
        'accFrom', case when b.banked > 0 then coalesce(public._village_ms(b.acc_from), 0) else 0 end, 'dir', b.dir)
        || case when b.recipe is null then '{}'::jsonb else jsonb_build_object('recipe', b.recipe) end order by b.created_at, b.id)
      from public.village_buildings b where b.user_id = p_user), '[]'::jsonb),
    'residents', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.resident, 'affinity', r.affinity, 'building', r.building_id, 'gifted', r.gifted) order by d.ord)
      from public.village_residents r join public._village_residents() d on d.id = r.resident where r.user_id = p_user), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(q.content || jsonb_build_object('slot', q.slot, 'state', q.state, 'readyAt', coalesce(public._village_ms(q.ready_at), 0)) order by q.slot)
      from public.village_requests q where q.user_id = p_user and q.kind = 'resident'), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(q.content || jsonb_build_object('slot', q.slot, 'progress', q.progress, 'claimed', q.state = 'claimed') order by q.slot)
      from public.village_requests q where q.user_id = p_user and q.kind = 'daily'), '[]'::jsonb),
    'monuments', coalesce((
      select jsonb_agg(m.monument order by d.ord)
      from public.village_monuments m join public._village_monument_defs() d on d.monument = m.monument where m.user_id = p_user), '[]'::jsonb))
  into res
  from public.village_profiles p where p.user_id = p_user;
  return res;
end $$;
revoke all on function public._village_json(uuid, timestamptz) from public, anon, authenticated;

-- 저장 (138 + 자원은 보낸 칸 모두 · 과일·물고기 한도 · 고른 레시피 · 부탁의 item · 서리 칸). 나머지는 138 과 같다.
-- 서리 칸은 보낸 것이 있을 때만 (163 전의 함수 · 상태가 보내지 않으면 그대로 둔다). p_action 'seori_victim' = 서리당한 마을 (village_seori_commit)
create or replace function public.village_commit(p_user uuid, p_version bigint, p_t bigint, p_state jsonb, p_action text, p_spend int, p_spend_ref text, p_entry boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr public.village_profiles; p jsonb := p_state->'profile'; t timestamptz := public._village_at(p_t); j jsonb; i bigint; base timestamptz;
  wipe boolean := p_action = 'admin_set_state'; ids uuid[]; slots int[]; st text;
begin
  if p is null or jsonb_typeof(p) <> 'object' or t is null then raise exception 'bad state'; end if;
  select * into pr from public.village_profiles where user_id = p_user for update;
  if not found then raise exception 'need login'; end if;
  if pr.version <> p_version then raise exception 'conflict'; end if;

  if coalesce(p_spend, 0) > 0 then
    perform public._spend_sia_coin(p_user, p_spend, 'village', p_spend_ref);
  end if;

  update public.village_profiles set
    village_name = coalesce(p->>'name', ''), level = (p->>'level')::int, exp = (p->>'exp')::int,
    -- 규칙이 보낸 자원 칸을 모두 (정수만, 이름은 소문자 · _) 있던 값에 덮어쓴다
    resources = resources || coalesce((select jsonb_object_agg(e.k, (e.v #>> '{}')::bigint) from jsonb_each(coalesce(p->'resources', '{}'::jsonb)) as e(k, v)
      where e.k ~ '^[a-z_]{1,20}$' and jsonb_typeof(e.v) = 'number'), '{}'::jsonb),
    land_stage = (p->>'landStage')::int, prosperity = (p->>'prosperity')::int, prosperity_at = public._village_keep(prosperity_at, (p->>'prosperityAt')::bigint),
    goal = (p->>'goal')::int, goal_progress = (p->>'goalProgress')::int, market_day = (p->>'marketDay')::int, market_sold = (p->>'marketSold')::int,
    market_side_sold = coalesce((p->>'marketSideSold')::int, 0),
    seori_day = coalesce((p->>'seoriDay')::int, seori_day), seori_wins = coalesce((p->>'seoriWins')::int, seori_wins),
    seori_done = case when jsonb_typeof(p->'seoriDone') = 'array' then p->'seoriDone' else seori_done end,
    raid_day = coalesce((p->>'raidDay')::int, raid_day), raid_n = coalesce((p->>'raidN')::int, raid_n),
    news = case when jsonb_typeof(p->'news') = 'array' then p->'news' else news end,
    fish_n = coalesce((p->>'fishN')::int, fish_n), fish_at = coalesce((p->>'fishAt')::bigint, fish_at),
    fish_dex = case when jsonb_typeof(p->'fishDex') = 'array' then p->'fishDex' else fish_dex end,
    fish_cast = case when p ? 'fishCast' then nullif(p->'fishCast', 'null'::jsonb) else fish_cast end,
    spec_dex = case when jsonb_typeof(p->'specDex') = 'array' then p->'specDex' else spec_dex end,
    feast_from = public._village_keep(feast_from, nullif((p->>'feastFrom')::bigint, 0)), feast_until = public._village_keep(feast_until, nullif((p->>'feastUntil')::bigint, 0)),
    feast_pct = (p->>'feastPct')::int, req_seq = (p->>'reqSeq')::int, daily_day = (p->>'dailyDay')::int, daily_bonus_day = (p->>'dailyBonusDay')::int, rooster_day = (p->>'roosterDay')::int,
    last_seen_at = case when p_action = 'state' then t else last_seen_at end, updated_at = now(), version = version + 1
  where user_id = p_user;

  -- 건물: id(uuid)로 고치거나 더한다. 새 건물은 상태의 순서대로 뒤에 (화면 · _village_json 의 순서 = created_at)
  select coalesce(array_agg((e->>'id')::uuid), '{}') into ids from jsonb_array_elements(coalesce(p_state->'buildings', '[]'::jsonb)) e;
  if wipe then
    delete from public.village_residents where user_id = p_user and not (resident = any(coalesce(array(select e->>'id' from jsonb_array_elements(coalesce(p_state->'residents', '[]'::jsonb)) e), '{}')));
    delete from public.village_buildings where user_id = p_user and not (id = any(ids));
  end if;
  base := greatest(t, coalesce((select max(created_at) from public.village_buildings where user_id = p_user), t));
  for j, i in select e.v, e.n from jsonb_array_elements(coalesce(p_state->'buildings', '[]'::jsonb)) with ordinality as e(v, n) loop
    st := j->>'state';
    insert into public.village_buildings as o (id, user_id, type, level, x, y, state, started_at, finish_at, last_collected_at, job_n, banked, acc_from, dir, recipe, created_at)
    values ((j->>'id')::uuid, p_user, j->>'type', (j->>'level')::int,
      case when st = 'stored' then null else (j->>'x')::int end, case when st = 'stored' then null else (j->>'y')::int end, st,
      public._village_at((j->>'startAt')::bigint), public._village_at((j->>'finishAt')::bigint), public._village_at((j->>'collectedAt')::bigint),
      coalesce((j->>'jobN')::int, 0), coalesce((j->>'banked')::bigint, 0),
      case when coalesce((j->>'banked')::bigint, 0) > 0 then public._village_at(nullif((j->>'accFrom')::bigint, 0)) end,
      coalesce((j->>'dir')::smallint, 0), j->>'recipe', base + make_interval(secs => i::double precision / 1000000))
    on conflict (id) do update set
      level = excluded.level, x = excluded.x, y = excluded.y, state = excluded.state,
      started_at = public._village_keep(o.started_at, (j->>'startAt')::bigint), finish_at = public._village_keep(o.finish_at, (j->>'finishAt')::bigint),
      last_collected_at = public._village_keep(o.last_collected_at, (j->>'collectedAt')::bigint),
      job_n = excluded.job_n, banked = excluded.banked,
      acc_from = case when excluded.banked > 0 then public._village_keep(o.acc_from, nullif((j->>'accFrom')::bigint, 0)) end,
      dir = excluded.dir, recipe = excluded.recipe
    where o.user_id = p_user and o.type = excluded.type;
    -- 다른 사람의 건물 id 이거나 종류가 바뀌면 고치지 않는다 → 저장하지 않는다
    if not found then raise exception 'bad state'; end if;
  end loop;

  -- 주민: 떠나지 않는다 → 있는 줄만 고치고 새 줄(이사)만 더한다 (전시 마을만 위에서 지운다)
  for j in select * from jsonb_array_elements(coalesce(p_state->'residents', '[]'::jsonb)) loop
    insert into public.village_residents as o (user_id, resident, affinity, building_id, gifted, moved_in_at)
    values (p_user, j->>'id', (j->>'affinity')::int, (j->>'building')::uuid, coalesce((j->>'gifted')::boolean, false), t)
    on conflict (user_id, resident) do update set affinity = excluded.affinity, building_id = excluded.building_id, gifted = excluded.gifted;
  end loop;

  -- 주민 부탁 칸 (셋): 열린 부탁은 내용(과일 부탁은 과일 이름표 item 도), 기다리는 칸은 새 부탁이 오는 시각
  select coalesce(array_agg((e->>'slot')::int), '{}') into slots from jsonb_array_elements(coalesce(p_state->'requests', '[]'::jsonb)) e;
  if wipe then delete from public.village_requests where user_id = p_user and kind = 'resident' and not (slot = any(slots)); end if;
  for j in select * from jsonb_array_elements(coalesce(p_state->'requests', '[]'::jsonb)) loop
    insert into public.village_requests as o (user_id, kind, slot, state, content, progress, ready_at)
    values (p_user, 'resident', (j->>'slot')::int, j->>'state',
      case when j->>'state' = 'open' then jsonb_build_object('resident', j->>'resident', 'res', j->>'res', 'n', (j->>'n')::bigint,
        'coin', (j->>'coin')::bigint, 'exp', (j->>'exp')::bigint, 'aff', (j->>'aff')::int)
        || case when coalesce(j->>'item', '') <> '' then jsonb_build_object('item', j->>'item') else '{}'::jsonb end else '{}'::jsonb end,
      0, case when j->>'state' = 'open' then null else public._village_at((j->>'readyAt')::bigint) end)
    on conflict (user_id, kind, slot) do update set state = excluded.state, content = excluded.content, progress = 0,
      ready_at = case when excluded.state = 'open' then null else public._village_keep(o.ready_at, (j->>'readyAt')::bigint) end;
  end loop;

  -- 오늘의 할 일: 날이 바뀌었으면(규칙이 새로 정했으면) 셋을 새로, 아니면 진행 · 받음만
  if wipe or pr.daily_day <> (p->>'dailyDay')::int then
    delete from public.village_requests where user_id = p_user and kind = 'daily';
    insert into public.village_requests (user_id, kind, slot, state, content, progress, expires_at)
    select p_user, 'daily', (e->>'slot')::int, case when (e->>'claimed')::boolean then 'claimed' else 'open' end,
      jsonb_build_object('task', e->>'task', 'n', (e->>'n')::int, 'coin', (e->>'coin')::int, 'exp', (e->>'exp')::int), (e->>'progress')::int, t + interval '1 day'
    from jsonb_array_elements(coalesce(p_state->'daily', '[]'::jsonb)) e;
  else
    update public.village_requests q set progress = (e->>'progress')::int, state = case when (e->>'claimed')::boolean then 'claimed' else 'open' end
    from jsonb_array_elements(coalesce(p_state->'daily', '[]'::jsonb)) e
    where q.user_id = p_user and q.kind = 'daily' and q.slot = (e->>'slot')::int;
  end if;

  -- 기념물: 한 번 열린 것은 그대로 → 새 것만 더한다
  insert into public.village_monuments (user_id, monument, unlocked_at)
  select p_user, m, t from jsonb_array_elements_text(coalesce(p_state->'monuments', '[]'::jsonb)) m
  on conflict (user_id, monument) do nothing;

  -- 059 · 099: 관리자 계정(시험용)은 들어올 때마다 엽전과 시아코인을 1만으로
  if coalesce(p_entry, false) and exists (select 1 from public.profiles where id = p_user and is_admin) then
    update public.village_profiles set resources = jsonb_set(resources, '{coin}', '10000'::jsonb) where user_id = p_user;
    perform public._ensure_wallet(p_user);
    update public.wallets set sia_coins = 10000 where user_id = p_user;
  end if;
  return jsonb_build_object('state', public._village_json(p_user, t), 'version', (select version from public.village_profiles where user_id = p_user));
end $$;
revoke all on function public.village_commit(uuid, bigint, bigint, jsonb, text, int, text, boolean) from public, anon, authenticated;
grant execute on function public.village_commit(uuid, bigint, bigint, jsonb, text, int, text, boolean) to service_role;

-- ---------- 2. 서리: 두 마을 읽기 · 저장 (service_role 만: Edge Function village-action 의 seori · seori_look 동작) ----------

-- 서리당하는 마을 읽기: village_load 와 같은 모양 { state, version }. 마을이 없으면 null (새로 만들지 않는다)
create or replace function public.village_load_target(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t timestamptz := public._village_now(); v bigint;
begin
  select version into v from public.village_profiles where user_id = p_user;
  if not found then return null; end if;
  return jsonb_build_object('state', public._village_json(p_user, t), 'version', v);
end $$;
revoke all on function public.village_load_target(uuid) from public, anon, authenticated;
grant execute on function public.village_load_target(uuid) to service_role;

-- 서리 저장: 내 마을(p_state)과 서리당한 마을(p_target_state, 규칙이 같은 시각 p_t 로 바꾼 것)을 한 거래로.
--   두 줄을 user_id 가 작은 쪽부터 잠근다 (서로 서리해도 물리지 않게 — 칭찬과 같다). 두 version 이 읽을 때와 같아야 한다 → 아니면 'conflict'
--   (함수가 두 마을을 다시 읽어 규칙부터 다시 한다). 값 확인(하루 횟수 · 레벨 · 엽전 …)은 규칙이 했다 — 여기서는 저장만.
--   답: 내 마을 상태 + visit(서리당한 마을의 구경 화면)
create or replace function public.village_seori_commit(p_user uuid, p_version bigint, p_t bigint, p_state jsonb, p_target uuid, p_target_version bigint, p_target_state jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare t timestamptz := public._village_at(p_t); v bigint; tv bigint; res jsonb;
begin
  if t is null or p_target is null or p_target_state is null then raise exception 'bad state'; end if;
  if p_target = p_user then raise exception 'self'; end if;
  if p_target < p_user then perform 1 from public.village_profiles where user_id = p_target for update; end if;
  select version into v from public.village_profiles where user_id = p_user for update;
  if not found then raise exception 'need login'; end if;
  select version into tv from public.village_profiles where user_id = p_target for update;
  if not found then raise exception 'no village'; end if;
  if v <> p_version or tv <> p_target_version then raise exception 'conflict'; end if;
  perform public.village_commit(p_target, p_target_version, p_t, p_target_state, 'seori_victim', 0, null, false);
  res := public.village_commit(p_user, p_version, p_t, p_state, 'seori', 0, null, false);
  return res || jsonb_build_object('visit', public._village_visit_json(p_user, p_target, t));
end $$;
revoke all on function public.village_seori_commit(uuid, bigint, bigint, jsonb, uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.village_seori_commit(uuid, bigint, bigint, jsonb, uuid, bigint, jsonb) to service_role;

-- 구경 화면 (148 과 같고 서리 성공 누적 seoriWins · 도감 칸 수 fishDex · 특산품 도감 칸 수 specDex 만 더했다 — 칭호는 화면이 규칙의 SEORI_TITLES · ANGLER_TITLE · MASTER_TITLE 로)
create or replace function public._village_visit_json(p_me uuid, p_user uuid, p_now timestamptz) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'userId', v.user_id, 'nickname', p.nickname, 'name', v.village_name, 'level', v.level, 'prosperity', v.prosperity,
    'landStage', v.land_stage, 'mine', v.user_id = p_me, 'seoriWins', v.seori_wins, 'fishDex', jsonb_array_length(v.fish_dex), 'specDex', jsonb_array_length(v.spec_dex),
    'praised', exists (select 1 from public.village_praises x where x.from_user_id = p_me and x.to_user_id = p_user and x.day = public._village_kst_day(p_now)),
    'praiseLeft', greatest(0, public._village_praise_per_day()
      - (select count(*) from public.village_praises x where x.from_user_id = p_me and x.day = public._village_kst_day(p_now)))::int,
    'buildings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'type', b.type, 'x', b.x, 'y', b.y,
        'level', b.level + case when b.state = 'upgrading' and b.finish_at <= p_now then 1 else 0 end,
        'state', case when b.state = 'building' and b.finish_at > p_now then 'building' else 'done' end, 'dir', b.dir) order by b.created_at, b.id)
      from public.village_buildings b where b.user_id = p_user and b.state <> 'stored'), '[]'::jsonb),
    'residents', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.resident, 'affinity', r.affinity, 'building', r.building_id) order by d.ord)
      from public.village_residents r join public._village_residents() d on d.id = r.resident where r.user_id = p_user), '[]'::jsonb))
  from public.village_profiles v join public.profiles p on p.id = v.user_id where v.user_id = p_user
$$;
revoke all on function public._village_visit_json(uuid, uuid, timestamptz) from public, anon, authenticated;
