-- 시아집사 — 고양이 놓아주기 (규칙: supabase/functions/_shared/nyang/rules.ts 의 release)
--
-- 놓아주기는 고양이 한 마리를 보호소로 돌려보내고, 남은 고양이의 자리(slot)를 1 부터 다시 매긴다.
-- 규칙은 Edge Function nyang-action 이 돌리고, SQL 은 저장만 한다. 그런데 137 의 nyang_commit 은
--   · 고양이 줄을 지우지 않았고 (고양이는 떠나지 않는다고 보았다)
--   · 같은 slot 줄을 고칠 때 adopted_at · love_at 을 다른 고양이 것으로 남겼고
--   · 앨범 줄은 고치지 않았다 (자리가 바뀐 고양이의 사진 slot · mate_slot)
-- → 이 파일이 nyang_commit 을 다시 정의한다. 그 밖은 137 그대로 (권한 · 낙관적 잠금 · 해피코인 쓰기 · _nyang_pay · 관리자 1만).
--
-- 새 프로필 칸 (규칙 Profile 의 같은 이름 칸):
--   release_day  마지막으로 놓아준 한국 날짜 (-1 = 없음) — 하루 한 번
--   released     놓아준 수 — 첫 입양 선물 츄르는 한 번만 (놓아주고 다시 첫 고양이를 들여도 다시 주지 않는다)
--   keep_room    놓아줄 때의 첫 고양이 친밀도 단계 — 입양할 수 있는 수 · 다락방이 다시 잠기지 않게
--   keep_top     놓아줄 때의 가장 높은 친밀도 단계 — 상점 씨앗이 다시 잠기지 않게
-- 옛 저장본(칸이 없는 줄)은 기본값(-1 · 0 · 0 · 0)이라 그대로 읽힌다 (규칙은 고양이 친밀도와 큰 쪽을 쓴다).

alter table public.nyang_profiles add column if not exists release_day int not null default -1;
alter table public.nyang_profiles add column if not exists released int not null default 0 check (released >= 0);
alter table public.nyang_profiles add column if not exists keep_room smallint not null default 0 check (keep_room between 0 and 10);
alter table public.nyang_profiles add column if not exists keep_top smallint not null default 0 check (keep_top between 0 and 10);

-- 상태 JSON: 147 의 정의 + profile 의 releaseDay · released · keepRoom · keepTop
create or replace function public._nyang_json(p_user uuid, p_t bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'now', p_t,
    'profile', (select jsonb_build_object('coins', pr.coins, 'seq', pr.seq, 'visitAt', pr.visit_at, 'bonusDay', pr.bonus_day, 'careDays', pr.care_days,
        'siaDay', pr.sia_day, 'siaToday', pr.sia_today, 'siaDue', pr.sia_due, 'siaPaid', pr.sia_paid,
        'sia', coalesce((select w.sia_coins from public.wallets w where w.user_id = p_user), 0),
        'items', pr.items, 'furniture', pr.furniture, 'pseq', pr.pseq, 'pots', pr.pots, 'buySeq', pr.buy_seq,
        'layout', pr.layout, 'photoSeq', pr.photo_seq, 'attic', pr.attic,
        'releaseDay', pr.release_day, 'released', pr.released, 'keepRoom', pr.keep_room, 'keepTop', pr.keep_top)
      from public.nyang_profiles pr where pr.user_id = p_user),
    'cats', coalesce((select jsonb_agg(jsonb_build_object('slot', c.slot, 'name', c.name, 'color', c.color, 'pattern', c.pattern, 'personality', c.personality,
        'adoptedAt', c.adopted_at, 'calcAt', c.calc_at, 'fedAt', c.fed_at, 'fedAmount', c.fed_amount, 'waterAt', c.water_at,
        'poopBase', c.poop_base, 'poopAt', c.poop_at, 'moodVal', c.mood_val, 'moodAt', c.mood_at, 'love', c.love,
        'sickAt', c.sick_at, 'cureAt', c.cure_at, 'wellAt', c.well_at, 'petDay', c.pet_day, 'petLove', c.pet_love, 'petAt', c.pet_at,
        'playAt', c.play_at, 'playToy', c.play_toy, 'playDay', c.play_day, 'playLove', c.play_love, 'brushDay', c.brush_day,
        'churuDay', c.churu_day, 'churuN', c.churu_n, 'presentAt', c.present_at, 'present', c.present, 'seen', c.seen,
        'treatDay', c.treat_day, 'treatN', c.treat_n, 'nipAt', c.nip_at) order by c.slot)
      from public.nyang_cats c where c.user_id = p_user), '[]'::jsonb),
    'pots', coalesce((select jsonb_agg(jsonb_build_object('slot', p.slot, 'plant', p.plant, 'plantedAt', p.planted_at, 'grown', p.grown, 'waterAt', p.water_at)
        order by p.slot) from public.nyang_pots p where p.user_id = p_user), '[]'::jsonb),
    'album', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'slot', a.slot, 'name', a.name, 'color', a.color, 'behavior', a.behavior, 'pose', a.pose,
        'face', a.face, 'mate', case when a.mate_slot is null then null else jsonb_build_object('slot', a.mate_slot, 'color', a.mate_color, 'pose', a.mate_pose) end,
        'at', a.shot_at) order by a.id) from public.nyang_album a where a.user_id = p_user), '[]'::jsonb))
