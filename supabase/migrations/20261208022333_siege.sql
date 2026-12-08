-- 시아공성전 (games/siege): 가로 화면 공성 대전 · 혼자하기 12지역 × 3판 · 1:1 친구 대전 / 빠른 대전
--
-- 규칙은 한 벌 (supabase/functions/_shared/siege/). 판은 기기에서 돌고, Edge Function siege-finish 가 입력 목록을
-- 서버가 정한 시드로 다시 돌려 *_verified (service_role 만)로 보낸다. SQL 은 저장 · 권한 · 엽전만 맡는다.
-- 숫자는 _siege_const() 한 곳 = _shared/siege/data.ts 의 SIEGE_RULES · ECON · TIERS (games/siege/tests/sql.test.ts 가 대조).
--
--   siege_state()                    → { coins, levels, upgrades, unlocked, decks, stages, total_stars, cleared, codex{foes,bosses},
--                                        rating, tier, tierId, wins, losses, draws, pvp_today, rules }   (처음 부르면 줄을 만든다)
--   siege_save_decks(decks jsonb)    → state. 덱 3개 × 서로 다른 영웅 6명 (연 영웅만, 고양이는 산 사람만)
--   siege_level_up(hero)             → state. 'not enough coins' · 'max level' · 'locked hero'
--   siege_upgrade(kind)              → state. castle|energy|regen|drum|coin, 'not enough coins' · 'max upgrade' · 'bad upgrade'
--   siege_start(stage, deck text[])  → { run, seed, levels, upgrades, rules }   'locked stage' · 'bad stage' · 'bad deck' · 'locked hero' · 'locked character'
--   siege_finish_verified(run, result)   service_role (siege-finish): 별 · 엽전 · 처음 깸 · 영웅 해금 · 도감 · 해피코인
--                                    → { ok, winner, stars, newStars, coins, firstClear, unlocked, codexNew, gotCoin, state }   'no run' · 'done' · 'too late' · 'too fast' · 'bad result'
--   siege_pvp_open(opp, mode)        → { match, seed, rules }   방장(왼쪽 0). mode 'quick' | 'friend'. 'bad game' · 'busy'
--   siege_pvp_join(match)            → { match, seed, host, guest, mode, rules }   손님(오른쪽 1), 열린 지 5분 안. 'no match' · 'too late'
--   siege_pvp_verified(match, reporter, result, decks)   service_role (siege-finish): 처음 확인된 보고 하나만 기록 (친목용 — 조작 방지는 가볍게),
--                                    두 번째 보고는 저장된 결과를 돌려준다 → { ok, winner, recorded, rating, delta, coins, gotCoin, state }
--
-- 지역 r 열림: r = 1 이거나 (r−1)-3 (보스 성)을 깼고 모은 별 ≥ (r−1) × 5. x-1 은 지역 x 가 열려야, x-2 는 x-1, x-3 은 x-2 를 깨야.
-- 지역 1..6 의 보스 성을 처음 깨면 REGION_UNLOCK 영웅이 열린다. 고양이는 공용 구매 (buy_character('siege','cat'), 혼자하기 3지역).
-- 엽전(siege_profiles.coins, 이 게임 전용): 혼자하기 = soloCoins (data.ts), 대전(친구 · 빠른) 승 30 · 패 10 · 무 15, 하루(한국 날짜) 10판까지.
-- 대전 점수: 빠른 대전만 Elo (K 32, 1000 시작), 승 · 패 · 무 · 자주 쓴 영웅도 빠른 대전만 센다.
-- 해피코인: 끝난 판마다 _grant_sia_coin('siege', 'run:<id>' | 'pvp:<id>') (15초 · 하루 100개 규칙 그대로) — 주말 이벤트 · 판 수는 sia_coin_logs 로 센다.
-- 랭킹 (관리자 빼고): siege_stage_ranking (별 → 깬 판 수 → 먼저), siege_pvp_ranking (점수 → 먼저, 빠른 대전만).

-- ---------- 숫자 (data.ts 와 같게) ----------

