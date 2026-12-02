-- 148: 시아마을 — 규칙 한 벌 전환 2단계: 예전 RPC 와 SQL 규칙을 지운다 (138 의 다음 단계)
--
-- 138 부터 마을의 모든 동작은 Edge Function village-action(_shared/village/action.ts, village_load / village_commit)이 한다.
-- 예전 RPC(village_build … 047 ~ 131)는 138 전에 열린 탭을 위해 남겨 두었던 것이라 이제 지운다 (village_praise 만 아래 3. 에서 거절만 하는 껍데기로 남긴다).
-- 칭찬(village_praise)도 주는 쪽 마을을 SQL 규칙(_village_settle · _village_refresh)으로 마무리했으므로 village-action 으로 옮긴다:
--   함수가 내 마을을 읽고(village_load) 규칙(praiseGive: 마무리 · 'self' · 'already praised' · 'praise limit' · 엽전 +)을 돌린 뒤
--   village_praise_commit(아래)으로 저장한다. SQL 은 받는 쪽 기록만 한다 — 칭찬 줄(하루 한 마을 한 번 · 하루 _village_praise_per_day 번),
--   받은 칭찬 수 + 1, 번영도 + p_points(규칙의 praise_points — 번영도 = … + 받은 칭찬 × praise_points 이고, 저장된 번영도는 늘 규칙이 센 값이라
--   더하기만 하면 된다. 받는 쪽 마을을 규칙으로 마무리하지 않는 것은 예전과 같다), 받는 쪽 version + 1 (그 사람의 village-action 이 다시 읽게).
--   답은 예전 village_praise 와 같다: 내 마을 상태 + visit(받는 쪽 구경 화면).
-- 남는 것 (저장 · 권한 · 돈 · 읽기):
--   village_load · village_commit · village_praise_commit (service_role 만) · village_visit · village_praise_inbox · village_praise_seen (로그인한 사람)
--   _village_json · _village_visit_json · _village_game_stats · _village_monument_defs(어느 기념물이 아직 안 열렸나 · 순서) · _village_residents(순서)
--   _village_admin · _village_cat_owned · _village_ms · _village_at · _village_keep · _village_now · _village_kst_day · _cat_progress_village(071 고양이)
--   표 · 랭킹 뷰(village_ranking · village_admin_villages)는 그대로. 규칙을 셈하던 표는 모두 함수(values)였으므로 지울 표는 없다.

-- ---------- 1. 하루에 칭찬할 수 있는 수 (_village_const 대신. balance.ts 의 CONST.praise_per_day 와 같다 — tests/sql.test.ts) ----------
create or replace function public._village_praise_per_day() returns int
language sql immutable as $$ select 5 $$;
revoke all on function public._village_praise_per_day() from public, anon, authenticated;

-- 131 과 같고 _village_const('praise_per_day') 만 _village_praise_per_day() 로
create or replace function public._village_visit_json(p_me uuid, p_user uuid, p_now timestamptz) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'userId', v.user_id, 'nickname', p.nickname, 'name', v.village_name, 'level', v.level, 'prosperity', v.prosperity,
    'landStage', v.land_stage, 'mine', v.user_id = p_me,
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

-- ---------- 2. 칭찬 저장 (service_role 만: Edge Function village-action 의 praise 동작) ----------
--   p_user · p_version · p_t · p_state  village_commit 과 같다 (규칙이 praiseGive 로 만든 내 마을)
--   p_target  칭찬받는 마을 (사용자 id)
--   p_points  받는 쪽 번영도에 더할 값 (규칙의 CONST.praise_points)
-- 두 마을 줄은 user_id 가 작은 쪽부터 잠근다 (서로 칭찬해도 물리지 않게 — 052 와 같다). 거절 글자도 052 와 같다.
create or replace function public.village_praise_commit(p_user uuid, p_version bigint, p_t bigint, p_state jsonb, p_target uuid, p_points int)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare t timestamptz := public._village_at(p_t); today int; v bigint; res jsonb;
begin
  if t is null or p_points is null or p_points < 0 then raise exception 'bad state'; end if;
  if p_target = p_user then raise exception 'self'; end if;
  if p_target is not null and p_target < p_user then perform 1 from public.village_profiles where user_id = p_target for update; end if;
  select version into v from public.village_profiles where user_id = p_user for update;
  if not found then raise exception 'need login'; end if;
  if v <> p_version then raise exception 'conflict'; end if;
  perform 1 from public.village_profiles where user_id = p_target for update;
  if not found then raise exception 'no village'; end if;
  today := public._village_kst_day(t);
  if exists (select 1 from public.village_praises x where x.from_user_id = p_user and x.to_user_id = p_target and x.day = today) then raise exception 'already praised'; end if;
  if (select count(*) from public.village_praises x where x.from_user_id = p_user and x.day = today) >= public._village_praise_per_day() then raise exception 'praise limit'; end if;
  insert into public.village_praises (from_user_id, to_user_id, day, created_at) values (p_user, p_target, today, t);
  -- 번영도가 바뀔 때만 달성 시각을 고친다 (규칙의 refresh 와 같다: 같은 번영도는 먼저 달성한 사람이 위)
  update public.village_profiles set praise_count = praise_count + 1, prosperity = prosperity + p_points,
    prosperity_at = case when p_points > 0 then t else prosperity_at end, updated_at = now(), version = version + 1
  where user_id = p_target;
  -- 내 마을 (엽전 + · 마무리된 상태). 오늘 칭찬한 마을(praised)은 위의 village_praises 줄에서 읽힌다
  res := public.village_commit(p_user, p_version, p_t, p_state, 'praise', 0, null, false);
  return res || jsonb_build_object('visit', public._village_visit_json(p_user, p_target, t));