$$;
revoke all on function public._nyang_json(uuid, bigint) from public, anon, authenticated;

-- 저장: 137 의 정의 + 놓아주기 (고양이 줄 지우기 · 자리 옮기기 · 앨범 slot 고치기) + 새 프로필 칸
create or replace function public.nyang_commit(p_user uuid, p_version bigint, p_t bigint, p_state jsonb, p_spend int, p_entry boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr public.nyang_profiles; p jsonb := p_state->'profile'; c jsonb; x jsonb; slots int[]; ids int[]; old jsonb; k text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'bad state'; end if;
  select * into pr from public.nyang_profiles where user_id = p_user for update;
  if not found then raise exception 'need login'; end if;
  if pr.version <> p_version then raise exception 'conflict'; end if;

  if coalesce(p_spend, 0) > 0 then
    perform public._spend_sia_coin(p_user, p_spend, 'nyang', 'buy:' || (p->>'buySeq'));
  end if;

  -- 해피코인 받은 수(sia_paid)는 _nyang_pay 만 바꾼다 · 지갑(sia)은 위 · 아래 SQL 만
  -- 새 칸은 이 파일보다 먼저 배포된 Edge Function(칸을 모르는 규칙)이 보낸 상태면 저장된 값 그대로
  update public.nyang_profiles set
    coins = (p->>'coins')::bigint, items = coalesce(p->'items', '{}'::jsonb), furniture = coalesce(p->'furniture', '[]'::jsonb),
    layout = coalesce(p->'layout', '{}'::jsonb), attic = coalesce(p->'attic', '{}'::jsonb),
    seq = (p->>'seq')::int, visit_at = (p->>'visitAt')::bigint, bonus_day = (p->>'bonusDay')::int, care_days = (p->>'careDays')::int,
    sia_day = (p->>'siaDay')::int, sia_today = (p->>'siaToday')::int, sia_due = (p->>'siaDue')::int,
    pseq = (p->>'pseq')::int, pots = (p->>'pots')::smallint, buy_seq = (p->>'buySeq')::int, photo_seq = (p->>'photoSeq')::int,
    release_day = coalesce((p->>'releaseDay')::int, release_day), released = coalesce((p->>'released')::int, released),
    keep_room = coalesce((p->>'keepRoom')::smallint, keep_room), keep_top = coalesce((p->>'keepTop')::smallint, keep_top),
    version = version + 1
  where user_id = p_user;

  -- 고양이: 같은 고양이 = 같은 adopted_at · 이름 · 털 색 · 성격 (같은 초에 둘을 들일 수도 있어 넷을 함께 본다).
  -- 지우기 전에 고양이마다 친밀도 · love_at 을 적어 둔다 (자리를 옮긴 고양이의 랭킹 시각을 잃지 않게)
  select coalesce(jsonb_object_agg(concat_ws('|', o.adopted_at, o.name, o.color, o.personality), jsonb_build_object('l', o.love, 'a', o.love_at)), '{}'::jsonb) into old
    from public.nyang_cats o where o.user_id = p_user;
  -- 상태에 없는 줄(놓아준 고양이)과 다른 고양이가 들어올 자리의 줄을 지운다
  delete from public.nyang_cats o where o.user_id = p_user and not exists (
    select 1 from jsonb_array_elements(coalesce(p_state->'cats', '[]'::jsonb)) e
    where (e->>'slot')::smallint = o.slot and (e->>'adoptedAt')::bigint = o.adopted_at and e->>'name' = o.name
      and e->>'color' = o.color and e->>'personality' = o.personality);
  -- 있는 줄은 고치고 새 줄(입양 · 자리를 옮긴 고양이)은 더한다. love_at 은 친밀도가 오를 때만 (예전 _nyang_save 와 같다)
  for c in select * from jsonb_array_elements(coalesce(p_state->'cats', '[]'::jsonb)) loop
    k := concat_ws('|', c->>'adoptedAt', c->>'name', c->>'color', c->>'personality');
    insert into public.nyang_cats as o (user_id, slot, name, color, pattern, personality, adopted_at, calc_at, fed_at, fed_amount, water_at,
      poop_base, poop_at, mood_val, mood_at, love, love_at, sick_at, cure_at, well_at, pet_day, pet_love, pet_at, play_at, play_toy, play_day,
      play_love, brush_day, churu_day, churu_n, present_at, present, seen, treat_day, treat_n, nip_at)
    values (p_user, (c->>'slot')::smallint, c->>'name', c->>'color', c->>'pattern', c->>'personality', (c->>'adoptedAt')::bigint, (c->>'calcAt')::bigint,
      (c->>'fedAt')::bigint, (c->>'fedAmount')::int, (c->>'waterAt')::bigint, (c->>'poopBase')::int, (c->>'poopAt')::bigint, (c->>'moodVal')::int,
      (c->>'moodAt')::bigint, (c->>'love')::bigint,
      -- 자리를 옮긴 고양이: 그 고양이의 love_at (친밀도가 그사이 올랐으면 지금). 새 고양이는 null
      case when old ? k then
        case when (c->>'love')::bigint > (old->k->>'l')::bigint then public._nyang_now() else (old->k->>'a')::bigint end
      end,
      (c->>'sickAt')::bigint, (c->>'cureAt')::bigint, (c->>'wellAt')::bigint,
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

  -- 앨범: 지운 것은 빼고 새 것은 더한다. 사진은 고치지 않는다 — 놓아주기로 자리가 바뀐 고양이의 slot · 같이 찍힌 고양이만 고친다
  select coalesce(array_agg((e->>'id')::int), '{}') into ids from jsonb_array_elements(coalesce(p_state->'album', '[]'::jsonb)) e;
  delete from public.nyang_album where user_id = p_user and not (id = any(ids));
  for x in select * from jsonb_array_elements(coalesce(p_state->'album', '[]'::jsonb)) loop
    insert into public.nyang_album as o (user_id, id, slot, name, color, behavior, pose, face, mate_slot, mate_color, mate_pose, shot_at)
    values (p_user, (x->>'id')::int, (x->>'slot')::smallint, x->>'name', x->>'color', x->>'behavior', x->>'pose', (x->>'face')::smallint,
      (x#>>'{mate,slot}')::smallint, x#>>'{mate,color}', x#>>'{mate,pose}', (x->>'at')::bigint)
    on conflict (user_id, id) do update set slot = excluded.slot, mate_slot = excluded.mate_slot, mate_color = excluded.mate_color, mate_pose = excluded.mate_pose
      where (o.slot, o.mate_slot, o.mate_color, o.mate_pose) is distinct from (excluded.slot, excluded.mate_slot, excluded.mate_color, excluded.mate_pose);
  end loop;

  perform public._nyang_pay(p_user);
  -- 126: 관리자 계정(시험용)은 들어올 때마다 엽전과 해피코인을 1만으로 — 밀린 해피코인을 준 뒤에
  if p_entry and exists (select 1 from public.profiles where id = p_user and is_admin) then
    update public.nyang_profiles set coins = 10000 where user_id = p_user;
    update public.wallets set sia_coins = 10000 where user_id = p_user;
  end if;
  return jsonb_build_object('state', public._nyang_json(p_user, p_t), 'version', (select version from public.nyang_profiles where user_id = p_user));
end $$;
revoke all on function public.nyang_commit(uuid, bigint, bigint, jsonb, int, boolean) from public, anon, authenticated;
grant execute on function public.nyang_commit(uuid, bigint, bigint, jsonb, int, boolean) to service_role;
