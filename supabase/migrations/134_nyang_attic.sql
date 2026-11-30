-- 134: 시아집사 — 두 번째 방 '다락방'과 다락방 가구 12개 (games/nyang)
--
-- 열림: 첫 고양이(1번 자리)의 친밀도가 attic_need(7) 단계 이상이면 (_nyang_attic_open — 저장된 love 로 본다, rules.ts 의 atticOpen).
-- 배치: 거실(nyang_profiles.layout)과 따로 nyang_profiles.attic = { items: [{ id, x, y }] } (벽지 · 바닥 · 창문은 없다).
--   같은 가구는 한 방에만 — 한쪽 방에 놓으면 다른 방 배치에서 저절로 빠진다 (거절하지 않는다).
--   다락방 막힌 칸은 _nyang_ids('attic_blocked') (벽의 가운데 창 · 지붕창), 바닥 칸은 모두 빈다 (밥그릇 · 물그릇 · 화장실은 거실에만).
-- 가구 12개는 _nyang_furniture · _nyang_shop 에 더하고, 상점에서는 다락방이 열린 뒤에만 산다 (nyang_buy → 'locked').
-- 행동 도감에 다락방 가구 쓰기 2개 (wheel 캣휠 달리기 · fish 어항 구경).
-- 새 함수: nyang_place_attic(p_layout) 'locked' · 'bad layout' · 'not owned'. 상태 JSON 에 profile.attic · atticOpen.
-- 다시 정의하는 함수는 123 의 마지막 정의를 그대로 옮기고 다락방만 더했다 (권한 · security definer · search_path 같음).
-- 같은 규칙이 games/nyang/src/game/rules.ts (placeAttic · place · buy · atticOpen) 와 src/data/balance.ts 에 있고 tests/sql.test.ts 가 맞춰 본다.
-- 성격 시간: _nyang_personalities 의 full_sec · water_sec · poop_sec 를 모두 0.8배로 (배고픔 · 목마름 · 똥이 20% 빨리 온다, mood_sec 은 그대로).
--   기록(fedAt · fedAmount · waterAt · poopAt · poopBase)은 그대로 두고 화면 · 서버가 새 시간으로 계산한다.

alter table public.nyang_profiles add column if not exists attic jsonb not null default '{}'::jsonb;  -- 다락방 배치 { items }

-- ---------- 수치 · 표 (balance.ts 와 같다 — npm run sqlrows) ----------

-- 성격 5종 (123 의 정의에서 full_sec · water_sec · poop_sec 만 0.8배): 상태가 낮아지는 시간(초) · 쓰다듬기 좋아하는 곳 · 싫어하는 곳 · 좋아하는 장난감 · 츄르 맛
create or replace function public._nyang_personalities()
returns table (id text, full_sec int, water_sec int, poop_sec int, mood_sec int, likes text, dislikes text, toy text, churu text)
language sql immutable as $$
  select * from (values
    ('playful', 23040, 17280, 14400, 36000, 'head,back', 'belly', 'laser', 'tuna'),
    ('calm', 24480, 18720, 15840, 50400, 'chin,back', 'belly', 'rod', 'chicken'),
    ('glutton', 18720, 17280, 11520, 43200, 'chin,head', 'belly', 'ball', 'salmon'),
    ('timid', 23040, 17280, 14400, 39600, 'head', 'belly,back', 'box', 'chicken'),
    ('lazy', 27360, 20160, 17280, 46800, 'back,chin', 'belly', 'rod', 'tuna')
  ) v (id, full_sec, water_sec, poop_sec, mood_sec, likes, dislikes, toy, churu)
$$;
revoke all on function public._nyang_personalities() from public, anon, authenticated;