end $$;
revoke all on function public.village_praise_commit(uuid, bigint, bigint, jsonb, uuid, int) from public, anon, authenticated;
grant execute on function public.village_praise_commit(uuid, bigint, bigint, jsonb, uuid, int) to service_role;

-- ---------- 3. 예전 RPC (화면이 부르던 것, 138 전의 탭) ----------
drop function if exists public.village_state();
drop function if exists public.village_state(boolean);
drop function if exists public.village_build(text, int, int);
drop function if exists public.village_move(uuid, int, int);
drop function if exists public.village_harvest(uuid[]);
drop function if exists public.village_upgrade(uuid);
drop function if exists public.village_claim_goal();
drop function if exists public.village_craft(uuid, int);
drop function if exists public.village_sell(text, int);
drop function if exists public.village_store(uuid);
drop function if exists public.village_place(uuid, int, int);
drop function if exists public.village_turn(uuid, int);
drop function if exists public.village_expand();
drop function if exists public.village_feast();
drop function if exists public.village_assign(text, uuid);
drop function if exists public.village_request_done(int);
drop function if exists public.village_request_skip(int);
drop function if exists public.village_daily_claim(int);
drop function if exists public.village_rename(text);
drop function if exists public.village_monuments();
drop function if exists public.village_admin_set_state(jsonb);

-- 칭찬만은 지우지 않고 막아 둔다: 지금 열려 있는 138 ~ 147 의 화면은 칭찬을 아직 rpc('village_praise') 로 부른다.
-- 함수가 없으면 404 → 화면은 '서버에 연결하지 못했어요' 를 띄우고 마을을 다시 읽는다. 대신 P0001(raise exception)로 거절하면
-- 그 화면은 글자를 ApiError 로 받아 문구표(village.ts 의 reason)에 없는 글자라 '지금은 할 수 없어요' 를 띄운다 (통신 문제로 보이지 않는다).
-- 새 화면(148 뒤)은 이 함수를 부르지 않는다. 배포마다 뜨는 '새 버전이 있어요' 배너(shared/pwa.js)로 새로 고치면 칭찬은 village-action 으로 된다.
-- 다음 마이그레이션에서 지운다 (그때까지 쓰지 않는다).
create or replace function public.village_praise(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  raise exception '새 버전이 있어요. 새로고침해 주세요';
end $$;
revoke all on function public.village_praise(uuid) from public, anon;
grant execute on function public.village_praise(uuid) to authenticated;

-- ---------- 4. SQL 규칙 (예전 RPC 만 쓰던 도구 · 상수 · 표) ----------
drop function if exists public._village_profile_row(uuid);
drop function if exists public._village_state_json(uuid, timestamptz);
drop function if exists public._village_settle(uuid, timestamptz);
drop function if exists public._village_refresh(uuid, timestamptz);
drop function if exists public._village_prosperity(uuid);
drop function if exists public._village_monument_sync(uuid, timestamptz);
drop function if exists public._village_collect(uuid, uuid, timestamptz, bigint);
drop function if exists public._village_collect(uuid, uuid, timestamptz, bigint, int);
drop function if exists public._village_units(uuid, uuid, timestamptz);
drop function if exists public._village_bank(uuid, uuid, timestamptz);
drop function if exists public._village_bank_all(uuid, timestamptz);
drop function if exists public._village_acc_start(bigint, timestamptz, timestamptz);
drop function if exists public._village_add(uuid, text, bigint);
drop function if exists public._village_add_exp(uuid, bigint);
drop function if exists public._village_spend(uuid, bigint, bigint, bigint, bigint);
drop function if exists public._village_pay(uuid, bigint, bigint);
drop function if exists public._village_res(uuid, text);
drop function if exists public._village_res_pct(uuid, text);
drop function if exists public._village_rate_pct(uuid, uuid);
drop function if exists public._village_cap(uuid);
drop function if exists public._village_cap_sec(uuid);
drop function if exists public._village_time_cut(uuid, int);
drop function if exists public._village_market_limit(uuid);
drop function if exists public._village_pavilion_range(uuid);
drop function if exists public._village_workplace(uuid, text);
drop function if exists public._village_aff_level(int);
drop function if exists public._village_hall_level(uuid);
drop function if exists public._village_slot_free(uuid);
drop function if exists public._village_place_error(uuid, text, int, int, uuid);
drop function if exists public._village_progress(uuid, text, text, bigint);
drop function if exists public._village_goal_have(uuid);
drop function if exists public._village_price_pct(int, int);
drop function if exists public._village_mix(bigint, int);
drop function if exists public._village_jnum(jsonb, bigint, bigint, bigint);
drop function if exists public._village_types();
drop function if exists public._village_goals();
drop function if exists public._village_recipes();
drop function if exists public._village_prices();
drop function if exists public._village_asks();
drop function if exists public._village_tasks();
drop function if exists public._village_table(text);
drop function if exists public._village_const(text);
