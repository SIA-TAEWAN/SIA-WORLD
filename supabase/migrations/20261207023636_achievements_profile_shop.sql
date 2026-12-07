-- 업적 · 칭호 · 내 프로필 · 시아코인 꾸미기 상점 (2026-12-07)
--
-- 업적은 게임마다 훅을 넣지 않고 서버가 이미 있는 기록 표에서 계산한다.
--   _ach_stats(user)      → { 통계 키: 값 } — 게임 기록 표 · 출석 · 시아코인 기록에서 센다. 키마다 따로 막아서(begin … exception)
--                           어느 게임 표가 바뀌거나 없어도 나머지는 계속 센다
--   _ach_defs()           → 업적 목록 (id · 게임 · 통계 키 · 목표 · 순서) — 업적 조건은 여기 한 곳. 이름 · 설명 · 칭호 · 이모지는 shared/achievements.js
--   check_achievements()  → 로비에 들어올 때 부른다. 새로 깬 업적을 user_achievements 에 넣고 { fresh: [id..], list: [{ id, have, need, at }], title, stats } 를 돌려준다
--   set_title(id | null)  → 깬 업적의 칭호 하나를 단다 (null = 떼기)
--   set_profile_character(id) → 프로필 대표 캐릭터 (십이지 12 + 고양이는 어느 게임에서든 열었으면)
-- 칭호 · 꾸미기 보여 주기: 랭킹 RPC 를 고치지 않고 화면에 나온 사람들을 한 번에 get_public_profiles(ids, names) 로 받는다.
--   names: 사용자 id 가 없는 줄(오늘의 도전 등)은 닉네임으로 찾는다 (닉네임은 profiles 에서 겹치지 않는다)
-- 프로필: get_profile(user) — 닉네임 · 칭호 · 대표 캐릭터 · 꾸미기 · 깬 업적 · 기록(통계) · 1등인 랭킹 수.
--   남의 프로필은 공개해도 되는 기록만 (판 수 · 시아코인 · 출석은 내 것만)
-- 꾸미기 상점: 그림 파일 없이 CSS 로 그리는 것만. 값은 _cosmetic_items() 한 곳, 모양은 shared/shop.js.
--   buy_cosmetic(id) → _spend_sia_coin(…, 'shop', id): 쓴 기록은 sia_coin_spends (sia_coin_logs 가 아니라서 my_play_counts · 랭킹 탭 순서 · 하루 한도에 안 잡힌다)
--   equip_cosmetic(slot, id | null) · shop_state()
-- 코인 보상은 없다 (업적은 칭호만).

-- ---------- 1. 표 ----------

create table if not exists public.user_achievements (
  user_id uuid not null references public.profiles(id) on delete cascade,
  ach_id text not null,
  achieved_at timestamptz not null default now(),
  primary key (user_id, ach_id)
);
alter table public.user_achievements enable row level security;
revoke all on public.user_achievements from anon, authenticated;