create or replace function public._nyang_const(p_name text) returns int
language sql immutable as $$
  select case p_name
    when 'max' then 10000
    when 'half' then 5000
    when 'feed_full' then 9000
    when 'water_fresh' then 9000
    when 'poop_max' then 4
    when 'spoil_sec' then 43200
    when 'sick_sec' then 100800
    when 'cure_sec' then 7200
    when 'cure_need' then 7000
    when 'start_mood' then 8000
    when 'pet_gap_sec' then 8
    when 'pet_mood_like' then 2500
    when 'pet_mood' then 1500
    when 'pet_love_like' then 1000
    when 'pet_love' then 500
    when 'pet_love_day' then 6000
    when 'belly_ok_level' then 9
    when 'hate_ok_level' then 5
    when 'like_all_level' then 6
    when 'day_bonus' then 20
    when 'gift_pct' then 20
    when 'gift_min' then 3
    when 'gift_span' then 8
    when 'sia_day_max' then 5
    when 'name_max' then 8
    when 'play_sec' then 30
    when 'play_max_sec' then 180
    when 'play_catch_max' then 15
    when 'play_catch_sec' then 2
    when 'play_mood' then 700
    when 'play_mood_like' then 1000
    when 'play_love' then 1200
    when 'play_love_like' then 1600
    when 'play_love_day' then 24000
    when 'brush_mood' then 3000
    when 'brush_love' then 12000
    when 'fur_min' then 2
    when 'fur_span' then 3
    when 'churu_day_max' then 2
    when 'churu_mood' then 6000
    when 'churu_mood_like' then 8000
    when 'churu_love' then 2500
    when 'churu_love_like' then 3500
    when 'start_churu' then 3
    when 'present_gap_sec' then 14400
    when 'present_pct' then 20
    when 'present_pct_level' then 6
    when 'present_coin_pct' then 55
    when 'present_seed_pct' then 25
    when 'present_toy_pct' then 15
    when 'present_coin_min' then 5
    when 'present_coin_span' then 11
    when 'treat_day_max' then 2
    when 'nip_sec' then 600
    when 'buy_max' then 99
    when 'sell_max' then 999
    when 'pot_start' then 4
    when 'pot_max' then 12
    when 'grid_cols' then 8
    when 'grid_rows' then 5
    when 'wall_cols' then 8
    when 'wall_rows' then 2
    when 'album_max' then 60
    when 'attic_need' then 7
  end
$$;
revoke all on function public._nyang_const(text) from public, anon, authenticated;

create or replace function public._nyang_ids(p_name text) returns text[]
language sql immutable as $$
  select case p_name
    when 'colors' then array['white', 'cream', 'cheese', 'gray', 'choco', 'black']
    when 'spots' then array['head', 'chin', 'back', 'belly']
    when 'toys' then array['rod', 'laser', 'ball', 'box']
    when 'free_toys' then array['rod']
    when 'churus' then array['tuna', 'salmon', 'chicken']
    when 'present_seeds' then array['daisy', 'catgrass', 'sunflower']
    when 'present_toys' then array['laser', 'ball', 'box']
    when 'present_furniture' then array['paw_rug', 'fish_pillow', 'yarn_basket']
    when 'poses' then array['sit', 'blink', 'walk1', 'walk2', 'loaf', 'sleep', 'eat', 'drink', 'stretch', 'pounce', 'jump', 'beg', 'knead', 'belly', 'lick0', 'lick1', 'lick2', 'lick3', 'lick4', 'lick5', 'lick6', 'lick7']
    when 'base_furniture' then array['desk', 'cushion']
    when 'base_styles' then array['wall_cream', 'floor_wood', 'window_basic']
    when 'blocked' then array['f0_2', 'f1_2', 'f2_2', 'f0_3', 'f1_3', 'f2_3', 'f4_0', 'f5_0', 'w2_0', 'w2_1', 'w3_0', 'w3_1', 'w4_0', 'w4_1', 'w5_0', 'w5_1', 'w6_0', 'w6_1', 'w7_0', 'w7_1']
    when 'vase_flowers' then array['sunflower', 'rose']
    when 'attic_blocked' then array['w3_0', 'w4_0', 'w5_0', 'w6_0']
    when 'attic_furniture' then array['hammock', 'cat_wheel', 'sofa', 'trunk', 'fish_bowl', 'rocking_chair', 'cat_steps', 'star_lights', 'book_lamp', 'plant_stand', 'knit_rug', 'blanket_nest']
  end
$$;
revoke all on function public._nyang_ids(text) from public, anon, authenticated;

