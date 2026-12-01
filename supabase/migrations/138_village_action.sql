-- 138: 시아마을 — 규칙을 한 벌로 (Edge Function village-action). 137(시아집사)과 같은 방식이다.
--
-- 지금까지 마을의 규칙은 두 벌이었다: 화면 · 테스트 모드의 TypeScript 규칙과 이 폴더의 PL/pgSQL RPC(village_build … 047 ~ 131).
-- 이제 규칙은 supabase/functions/_shared/village/rules.ts 하나이고, 서버에서는 Edge Function village-action 이 그것을 서버 시각으로 돌린다:
--   1) village_load(user, stats)   → { state(_village_json 과 같은 모양), version, stats(기념물 조건 — state · monuments 동작일 때만) }
--   2) 함수가 규칙(action.ts 의 runAction)으로 새 상태를 만든다 (거절은 규칙의 글자 그대로, 새 건물 id 는 함수가 만든 uuid)
--   3) village_commit(user, version, t, state, action, spend, spend_ref, entry) → { state, version }
--        version 이 그사이 바뀌었으면 'conflict' (함수가 처음부터 다시 한다 — 낙관적 잠금, 137 nyang_commit 과 같다)
--        규칙 밖의 일만 여기서 한다: 시아코인 쓰기(_spend_sia_coin — 특별 건물 'special:<종류>' · 땅 'land:<단계>', 예전 RPC 와 같은 기록 번호) ·
--        마지막 접속 시각(last_seen_at, state 동작) · 관리자 계정의 엽전 · 시아코인 1만 맞추기(들어올 때, 059 · 099 와 같다)
-- 두 함수는 service_role(Edge Function)만 부른다.
-- SQL 에 그대로 남는 것 (규칙이 아니라 읽기 · 다른 사람과 얽힌 것):
--   village_visit · village_praise_inbox · village_praise_seen · 랭킹 뷰(village_ranking · village_admin_villages) — 읽기 / 내 표시만
--   village_praise — 두 사람의 마을 줄을 함께 잠그고 받는 쪽의 칭찬 수 · 번영도를 바꾼다 (아래에서 다시 정의: 받는 쪽 version 도 올린다)
--   buy_character('village', 'cat') — 모든 게임이 같이 쓰는 071 (마을 표는 건드리지 않는다. 다음 읽기에서 고양이가 이사 온다)
--
-- 예전 RPC(village_build …)는 이미 열려 있는 옛 화면을 위해 잠시 그대로 둔다 (다음 마이그레이션에서 지운다).
-- 옛 RPC 가 바꾼 것을 새 길이 덮어쓰지 않도록, 옛 RPC 가 모두 거치는 _village_profile_row 가 version 을 올린다.
-- 시각: 새 길은 ms 단위(_village_now). 저장할 때 바뀌지 않은 시각 칸은 그대로 둔다(_village_keep — 예전 RPC 가 쓴 µs 를 지우지 않게).

alter table public.village_profiles add column if not exists version bigint not null default 0 check (version >= 0);

-- ---------- 1. 도구 ----------

-- 서버 시각 (ms 로 자른 것). PGlite 검사(games/village/scripts/pg-action-check.ts)는 이 함수를 설정 값으로 바꿔 시각을 정한다
create or replace function public._village_now() returns timestamptz
language sql volatile as $$ select date_trunc('milliseconds', clock_timestamp()) $$;
revoke all on function public._village_now() from public, anon, authenticated;

-- ms → 시각 (_village_ms 의 반대)
create or replace function public._village_at(p_ms bigint) returns timestamptz
language sql immutable as $$ select case when p_ms is null then null else 'epoch'::timestamptz + p_ms * interval '1 millisecond' end $$;
revoke all on function public._village_at(bigint) from public, anon, authenticated;

