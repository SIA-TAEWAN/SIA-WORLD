-- 시아마을 재미 업데이트 '마을 일' (떠돌이 손님 · 요괴 습격 · 주민 이야기 · 서리 지키기 · 주민 탐험 · 마을 축제)
-- 규칙은 supabase/functions/_shared/village/ (fun-data.ts · fun.ts · siege.ts). 여기는 저장 · 권한만:
--   1. village_profiles.fun 한 칸 (모양은 규칙의 cleanFun 이 지킨다) + 그 칸을 더한 _village_json · village_commit (나머지는 163 과 같다)
--   2. 마을 축제: 달마다 모두가 낸 떡 (village_fest_gifts) · 합계 읽기 · 저장

-- ---------- 1. 저장 칸 ----------

alter table public.village_profiles add column if not exists fun jsonb not null default '{}'::jsonb;
alter table public.village_profiles drop constraint if exists village_profiles_fun_ok;
alter table public.village_profiles add constraint village_profiles_fun_ok check (jsonb_typeof(fun) = 'object' and octet_length(fun::text) <= 16000);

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
      'fishN', p.fish_n, 'fishAt', p.fish_at, 'fishDex', p.fish_dex, 'fishCast', p.fish_cast, 'specDex', p.spec_dex, 'fun', p.fun),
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
    fun = case when jsonb_typeof(p->'fun') = 'object' then p->'fun' else fun end,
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

-- ---------- 2. 마을 축제 ----------

-- 한 사람이 그달(202612 꼴, 한국 시간)에 낸 떡. 관리자는 적지 않는다 (모두의 합계에 들지 않게)
create table if not exists public.village_fest_gifts (
  month int not null check (month between 202601 and 999912),
  user_id uuid not null references auth.users (id) on delete cascade,
  n int not null check (n > 0),
  updated_at timestamptz not null default now(),
  primary key (month, user_id)
);
create index if not exists village_fest_gifts_user_idx on public.village_fest_gifts (user_id);
alter table public.village_fest_gifts enable row level security;
revoke all on public.village_fest_gifts from anon, authenticated;

-- 이번 달 · 지난달의 합계와 이번 달에 많이 낸 사람 다섯 (service_role 만: village-action 의 fest_* 동작)
create or replace function public.village_fest_info(p_month int, p_old int) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'now', coalesce((select sum(g.n) from public.village_fest_gifts g where g.month = p_month), 0),
    'old', coalesce((select sum(g.n) from public.village_fest_gifts g where g.month = p_old), 0),
    'people', (select count(*) from public.village_fest_gifts g where g.month = p_month),
    'top', coalesce((select jsonb_agg(jsonb_build_object('nick', t.nickname, 'n', t.n) order by t.n desc, t.updated_at)
      from (select r.nickname, g.n, g.updated_at from public.village_fest_gifts g join public.rank_profiles r on r.id = g.user_id
            where g.month = p_month order by g.n desc, g.updated_at limit 5) t), '[]'::jsonb));
$$;
revoke all on function public.village_fest_info(int, int) from public, anon, authenticated;
grant execute on function public.village_fest_info(int, int) to service_role;

-- 떡 내기: 내 마을 저장(village_commit — version 이 다르면 'conflict')과 모두의 합계를 한 거래로
create or replace function public.village_fest_commit(p_user uuid, p_version bigint, p_t bigint, p_state jsonb, p_month int, p_n int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare res jsonb;
begin
  if p_n is null or p_n < 1 then raise exception 'bad state'; end if;
  res := public.village_commit(p_user, p_version, p_t, p_state, 'fest_give', 0, null, false);
  insert into public.village_fest_gifts as g (month, user_id, n)
  select p_month, p_user, p_n where exists (select 1 from public.rank_profiles r where r.id = p_user)
  on conflict (month, user_id) do update set n = g.n + excluded.n, updated_at = now();
  return res;
end $$;
revoke all on function public.village_fest_commit(uuid, bigint, bigint, jsonb, int, int) from public, anon, authenticated;
grant execute on function public.village_fest_commit(uuid, bigint, bigint, jsonb, int, int) to service_role;
