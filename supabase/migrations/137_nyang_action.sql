-- 137: 시아집사 — 규칙을 한 벌로 (Edge Function nyang-action)
--
-- 지금까지 집사의 규칙은 두 벌이었다: 화면 · 로컬 모드의 games/nyang 규칙(TypeScript)과 이 폴더의 PL/pgSQL RPC(nyang_feed …).
-- 이제 규칙은 supabase/functions/_shared/nyang/rules.ts 하나이고, 서버에서는 Edge Function nyang-action 이 그것을 서버 시각으로 돌린다:
--   1) nyang_load(user)                        → { state(_nyang_json 과 같은 모양), version }
--   2) 함수가 규칙(action.ts 의 runAction)으로 새 상태를 만든다 (거절은 규칙의 글자 그대로)
--   3) nyang_commit(user, version, t, state, spend, entry) → { state, version }
--        version 이 그사이 바뀌었으면 'conflict' (함수가 처음부터 다시 한다 — 낙관적 잠금, 카드 게임 game_decks.version 과 같은 방식)
--        규칙 밖의 일만 여기서 한다: 시아코인 쓰기(_spend_sia_coin, 상점) · 못 받은 시아코인 주기(_nyang_pay) ·
--        집사 랭킹 시각(love_at) · 관리자 계정의 엽전 · 시아코인 1만 맞추기(들어올 때, 126 과 같다)
-- 두 함수는 service_role(Edge Function)만 부른다. 이웃집 구경 · 칭찬(135) · 집사 랭킹 뷰는 그대로 SQL 이다 (규칙이 아니라 읽기).
--
-- 예전 RPC(nyang_feed …)는 이미 열려 있는 옛 화면을 위해 잠시 그대로 둔다 (다음 마이그레이션에서 지운다).
-- 옛 RPC 가 바꾼 것을 새 길이 덮어쓰지 않도록, 옛 RPC 가 모두 거치는 _nyang_me 가 version 을 올린다.

alter table public.nyang_profiles add column if not exists version bigint not null default 0 check (version >= 0);

-- 123 의 _nyang_me 그대로 + 줄을 잠그면서 version 을 올린다 (예전에는 select … for update)
create or replace function public._nyang_me() returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  insert into public.nyang_profiles (user_id) values (me) on conflict (user_id) do nothing;
  update public.nyang_profiles set version = version + 1 where user_id = me;
  return me;
end $$;
revoke all on function public._nyang_me() from public, anon, authenticated;