-- 행동 도감: 다락방 가구 쓰기 2개 (캣휠 달리기 · 어항 구경)
create or replace function public._nyang_behaviors()
returns table (id text, level int)
language sql immutable as $$
  select * from (values
    ('loaf', 1),
    ('window', 1),
    ('zoomies', 1),
    ('stretch', 1),
    ('knock', 1),
    ('rub', 1),
    ('box', 1),
    ('sleep', 1),
    ('eat', 1),
    ('greet', 1),
    ('present', 1),
    ('hunt', 1),
    ('churu', 1),
    ('brush', 1),
    ('sneeze', 1),
    ('lap', 3),
    ('follow', 4),
    ('belly', 6),
    ('knead', 8),
    ('together', 10),
    ('sit', 1),
    ('walk', 1),
    ('tower', 1),
    ('hide', 1),
    ('scratch', 1),
    ('groom', 1),
    ('cuddle', 1),
    ('chase', 1),
    ('wheel', 1),
    ('fish', 1)
  ) v (id, level)
$$;
revoke all on function public._nyang_behaviors() from public, anon, authenticated;

-- 상점: 다락방 가구 12개 (nyang_buy 가 다락방이 열렸는지 본다)
create or replace function public._nyang_shop()
returns table (id text, tab text, price int, sia int, give int, once int, level int)
language sql immutable as $$
  select * from (values
    ('food:tasty', 'food', 10, 0, 5, 0, 1),
    ('food:premium', 'food', 30, 0, 5, 0, 1),
    ('medicine', 'snack', 8, 0, 1, 0, 1),
    ('churu:tuna', 'churu', 0, 5, 1, 0, 1),
    ('churu:salmon', 'churu', 0, 5, 1, 0, 1),
    ('churu:chicken', 'churu', 0, 5, 1, 0, 1),
    ('seed:daisy', 'seed', 4, 0, 1, 0, 1),
    ('seed:catgrass', 'seed', 5, 0, 1, 0, 1),
    ('seed:sunflower', 'seed', 10, 0, 1, 0, 2),
    ('seed:catnip', 'seed', 15, 0, 1, 0, 3),
    ('seed:rose', 'seed', 25, 0, 1, 0, 5),
    ('seed:moonflower', 'seed', 50, 0, 1, 0, 7),
    ('toy:laser', 'toy', 60, 0, 1, 1, 1),
    ('toy:ball', 'toy', 40, 0, 1, 1, 1),
    ('toy:box', 'toy', 30, 0, 1, 1, 1),
    ('furniture:vase', 'furniture', 40, 0, 1, 1, 1),
    ('furniture:scratcher', 'furniture', 150, 0, 1, 1, 1),
    ('furniture:hideaway', 'furniture', 200, 0, 1, 1, 1),
    ('furniture:cat_tower', 'furniture', 400, 0, 1, 1, 1),
    ('furniture:zodiac_shelf', 'furniture', 0, 60, 1, 1, 1),
    ('furniture:hammock', 'furniture', 300, 0, 1, 1, 1),
    ('furniture:cat_wheel', 'furniture', 500, 0, 1, 1, 1),
    ('furniture:sofa', 'furniture', 350, 0, 1, 1, 1),
    ('furniture:trunk', 'furniture', 200, 0, 1, 1, 1),
    ('furniture:fish_bowl', 'furniture', 250, 0, 1, 1, 1),
    ('furniture:rocking_chair', 'furniture', 250, 0, 1, 1, 1),
    ('furniture:cat_steps', 'furniture', 300, 0, 1, 1, 1),
    ('furniture:star_lights', 'furniture', 150, 0, 1, 1, 1),
    ('furniture:book_lamp', 'furniture', 120, 0, 1, 1, 1),
    ('furniture:plant_stand', 'furniture', 150, 0, 1, 1, 1),
    ('furniture:knit_rug', 'furniture', 100, 0, 1, 1, 1),
    ('furniture:blanket_nest', 'furniture', 150, 0, 1, 1, 1),
    ('style:wall_mint', 'style', 600, 0, 1, 1, 1),
    ('style:wall_pink', 'style', 800, 0, 1, 1, 1),
    ('style:wall_sky', 'style', 1200, 0, 1, 1, 1),
    ('style:wall_night', 'style', 2000, 0, 1, 1, 1),
    ('style:floor_maple', 'style', 600, 0, 1, 1, 1),
    ('style:floor_walnut', 'style', 900, 0, 1, 1, 1),
    ('style:floor_mint', 'style', 1200, 0, 1, 1, 1),
    ('style:floor_pink', 'style', 1800, 0, 1, 1, 1),
    ('style:window_pink', 'style', 400, 0, 1, 1, 1),
    ('style:window_mint', 'style', 600, 0, 1, 1, 1),
    ('style:window_lace', 'style', 900, 0, 1, 1, 1),
    ('style:window_star', 'style', 1500, 0, 1, 1, 1)
  ) v (id, tab, price, sia, give, once, level)