-- 저장할 시각: ms 가 지금 칸과 같으면 지금 칸 그대로 (µs 까지), 아니면 새 시각. ms 가 null 이면 null
create or replace function public._village_keep(p_old timestamptz, p_ms bigint) returns timestamptz
language sql immutable as $$
  select case when p_ms is null then null when p_old is not null and public._village_ms(p_old) = p_ms then p_old else public._village_at(p_ms) end
$$;
revoke all on function public._village_keep(timestamptz, bigint) from public, anon, authenticated;

-- 047 의 _village_profile_row 그대로 + version 을 올린다 (예전 RPC 는 모두 이 함수로 내 마을 줄을 잠근다)
create or replace function public._village_profile_row(p_user uuid) returns public.village_profiles
language plpgsql security definer set search_path = public as $$
declare r public.village_profiles; n int;
begin
  insert into public.village_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  get diagnostics n = row_count;
  update public.village_profiles set version = version + 1 where user_id = p_user returning * into r;
  if n = 1 then
    insert into public.village_buildings (user_id, type, x, y, state) values (p_user, 'hall', 9, 9, 'done');
  end if;
  return r;
end $$;
revoke all on function public._village_profile_row(uuid) from public, anon, authenticated;

-- 화면에 보내는 마을 모양 (131 의 _village_state_json 에서 번영도 다시 세기만 뺀 것. 새 길은 번영도를 규칙이 센다)
create or replace function public._village_json(p_user uuid, p_now timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb;
begin
  select jsonb_build_object(
    'now', public._village_ms(p_now),
    'admin', public._village_admin(p_user),
    'sia', coalesce((select w.sia_coins from public.wallets w where w.user_id = p_user), 0),
    'catOwned', public._village_cat_owned(p_user),
    'profile', jsonb_build_object(
      'name', p.village_name, 'level', p.level, 'exp', p.exp,
      'resources', jsonb_build_object('special', 0) || p.resources, 'landStage', p.land_stage,
      'prosperity', p.prosperity, 'prosperityAt', public._village_ms(p.prosperity_at), 'praiseCount', p.praise_count,
      'praised', coalesce((select jsonb_agg(x.to_user_id order by x.created_at, x.to_user_id) from public.village_praises x
                           where x.from_user_id = p_user and x.day = public._village_kst_day(p_now)), '[]'::jsonb),
      'goal', p.goal, 'goalProgress', p.goal_progress,
      'marketDay', p.market_day, 'marketSold', p.market_sold,
      'feastFrom', coalesce(public._village_ms(p.feast_from), 0), 'feastUntil', coalesce(public._village_ms(p.feast_until), 0), 'feastPct', p.feast_pct,
      'reqSeq', p.req_seq, 'dailyDay', p.daily_day, 'dailyBonusDay', p.daily_bonus_day, 'roosterDay', p.rooster_day),
    'buildings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'type', b.type, 'level', b.level, 'x', coalesce(b.x, 0), 'y', coalesce(b.y, 0), 'state', b.state,
        'finishAt', public._village_ms(b.finish_at), 'startAt', public._village_ms(b.started_at),
        'collectedAt', public._village_ms(b.last_collected_at), 'jobN', b.job_n, 'banked', b.banked,
        'accFrom', case when b.banked > 0 then coalesce(public._village_ms(b.acc_from), 0) else 0 end, 'dir', b.dir) order by b.created_at, b.id)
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