create or replace function public._siege_const() returns jsonb language sql immutable as $$
  select '{
    "rules": 1,
    "tps": 20,
    "econ": {
      "winBase": 20, "winPerRegion": 6, "lose": 5, "firstBase": 40, "firstPerRegion": 10, "newStar": 15, "coinUpgradePct": 5,
      "pvpWin": 30, "pvpLose": 10, "pvpDraw": 15, "pvpDailyCap": 10,
      "levelA": 20, "levelB": 5, "upgradeStep": 100, "eloStart": 1000, "eloK": 32
    },
    "maxLevel": 12,
    "maxUpgrade": 5,
    "upgradeKeys": ["castle", "energy", "regen", "drum", "coin"],
    "heroes": ["rat", "ox", "tiger", "rabbit", "dragon", "snake", "horse", "sheep", "monkey", "rooster", "dog", "pig", "cat"],
    "start": ["rat", "ox", "tiger", "rabbit", "dragon", "snake"],
    "regionUnlock": {"1": "horse", "2": "sheep", "3": "monkey", "4": "rooster", "5": "dog", "6": "pig"},
    "bosses": ["bigDokkaebi", "dueoksini", "bulgasal", "jangsanbeom", "centipede", "gumiho", "guardCaptain", "yagwanggwi", "imugi", "reaper", "gangcheori", "yeomra"],
    "foes": ["imp", "wisp", "club", "water", "fox", "bamboo", "guard", "skeleton", "spirit"],
    "regions": 12,
    "regionStars": 5,
    "catNeed": 3,
    "tiers": [
      {"id": "wood", "name": "나무", "min": null}, {"id": "stone", "name": "돌", "min": 900}, {"id": "bronze", "name": "청동", "min": 1000},
      {"id": "silver", "name": "은", "min": 1100}, {"id": "gold", "name": "금", "min": 1200}, {"id": "jade", "name": "옥", "min": 1300},
      {"id": "dragon", "name": "용", "min": 1450}
    ],
    "joinMin": 5,
    "openMax": 10,
    "runHours": 24
  }'::jsonb
$$;
-- 숫자뿐이라 누구나 읽어도 된다 (랭킹 뷰가 _siege_tier 로 부른다)
grant execute on function public._siege_const() to anon, authenticated;

-- 점수 → 등급 줄 {id, name, min}
create or replace function public._siege_tier(p_rating int) returns jsonb language sql immutable as $$
  select t from jsonb_array_elements(public._siege_const()->'tiers') with ordinality as x(t, i)
  where coalesce((t->>'min')::int, -2147483648) <= coalesce(p_rating, 0)
  order by i desc limit 1
$$;
grant execute on function public._siege_tier(int) to anon, authenticated;

-- ---------- 표 ----------

create table if not exists public.siege_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  coins int not null default 0 check (coins >= 0),
  levels jsonb not null default '{}'::jsonb,
  upgrades jsonb not null default '{"castle": 0, "energy": 0, "regen": 0, "drum": 0, "coin": 0}'::jsonb,
  unlocked text[] not null default array['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake']::text[],
  decks jsonb not null default '[["rat","ox","tiger","rabbit","dragon","snake"],["rat","ox","tiger","rabbit","dragon","snake"],["rat","ox","tiger","rabbit","dragon","snake"]]'::jsonb,
  codex jsonb not null default '{"foes": [], "bosses": []}'::jsonb,
  total_stars int not null default 0 check (total_stars >= 0),
  cleared int not null default 0 check (cleared >= 0),
  stars_at timestamptz,
  rating int not null default 1000,
  wins int not null default 0,
  losses int not null default 0,
  draws int not null default 0,
  rating_at timestamptz,
  -- 빠른 대전 덱에 넣은 횟수 {hero: n} (랭킹의 자주 쓴 영웅 3)
  hero_use jsonb not null default '{}'::jsonb,
  pvp_day date,
  pvp_today int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.siege_profiles enable row level security;
revoke all on public.siege_profiles from anon, authenticated;

create table if not exists public.siege_stages (
  user_id uuid not null references public.profiles(id) on delete cascade,
  stage text not null check (stage ~ '^([1-9]|1[0-2])-[1-3]$'),
  stars smallint not null check (stars between 1 and 3),
  cleared_at timestamptz not null default now(),
  best_at timestamptz not null default now(),
  primary key (user_id, stage)
);
alter table public.siege_stages enable row level security;
revoke all on public.siege_stages from anon, authenticated;

create table if not exists public.siege_runs (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  stage text not null,
  seed int not null check (seed >= 0),
  deck text[] not null,
  levels jsonb not null,
  upgrades jsonb not null,
  rules int not null,
  started_at timestamptz not null default now(),
  done boolean not null default false,
  finished_at timestamptz,
  winner smallint,
  stars smallint,
  coins int,
  result jsonb
);
create index if not exists siege_runs_user_idx on public.siege_runs (user_id, started_at desc);
alter table public.siege_runs enable row level security;
revoke all on public.siege_runs from anon, authenticated;