$$;
revoke all on function public._nyang_shop() from public, anon, authenticated;

-- 가구: 다락방 가구 12개 (거실 · 다락방 어디에나)
create or replace function public._nyang_furniture()
returns table (id text, kind text, w int, h int)
language sql immutable as $$
  select * from (values
    ('desk', 'floor', 2, 1),
    ('cushion', 'floor', 2, 1),
    ('box', 'floor', 2, 1),
    ('vase', 'floor', 1, 1),
    ('scratcher', 'floor', 1, 1),
    ('hideaway', 'floor', 2, 1),
    ('cat_tower', 'floor', 2, 1),
    ('moon_lamp', 'floor', 1, 1),
    ('paw_rug', 'floor', 2, 1),
    ('fish_pillow', 'floor', 1, 1),
    ('yarn_basket', 'floor', 1, 1),
    ('zodiac_shelf', 'wall', 2, 1),
    ('hammock', 'floor', 2, 1),
    ('cat_wheel', 'floor', 2, 1),
    ('sofa', 'floor', 2, 1),
    ('trunk', 'floor', 2, 1),
    ('fish_bowl', 'floor', 1, 1),
    ('rocking_chair', 'floor', 1, 1),
    ('cat_steps', 'wall', 2, 1),
    ('star_lights', 'wall', 2, 1),
    ('book_lamp', 'floor', 1, 1),
    ('plant_stand', 'floor', 1, 1),
    ('knit_rug', 'floor', 2, 1),
    ('blanket_nest', 'floor', 1, 1)
  ) v (id, kind, w, h)
$$;
revoke all on function public._nyang_furniture() from public, anon, authenticated;

-- ---------- 다락방 도우미 ----------

-- 다락방이 열렸는지 (rules.ts 의 atticOpen): 첫 고양이의 저장된 친밀도 단계 >= attic_need
create or replace function public._nyang_attic_open(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public._nyang_level(c.love) >= public._nyang_const('attic_need') from public.nyang_cats c where c.user_id = p_user and c.slot = 1), false)
$$;
revoke all on function public._nyang_attic_open(uuid) from public, anon, authenticated;

