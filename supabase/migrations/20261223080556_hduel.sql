-- 해피듀얼 (games/hduel): 유닛 5장 덱 · 소환과 합성 · 자동 전투의 1:1 대결. 상대는 AI 또는 다른 사람이 저장해 둔 덱(AI 가 대신 운용).
-- 규칙은 SQL 에 없다: supabase/functions/_shared/hduel 을 화면과 Edge Function hduel-finish 가 같이 쓴다 ('끝에 재생', 본보기 block-finish).
--   hduel_start 가 씨앗 · 내 덱 · 상대 덱을 적어 두고 → 화면이 입력 기록을 보내면 hduel-finish 가 다시 돌려 → hduel_finish_verified 가 기록한다.
-- 여기 있는 것: 가진 유닛 · 승리 수 · 랭킹 점수 · 유닛 고르기(뽑기 상자 없음: 정해진 승리 수마다 없는 유닛 3장 중 하나) · 해피코인 · 하루 미션.
-- 유닛 이름 목록(_hduel_units)과 고르기 승리 수(_hduel_pick_wins)는 _shared/hduel/data.ts 의 'k_fire','k_water','k_wind','k_earth','k_lightning','k_nature','k_poison','k_gravity','k_light','k_dark','b_slime','b_treant','b_serpent','b_sphinx','b_dragon','b_fallen','b_tower','b_giant','b_guardian','b_sky' · K.pickWins 와 같아야 한다 (scripts/pg-hduel.ts 가 확인).

create or replace function public._hduel_rules() returns int language sql immutable as $$ select 1 $$;
revoke all on function public._hduel_rules() from public, anon, authenticated;
create or replace function public._hduel_units() returns text[] language sql immutable as $$
  select array['k_fire','k_water','k_wind','k_earth','k_lightning','k_nature','k_poison','k_gravity','k_light','k_dark','b_slime','b_treant','b_serpent','b_sphinx','b_dragon','b_fallen','b_tower','b_giant','b_guardian','b_sky']::text[] $$;
revoke all on function public._hduel_units() from public, anon, authenticated;
create or replace function public._hduel_starters() returns text[] language sql immutable as $$
  select array['k_fire','k_water','k_wind','k_earth','b_slime']::text[] $$;
revoke all on function public._hduel_starters() from public, anon, authenticated;
-- n 번째 유닛 고르기에 필요한 누적 승리 수 (15번)
create or replace function public._hduel_pick_wins() returns int[] language sql immutable as $$
  select array[1,2,3,5,7,10,13,17,21,26,31,38,46,55,64]::int[] $$;
revoke all on function public._hduel_pick_wins() from public, anon, authenticated;

create table if not exists public.hduel_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  units text[] not null default public._hduel_starters(),
  deck text[],                       -- 마지막으로 쓴 덱 = 다른 사람의 상대가 되는 '저장된 덱'
  wins int not null default 0,       -- AI 보통 이상 · 저장된 덱 대결의 승리 (유닛 고르기에 센다)
  rating int not null default 1000,  -- 저장된 덱 대결만
  rated int not null default 0,
  rated_at timestamptz,
  offer text[],                      -- 고르기를 기다리는 유닛 (없으면 null)
  created_at timestamptz not null default now()
);
alter table public.hduel_profiles enable row level security;
revoke all on public.hduel_profiles from anon, authenticated;

create table if not exists public.hduel_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  seed bigint not null,
  deck text[] not null,
  opp_kind text not null check (opp_kind in ('easy', 'normal', 'hard', 'saved')),
  opp_deck text[],                   -- 저장된 덱 대결: 그때의 상대 덱 (AI 는 씨앗에서 나온다)
  opp_user uuid references public.profiles(id) on delete set null,
  opp_name text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  winner int,                        -- 0 내가 이김 · 1 상대 · −1 비김
  rounds int,
  log jsonb
);
create index if not exists hduel_runs_user_idx on public.hduel_runs (user_id, started_at desc);
alter table public.hduel_runs enable row level security;
revoke all on public.hduel_runs from anon, authenticated;

-- 같은 상대는 하루(한국 날짜)에 한 번만 랭킹 점수에 반영
create table if not exists public.hduel_rated_days (
  user_id uuid not null references public.profiles(id) on delete cascade,
  opp_user uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  primary key (user_id, opp_user, day)
);
alter table public.hduel_rated_days enable row level security;
revoke all on public.hduel_rated_days from anon, authenticated;