-- 읽기: 처음이면 프로필 줄 · 지갑을 만든다 (_nyang_me 와 같다). 시각은 서버 시각 (규칙은 이 t 로 돈다)
create or replace function public.nyang_load(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t bigint := public._nyang_now(); v bigint;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'need login'; end if;
  perform public._ensure_wallet(p_user);
  insert into public.nyang_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select version into v from public.nyang_profiles where user_id = p_user;
  return jsonb_build_object('state', public._nyang_json(p_user, t), 'version', v);
end $$;
revoke all on function public.nyang_load(uuid) from public, anon, authenticated;
grant execute on function public.nyang_load(uuid) to service_role;

-- 저장: 규칙이 만든 상태를 표에 쓴다. 값 확인은 규칙이 이미 했다 (표의 check 제약이 마지막 그물)
--   p_spend: 이번 동작으로 쓴 시아코인 (상점) → _spend_sia_coin('nyang', 'buy:<새 buySeq>') — 예전 nyang_buy 와 같은 기록 번호
--   p_entry: 게임에 들어올 때(state(true)) — 관리자 계정이면 엽전 · 시아코인을 1만으로 (126)
create or replace function public.nyang_commit(p_user uuid, p_version bigint, p_t bigint, p_state jsonb, p_spend int, p_entry boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr public.nyang_profiles; p jsonb := p_state->'profile'; c jsonb; x jsonb; slots int[]; ids int[];
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'bad state'; end if;
  select * into pr from public.nyang_profiles where user_id = p_user for update;
  if not found then raise exception 'need login'; end if;
  if pr.version <> p_version then raise exception 'conflict'; end if;

  if coalesce(p_spend, 0) > 0 then
    perform public._spend_sia_coin(p_user, p_spend, 'nyang', 'buy:' || (p->>'buySeq'));
  end if;

  -- 시아코인 받은 수(sia_paid)는 _nyang_pay 만 바꾼다 · 지갑(sia)은 위 · 아래 SQL 만
  update public.nyang_profiles set
    coins = (p->>'coins')::bigint, items = coalesce(p->'items', '{}'::jsonb), furniture = coalesce(p->'furniture', '[]'::jsonb),
    layout = coalesce(p->'layout', '{}'::jsonb), attic = coalesce(p->'attic', '{}'::jsonb),
    seq = (p->>'seq')::int, visit_at = (p->>'visitAt')::bigint, bonus_day = (p->>'bonusDay')::int, care_days = (p->>'careDays')::int,
    sia_day = (p->>'siaDay')::int, sia_today = (p->>'siaToday')::int, sia_due = (p->>'siaDue')::int,
    pseq = (p->>'pseq')::int, pots = (p->>'pots')::smallint, buy_seq = (p->>'buySeq')::int, photo_seq = (p->>'photoSeq')::int,
    version = version + 1
  where user_id = p_user;

  -- 고양이: 떠나거나 지워지지 않는다 → 있는 줄만 고치고 새 줄(입양)만 더한다. love_at 은 친밀도가 오를 때만 (예전 _nyang_save 와 같다)
  for c in select * from jsonb_array_elements(coalesce(p_state->'cats', '[]'::jsonb)) loop
    insert into public.nyang_cats as o (user_id, slot, name, color, pattern, personality, adopted_at, calc_at, fed_at, fed_amount, water_at,
      poop_base, poop_at, mood_val, mood_at, love, love_at, sick_at, cure_at, well_at, pet_day, pet_love, pet_at, play_at, play_toy, play_day,
      play_love, brush_day, churu_day, churu_n, present_at, present, seen, treat_day, treat_n, nip_at)
    values (p_user, (c->>'slot')::smallint, c->>'name', c->>'color', c->>'pattern', c->>'personality', (c->>'adoptedAt')::bigint, (c->>'calcAt')::bigint,
      (c->>'fedAt')::bigint, (c->>'fedAmount')::int, (c->>'waterAt')::bigint, (c->>'poopBase')::int, (c->>'poopAt')::bigint, (c->>'moodVal')::int,
      (c->>'moodAt')::bigint, (c->>'love')::bigint, null, (c->>'sickAt')::bigint, (c->>'cureAt')::bigint, (c->>'wellAt')::bigint,
      (c->>'petDay')::int, (c->>'petLove')::int, (c->>'petAt')::bigint, (c->>'playAt')::bigint, c->>'playToy', (c->>'playDay')::int,
      (c->>'playLove')::int, (c->>'brushDay')::int, (c->>'churuDay')::int, (c->>'churuN')::int, (c->>'presentAt')::bigint,
      nullif(c->'present', 'null'::jsonb), coalesce(c->'seen', '[]'::jsonb), (c->>'treatDay')::int, (c->>'treatN')::int, (c->>'nipAt')::bigint)
    on conflict (user_id, slot) do update set
      name = excluded.name, color = excluded.color, pattern = excluded.pattern, personality = excluded.personality,
      calc_at = excluded.calc_at, fed_at = excluded.fed_at, fed_amount = excluded.fed_amount, water_at = excluded.water_at,
      poop_base = excluded.poop_base, poop_at = excluded.poop_at, mood_val = excluded.mood_val, mood_at = excluded.mood_at,
      love = excluded.love, love_at = case when excluded.love > o.love then public._nyang_now() else o.love_at end,
      sick_at = excluded.sick_at, cure_at = excluded.cure_at, well_at = excluded.well_at,
      pet_day = excluded.pet_day, pet_love = excluded.pet_love, pet_at = excluded.pet_at,
      play_at = excluded.play_at, play_toy = excluded.play_toy, play_day = excluded.play_day, play_love = excluded.play_love,
      brush_day = excluded.brush_day, churu_day = excluded.churu_day, churu_n = excluded.churu_n,
      present_at = excluded.present_at, present = excluded.present, seen = excluded.seen,
      treat_day = excluded.treat_day, treat_n = excluded.treat_n, nip_at = excluded.nip_at;
  end loop;

  -- 화분: 심은 화분만 줄이 있다 (수확하면 지운다)
  select coalesce(array_agg((e->>'slot')::int), '{}') into slots from jsonb_array_elements(coalesce(p_state->'pots', '[]'::jsonb)) e;
  delete from public.nyang_pots where user_id = p_user and not (slot = any(slots));
  for x in select * from jsonb_array_elements(coalesce(p_state->'pots', '[]'::jsonb)) loop
    insert into public.nyang_pots as o (user_id, slot, plant, planted_at, grown, water_at)
    values (p_user, (x->>'slot')::smallint, x->>'plant', (x->>'plantedAt')::bigint, (x->>'grown')::int, (x->>'waterAt')::bigint)
    on conflict (user_id, slot) do update set plant = excluded.plant, planted_at = excluded.planted_at, grown = excluded.grown, water_at = excluded.water_at;
  end loop;

  -- 앨범: 사진은 고치지 않는다 → 지운 것만 빼고 새 것만 더한다
  select coalesce(array_agg((e->>'id')::int), '{}') into ids from jsonb_array_elements(coalesce(p_state->'album', '[]'::jsonb)) e;
  delete from public.nyang_album where user_id = p_user and not (id = any(ids));
  for x in select * from jsonb_array_elements(coalesce(p_state->'album', '[]'::jsonb)) loop
    insert into public.nyang_album (user_id, id, slot, name, color, behavior, pose, face, mate_slot, mate_color, mate_pose, shot_at)
    values (p_user, (x->>'id')::int, (x->>'slot')::smallint, x->>'name', x->>'color', x->>'behavior', x->>'pose', (x->>'face')::smallint,
      (x#>>'{mate,slot}')::smallint, x#>>'{mate,color}', x#>>'{mate,pose}', (x->>'at')::bigint)
    on conflict (user_id, id) do nothing;
  end loop;

  perform public._nyang_pay(p_user);
  -- 126: 관리자 계정(시험용)은 들어올 때마다 엽전과 시아코인을 1만으로 — 밀린 시아코인을 준 뒤에
  if p_entry and exists (select 1 from public.profiles where id = p_user and is_admin) then
    update public.nyang_profiles set coins = 10000 where user_id = p_user;
    update public.wallets set sia_coins = 10000 where user_id = p_user;
  end if;
  return jsonb_build_object('state', public._nyang_json(p_user, p_t), 'version', (select version from public.nyang_profiles where user_id = p_user));
end $$;
revoke all on function public.nyang_commit(uuid, bigint, bigint, jsonb, int, boolean) from public, anon, authenticated;
grant execute on function public.nyang_commit(uuid, bigint, bigint, jsonb, int, boolean) to service_role;