-- 장착: 칭호(깬 업적 id) · 대표 캐릭터 · 꾸미기 { 자리: 물건 id }
create table if not exists public.user_style (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  title text,
  character text,
  equip jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.user_style enable row level security;
revoke all on public.user_style from anon, authenticated;

create table if not exists public.user_cosmetics (
  user_id uuid not null references public.profiles(id) on delete cascade,
  item text not null,
  price int not null check (price >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id, item)
);
alter table public.user_cosmetics enable row level security;
revoke all on public.user_cosmetics from anon, authenticated;

-- ---------- 2. 업적 목록 (조건은 여기 한 곳) ----------
-- game: shared/games.js 의 게임 id (사이트 공통은 null). 화면은 열린 게임 · 사이트 공통 · 이미 깬 것만 보여 준다.
-- stat: _ach_stats 의 키, need: 그 값이 이만큼 이상이면 달성.
create or replace function public._ach_defs()
returns table (id text, game text, stat text, need int, ord int)
language sql immutable as $$
  values
    -- 사이트 공통
    ('days1', null, 'days', 1, 1), ('days7', null, 'days', 7, 2), ('days30', null, 'days', 30, 3), ('days100', null, 'days', 100, 4),
    ('streak7', null, 'streak', 7, 5),
    ('coins100', null, 'coins', 100, 6), ('coins1000', null, 'coins', 1000, 7),
    ('tried5', null, 'tried', 5, 8), ('tried10', null, 'tried', 10, 9), ('tried20', null, 'tried', 20, 10),
    ('plays100', null, 'plays', 100, 11), ('plays1000', null, 'plays', 1000, 12),
    ('first1', null, 'firsts', 1, 13), ('first3', null, 'firsts', 3, 14), ('first5', null, 'firsts', 5, 15),
    ('shop1', null, 'shop', 1, 16), ('shop5', null, 'shop', 5, 17),
    -- 게임
    ('tank_win1', 'tank', 'tank_wins', 1, 101), ('tank_win50', 'tank', 'tank_wins', 50, 102), ('target1000', 'tank', 'target_best', 1000, 103),
    ('matgo10', 'matgo', 'plays_matgo', 10, 111), ('matgo100', 'matgo', 'plays_matgo', 100, 112),
    ('casino10', 'casino', 'plays_casino', 10, 121), ('casino100', 'casino', 'plays_casino', 100, 122),
    ('race10', 'race', 'race_plays', 10, 131), ('race50', 'race', 'race_plays', 50, 132),
    ('volley1', 'volleyball', 'volley_wins', 1, 141), ('volley10', 'volleyball', 'volley_wins', 10, 142),
    ('surv1', 'survival', 'survival_maps', 1, 151), ('surv4', 'survival', 'survival_maps', 4, 152),
    ('defense1', 'defense', 'defense_cleared', 1, 161), ('defense20', 'defense', 'defense_cleared', 20, 162),
    ('charge1', 'charge', 'charge_cleared', 1, 171), ('charge10', 'charge', 'charge_cleared', 10, 172),
    ('finger1', 'finger', 'finger_cleared', 1, 181), ('finger12', 'finger', 'finger_cleared', 12, 182),
    ('twelve10', 'twelve', 'twelve_level', 10, 191), ('twelve30', 'twelve', 'twelve_level', 30, 192),
    ('tower10', 'tower', 'tower_floor', 10, 201), ('tower50', 'tower', 'tower_floor', 50, 202), ('tower100', 'tower', 'tower_floor', 100, 203),
    ('card1', 'card', 'card_clears', 1, 211), ('card5', 'card', 'card_mastery', 5, 212),
    ('pang10', 'pang', 'pang_cleared', 10, 221), ('pang100', 'pang', 'pang_cleared', 100, 222), ('pang200', 'pang', 'pang_cleared', 200, 223),
    ('ace10', 'ace', 'plays_ace', 10, 231), ('ace_rush', 'ace', 'ace_rush', 1, 232),
    ('block1000', 'block', 'block_best', 1000, 241), ('block10000', 'block', 'block_best', 10000, 242),
    ('swipe96', 'swipe', 'swipe_tile', 96, 251), ('swipe384', 'swipe', 'swipe_tile', 384, 252),
    ('fruit8', 'fruit', 'fruit_top', 8, 261), ('fruit11', 'fruit', 'fruit_top', 11, 262),
    ('box10', 'box', 'box_cleared', 10, 271), ('box100', 'box', 'box_cleared', 100, 272),
    ('traffic10', 'traffic', 'traffic_cleared', 10, 281), ('traffic100', 'traffic', 'traffic_cleared', 100, 282),
    ('wall1', 'wall', 'wall_wins', 1, 291), ('wall10', 'wall', 'wall_wins', 10, 292),
    ('walk10', 'walk', 'plays_walk', 10, 301), ('walk50', 'walk', 'plays_walk', 50, 302),
    ('bubble8', 'bubble', 'bubble_round', 8, 311), ('bubble48', 'bubble', 'bubble_round', 48, 312),
    ('war1', 'war', 'war_pvp', 1, 321), ('war_hard', 'war', 'war_hard', 1, 322),
    ('dungeon3', 'dungeon', 'dungeon_chapter', 3, 331), ('dungeon8', 'dungeon', 'dungeon_chapter', 8, 332),
    ('village10', 'village', 'village_level', 10, 341), ('village20', 'village', 'village_level', 20, 342),
    ('nyang7', 'nyang', 'nyang_days', 7, 351), ('nyang30', 'nyang', 'nyang_days', 30, 352),
    ('ov10', 'openvillage', 'plays_openvillage', 10, 361)
$$;
revoke all on function public._ach_defs() from public, anon, authenticated;

-- ---------- 3. 1등인 랭킹 수 (로비 🏆 전체랭킹과 같은 기준: 열린 게임마다 대표 랭킹 하나) ----------
-- shared/ranking-dialog.js getOverallRanking 의 BOARDS 와 같은 판. 지갑 판(탱크 승수 · 백발백중 · 카지노 · 맞고)은 같은 값이면 함께 1등,
-- 카지노 · 맞고는 처음 금액(10,000)보다 많아야 1등으로 친다
create or replace function public._ach_firsts(p_user uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare
  n int := 0;
  b record;
  hit boolean;
begin
  for b in
    select * from (values
      ('race', 'select 1 from public.race_ranking where place = 1 and user_id = $1'),
      ('volleyball', 'select 1 from public.volleyball_ranking where place = 1 and user_id = $1'),
      ('survival', 'select 1 from public.survival_ranking where place = 1 and map_id = ''field'' and user_id = $1'),
      ('defense', 'select 1 from public.defense_stage_ranking where place = 1 and user_id = $1'),
      ('charge', 'select 1 from public.charge_stage_ranking where place = 1 and user_id = $1'),
      ('finger', 'select 1 from public.finger_stage_ranking where place = 1 and user_id = $1'),
      ('twelve', 'select 1 from public.twelve_level_ranking where place = 1 and user_id = $1'),
      ('village', 'select 1 from public.village_ranking where place = 1 and user_id = $1'),
      ('tower', 'select 1 from public.tower_ranking where place = 1 and user_id = $1'),
      ('card', 'select 1 from public.card_mastery_ranking where place = 1 and user_id = $1'),
      ('pang', 'select 1 from public.pang_ranking where place = 1 and user_id = $1'),
      ('nyang', 'select 1 from public.nyang_ranking where place = 1 and user_id = $1'),
      ('openvillage', 'select 1 from public.ov_ranking where place = 1 and user_id = $1'),
      ('wall', 'select 1 from public.wall_ranking where place = 1 and user_id = $1'),
      ('block', 'select 1 from public.block_ranking where place = 1 and user_id = $1'),
      ('box', 'select 1 from public.box_ranking where place = 1 and user_id = $1'),
      ('traffic', 'select 1 from public.traffic_ranking where place = 1 and user_id = $1'),
      ('swipe', 'select 1 from public.swipe_ranking where place = 1 and user_id = $1'),
      ('fruit', 'select 1 from public.fruit_ranking where place = 1 and user_id = $1'),
      ('ace', 'select 1 from public.ace_ranking where place = 1 and mode = ''arcade_normal'' and user_id = $1'),
      ('walk', 'select 1 from public.walk_ranking where place = 1 and mode = ''adventure'' and user_id = $1'),
      ('bubble', 'select 1 from public.bubble_solo_ranking where place = 1 and user_id = $1'),
      ('war', 'select 1 from public.war_ranking where place = 1 and mode = ''pvp'' and user_id = $1'),
      ('dungeon', 'select 1 from public.dungeon_solo_ranking where place = 1 and user_id = $1'),
      -- 탱크 승수: 로비와 같은 순서 (승수 → 승률, wallet.js tankWinRanking). 둘 다 같으면 함께 1등
      ('tank', 'select 1 from public.player_points m where m.user_id = $1 and m.wins > 0 and not exists (select 1 from public.player_points o
                where o.wins > m.wins or (o.wins = m.wins and o.wins::numeric / greatest(o.wins + o.losses, 1) > m.wins::numeric / greatest(m.wins + m.losses, 1)))'),
      ('tank', 'select 1 from public.target_scores where user_id = $1 and best > 0 and best = (select max(best) from public.target_scores)'),
      ('casino', 'select 1 from public.wallets where user_id = $1 and chips > 10000 and chips = (select max(chips) from public.wallets)'),
      ('matgo', 'select 1 from public.wallets where user_id = $1 and nyang > 10000 and nyang = (select max(nyang) from public.wallets)')
    ) t(game, q)
  loop
    continue when public._game_closed(b.game);
    begin
      execute 'select exists (' || b.q || ')' into hit using p_user;
      if hit then n := n + 1; end if;
    exception when others then
      raise warning '_ach_firsts %: %', b.game, sqlerrm; -- 그 판을 못 읽으면 세지 않는다 (표 이름이 바뀌었으면 로그에 남는다)
    end;
  end loop;
  return n;
end $$;
revoke all on function public._ach_firsts(uuid) from public, anon, authenticated;

-- ---------- 4. 통계 (업적 조건의 값 · 프로필의 기록) ----------
create or replace function public._ach_stats(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb := '{}'::jsonb;
  q record;
  v bigint;
begin
  -- 판 수: 시아코인을 받은 판 (sia_coin_logs, 115 my_play_counts 와 같은 표). 카지노는 네 게임을 합친다
  begin
    select s || coalesce(jsonb_object_agg('plays_' || g, n), '{}'::jsonb) into s
    from (select case when game in ('poker', 'holdem', 'blackjack', 'roulette') then 'casino' else game end as g, count(*)::bigint as n
          from public.sia_coin_logs where user_id = p_user group by 1) t;
  exception when others then raise warning '_ach_stats plays: %', sqlerrm;
  end;
  for q in
    select * from (values
      ('days', 'select count(*) from public.attendance_logs where user_id = $1'),
      ('streak', 'select max(streak) from public.attendance_logs where user_id = $1'),
      -- 받은 시아코인 = 판마다 받은 것 + 지갑에 바로 더한 보상 (출석 · 연속 보너스 attendance_logs.sia_bonus, 주말 이벤트, 오늘의 도전 1위)
      ('coins', 'select coalesce((select sum(amount) from public.sia_coin_logs where user_id = $1), 0)
                + coalesce((select sum(sia_bonus) from public.attendance_logs where user_id = $1), 0)
                + coalesce((select sum(coins) from public.weekend_claims where user_id = $1), 0)
                + coalesce((select sum(coins) from public.daily_top_rewards where user_id = $1), 0)'),
      ('plays', 'select count(*) from public.sia_coin_logs where user_id = $1'),
      ('tried', 'select count(*) from public.game_visits where user_id = $1 and visits > 0'),
      ('shop', 'select count(*) from public.user_cosmetics where user_id = $1'),
      ('tank_wins', 'select wins from public.player_points where user_id = $1'),
      ('target_best', 'select best from public.target_scores where user_id = $1'),
      ('race_plays', 'select plays from public.race_records where user_id = $1'),
      ('race_best_ms', 'select best_ms from public.race_records where user_id = $1'),
      ('volley_wins', 'select wins from public.volleyball_rankings where user_id = $1'),
      ('survival_maps', 'select count(distinct map_id) from public.survival_records where user_id = $1 and cleared'),
      ('defense_cleared', 'select cleared_stages from public.defense_profiles where user_id = $1'),
      ('defense_stars', 'select total_stars from public.defense_profiles where user_id = $1'),
      ('charge_cleared', 'select cleared_stages from public.charge_profiles where user_id = $1'),
      ('charge_stars', 'select total_stars from public.charge_profiles where user_id = $1'),
      ('finger_cleared', 'select cleared_stages from public.finger_profiles where user_id = $1'),
      ('finger_stars', 'select total_stars from public.finger_profiles where user_id = $1'),
      ('twelve_level', 'select max(level) from public.twelve_profiles where user_id = $1'),
      ('tower_floor', 'select best_floor from public.tower_profiles where user_id = $1'),
      ('card_clears', 'select sum(clears) from public.card_heroes where user_id = $1'),
      ('card_mastery', 'select max(best) from public.card_heroes where user_id = $1 and best >= 0'),
      ('pang_cleared', 'select cleared from public.pang_profiles where user_id = $1'),
      ('pang_stars', 'select total_stars from public.pang_profiles where user_id = $1'),
      ('ace_rush', 'select count(*) from public.ace_records where user_id = $1 and mode = ''rush'' and value > 0'),
      ('ace_best', 'select max(value) from public.ace_records where user_id = $1 and mode = ''arcade_normal'''),
      ('block_best', 'select best from public.block_bests where user_id = $1'),
      ('swipe_best', 'select best from public.swipe_bests where user_id = $1'),
      ('swipe_tile', 'select best_tile from public.swipe_bests where user_id = $1'),
      ('fruit_best', 'select best from public.fruit_bests where user_id = $1'),
      ('fruit_top', 'select top_fruit from public.fruit_bests where user_id = $1'),
      ('box_cleared', 'select greatest(stage - 1, 0) from public.box_profiles where user_id = $1'),
      ('traffic_cleared', 'select greatest(stage - 1, 0) from public.traffic_profiles where user_id = $1'),
      ('wall_wins', 'select wins from public.wall_rankings where user_id = $1'),
      ('walk_total', 'select total from public.walk_profiles where user_id = $1'),
      ('bubble_round', 'select best_solo_round from public.bubble_profiles where user_id = $1'),
      ('bubble_best', 'select best_solo from public.bubble_profiles where user_id = $1'),
      ('war_pvp', 'select pvp_wins from public.war_profiles where user_id = $1'),
      ('war_hard', 'select count(*) from public.war_profiles where user_id = $1 and hard_best is not null'),
      ('dungeon_chapter', 'select best_solo_chapter from public.dungeon_profiles where user_id = $1'),
      ('dungeon_best', 'select best_solo from public.dungeon_profiles where user_id = $1'),
      ('village_level', 'select level from public.village_profiles where user_id = $1'),
      ('village_prosperity', 'select prosperity from public.village_profiles where user_id = $1'),
      ('nyang_days', 'select care_days from public.nyang_profiles where user_id = $1'),
      ('ov_dev', 'select dev from public.ov_profiles where user_id = $1')
    ) t(k, sql)
  loop
    begin
      execute q.sql into v using p_user;
      if v is not null then s := s || jsonb_build_object(q.k, v); end if;
    exception when others then
      raise warning '_ach_stats %: %', q.k, sqlerrm; -- 그 게임 표를 못 읽으면 그 값만 뺀다 (표 · 열 이름이 바뀌었으면 로그에 남는다)
    end;
  end loop;
  return s || jsonb_build_object('firsts', public._ach_firsts(p_user));
end $$;
revoke all on function public._ach_stats(uuid) from public, anon, authenticated;

-- 남에게 보여도 되는 기록만 (판 수 · 시아코인 · 출석 · 산 꾸미기 수는 빼고)
create or replace function public._ach_public_stats(p_stats jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
  from jsonb_each(coalesce(p_stats, '{}'::jsonb))
  where key not like 'plays%' and key not in ('days', 'streak', 'coins', 'tried', 'shop')
$$;
revoke all on function public._ach_public_stats(jsonb) from public, anon, authenticated;

-- 업적 목록 + 진행도 (check_achievements · 내 get_profile)
create or replace function public._ach_list(p_user uuid, p_stats jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', d.id, 'game', d.game, 'have', least(coalesce((p_stats ->> d.stat)::numeric, 0), d.need), 'need', d.need, 'at', a.achieved_at) order by d.ord), '[]'::jsonb)
  from public._ach_defs() d left join public.user_achievements a on a.user_id = p_user and a.ach_id = d.id
$$;
revoke all on function public._ach_list(uuid, jsonb) from public, anon, authenticated;

-- ---------- 5. 업적 확인 (로비에 들어올 때) ----------
create or replace function public.check_achievements() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  st jsonb;
  fresh jsonb;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  st := public._ach_stats(me);
  with got as (
    insert into public.user_achievements (user_id, ach_id)
    select me, d.id from public._ach_defs() d
    where coalesce((st ->> d.stat)::numeric, 0) >= d.need
    on conflict do nothing
    returning ach_id
  )
  select coalesce(jsonb_agg(ach_id), '[]'::jsonb) into fresh from got;
  return jsonb_build_object(
    'fresh', fresh,
    'list', public._ach_list(me, st),
    'title', (select title from public.user_style where user_id = me),
    'stats', st);
end $$;
revoke all on function public.check_achievements() from public, anon;
grant execute on function public.check_achievements() to authenticated;

-- 깬 업적의 칭호 하나 달기 (null · '' = 떼기)
create or replace function public.set_title(p_ach text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t text := nullif(trim(coalesce(p_ach, '')), '');
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if t is not null and not exists (select 1 from public.user_achievements where user_id = me and ach_id = t) then
    raise exception 'not achieved';
  end if;
  insert into public.user_style (user_id, title) values (me, t)
    on conflict (user_id) do update set title = excluded.title, updated_at = now();
  return t;
end $$;
revoke all on function public.set_title(text) from public, anon;
grant execute on function public.set_title(text) to authenticated;

-- 프로필 대표 캐릭터: 십이지 12 + 고양이(어느 게임에서든 열었으면)
create or replace function public.set_profile_character(p_id text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_id is null or not (p_id = any (array['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig', 'cat'])) then
    raise exception 'bad character';
  end if;
  if p_id = 'cat' and not exists (select 1 from public.owned_characters where user_id = me and character_id = 'cat') then
    raise exception 'locked character';
  end if;
  insert into public.user_style (user_id, character) values (me, p_id)
    on conflict (user_id) do update set character = excluded.character, updated_at = now();
  return p_id;
end $$;
revoke all on function public.set_profile_character(text) from public, anon;
grant execute on function public.set_profile_character(text) to authenticated;

-- ---------- 6. 꾸미기 상점 (CSS 로만 그리는 것. 모양은 shared/shop.js) ----------
-- slot: name(닉네임 색) · emoji(닉네임 옆 장식) · badge(칭호 배지) · row(랭킹 줄) · card(프로필 카드 무늬) · lobby(로비 배경 무늬)
create or replace function public._cosmetic_items()
returns table (id text, slot text, price int)
language sql immutable as $$
  values
    ('name-sky', 'name', 60), ('name-pink', 'name', 60), ('name-green', 'name', 60), ('name-gold', 'name', 120), ('name-rainbow', 'name', 300),
    ('emoji-clover', 'emoji', 50), ('emoji-heart', 'emoji', 50), ('emoji-star', 'emoji', 80), ('emoji-fire', 'emoji', 80), ('emoji-crown', 'emoji', 200),
    ('badge-sun', 'badge', 80), ('badge-mint', 'badge', 80), ('badge-pink', 'badge', 80), ('badge-candy', 'badge', 150), ('badge-shine', 'badge', 250),
    ('row-gold', 'row', 150), ('row-sky', 'row', 150), ('row-twinkle', 'row', 400),
    ('card-dots', 'card', 100), ('card-stripe', 'card', 100), ('card-check', 'card', 150), ('card-star', 'card', 250),
    ('lobby-dots', 'lobby', 200), ('lobby-check', 'lobby', 250), ('lobby-wave', 'lobby', 300), ('lobby-sunset', 'lobby', 500)
$$;
revoke all on function public._cosmetic_items() from public, anon, authenticated;

create or replace function public._shop_json(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'owned', coalesce((select jsonb_agg(item order by created_at) from public.user_cosmetics where user_id = p_user), '[]'::jsonb),
    'equip', coalesce((select equip from public.user_style where user_id = p_user), '{}'::jsonb),
    'prices', (select jsonb_object_agg(id, price) from public._cosmetic_items()),
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0))
$$;
revoke all on function public._shop_json(uuid) from public, anon, authenticated;

create or replace function public.shop_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  return public._shop_json(me);
end $$;
revoke all on function public.shop_state() from public, anon;
grant execute on function public.shop_state() to authenticated;

-- 사기: 잔액 확인 · 차감 · 쓴 기록(sia_coin_spends, game 'shop') · 이미 산 것은 막는다. 사면 바로 단다
create or replace function public.buy_cosmetic(p_item text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); it record; bal bigint;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into it from public._cosmetic_items() c where c.id = p_item;
  if not found then raise exception 'bad item'; end if;
  perform public._ensure_wallet(me);
  -- 지갑 줄을 먼저 잠가서 두 번 눌러도 한 번만 빠진다
  select sia_coins into bal from public.wallets where user_id = me for update;
  if exists (select 1 from public.user_cosmetics where user_id = me and item = it.id) then
    return public._shop_json(me) || jsonb_build_object('ok', false, 'reason', 'owned');
  end if;
  if bal < it.price then
    return public._shop_json(me) || jsonb_build_object('ok', false, 'reason', 'coin');
  end if;
  perform public._spend_sia_coin(me, it.price, 'shop', it.id);
  insert into public.user_cosmetics (user_id, item, price) values (me, it.id, it.price);
  insert into public.user_style (user_id, equip) values (me, jsonb_build_object(it.slot, it.id))
    on conflict (user_id) do update set equip = public.user_style.equip || jsonb_build_object(it.slot, it.id), updated_at = now();
  return public._shop_json(me) || jsonb_build_object('ok', true);
end $$;
revoke all on function public.buy_cosmetic(text) from public, anon;
grant execute on function public.buy_cosmetic(text) to authenticated;

-- 달기 · 떼기 (p_item 이 null 이면 그 자리를 비운다)
create or replace function public.equip_cosmetic(p_slot text, p_item text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_slot is null or not exists (select 1 from public._cosmetic_items() c where c.slot = p_slot) then raise exception 'bad slot'; end if;
  if p_item is not null then
    if not exists (select 1 from public._cosmetic_items() c where c.id = p_item and c.slot = p_slot) then raise exception 'bad item'; end if;
    if not exists (select 1 from public.user_cosmetics where user_id = me and item = p_item) then raise exception 'not owned'; end if;
  end if;
  insert into public.user_style (user_id, equip)
    values (me, case when p_item is null then '{}'::jsonb else jsonb_build_object(p_slot, p_item) end)
    on conflict (user_id) do update
      set equip = case when p_item is null then public.user_style.equip - p_slot else public.user_style.equip || jsonb_build_object(p_slot, p_item) end,
          updated_at = now();
  return public._shop_json(me);
end $$;
revoke all on function public.equip_cosmetic(text, text) from public, anon;
grant execute on function public.equip_cosmetic(text, text) to authenticated;

-- ---------- 7. 공개 프로필 ----------
-- 화면에 나온 사람들의 칭호 · 대표 캐릭터 · 꾸미기 (로비 바깥 꾸미기 'lobby' 는 빼고). 한 번에 200명까지
create or replace function public.get_public_profiles(p_ids uuid[] default null, p_names text[] default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'nickname', p.nickname, 'title', s.title, 'character', s.character,
      'style', coalesce(s.equip, '{}'::jsonb) - 'lobby')), '[]'::jsonb)
    from (
      select pr.* from public.profiles pr
      where pr.id = any ((coalesce(p_ids, '{}'::uuid[]))[1:200]) or pr.nickname = any ((coalesce(p_names, '{}'::text[]))[1:200])
      limit 400
    ) p
    left join public.user_style s on s.user_id = p.id
  );
end $$;
revoke all on function public.get_public_profiles(uuid[], text[]) from public, anon;
grant execute on function public.get_public_profiles(uuid[], text[]) to authenticated;

-- 프로필 한 사람: 닉네임 · 칭호 · 대표 캐릭터 · 꾸미기 · 깬 업적 · 기록 · 1등인 랭킹 수. 내 것이면 판 수 · 출석까지 (stats 전부)
create or replace function public.get_profile(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); p public.profiles; s public.user_style; st jsonb;
begin
  if me is null then raise exception 'need login'; end if;
  select * into p from public.profiles where id = p_user;
  if not found then return null; end if;
  select * into s from public.user_style where user_id = p_user;
  st := public._ach_stats(p_user);
  return jsonb_build_object(
    'id', p.id, 'nickname', p.nickname, 'me', p.id = me,
    'title', s.title, 'character', s.character,
    'style', case when p.id = me then coalesce(s.equip, '{}'::jsonb) else coalesce(s.equip, '{}'::jsonb) - 'lobby' end,
    'earned', (select coalesce(jsonb_agg(jsonb_build_object('id', a.ach_id, 'at', a.achieved_at) order by a.achieved_at), '[]'::jsonb)
               from public.user_achievements a where a.user_id = p_user),
    'stats', case when p.id = me then st else public._ach_public_stats(st) end,
    'firsts', coalesce((st ->> 'firsts')::int, 0),
    -- 내 것이면 업적 진행도도 (프로필을 열 때 check_achievements 로 다시 세지 않게)
    'list', case when p.id = me then public._ach_list(p_user, st) end,
    'cat', exists (select 1 from public.owned_characters where user_id = p_user and character_id = 'cat'));
end $$;
revoke all on function public.get_profile(uuid) from public, anon;
grant execute on function public.get_profile(uuid) to authenticated;