create table if not exists public.siege_matches (
  id bigint generated always as identity primary key,
  host uuid not null references public.profiles(id) on delete cascade,
  guest uuid not null references public.profiles(id) on delete cascade,
  mode text not null check (mode in ('quick', 'friend')),
  seed int not null check (seed >= 0),
  rules int not null,
  status text not null default 'open' check (status in ('open', 'playing', 'done')),
  winner smallint check (winner in (-1, 0, 1)),
  -- [{rating, delta, coins, sia}, {…}] (0 = 방장, 1 = 손님)
  deltas jsonb,
  decks jsonb,
  result jsonb,
  recorded_by uuid,
  created_at timestamptz not null default now(),
  joined_at timestamptz,
  ended_at timestamptz,
  check (host <> guest)
);
create index if not exists siege_matches_host_idx on public.siege_matches (host, created_at desc);
create index if not exists siege_matches_guest_idx on public.siege_matches (guest, created_at desc);
alter table public.siege_matches enable row level security;
revoke all on public.siege_matches from anon, authenticated;

-- ---------- 안에서 쓰는 것 ----------

create or replace function public._siege_profile(p_user uuid) returns public.siege_profiles
language plpgsql security definer set search_path = public as $$
declare p public.siege_profiles;
begin
  insert into public.siege_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into p from public.siege_profiles where user_id = p_user;
  return p;
end $$;
revoke all on function public._siege_profile(uuid) from public, anon, authenticated;