-- 예전 RPC 의 답 (131 과 같다: 번영도를 다시 센 뒤 _village_json)
create or replace function public._village_state_json(p_user uuid, p_now timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._village_refresh(p_user, p_now);
  return public._village_json(p_user, p_now);
end $$;
revoke all on function public._village_state_json(uuid, timestamptz) from public, anon, authenticated;

-- ---------- 2. 새 길: 읽기 · 저장 (service_role 만) ----------

-- 읽기: 처음이면 마을 줄 · 마을 회관을 만든다 (_village_profile_row 와 같다 — 시각만 서버 시각 t 로). 규칙은 이 t 로 돈다.
--   p_stats: 다른 게임의 기록(기념물 조건)도 읽을까 — 'always' 늘 ([기념물] 화면 monuments 동작), 'locked' 아직 안 열린 기념물이 있을 때만
--            (state 동작 — 예전 _village_monument_sync 와 같이, 다 열렸으면 다른 게임의 표를 읽지 않는다), 그 밖은 읽지 않는다
create or replace function public.village_load(p_user uuid, p_stats text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t timestamptz := public._village_now(); n int; v bigint;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'need login'; end if;
  insert into public.village_profiles (user_id, prosperity_at, last_seen_at, created_at, updated_at) values (p_user, t, t, t, t)
  on conflict (user_id) do nothing;
  get diagnostics n = row_count;
  if n = 1 then
    insert into public.village_buildings (user_id, type, x, y, state, last_collected_at, created_at) values (p_user, 'hall', 9, 9, 'done', t, t);
  end if;
  select version into v from public.village_profiles where user_id = p_user;
  return jsonb_build_object('state', public._village_json(p_user, t), 'version', v,
    'stats', case when p_stats = 'always' or (p_stats = 'locked' and exists (select 1 from public._village_monument_defs() x
                 where not exists (select 1 from public.village_monuments m where m.user_id = p_user and m.monument = x.monument)))
      then public._village_game_stats(p_user) end);
end $$;
revoke all on function public.village_load(uuid, text) from public, anon, authenticated;
grant execute on function public.village_load(uuid, text) to service_role;

-- 저장: 규칙이 만든 상태를 표에 쓴다. 값 확인은 규칙이 이미 했다 (표의 check 제약 · 외래 키가 마지막 그물)
--   p_t        규칙이 돈 서버 시각 (ms, village_load 의 now)
--   p_action   동작 이름 — 'state' 면 마지막 접속 시각, 'admin_set_state'(전시 마을) 면 상태에 없는 건물 · 주민 · 부탁 칸을 지운다
--              (규칙이 줄을 지우는 것은 전시 마을뿐이다. 다른 동작에서는 상태에서 빠진 줄도 그대로 둔다)
--   p_spend · p_spend_ref  쓴 시아코인과 기록 번호 → _spend_sia_coin('village', ref) (예전 village_build · village_expand 와 같다)
--   p_entry    게임에 들어올 때(state(true)) — 관리자 계정이면 엽전 · 시아코인을 1만으로 (059 · 099)
-- 받은 칭찬 수(praise_count) · 칭찬 본 시각은 칭찬 RPC 만 바꾼다 (규칙은 바꾸지 않는다)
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
    resources = jsonb_build_object('rice', (p#>>'{resources,rice}')::bigint, 'wood', (p#>>'{resources,wood}')::bigint, 'stone', (p#>>'{resources,stone}')::bigint,
      'cake', (p#>>'{resources,cake}')::bigint, 'coin', (p#>>'{resources,coin}')::bigint, 'special', coalesce((p#>>'{resources,special}')::bigint, 0)),
    land_stage = (p->>'landStage')::int, prosperity = (p->>'prosperity')::int, prosperity_at = public._village_keep(prosperity_at, (p->>'prosperityAt')::bigint),
    goal = (p->>'goal')::int, goal_progress = (p->>'goalProgress')::int, market_day = (p->>'marketDay')::int, market_sold = (p->>'marketSold')::int,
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
    insert into public.village_buildings as o (id, user_id, type, level, x, y, state, started_at, finish_at, last_collected_at, job_n, banked, acc_from, dir, created_at)
    values ((j->>'id')::uuid, p_user, j->>'type', (j->>'level')::int,
      case when st = 'stored' then null else (j->>'x')::int end, case when st = 'stored' then null else (j->>'y')::int end, st,
      public._village_at((j->>'startAt')::bigint), public._village_at((j->>'finishAt')::bigint), public._village_at((j->>'collectedAt')::bigint),
      coalesce((j->>'jobN')::int, 0), coalesce((j->>'banked')::bigint, 0),
      case when coalesce((j->>'banked')::bigint, 0) > 0 then public._village_at(nullif((j->>'accFrom')::bigint, 0)) end,
      coalesce((j->>'dir')::smallint, 0), base + make_interval(secs => i::double precision / 1000000))
    on conflict (id) do update set
      level = excluded.level, x = excluded.x, y = excluded.y, state = excluded.state,
      started_at = public._village_keep(o.started_at, (j->>'startAt')::bigint), finish_at = public._village_keep(o.finish_at, (j->>'finishAt')::bigint),
      last_collected_at = public._village_keep(o.last_collected_at, (j->>'collectedAt')::bigint),
      job_n = excluded.job_n, banked = excluded.banked,
      acc_from = case when excluded.banked > 0 then public._village_keep(o.acc_from, nullif((j->>'accFrom')::bigint, 0)) end,
      dir = excluded.dir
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

  -- 주민 부탁 칸 (셋): 열린 부탁은 내용, 기다리는 칸은 새 부탁이 오는 시각
  select coalesce(array_agg((e->>'slot')::int), '{}') into slots from jsonb_array_elements(coalesce(p_state->'requests', '[]'::jsonb)) e;
  if wipe then delete from public.village_requests where user_id = p_user and kind = 'resident' and not (slot = any(slots)); end if;
  for j in select * from jsonb_array_elements(coalesce(p_state->'requests', '[]'::jsonb)) loop
    insert into public.village_requests as o (user_id, kind, slot, state, content, progress, ready_at)
    values (p_user, 'resident', (j->>'slot')::int, j->>'state',
      case when j->>'state' = 'open' then jsonb_build_object('resident', j->>'resident', 'res', j->>'res', 'n', (j->>'n')::bigint,
        'coin', (j->>'coin')::bigint, 'exp', (j->>'exp')::bigint, 'aff', (j->>'aff')::int) else '{}'::jsonb end,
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

-- ---------- 3. 칭찬 (SQL 그대로): 받는 쪽 마을의 version 도 올린다 ----------

-- 052 와 같고, 받는 쪽 마을의 version 을 올린다 — 그 사람의 village-action 이 읽은 뒤 칭찬이 들어오면 저장이 'conflict' 로 다시 읽게 (칭찬 수 · 번영도)
create or replace function public.village_praise(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t timestamptz; today int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- 두 마을 줄을 잠근다: user_id 가 작은 쪽부터 (서로 칭찬해도 물리지 않게)
  if p_user is not null and p_user < me then perform 1 from public.village_profiles where user_id = p_user for update; end if;
  perform public._village_profile_row(me);
  t := clock_timestamp();
  perform public._village_settle(me, t);
  if p_user = me then raise exception 'self'; end if;
  perform 1 from public.village_profiles where user_id = p_user for update;
  if not found then raise exception 'no village'; end if;
  today := public._village_kst_day(t);
  if exists (select 1 from public.village_praises x where x.from_user_id = me and x.to_user_id = p_user and x.day = today) then raise exception 'already praised'; end if;
  if (select count(*) from public.village_praises x where x.from_user_id = me and x.day = today) >= public._village_const('praise_per_day') then raise exception 'praise limit'; end if;
  insert into public.village_praises (from_user_id, to_user_id, day, created_at) values (me, p_user, today, t);
  update public.village_profiles set praise_count = praise_count + 1, version = version + 1 where user_id = p_user;
  perform public._village_refresh(p_user, t);
  perform public._village_add(me, 'coin', public._village_const('praise_coin')::bigint);
  return public._village_state_json(me, t) || jsonb_build_object('visit', public._village_visit_json(me, p_user, t));
end $$;
revoke all on function public.village_praise(uuid) from public, anon;
grant execute on function public.village_praise(uuid) to authenticated;