-- 고르기 기회가 왔으면 없는 유닛 셋을 내놓는다 (마지막 하나는 바로 준다). 줄은 부르는 쪽이 잠근다
create or replace function public._hduel_offer(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare pr public.hduel_profiles; done int; rest text[]; need int[] := public._hduel_pick_wins();
begin
  loop
    select * into pr from public.hduel_profiles where user_id = p_user;
    if not found or pr.offer is not null then return; end if;
    done := cardinality(pr.units) - cardinality(public._hduel_starters());
    if done >= cardinality(need) or pr.wins < need[done + 1] then return; end if;
    select coalesce(array_agg(u order by random()), '{}') into rest from unnest(public._hduel_units()) u where u <> all (pr.units);
    if cardinality(rest) = 0 then return; end if;
    if cardinality(rest) = 1 then
      update public.hduel_profiles set units = units || rest where user_id = p_user;
    else
      update public.hduel_profiles set offer = rest[1:3] where user_id = p_user;
      return;
    end if;
  end loop;
end $$;
revoke all on function public._hduel_offer(uuid) from public, anon, authenticated;

create or replace function public._hduel_json(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pr public.hduel_profiles; done int; need int[] := public._hduel_pick_wins();
begin
  select * into pr from public.hduel_profiles where user_id = p_user;
  done := cardinality(pr.units) - cardinality(public._hduel_starters());
  return jsonb_build_object('units', to_jsonb(pr.units), 'deck', to_jsonb(pr.deck), 'wins', pr.wins, 'rating', pr.rating, 'rated', pr.rated,
    'offer', to_jsonb(pr.offer), 'nextPick', case when done >= cardinality(need) then null else greatest(need[done + 1] - pr.wins, 0) end,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0));
end $$;
revoke all on function public._hduel_json(uuid) from public, anon, authenticated;

create or replace function public.hduel_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  insert into public.hduel_profiles (user_id) values (me) on conflict (user_id) do nothing;
  perform 1 from public.hduel_profiles where user_id = me for update;
  perform public._hduel_offer(me);
  return public._hduel_json(me);
end $$;
revoke all on function public.hduel_state() from public, anon;
grant execute on function public.hduel_state() to authenticated;

create or replace function public.hduel_start(p_deck text[], p_opp text, p_rules int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr public.hduel_profiles; sd bigint; rid uuid; od text[]; ou uuid; onm text; old record; n int;
begin
  perform public._require_open('hduel');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_rules is distinct from public._hduel_rules() then raise exception 'old rules'; end if;
  if p_opp is null or p_opp not in ('easy', 'normal', 'hard', 'saved') then raise exception 'bad deck'; end if;
  insert into public.hduel_profiles (user_id) values (me) on conflict (user_id) do nothing;
  select * into pr from public.hduel_profiles where user_id = me for update;
  -- 1차원 배열만 (2차원 '{{…}}' 도 cardinality 5 · <@ 를 통과한다: 그런 덱이 저장되면 그 덱과 겨루는 사람의 판이 확인되지 않는다)
  if p_deck is null or array_ndims(p_deck) is distinct from 1 or array_position(p_deck, null) is not null or cardinality(p_deck) <> 5 or (select count(distinct u) from unnest(p_deck) u) <> 5 or not (p_deck <@ pr.units) then raise exception 'bad deck'; end if;
  -- 끝내지 않고 나간 저장된 덱 대결은 진 것으로 친다 (씨앗을 아는 기기가 질 판만 버리지 못하게). 그 상대와 오늘 처음일 때만 점수 −10
  for old in select id, opp_user from public.hduel_runs where user_id = me and finished_at is null and opp_kind = 'saved' and opp_user is not null loop
    insert into public.hduel_rated_days (user_id, opp_user, day) values (me, old.opp_user, public._daily_day()) on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then
      update public.hduel_profiles set rating = rating - least(10, rating), rated = rated + 1, rated_at = now() where user_id = me returning * into pr;
    end if;
    update public.hduel_runs set finished_at = now(), winner = 1, rounds = 0 where id = old.id;
  end loop;
  if p_opp = 'saved' then
    -- 점수가 가까운 사람의 덱 (조금 섞는다). 관리자 · 나 · 덱이 없는 사람은 빼고
    select h.user_id, h.deck, p.nickname into ou, od, onm
      from public.hduel_profiles h join public.rank_profiles p on p.id = h.user_id
      where h.user_id <> me and h.deck is not null and array_ndims(h.deck) = 1 and cardinality(h.deck) = 5
      order by abs(h.rating - pr.rating) + random() * 200 limit 1;
    if ou is null then raise exception 'no opponent'; end if;
  end if;
  update public.hduel_profiles set deck = p_deck where user_id = me;
  delete from public.hduel_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  sd := floor(random() * 4294967296)::bigint;
  insert into public.hduel_runs (user_id, seed, deck, opp_kind, opp_deck, opp_user, opp_name) values (me, sd, p_deck, p_opp, od, ou, onm) returning id into rid;
  return jsonb_build_object('run', rid, 'seed', sd, 'kind', p_opp, 'oppDeck', to_jsonb(od), 'oppName', onm);
end $$;
revoke all on function public.hduel_start(text[], text, int) from public, anon;
grant execute on function public.hduel_start(text[], text, int) to authenticated;

-- hduel-finish 가 기록을 다시 돌린 결과만 받는다 (service_role). p_result = { winner, rounds, stats }
create or replace function public.hduel_finish_verified(p_user uuid, p_run uuid, p_result jsonb, p_log jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ru public.hduel_runs; pr public.hduel_profiles; w int := (p_result->>'winner')::int; rn int := (p_result->>'rounds')::int;
  counted boolean; got boolean := false; delta int := 0; n int; v_mis jsonb;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'no run'; end if;
  if w is null or w not in (-1, 0, 1) or rn is null or rn < 1 or rn > 5 then raise exception 'bad result'; end if;
  insert into public.hduel_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into pr from public.hduel_profiles where user_id = p_user for update;
  select * into ru from public.hduel_runs where id = p_run and user_id = p_user for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.started_at < now() - interval '6 hours' then raise exception 'too late'; end if;
  -- 건너뛰기를 눌러도 라운드마다 준비 · 결과에 몇 초는 걸린다
  if extract(epoch from (now() - ru.started_at)) < rn * 3 then raise exception 'too fast'; end if;
  update public.hduel_runs set finished_at = now(), winner = w, rounds = rn, log = p_log where id = ru.id;

  counted := ru.opp_kind <> 'easy';   -- AI 쉬움은 연습: 승리 수 · 코인 · 미션에 세지 않는다
  if counted and w = 0 then update public.hduel_profiles set wins = wins + 1 where user_id = p_user; end if;
  if ru.opp_kind = 'saved' and ru.opp_user is not null and w in (0, 1) then
    insert into public.hduel_rated_days (user_id, opp_user, day) values (p_user, ru.opp_user, public._daily_day()) on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then
      delta := case when w = 0 then 20 else -least(10, pr.rating) end;
      update public.hduel_profiles set rating = rating + delta, rated = rated + 1, rated_at = now() where user_id = p_user;
    end if;
    delete from public.hduel_rated_days where user_id = p_user and day < public._daily_day() - 7;
  end if;
  if counted then
    got := public._grant_sia_coin(p_user, 'hduel', 'run:' || ru.id);
    v_mis := public._mission_add('hduel', p_user, coalesce(p_result->'stats', '{}'::jsonb));
  end if;
  perform public._hduel_offer(p_user);
  return jsonb_build_object('winner', w, 'counted', counted, 'gotCoin', got, 'delta', delta, 'profile', public._hduel_json(p_user), 'missions', v_mis);
end $$;
revoke all on function public.hduel_finish_verified(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.hduel_finish_verified(uuid, uuid, jsonb, jsonb) to service_role;

create or replace function public.hduel_pick(p_unit text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr public.hduel_profiles;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into pr from public.hduel_profiles where user_id = me for update;
  if not found or pr.offer is null then raise exception 'no offer'; end if;
  if p_unit is null or p_unit <> all (pr.offer) or p_unit = any (pr.units) then raise exception 'bad unit'; end if;
  update public.hduel_profiles set units = units || p_unit, offer = null where user_id = me;
  perform public._hduel_offer(me);
  return public._hduel_json(me);
end $$;
revoke all on function public.hduel_pick(text) from public, anon;
grant execute on function public.hduel_pick(text) to authenticated;

-- 랭킹: 저장된 덱 대결을 한 번 이상 한 사람, 점수 높은 순 · 같으면 먼저 도달한 사람. 관리자는 없다 (rank_profiles)
create or replace view public.hduel_ranking as
  select h.user_id, p.nickname, h.rating, h.wins, h.rated_at as achieved_at,
    (row_number() over (order by h.rating desc, h.rated_at asc, h.user_id))::int as place,
    (count(*) over ())::int as total
  from public.hduel_profiles h join public.rank_profiles p on p.id = h.user_id
  where h.rated > 0;
revoke all on public.hduel_ranking from anon, authenticated;
grant select on public.hduel_ranking to anon, authenticated;

-- 처음에는 닫힌 상태 (관리자가 로비에서 연다)
insert into public.app_settings (key, value) values ('game_open:hduel', 'false'::jsonb) on conflict (key) do nothing;

-- ---------- 판당 코인의 최소 시간 (← 20261218035941_review_2026_12_18.sql, hduel 더함) ----------
create or replace function public._coin_min_sec(p_game text) returns int
language sql immutable as $$
  select case p_game
    when 'walk' then 20     -- 한 판이 35초쯤이라 짧게
    when 'dodge' then 20    -- 진 판. 이긴 판 · 1:1 은 _dodge_const 의 minWinSec (한 번 맞으면 탈락이라 13초에 끝나기도 한다)
    when 'charge' then 20 when 'finger' then 20   -- 두 게임이 원래 보던 코인 최소 시간과 같게
    when 'bubble' then 30 when 'war' then 30 when 'ace' then 30
    when 'block' then 30 when 'swipe' then 30 when 'siege' then 30
    when 'fruit' then 30    -- 서버가 물리를 다시 돌리지 않는 게임: 과일 하나만 떨어뜨리고 끝낸 판으로 15초마다 받던 길 막기
    -- 서버가 다시 돌려 보지 않는 두 게임: 코인 한 개에 실제 60초 (판을 여러 개 열어 두고 15초마다 받는 것 방지).
    -- 판 번호가 'run:' 꼴이 아니라 _coin_play_ok 는 그대로 통과하고(60초는 각 finish 가 이미 본다) 같은 게임 코인 사이 간격만 60초가 된다
    when 'survival' then 60 when 'defense' then 60
    when 'hduel' then 60    -- 해피듀얼: 서버가 다시 돌린 판, 서버 시간 60초 이상 (hduel_runs 의 시작 · 끝, _coin_play_ok 의 run 갈래)
  end
$$;
revoke all on function public._coin_min_sec(text) from public, anon, authenticated;

-- ---------- 하루 미션: _mission_const 에 hduel 줄 (← 20261215051434_bls.sql, 표는 _shared/hduel/missions.ts) ----------
create or replace function public._mission_const(p_game text) returns jsonb language sql immutable as $$
  select case p_game
    when 'pang' then '{"reward":10,"bonus":20,"stats":["runs","clears","stars","star3","fresh","specials","orbs","breaks","combo"],"max":["combo"],"pool":[["runs3",0,"runs",3],["clears3",0,"clears",3],["stars6",0,"stars",6],["specials10",0,"specials",10],["breaks30",0,"breaks",30],["clears6",1,"clears",6],["star3x3",1,"star3",3],["combo6",1,"combo",6],["orbs1",1,"orbs",1],["specials25",1,"specials",25],["clears12",2,"clears",12],["star3x7",2,"star3",7],["combo9",2,"combo",9],["fresh4",2,"fresh",4],["orbs4",2,"orbs",4]]}'::jsonb
    when 'swipe' then '{"reward":10,"bonus":20,"stats":["runs","total","merges","storms","score","tile"],"max":["score","tile"],"pool":[["runs2",0,"runs",2],["total1200",0,"total",1200],["merges100",0,"merges",100],["score500",0,"score",500],["runs3",1,"runs",3],["total2000",1,"total",2000],["merges180",1,"merges",180],["tile96",1,"tile",96],["score800",1,"score",800],["storm3",1,"storms",3],["total6000",2,"total",6000],["merges450",2,"merges",450],["tile192",2,"tile",192],["score2500",2,"score",2500],["storm10",2,"storms",10]]}'::jsonb
    when 'box' then '{"reward":10,"bonus":20,"stats":["clears","steps","pushes","boxes","bestPush","bestStep","lean"],"max":[],"pool":[["clears2",0,"clears",2],["steps120",0,"steps",120],["pushes30",0,"pushes",30],["boxes6",0,"boxes",6],["bestPush1",0,"bestPush",1],["clears5",1,"clears",5],["steps300",1,"steps",300],["boxes15",1,"boxes",15],["bestPush4",1,"bestPush",4],["lean2",1,"lean",2],["clears15",2,"clears",15],["steps800",2,"steps",800],["boxes40",2,"boxes",40],["bestStep3",2,"bestStep",3],["lean6",2,"lean",6]]}'::jsonb
    when 'traffic' then '{"reward":10,"bonus":20,"stats":["clears","exits","big","perfect"],"max":[],"pool":[["clears3",0,"clears",3],["exits30",0,"exits",30],["big10",0,"big",10],["perfect2",0,"perfect",2],["clears10",1,"clears",10],["exits120",1,"exits",120],["big40",1,"big",40],["perfect7",1,"perfect",7],["clears30",2,"clears",30],["exits400",2,"exits",400],["big120",2,"big",120],["perfect25",2,"perfect",25]]}'::jsonb
    when 'ace' then '{"reward":10,"bonus":20,"stats":["runs","kills","bosses","clears","total","score","time"],"max":["score"],"pool":[["runs2",0,"runs",2],["kills150",0,"kills",150],["total200k",0,"total",200000],["score100k",0,"score",100000],["time180",0,"time",180],["runs4",1,"runs",4],["kills500",1,"kills",500],["bosses2",1,"bosses",2],["clears3",1,"clears",3],["total800k",1,"total",800000],["kills1500",2,"kills",1500],["bosses6",2,"bosses",6],["clears8",2,"clears",8],["total3m",2,"total",3000000],["score1m",2,"score",1000000]]}'::jsonb
    when 'walk' then '{"reward":10,"bonus":20,"stats":["runs","clears","stars","star3","pouches","jumps","walked","far"],"max":["far"],"pool":[["runs2",0,"runs",2],["clears1",0,"clears",1],["jumps60",0,"jumps",60],["pouches6",0,"pouches",6],["walked300",0,"walked",300],["runs5",1,"runs",5],["stars6",1,"stars",6],["jumps200",1,"jumps",200],["pouches20",1,"pouches",20],["far120",1,"far",120],["clears6",2,"clears",6],["star3x3",2,"star3",3],["jumps500",2,"jumps",500],["walked1500",2,"walked",1500],["far250",2,"far",250]]}'::jsonb
    when 'card' then '{"reward":10,"bonus":20,"stats":["runs","floors","wins","elites","bosses","kills","cards","damage","turn"],"max":["turn"],"pool":[["runs1",0,"runs",1],["floors10",0,"floors",10],["wins5",0,"wins",5],["cards60",0,"cards",60],["damage400",0,"damage",400],["floors25",1,"floors",25],["elites2",1,"elites",2],["bosses1",1,"bosses",1],["kills20",1,"kills",20],["turn50",1,"turn",50],["floors60",2,"floors",60],["elites4",2,"elites",4],["bosses3",2,"bosses",3],["damage3000",2,"damage",3000],["turn100",2,"turn",100]]}'::jsonb
    when 'hive' then '{"reward":10,"bonus":20,"stats":["clears","taken","big","flawless","best"],"max":[],"pool":[["clears2",0,"clears",2],["taken15",0,"taken",15],["big1",0,"big",1],["flawless1",0,"flawless",1],["clears5",1,"clears",5],["taken40",1,"taken",40],["big4",1,"big",4],["flawless3",1,"flawless",3],["best2",1,"best",2],["clears12",2,"clears",12],["taken120",2,"taken",120],["big12",2,"big",12],["flawless8",2,"flawless",8],["best6",2,"best",6]]}'::jsonb
    when 'race' then '{"reward":10,"bonus":20,"stats":["runs","jumps","slides","boosts","dodged","clean","fast","rocket"],"max":[],"pool":[["runs2",0,"runs",2],["jumps20",0,"jumps",20],["slides8",0,"slides",8],["boosts5",0,"boosts",5],["dodged20",0,"dodged",20],["runs5",1,"runs",5],["jumps60",1,"jumps",60],["boosts15",1,"boosts",15],["clean1",1,"clean",1],["fast2",1,"fast",2],["runs10",2,"runs",10],["slides40",2,"slides",40],["dodged120",2,"dodged",120],["clean3",2,"clean",3],["rocket1",2,"rocket",1]]}'::jsonb
    when 'charge' then '{"reward":10,"bonus":20,"stats":["runs","clears","stars","star3","kills","peak","far"],"max":["peak","far"],"pool":[["runs2",0,"runs",2],["clears1",0,"clears",1],["stars3",0,"stars",3],["kills150",0,"kills",150],["peak300",0,"peak",300],["runs5",1,"runs",5],["clears4",1,"clears",4],["stars9",1,"stars",9],["kills600",1,"kills",600],["far500",1,"far",500],["clears8",2,"clears",8],["star3x5",2,"star3",5],["kills2000",2,"kills",2000],["peak1000",2,"peak",1000],["far1500",2,"far",1500]]}'::jsonb
    when 'finger' then '{"reward":10,"bonus":20,"stats":["runs","clears","stars","star3","kills","combos","specials","floors"],"max":["floors"],"pool":[["runs2",0,"runs",2],["clears1",0,"clears",1],["kills10",0,"kills",10],["combos8",0,"combos",8],["specials3",0,"specials",3],["runs4",1,"runs",4],["clears3",1,"clears",3],["stars8",1,"stars",8],["kills30",1,"kills",30],["floors5",1,"floors",5],["clears6",2,"clears",6],["star3x4",2,"star3",4],["kills60",2,"kills",60],["combos60",2,"combos",60],["floors15",2,"floors",15]]}'::jsonb
    when 'tower' then '{"reward":10,"bonus":20,"stats":["floors","kills","bosses","chests","skills","flawless"],"max":[],"pool":[["floors2",0,"floors",2],["kills30",0,"kills",30],["chests2",0,"chests",2],["skills10",0,"skills",10],["floors5",1,"floors",5],["kills100",1,"kills",100],["chests5",1,"chests",5],["skills40",1,"skills",40],["flawless1",1,"flawless",1],["floors12",2,"floors",12],["kills250",2,"kills",250],["chests12",2,"chests",12],["flawless3",2,"flawless",3],["bosses1",2,"bosses",1]]}'::jsonb
    when 'twelve' then '{"reward":10,"bonus":20,"stats":["runs","clears","kills","elites","bosses","stars","floors"],"max":[],"pool":[["runs2",0,"runs",2],["clears1",0,"clears",1],["kills50",0,"kills",50],["elites2",0,"elites",2],["floors2",0,"floors",2],["clears4",1,"clears",4],["kills150",1,"kills",150],["elites6",1,"elites",6],["stars6",1,"stars",6],["floors5",1,"floors",5],["clears10",2,"clears",10],["kills400",2,"kills",400],["bosses2",2,"bosses",2],["stars15",2,"stars",15],["floors12",2,"floors",12]]}'::jsonb
    when 'wall' then '{"reward":10,"bonus":20,"stats":["games","wins","cells","walls","breaks","hard","best"],"max":["best"],"pool":[["games2",0,"games",2],["wins1",0,"wins",1],["cells30",0,"cells",30],["walls20",0,"walls",20],["breaks1",0,"breaks",1],["games5",1,"games",5],["wins3",1,"wins",3],["cells80",1,"cells",80],["walls50",1,"walls",50],["best25",1,"best",25],["games10",2,"games",10],["wins6",2,"wins",6],["cells180",2,"cells",180],["best30",2,"best",30],["hard2",2,"hard",2]]}'::jsonb
    when 'war' then '{"reward":10,"bonus":20,"stats":["runs","wins","strong","battles","regions","turns"],"max":["regions"],"pool":[["runs1",0,"runs",1],["battles5",0,"battles",5],["regions9",0,"regions",9],["turns6",0,"turns",6],["runs2",1,"runs",2],["wins1",1,"wins",1],["battles12",1,"battles",12],["regions11",1,"regions",11],["turns15",1,"turns",15],["wins3",2,"wins",3],["strong2",2,"strong",2],["battles25",2,"battles",25],["regions13",2,"regions",13],["turns30",2,"turns",30]]}'::jsonb
    when 'siege' then '{"reward":10,"bonus":20,"stats":["runs","wins","stars","kills","summons","castle","bosses"],"max":[],"pool":[["runs2",0,"runs",2],["wins1",0,"wins",1],["kills40",0,"kills",40],["summons30",0,"summons",30],["castle1500",0,"castle",1500],["runs5",1,"runs",5],["wins3",1,"wins",3],["stars6",1,"stars",6],["kills150",1,"kills",150],["bosses1",1,"bosses",1],["wins6",2,"wins",6],["stars15",2,"stars",15],["kills400",2,"kills",400],["castle12000",2,"castle",12000],["bosses3",2,"bosses",3]]}'::jsonb
    when 'tank' then '{"reward":10,"bonus":20,"stats":["runs","wins","damage","best","healthy"],"max":["best"],"pool":[["runs2",0,"runs",2],["wins1",0,"wins",1],["damage1000",0,"damage",1000],["best400",0,"best",400],["runs4",1,"runs",4],["wins3",1,"wins",3],["damage3000",1,"damage",3000],["best600",1,"best",600],["healthy1",1,"healthy",1],["runs8",2,"runs",8],["wins6",2,"wins",6],["damage8000",2,"damage",8000],["best800",2,"best",800],["healthy3",2,"healthy",3]]}'::jsonb
    when 'bubble' then '{"reward":10,"bonus":20,"stats":["runs","kills","pops","chain","letters","eats","rounds","bosses","score"],"max":["chain","score"],"pool":[["runs2",0,"runs",2],["kills20",0,"kills",20],["pops60",0,"pops",60],["rounds4",0,"rounds",4],["eats20",0,"eats",20],["runs4",1,"runs",4],["kills80",1,"kills",80],["chain3",1,"chain",3],["letters5",1,"letters",5],["rounds12",1,"rounds",12],["bosses1",1,"bosses",1],["kills200",2,"kills",200],["chain5",2,"chain",5],["rounds30",2,"rounds",30],["bosses3",2,"bosses",3],["score200k",2,"score",200000]]}'::jsonb
    when 'dungeon' then '{"reward":10,"bonus":20,"stats":["runs","kills","bosses","chapters","levels","damage"],"max":[],"pool":[["kills30",0,"kills",30],["chapters1",0,"chapters",1],["bosses1",0,"bosses",1],["levels2",0,"levels",2],["damage3k",0,"damage",3000],["kills100",1,"kills",100],["chapters3",1,"chapters",3],["bosses3",1,"bosses",3],["levels5",1,"levels",5],["damage10k",1,"damage",10000],["runs1",2,"runs",1],["kills250",2,"kills",250],["chapters6",2,"chapters",6],["bosses6",2,"bosses",6],["damage25k",2,"damage",25000]]}'::jsonb
    when 'yokai' then '{"reward":10,"bonus":20,"stats":["runs","clears","kills","treasure","bosses","nodeath","time","score"],"max":["score"],"pool":[["runs2",0,"runs",2],["clears1",0,"clears",1],["kills15",0,"kills",15],["treasure3",0,"treasure",3],["time180",0,"time",180],["runs5",1,"runs",5],["clears2",1,"clears",2],["kills50",1,"kills",50],["bosses2",1,"bosses",2],["score15k",1,"score",15000],["clears4",2,"clears",4],["kills150",2,"kills",150],["bosses4",2,"bosses",4],["nodeath1",2,"nodeath",1],["score25k",2,"score",25000]]}'::jsonb
    when 'volleyball' then '{"reward":10,"bonus":20,"stats":["matches","wins","points","sweeps"],"max":[],"pool":[["matches2",0,"matches",2],["wins1",0,"wins",1],["points4",0,"points",4],["matches4",1,"matches",4],["wins2",1,"wins",2],["points10",1,"points",10],["sweeps1",1,"sweeps",1],["matches8",2,"matches",8],["wins5",2,"wins",5],["points24",2,"points",24],["sweeps3",2,"sweeps",3]]}'::jsonb
    when 'survival' then '{"reward":10,"bonus":20,"stats":["runs","clears","kills","bosses","cakes","time","long"],"max":["long"],"pool":[["runs2",0,"runs",2],["kills300",0,"kills",300],["time300",0,"time",300],["cakes3",0,"cakes",3],["long120",0,"long",120],["runs4",1,"runs",4],["kills1000",1,"kills",1000],["bosses2",1,"bosses",2],["clears1",1,"clears",1],["long240",1,"long",240],["kills3000",2,"kills",3000],["bosses5",2,"bosses",5],["clears3",2,"clears",3],["time1200",2,"time",1200],["cakes12",2,"cakes",12]]}'::jsonb
    when 'defense' then '{"reward":10,"bonus":20,"stats":["runs","clears","stars","star3","kills","time"],"max":[],"pool":[["runs2",0,"runs",2],["clears1",0,"clears",1],["stars3",0,"stars",3],["kills120",0,"kills",120],["time360",0,"time",360],["runs4",1,"runs",4],["clears3",1,"clears",3],["stars7",1,"stars",7],["star3x1",1,"star3",1],["kills350",1,"kills",350],["clears6",2,"clears",6],["stars15",2,"stars",15],["star3x4",2,"star3",4],["kills900",2,"kills",900],["time1500",2,"time",1500]]}'::jsonb
    when 'bls' then '{"reward":10,"bonus":20,"stats":["clears","fluffs","pits","lean","best","combo"],"max":["combo"],"pool":[["clears2",0,"clears",2],["fluffs40",0,"fluffs",40],["pits6",0,"pits",6],["combo5",0,"combo",5],["clears5",1,"clears",5],["fluffs120",1,"fluffs",120],["pits20",1,"pits",20],["lean3",1,"lean",3],["combo8",1,"combo",8],["clears12",2,"clears",12],["fluffs350",2,"fluffs",350],["pits60",2,"pits",60],["lean8",2,"lean",8],["best3",2,"best",3]]}'::jsonb
    when 'hduel' then '{"reward":10,"bonus":20,"stats":["runs","wins","summons","merges","star3","star4","kills","damage","rounds"],"max":[],"pool":[["runs2",0,"runs",2],["summons30",0,"summons",30],["merges15",0,"merges",15],["kills15",0,"kills",15],["rounds6",0,"rounds",6],["runs4",1,"runs",4],["wins1",1,"wins",1],["star3x3",1,"star3",3],["merges40",1,"merges",40],["kills40",1,"kills",40],["wins3",2,"wins",3],["star4x1",2,"star4",1],["kills80",2,"kills",80],["star3x8",2,"star3",8]]}'::jsonb
  end
$$;
revoke all on function public._mission_const(text) from public, anon, authenticated;

-- ---------- 주말 이벤트 (← 20261215051434_bls.sql, hduel 더함) ----------
create or replace function public._weekend_games() returns table (id text, plays text[], ord int)
language sql immutable as $$
  select t.id, t.plays, t.ord::int from (values
    ('tank', array['tank', 'target'], 1), ('matgo', array['matgo'], 2), ('casino', array['poker', 'holdem', 'blackjack', 'roulette'], 3),
    ('race', array['race'], 4), ('volleyball', array['volleyball'], 5), ('survival', array['survival'], 6), ('defense', array['defense'], 7),
    ('charge', array['charge'], 8), ('finger', array['finger'], 9), ('twelve', array['twelve'], 10), ('tower', array['tower'], 11),
    ('card', array['card'], 12), ('pang', array['pang'], 13), ('ace', array['ace'], 14), ('block', array['block'], 15),
    ('swipe', array['swipe'], 16), ('fruit', array['fruit'], 17), ('box', array['box'], 18), ('traffic', array['traffic'], 19),
    ('wall', array['wall'], 20), ('walk', array['walk'], 21), ('bubble', array['bubble'], 22), ('war', array['war'], 23),
    ('dungeon', array['dungeon'], 24), ('dodge', array['dodge'], 25), ('siege', array['siege'], 26), ('yokai', array['yokai'], 27),
    ('hive', array['hive'], 28), ('bls', array['bls'], 29), ('hduel', array['hduel'], 30)
  ) as t(id, plays, ord)
$$;
revoke all on function public._weekend_games() from public, anon, authenticated;

-- ---------- 전체랭킹 1위 수 (업적, ← 20261215051434_bls.sql, hduel 더함) ----------
create or replace function public._ach_firsts(p_user uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare
  n int := 0;
  b record;
  hit boolean;
begin
  if exists (select 1 from public.profiles where id = p_user and coalesce(is_admin, false)) then return 0; end if; -- 관리자는 랭킹에 없다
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
      ('yokai', 'select 1 from public.yokai_score_ranking where place = 1 and user_id = $1'),
      ('dodge', 'select 1 from public.dodge_ranking where place = 1 and mode = ''league'' and user_id = $1'),
      ('siege', 'select 1 from public.siege_stage_ranking where place = 1 and user_id = $1'),
      ('hive', 'select 1 from public.hive_ranking where place = 1 and user_id = $1'),
      ('bls', 'select 1 from public.bls_ranking where place = 1 and user_id = $1'),
      ('hduel', 'select 1 from public.hduel_ranking where place = 1 and user_id = $1'),
      -- 탱크 승수: 로비와 같은 순서 (승수 → 승률, wallet.js tankWinRanking). 둘 다 같으면 함께 1등
      ('tank', 'select 1 from public.player_points m where m.user_id = $1 and m.wins > 0 and not exists (select 1 from public.player_points o
                join public.rank_profiles op on op.id = o.user_id
                where o.wins > m.wins or (o.wins = m.wins and o.wins::numeric / greatest(o.wins + o.losses, 1) > m.wins::numeric / greatest(m.wins + m.losses, 1)))'),
      ('tank', 'select 1 from public.target_scores where user_id = $1 and best > 0 and best = (select max(t.best) from public.target_scores t join public.rank_profiles tp on tp.id = t.user_id)'),
      ('casino', 'select 1 from public.wallets where user_id = $1 and chips > 10000 and chips = (select max(w.chips) from public.wallets w join public.rank_profiles wp on wp.id = w.user_id)'),
      ('matgo', 'select 1 from public.wallets where user_id = $1 and nyang > 10000 and nyang = (select max(w.nyang) from public.wallets w join public.rank_profiles wp on wp.id = w.user_id)')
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