-- 이 영웅을 쓸 수 있나 (고양이는 owned_characters)
create or replace function public._siege_owned(p_user uuid, p_hero text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_hero = 'cat' then exists (select 1 from public.owned_characters where user_id = p_user and game = 'siege' and character_id = 'cat')
    else exists (select 1 from public.siege_profiles where user_id = p_user and p_hero = any(unlocked)) end
$$;
revoke all on function public._siege_owned(uuid, text) from public, anon, authenticated;

-- 덱 하나 확인 (6명 · 서로 다름 · 아는 영웅 · 쓸 수 있음) → text[]
create or replace function public._siege_check_deck(p_user uuid, p_deck jsonb) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare d text[]; h text; k jsonb := public._siege_const();
begin
  if p_deck is null or jsonb_typeof(p_deck) <> 'array' or jsonb_array_length(p_deck) <> 6 then raise exception 'bad deck'; end if;
  if exists (select 1 from jsonb_array_elements(p_deck) e where jsonb_typeof(e) <> 'string') then raise exception 'bad deck'; end if;
  select array_agg(e order by i) into d from jsonb_array_elements_text(p_deck) with ordinality as x(e, i);
  if (select count(distinct e) from unnest(d) e) <> 6 then raise exception 'bad deck'; end if;
  foreach h in array d loop
    if not (k->'heroes' ? h) then raise exception 'bad deck'; end if;
    if h = 'cat' then perform public._check_character(p_user, 'cat', 'siege');
    elsif not public._siege_owned(p_user, h) then raise exception 'locked hero'; end if;
  end loop;
  return d;
end $$;
revoke all on function public._siege_check_deck(uuid, jsonb) from public, anon, authenticated;

-- 지역 r 이 열렸나
create or replace function public._siege_region_open(p_user uuid, p_region int) returns boolean
language sql stable security definer set search_path = public as $$
  select p_region = 1 or (p_region between 2 and (public._siege_const()->>'regions')::int
    and exists (select 1 from public.siege_stages where user_id = p_user and stage = (p_region - 1)::text || '-3')
    and coalesce((select total_stars from public.siege_profiles where user_id = p_user), 0) >= (p_region - 1) * (public._siege_const()->>'regionStars')::int)
$$;
revoke all on function public._siege_region_open(uuid, int) from public, anon, authenticated;

-- 판이 열렸나 ('r-s')
create or replace function public._siege_stage_open(p_user uuid, p_stage text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r int; s int;
begin
  if p_stage is null or p_stage !~ '^([1-9]|1[0-2])-[1-3]$' then return false; end if;
  r := split_part(p_stage, '-', 1)::int; s := split_part(p_stage, '-', 2)::int;
  if not public._siege_region_open(p_user, r) then return false; end if;
  return s = 1 or exists (select 1 from public.siege_stages where user_id = p_user and stage = r::text || '-' || (s - 1)::text);
end $$;
revoke all on function public._siege_stage_open(uuid, text) from public, anon, authenticated;

-- 화면에 줄 상태 (siege_state 와 같은 모양)
create or replace function public._siege_state(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.siege_profiles; k jsonb := public._siege_const(); lv jsonb; t jsonb; today int;
begin
  select * into p from public.siege_profiles where user_id = p_user;
  select jsonb_object_agg(h, coalesce((p.levels->>h)::int, 1)) into lv from jsonb_array_elements_text(k->'heroes') h;
  t := public._siege_tier(p.rating);
  today := case when p.pvp_day = public._kst_today() then p.pvp_today else 0 end;
  return jsonb_build_object(
    'coins', p.coins, 'levels', lv, 'upgrades', p.upgrades, 'unlocked', to_jsonb(p.unlocked), 'decks', p.decks,
    'stages', coalesce((select jsonb_object_agg(stage, stars) from public.siege_stages where user_id = p_user), '{}'::jsonb),
    'total_stars', p.total_stars, 'cleared', p.cleared, 'codex', p.codex,
    'rating', p.rating, 'tier', t->>'name', 'tierId', t->>'id', 'wins', p.wins, 'losses', p.losses, 'draws', p.draws,
    'pvp_today', today, 'rules', (k->>'rules')::int);
end $$;
revoke all on function public._siege_state(uuid) from public, anon, authenticated;

create or replace function public._siege_me() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  return me;
end $$;
revoke all on function public._siege_me() from public, anon, authenticated;

-- ---------- 화면이 부르는 것 ----------

create or replace function public.siege_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._siege_me();
begin
  perform public._siege_profile(me);
  return public._siege_state(me);
end $$;
revoke all on function public.siege_state() from public, anon;
grant execute on function public.siege_state() to authenticated;

create or replace function public.siege_save_decks(p_decks jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._siege_me(); out jsonb := '[]'::jsonb; d jsonb;
begin
  perform public._siege_profile(me);
  if p_decks is null or jsonb_typeof(p_decks) <> 'array' or jsonb_array_length(p_decks) <> 3 then raise exception 'bad deck'; end if;
  for d in select e from jsonb_array_elements(p_decks) e loop
    out := out || jsonb_build_array(to_jsonb(public._siege_check_deck(me, d)));
  end loop;
  update public.siege_profiles set decks = out, updated_at = now() where user_id = me;
  return public._siege_state(me);
end $$;
revoke all on function public.siege_save_decks(jsonb) from public, anon;
grant execute on function public.siege_save_decks(jsonb) to authenticated;

create or replace function public.siege_level_up(p_hero text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._siege_me(); p public.siege_profiles; k jsonb := public._siege_const(); l int; cost int;
begin
  perform public._siege_profile(me);
  select * into p from public.siege_profiles where user_id = me for update;
  if p_hero is null or not (k->'heroes' ? p_hero) or not public._siege_owned(me, p_hero) then raise exception 'locked hero'; end if;
  l := coalesce((p.levels->>p_hero)::int, 1);
  if l >= (k->>'maxLevel')::int then raise exception 'max level'; end if;
  cost := (k#>>'{econ,levelA}')::int * l + (k#>>'{econ,levelB}')::int * l * l;
  if p.coins < cost then raise exception 'not enough coins'; end if;
  update public.siege_profiles set coins = coins - cost, levels = levels || jsonb_build_object(p_hero, l + 1), updated_at = now()
    where user_id = me;
  return public._siege_state(me);
end $$;
revoke all on function public.siege_level_up(text) from public, anon;
grant execute on function public.siege_level_up(text) to authenticated;

create or replace function public.siege_upgrade(p_kind text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._siege_me(); p public.siege_profiles; k jsonb := public._siege_const(); s int; cost int;
begin
  perform public._siege_profile(me);
  select * into p from public.siege_profiles where user_id = me for update;
  if p_kind is null or not (k->'upgradeKeys' ? p_kind) then raise exception 'bad upgrade'; end if;
  s := coalesce((p.upgrades->>p_kind)::int, 0) + 1;
  if s > (k->>'maxUpgrade')::int then raise exception 'max upgrade'; end if;
  cost := (k#>>'{econ,upgradeStep}')::int * s;
  if p.coins < cost then raise exception 'not enough coins'; end if;
  update public.siege_profiles set coins = coins - cost, upgrades = upgrades || jsonb_build_object(p_kind, s), updated_at = now()
    where user_id = me;
  return public._siege_state(me);
end $$;
revoke all on function public.siege_upgrade(text) from public, anon;
grant execute on function public.siege_upgrade(text) to authenticated;

create or replace function public.siege_start(p_stage text, p_deck text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._siege_me(); p public.siege_profiles; k jsonb := public._siege_const();
  d text[]; lv jsonb; rid bigint; sd int := floor(random() * 2147483647)::int;
begin
  perform public._require_open('siege');
  p := public._siege_profile(me);
  if p_stage is null or p_stage !~ '^([1-9]|1[0-2])-[1-3]$' then raise exception 'bad stage'; end if;
  if not public._siege_stage_open(me, p_stage) then raise exception 'locked stage'; end if;
  d := public._siege_check_deck(me, to_jsonb(p_deck));
  select jsonb_object_agg(h, coalesce((p.levels->>h)::int, 1)) into lv from unnest(d) h;
  -- 끝을 보내지 않은 오래된 판 정리
  delete from public.siege_runs where user_id = me and not done and started_at < now() - interval '2 days';
  insert into public.siege_runs (user_id, stage, seed, deck, levels, upgrades, rules)
    values (me, p_stage, sd, d, lv, p.upgrades, (k->>'rules')::int) returning id into rid;
  return jsonb_build_object('run', rid, 'seed', sd, 'levels', lv, 'upgrades', p.upgrades, 'rules', (k->>'rules')::int);
end $$;
revoke all on function public.siege_start(text, text[]) from public, anon;
grant execute on function public.siege_start(text, text[]) to authenticated;

-- siege-finish (service_role): 다시 돌린 결과 p_result = { winner, ticks, stars, foesSeen, … }
create or replace function public.siege_finish_verified(p_run bigint, p_result jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.siege_runs; k jsonb := public._siege_const(); e jsonb := k->'econ';
  w int; st int; tk int; win boolean; reg int; sub int; prev int; fc boolean := false; ns int := 0; c int;
  newhero text; got boolean; quick boolean; f text; cx jsonb; cnew text[] := '{}'; p public.siege_profiles;
begin
  select * into ru from public.siege_runs where id = p_run for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.done then raise exception 'done'; end if;
  if ru.started_at < now() - make_interval(hours => (k->>'runHours')::int) then raise exception 'too late'; end if;
  w := (p_result->>'winner')::int; st := (p_result->>'stars')::int; tk := (p_result->>'ticks')::int;
  if w is null or w not in (-1, 0, 1) or st is null or st not between 0 and 3 or tk is null or tk < 0 then raise exception 'bad result'; end if;
  -- 혼자하기는 2배속까지: 판 시간의 절반보다 (5초 여유) 빨리 끝날 수 없다
  if extract(epoch from (now() - ru.started_at)) + 5 < tk::numeric / ((k->>'tps')::int * 2) then raise exception 'too fast'; end if;
  win := w = 0;
  if not win then st := 0; end if;
  reg := split_part(ru.stage, '-', 1)::int; sub := split_part(ru.stage, '-', 2)::int;

  p := public._siege_profile(ru.user_id);
  select * into p from public.siege_profiles where user_id = ru.user_id for update;
  select stars into prev from public.siege_stages where user_id = ru.user_id and stage = ru.stage for update;
  if win then
    fc := prev is null;
    ns := greatest(0, st - coalesce(prev, 0));
    insert into public.siege_stages as s (user_id, stage, stars) values (ru.user_id, ru.stage, st)
    on conflict (user_id, stage) do update set
      best_at = case when excluded.stars > s.stars then now() else s.best_at end,
      stars = greatest(s.stars, excluded.stars);
  end if;
  -- 엽전 = data.ts soloCoins (엽전 강화는 판을 시작할 때의 단계)
  c := case when win then (e->>'winBase')::int + (e->>'winPerRegion')::int * (reg - 1) else (e->>'lose')::int end;
  if win and fc then c := c + (e->>'firstBase')::int + (e->>'firstPerRegion')::int * (reg - 1); end if;
  if win then c := c + (e->>'newStar')::int * ns; end if;
  c := (c * (100 + (e->>'coinUpgradePct')::int * coalesce((ru.upgrades->>'coin')::int, 0))) / 100;
  -- 30초(600틱) 안에 그만둔 판은 엽전 · 해피코인 없음 (시작 → 바로 그만두기로 모으지 못하게)
  quick := not win and (p_result->>'quitBy') = '0' and coalesce((p_result->>'ticks')::int, 0) < 600;
  if quick then c := 0; end if;

  -- 보스 성을 처음 깨면 그 지역 영웅
  if win and fc and sub = 3 then
    newhero := k->'regionUnlock'->>reg::text;
    if newhero is not null and newhero = any(p.unlocked) then newhero := null; end if;
  end if;

  -- 도감: 처음 본 요괴 · 보스
  cx := p.codex;
  if jsonb_typeof(p_result->'foesSeen') = 'array' then
    for f in select x from jsonb_array_elements_text(p_result->'foesSeen') with ordinality as y(x, i) order by i loop
      if k->'bosses' ? f then
        if not (cx->'bosses' ? f) then cx := jsonb_set(cx, '{bosses}', (cx->'bosses') || to_jsonb(f)); cnew := cnew || f; end if;
      elsif k->'foes' ? f then
        if not (cx->'foes' ? f) then cx := jsonb_set(cx, '{foes}', (cx->'foes') || to_jsonb(f)); cnew := cnew || f; end if;
      end if;
    end loop;
  end if;

  update public.siege_profiles set
    coins = coins + c,
    total_stars = total_stars + ns,
    cleared = cleared + (case when fc then 1 else 0 end),
    stars_at = case when ns > 0 or fc then now() else stars_at end,
    unlocked = case when newhero is null then unlocked else unlocked || newhero end,
    codex = cx,
    updated_at = now()
  where user_id = ru.user_id;
  update public.siege_runs set done = true, finished_at = now(), winner = w, stars = st, coins = c, result = p_result where id = ru.id;
  got := case when quick then false else public._grant_sia_coin(ru.user_id, 'siege', 'run:' || ru.id::text) end;
  return jsonb_build_object('ok', true, 'winner', w, 'stars', st, 'newStars', ns, 'coins', c, 'firstClear', fc,
    'unlocked', newhero, 'codexNew', to_jsonb(cnew), 'gotCoin', got, 'state', public._siege_state(ru.user_id));
end $$;
revoke all on function public.siege_finish_verified(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.siege_finish_verified(bigint, jsonb) to service_role;

-- ---------- 1:1 ----------

-- 방장(왼쪽 0): 판을 열고 서버가 시드를 정한다
create or replace function public.siege_pvp_open(p_opp uuid, p_mode text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._siege_me(); k jsonb := public._siege_const(); n int; mid bigint; sd int := floor(random() * 2147483647)::int;
begin
  perform public._require_open('siege');
  if p_mode is null or p_mode not in ('quick', 'friend') or p_opp is null or p_opp = me
     or not exists (select 1 from public.profiles where id = p_opp) then
    raise exception 'bad game';
  end if;
  perform public._siege_profile(me);
  -- 치우기: 손님이 안 들어온 판 (한 시간 뒤) · 끝나지 않은 채 사흘 지난 판
  delete from public.siege_matches
    where (joined_at is null and created_at < now() - interval '1 hour')
       or (status <> 'done' and created_at < now() - interval '3 days');
  select count(*) into n from public.siege_matches
    where host = me and joined_at is null and created_at > now() - make_interval(mins => (k->>'joinMin')::int);
  if n >= (k->>'openMax')::int then raise exception 'busy'; end if;
  insert into public.siege_matches (host, guest, mode, seed, rules) values (me, p_opp, p_mode, sd, (k->>'rules')::int)
    returning id into mid;
  return jsonb_build_object('match', mid, 'seed', sd, 'rules', (k->>'rules')::int);
end $$;
revoke all on function public.siege_pvp_open(uuid, text) from public, anon;
grant execute on function public.siege_pvp_open(uuid, text) to authenticated;

-- 손님(오른쪽 1): 내가 그 판의 상대일 때만, 열린 지 5분 안
create or replace function public.siege_pvp_join(p_match bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := public._siege_me(); k jsonb := public._siege_const(); m public.siege_matches;
begin
  perform public._require_open('siege');
  select * into m from public.siege_matches where id = p_match for update;
  if m.id is null or m.guest <> me then raise exception 'no match'; end if;
  if m.joined_at is null then
    if m.created_at < now() - make_interval(mins => (k->>'joinMin')::int) then raise exception 'too late'; end if;
    update public.siege_matches set joined_at = now(), status = 'playing' where id = m.id;
  end if;
  perform public._siege_profile(me);
  return jsonb_build_object('match', m.id, 'seed', m.seed, 'host', m.host, 'guest', m.guest, 'mode', m.mode, 'rules', m.rules);
end $$;
revoke all on function public.siege_pvp_join(bigint) from public, anon;
grant execute on function public.siege_pvp_join(bigint) to authenticated;

-- 한 사람의 대전 엽전 (하루 pvpDailyCap 판까지) → 받은 엽전
create or replace function public._siege_pvp_coins(p_user uuid, p_amount int) returns int
language plpgsql security definer set search_path = public as $$
declare p public.siege_profiles; d date := public._kst_today(); n int;
begin
  select * into p from public.siege_profiles where user_id = p_user for update;
  n := case when p.pvp_day = d then p.pvp_today else 0 end;
  if n >= (public._siege_const()#>>'{econ,pvpDailyCap}')::int then
    update public.siege_profiles set pvp_day = d, pvp_today = n where user_id = p_user;
    return 0;
  end if;
  update public.siege_profiles set pvp_day = d, pvp_today = n + 1, coins = coins + p_amount, updated_at = now() where user_id = p_user;
  return p_amount;
end $$;
revoke all on function public._siege_pvp_coins(uuid, int) from public, anon, authenticated;

-- siege-finish (service_role): p_reporter 가 보낸 양쪽 입력을 다시 돌린 결과. 처음 온 보고 하나만 기록한다
create or replace function public.siege_pvp_verified(p_match bigint, p_reporter uuid, p_result jsonb, p_decks jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.siege_matches; k jsonb := public._siege_const(); e jsonb := k->'econ';
  w int; side int; rec boolean := false; ra int; rb int; d int := 0; s numeric; c0 int; c1 int; g0 boolean; g1 boolean; h text;
  quick boolean;
begin
  select * into m from public.siege_matches where id = p_match for update;
  if m.id is null then raise exception 'no match'; end if;
  if p_reporter is null or p_reporter not in (m.host, m.guest) then raise exception 'not player'; end if;
  if m.joined_at is null then raise exception 'not joined'; end if;
  side := case when p_reporter = m.host then 0 else 1 end;
  if m.status <> 'done' then
    w := (p_result->>'winner')::int;
    if w is null or w not in (-1, 0, 1) or p_decks is null or jsonb_typeof(p_decks) <> 'array' or jsonb_array_length(p_decks) <> 2 then
      raise exception 'bad result';
    end if;
    quick := m.mode = 'quick';
    perform public._siege_profile(m.host);
    perform public._siege_profile(m.guest);
    -- 두 줄을 같은 순서로 잠근다
    perform 1 from public.siege_profiles where user_id in (m.host, m.guest) order by user_id for update;
    if quick then
      select rating into ra from public.siege_profiles where user_id = m.host;
      select rating into rb from public.siege_profiles where user_id = m.guest;
      s := case w when 0 then 1 when 1 then 0 else 0.5 end;
      d := round((e->>'eloK')::int * (s - 1 / (1 + power(10::numeric, (rb - ra)::numeric / 400))))::int;
      update public.siege_profiles set rating = rating + d, rating_at = now(),
        wins = wins + (case when w = 0 then 1 else 0 end), losses = losses + (case when w = 1 then 1 else 0 end),
        draws = draws + (case when w = -1 then 1 else 0 end), updated_at = now()
        where user_id = m.host;
      update public.siege_profiles set rating = rating - d, rating_at = now(),
        wins = wins + (case when w = 1 then 1 else 0 end), losses = losses + (case when w = 0 then 1 else 0 end),
        draws = draws + (case when w = -1 then 1 else 0 end), updated_at = now()
        where user_id = m.guest;
      -- 자주 쓴 영웅
      for h in select jsonb_array_elements_text(p_decks->0) loop
        update public.siege_profiles set hero_use = hero_use || jsonb_build_object(h, coalesce((hero_use->>h)::int, 0) + 1) where user_id = m.host;
      end loop;
      for h in select jsonb_array_elements_text(p_decks->1) loop
        update public.siege_profiles set hero_use = hero_use || jsonb_build_object(h, coalesce((hero_use->>h)::int, 0) + 1) where user_id = m.guest;
      end loop;
    end if;
    c0 := public._siege_pvp_coins(m.host, (e->>(case w when 0 then 'pvpWin' when 1 then 'pvpLose' else 'pvpDraw' end))::int);
    c1 := public._siege_pvp_coins(m.guest, (e->>(case w when 1 then 'pvpWin' when 0 then 'pvpLose' else 'pvpDraw' end))::int);
    g0 := public._grant_sia_coin(m.host, 'siege', 'pvp:' || m.id::text);
    g1 := public._grant_sia_coin(m.guest, 'siege', 'pvp:' || m.id::text);
    update public.siege_matches set status = 'done', winner = w, decks = p_decks, ended_at = now(), recorded_by = p_reporter,
      result = p_result - 'heroes',
      deltas = jsonb_build_array(
        jsonb_build_object('delta', case when quick then d else 0 end, 'coins', c0, 'sia', g0),
        jsonb_build_object('delta', case when quick then -d else 0 end, 'coins', c1, 'sia', g1))
      where id = m.id;
    rec := true;
    select * into m from public.siege_matches where id = p_match;
  end if;
  return jsonb_build_object('ok', true, 'winner', m.winner, 'recorded', rec,
    'rating', (select rating from public.siege_profiles where user_id = p_reporter),
    'delta', (m.deltas->side->>'delta')::int, 'coins', (m.deltas->side->>'coins')::int, 'gotCoin', (m.deltas->side->>'sia')::boolean,
    'state', public._siege_state(p_reporter));
end $$;
revoke all on function public.siege_pvp_verified(bigint, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.siege_pvp_verified(bigint, uuid, jsonb, jsonb) to service_role;

-- ---------- 랭킹 (관리자는 빼고) ----------

create or replace view public.siege_stage_ranking as
  select s.user_id, p.nickname, s.total_stars, s.cleared, s.stars_at as reached_at,
    (row_number() over (order by s.total_stars desc, s.cleared desc, s.stars_at asc, s.user_id))::int as place,
    (count(*) over ())::int as total
  from public.siege_profiles s join public.profiles p on p.id = s.user_id
  where s.total_stars > 0 and not coalesce(p.is_admin, false);
revoke all on public.siege_stage_ranking from anon, authenticated;
grant select on public.siege_stage_ranking to anon, authenticated;

create or replace view public.siege_pvp_ranking as
  select s.user_id, p.nickname, s.rating, public._siege_tier(s.rating)->>'name' as tier, public._siege_tier(s.rating)->>'id' as tier_id,
    s.wins, s.losses, s.draws,
    coalesce((select array_agg(u.key order by u.n desc, u.key) from (
      select key, value::int as n from jsonb_each_text(s.hero_use) order by value::int desc, key limit 3) u), '{}'::text[]) as top_heroes,
    s.rating_at as reached_at,
    (row_number() over (order by s.rating desc, s.rating_at asc, s.user_id))::int as place,
    (count(*) over ())::int as total
  from public.siege_profiles s join public.profiles p on p.id = s.user_id
  where s.wins + s.losses + s.draws > 0 and not coalesce(p.is_admin, false);
revoke all on public.siege_pvp_ranking from anon, authenticated;
grant select on public.siege_pvp_ranking to anon, authenticated;

-- ---------- 고양이 · 주말 이벤트 ----------

-- 고양이 구매 조건: 혼자하기 지역 3개 클리어 (보스 성 x-3 을 깬 지역 수)
create or replace function public._cat_progress_siege(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'have', least((select count(*)::int from public.siege_stages where user_id = p_user and stage like '%-3'), (public._siege_const()->>'catNeed')::int),
    'need', (public._siege_const()->>'catNeed')::int)
$$;
revoke all on function public._cat_progress_siege(uuid) from public, anon, authenticated;

-- 156_war.sql 의 목록에 'siege' 를 더한다 (shared/characters.js CHARACTER_GAMES 와 같게)
create or replace function public._character_games() returns text[]
language sql immutable as $$
  select array['tank','race','volleyball','survival','defense','charge','finger','village','twelve','card','ace','walk','bubble','war','dodge','siege']::text[]
$$;
revoke all on function public._character_games() from public, anon, authenticated;

-- 20261207020548_weekend_event.sql 의 돌림 후보에 'siege' 를 더한다 (20261208012054_dodge.sql 의 목록 + siege)
create or replace function public._weekend_games() returns table (id text, plays text[], ord int)
language sql immutable as $$
  select t.id, t.plays, t.ord::int from (values
    ('tank', array['tank', 'target'], 1), ('matgo', array['matgo'], 2), ('casino', array['poker', 'holdem', 'blackjack', 'roulette'], 3),
    ('race', array['race'], 4), ('volleyball', array['volleyball'], 5), ('survival', array['survival'], 6), ('defense', array['defense'], 7),
    ('charge', array['charge'], 8), ('finger', array['finger'], 9), ('twelve', array['twelve'], 10), ('tower', array['tower'], 11),
    ('card', array['card'], 12), ('pang', array['pang'], 13), ('ace', array['ace'], 14), ('block', array['block'], 15),
    ('swipe', array['swipe'], 16), ('fruit', array['fruit'], 17), ('box', array['box'], 18), ('traffic', array['traffic'], 19),
    ('wall', array['wall'], 20), ('walk', array['walk'], 21), ('bubble', array['bubble'], 22), ('war', array['war'], 23),
    ('dungeon', array['dungeon'], 24), ('dodge', array['dodge'], 25), ('siege', array['siege'], 26)
  ) as t(id, plays, ord)
$$;
revoke all on function public._weekend_games() from public, anon, authenticated;

insert into public.app_settings (key, value) values ('game_open:siege', 'false'::jsonb) on conflict (key) do nothing;