-- 가구 배치 확인 (거실 · 다락방 공통, rules.ts 의 checkItems) → 확인한 [{ id, x, y }]
--   모양 · 모르는/두 번 'bad layout' → 없는 것 'not owned' → 격자 밖 · 막힌 칸 · 겹침 'bad layout'
create or replace function public._nyang_place_items(p_user uuid, p_items jsonb, p_blocked text[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare items jsonb := p_items; it jsonb; f record; used text[] := p_blocked; ids text[] := '{}';
  px numeric; py numeric; ncols int; nrows int; k text; dx int; dy int; cell text; placed jsonb := '[]'::jsonb;
begin
  if items is null or items = 'null'::jsonb then items := '[]'::jsonb; end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > (select count(*) from public._nyang_furniture()) then raise exception 'bad layout'; end if;
  for it in select e from jsonb_array_elements(items) with ordinality a(e, o) order by o loop
    if jsonb_typeof(it) <> 'object' or jsonb_typeof(it->'id') is distinct from 'string' or jsonb_typeof(it->'x') is distinct from 'number'
      or jsonb_typeof(it->'y') is distinct from 'number' then raise exception 'bad layout'; end if;
    select * into f from public._nyang_furniture() z where z.id = it->>'id';
    if not found or f.id = any(ids) then raise exception 'bad layout'; end if;
    ids := ids || f.id;
    if not public._nyang_owns_furniture(p_user, f.id) then raise exception 'not owned'; end if;
    px := (it->>'x')::numeric;
    py := (it->>'y')::numeric;
    ncols := case when f.kind = 'wall' then public._nyang_const('wall_cols') else public._nyang_const('grid_cols') end;
    nrows := case when f.kind = 'wall' then public._nyang_const('wall_rows') else public._nyang_const('grid_rows') end;
    if px <> trunc(px) or py <> trunc(py) or px < 0 or py < 0 or px + f.w > ncols or py + f.h > nrows then raise exception 'bad layout'; end if;
    k := case when f.kind = 'wall' then 'w' else 'f' end;
    for dx in 0 .. f.w - 1 loop
      for dy in 0 .. f.h - 1 loop
        cell := k || (px::int + dx) || '_' || (py::int + dy);
        if cell = any(used) then raise exception 'bad layout'; end if;
        used := used || cell;
      end loop;
    end loop;
    placed := placed || jsonb_build_array(jsonb_build_object('id', f.id, 'x', px::int, 'y', py::int));
  end loop;
  return placed;
end $$;
revoke all on function public._nyang_place_items(uuid, jsonb, text[]) from public, anon, authenticated;

-- 다른 방 배치에서 p_items 의 가구를 뺀다 (그 방 배치가 아직 없으면 — items 열쇠가 없으면 — 그대로)
create or replace function public._nyang_drop_items(p_layout jsonb, p_items jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when p_layout ? 'items' then jsonb_set(p_layout, '{items}', coalesce((
      select jsonb_agg(e order by o) from jsonb_array_elements(p_layout->'items') with ordinality a(e, o)
      where not exists (select 1 from jsonb_array_elements(p_items) x where x->>'id' = e->>'id')), '[]'::jsonb))
    else p_layout end
$$;
revoke all on function public._nyang_drop_items(jsonb, jsonb) from public, anon, authenticated;

-- 화면에 보내는 상태 (rules.ts 의 NyangState 와 같은 모양) — 134: profile.attic · atticOpen 을 더했다
create or replace function public._nyang_json(p_user uuid, p_t bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'now', p_t,
    'atticOpen', public._nyang_attic_open(p_user),
    'profile', (select jsonb_build_object('coins', pr.coins, 'seq', pr.seq, 'visitAt', pr.visit_at, 'bonusDay', pr.bonus_day, 'careDays', pr.care_days,
        'siaDay', pr.sia_day, 'siaToday', pr.sia_today, 'siaDue', pr.sia_due, 'siaPaid', pr.sia_paid,
        'sia', coalesce((select w.sia_coins from public.wallets w where w.user_id = p_user), 0),
        'items', pr.items, 'furniture', pr.furniture, 'pseq', pr.pseq, 'pots', pr.pots, 'buySeq', pr.buy_seq,
        'layout', pr.layout, 'photoSeq', pr.photo_seq, 'attic', pr.attic)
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

-- ---------- 화면이 부르는 함수 ----------

-- 상점에서 사기 (rules.ts 의 buy) — 134: 다락방 가구는 다락방이 열린 뒤에만 ('locked')
create or replace function public.nyang_buy(p_item text, p_n int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._nyang_me(); t bigint := public._nyang_now(); it record; pr public.nyang_profiles; owned boolean; fid text;
begin
  select * into it from public._nyang_shop() x where x.id = p_item;
  if not found then raise exception 'bad item'; end if;
  if p_n is null or p_n < 1 or p_n > public._nyang_const('buy_max') or (it.once = 1 and p_n <> 1) then raise exception 'bad amount'; end if;
  if public._nyang_top_level(me) < it.level then raise exception 'locked'; end if;
  fid := case when p_item like 'furniture:%' then substr(p_item, 11) else null end;
  if fid = any(public._nyang_ids('attic_furniture')) and not public._nyang_attic_open(me) then raise exception 'locked'; end if;
  select * into pr from public.nyang_profiles where user_id = me;
  owned := case when fid is not null then pr.furniture ? fid else public._nyang_item(me, p_item) > 0 end;
  if it.once = 1 and owned then raise exception 'have it'; end if;
  if pr.coins < it.price * p_n then raise exception 'no coins'; end if;
  if it.sia > 0 then
    perform public._spend_sia_coin(me, it.sia * p_n, 'nyang', 'buy:' || (pr.buy_seq + 1));
    update public.nyang_profiles set buy_seq = buy_seq + 1 where user_id = me;
  end if;
  update public.nyang_profiles set coins = coins - it.price * p_n where user_id = me;
  if fid is not null then
    update public.nyang_profiles set furniture = furniture || jsonb_build_array(fid) where user_id = me;
  else
    perform public._nyang_add_item(me, p_item, it.give * p_n);
  end if;
  perform public._nyang_pay(me);
  return jsonb_build_object('state', public._nyang_json(me, t), 'id', p_item, 'n', p_n);
end $$;
revoke all on function public.nyang_buy(text, int) from public, anon;
grant execute on function public.nyang_buy(text, int) to authenticated;

-- 거실 꾸미기 저장 (rules.ts 의 place): { items, wall, floor, window }
--   134: 가구 확인은 _nyang_place_items 로 옮겼고(같은 순서), 거실에 놓은 가구는 다락방 배치에서 뺀다
create or replace function public.nyang_place(p_layout jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._nyang_me(); t bigint := public._nyang_now(); st record; placed jsonb; res jsonb; knd text; v jsonb; old jsonb;
begin
  if p_layout is null or jsonb_typeof(p_layout) <> 'object' then raise exception 'bad layout'; end if;
  placed := public._nyang_place_items(me, p_layout->'items', public._nyang_ids('blocked'));
  res := jsonb_build_object('items', placed);
  foreach knd in array array['wall', 'floor', 'window'] loop
    v := p_layout->knd;
    if v is null or v = 'null'::jsonb then
      v := to_jsonb((select x.id from public._nyang_styles() x where x.kind = knd and x.price = 0 limit 1));
    end if;
    if jsonb_typeof(v) <> 'string' then raise exception 'bad layout'; end if;
    select * into st from public._nyang_styles() x where x.id = v #>> '{}';
    if not found or st.kind <> knd then raise exception 'bad layout'; end if;
    if not public._nyang_owns_style(me, st.id) then raise exception 'not owned'; end if;
    res := res || jsonb_build_object(knd, st.id);
  end loop;
  select layout into old from public.nyang_profiles where user_id = me;
  if old ? 'vase' then res := res || jsonb_build_object('vase', old->'vase'); end if;
  update public.nyang_profiles set layout = res, attic = public._nyang_drop_items(attic, placed) where user_id = me;
  perform public._nyang_pay(me);
  return jsonb_build_object('state', public._nyang_json(me, t));
end $$;
revoke all on function public.nyang_place(jsonb) from public, anon;
grant execute on function public.nyang_place(jsonb) to authenticated;

-- 다락방 꾸미기 저장 (rules.ts 의 placeAttic): { items } 만 — 다른 열쇠는 보지 않는다. 다락방에 놓은 가구는 거실 배치에서 뺀다
create or replace function public.nyang_place_attic(p_layout jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._nyang_me(); t bigint := public._nyang_now(); placed jsonb;
begin
  if not public._nyang_attic_open(me) then raise exception 'locked'; end if;
  if p_layout is null or jsonb_typeof(p_layout) <> 'object' then raise exception 'bad layout'; end if;
  placed := public._nyang_place_items(me, p_layout->'items', public._nyang_ids('attic_blocked'));
  update public.nyang_profiles set attic = jsonb_build_object('items', placed), layout = public._nyang_drop_items(layout, placed) where user_id = me;
  perform public._nyang_pay(me);
  return jsonb_build_object('state', public._nyang_json(me, t));
end $$;
revoke all on function public.nyang_place_attic(jsonb) from public, anon;
grant execute on function public.nyang_place_attic(jsonb) to authenticated;
