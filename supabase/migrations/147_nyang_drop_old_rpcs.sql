-- 147: 시아집사 — 옛 RPC 지우기 (규칙 한 벌 전환 2단계)
--
-- 137 부터 상태를 바꾸는 일은 모두 Edge Function nyang-action 이 한다 (규칙 = supabase/functions/_shared/nyang/, 저장 = nyang_load · nyang_commit).
-- 137 이전에 열어 둔 화면을 위해 남겨 둔 옛 RPC(nyang_state · nyang_feed …)와, 그것들만 쓰던 규칙 SQL(수치 · 표 함수, 계산 도우미)을 지운다.
-- SQL 에는 저장 · 권한 · 돈만 남는다:
--   표 nyang_profiles · nyang_cats · nyang_pots · nyang_album · nyang_praises (그대로)
--   nyang_load · nyang_commit (137, service_role 만) · _nyang_json (아래에서 다시 정의) · _nyang_pay (못 받은 시아코인 주기) · _nyang_now
--   이웃집 구경 · 칭찬 (135: nyang_visit · nyang_praise · nyang_praise_inbox · nyang_praise_seen · _nyang_visit_json · _nyang_room_items(아래) ·
--   _nyang_praise_per_day · _nyang_day) · 집사 랭킹 뷰 nyang_ranking (132)
-- 옛 화면(137 이전 탭)은 이제 'function does not exist' 를 받는다 — 새 버전 알림(sw.js · pwa.js)으로 다시 읽으면 새 길을 쓴다.

-- ---------- 1. 다시 정의: 지울 함수를 부르던 두 함수 ----------

-- 상태 JSON (134 의 정의에서 atticOpen 만 뺐다 — 다락방 열림은 규칙 rules.ts 의 atticOpen 이 상태에서 계산한다.
-- 화면 · nyang-action 의 cleanState 는 이 값을 읽지 않았다). 권한 · security definer · search_path 같음.
create or replace function public._nyang_json(p_user uuid, p_t bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'now', p_t,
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

-- 구경하는 집의 거실 가구 (135 의 정의에서 _nyang_owns_furniture · _nyang_ids · _nyang_has_toy 를 풀어 썼다 — rules.ts 의 layoutItems · ownsFurniture):
-- 저장한 배치, 없으면 기본 배치(balance.ts 의 DEFAULT_ITEMS) 중 가진 것 — 책상 · 방석(BASE_FURNITURE)은 처음부터, 상자는 장난감 상자('toy:box')가 있으면,
-- 그 밖은 furniture 목록에 있으면 — 다락방에 놓은 것은 뺀다
create or replace function public._nyang_room_items(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when pr.layout ? 'items' then pr.layout->'items' else coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'x', d.x, 'y', d.y) order by d.ord)
    from (values (1, 'desk', 0, 0), (2, 'cushion', 3, 4), (3, 'box', 6, 3)) as d(ord, id, x, y)
    where (d.id in ('desk', 'cushion')
        or (d.id = 'box' and coalesce((pr.items->>'toy:box')::int, 0) > 0)
        or (d.id <> 'box' and pr.furniture ? d.id))
      and not exists (select 1 from jsonb_array_elements(coalesce(pr.attic->'items', '[]'::jsonb)) a where a->>'id' = d.id)), '[]'::jsonb) end
  from public.nyang_profiles pr where pr.user_id = p_user
$$;
revoke all on function public._nyang_room_items(uuid) from public, anon, authenticated;

-- ---------- 2. 옛 RPC (화면이 부르던 것, 123 · 126 · 134) ----------

drop function if exists public.nyang_state(boolean);
drop function if exists public.nyang_adopt(text, text, text);
drop function if exists public.nyang_feed(int, text);
drop function if exists public.nyang_water(int);
drop function if exists public.nyang_clean(int);
drop function if exists public.nyang_pet(int, text);
drop function if exists public.nyang_cure(int, text);
drop function if exists public.nyang_play_start(int, text);
drop function if exists public.nyang_play(int, int);
drop function if exists public.nyang_brush(int);
drop function if exists public.nyang_churu(int, text);
drop function if exists public.nyang_gift(int);
drop function if exists public.nyang_seen(int, text);
drop function if exists public.nyang_plant(int, text);
drop function if exists public.nyang_water_pot(int);
drop function if exists public.nyang_harvest(int);
drop function if exists public.nyang_expand_pots();
drop function if exists public.nyang_buy(text, int);
drop function if exists public.nyang_sell(text, int);
drop function if exists public.nyang_exchange(text);
drop function if exists public.nyang_treat(int, text);
drop function if exists public.nyang_place(jsonb);
drop function if exists public.nyang_place_attic(jsonb);
drop function if exists public.nyang_vase(text);
drop function if exists public.nyang_photo(int, text, text, int, int, text);
drop function if exists public.nyang_photo_delete(int);

-- ---------- 3. 규칙 계산 도우미 (옛 RPC 만 불렀다) ----------

drop function if exists public._nyang_me();
drop function if exists public._nyang_cat(uuid, int, bigint);
drop function if exists public._nyang_save(public.nyang_cats);
drop function if exists public._nyang_care(uuid, boolean, bigint);
drop function if exists public._nyang_roll_present(uuid, public.nyang_cats, bigint);
drop function if exists public._nyang_settle(public.nyang_cats, bigint);
drop function if exists public._nyang_levels(public.nyang_cats, bigint);
drop function if exists public._nyang_spot_kind(public.nyang_cats, text);
drop function if exists public._nyang_pot_grown(public.nyang_pots, bigint);
drop function if exists public._nyang_top_level(uuid);
drop function if exists public._nyang_attic_open(uuid);
drop function if exists public._nyang_level(bigint);
drop function if exists public._nyang_place_items(uuid, jsonb, text[]);
drop function if exists public._nyang_drop_items(jsonb, jsonb);
drop function if exists public._nyang_owns_furniture(uuid, text);
drop function if exists public._nyang_owns_style(uuid, text);
drop function if exists public._nyang_has_toy(uuid, text);
drop function if exists public._nyang_add_item(uuid, text, int);
drop function if exists public._nyang_item(uuid, text);
drop function if exists public._nyang_lin(int, bigint, int, bigint);
drop function if exists public._nyang_half_at(int, bigint, int);
drop function if exists public._nyang_zero_at(int, bigint, int);
drop function if exists public._nyang_mix(bigint, int);

-- ---------- 4. 수치 · 표 함수 (balance.ts 의 SQL 사본) ----------

drop function if exists public._nyang_const(text);
drop function if exists public._nyang_table(text);
drop function if exists public._nyang_ids(text);
drop function if exists public._nyang_personalities();
drop function if exists public._nyang_foods();
drop function if exists public._nyang_behaviors();
drop function if exists public._nyang_plants();
drop function if exists public._nyang_shop();
drop function if exists public._nyang_furniture();
drop function if exists public._nyang_styles();
drop function if exists public._nyang_sell();
drop function if exists public._nyang_exchanges();
drop function if exists public._nyang_treats();
