-- 해피에이스 3D (games/ace3d): 3D 공중전 · 1인용 · 임무 3개 · 난이도 3개.
-- 실시간 3D 물리라 서버가 판을 다시 돌려 보지 않는다 (서바이벌 · 디펜스와 같은 방식). 기기가 보낸 결과는 범위와 서버가 잰 시간만 보고,
-- 점수는 서버가 매긴다 (games/ace3d/src/rules.ts 와 같은 셈 — games/ace3d/tests/rules.test.ts 가 본다).
-- 열린 판은 한 사람에 하나뿐이다 (판을 여러 개 열어 두고 한꺼번에 끝내는 것 방지).
-- 확인: node --experimental-strip-types scripts/pg-ace3d.ts <pglite 폴더>

create table if not exists public.ace3d_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  mission int not null check (mission between 0 and 2),
  diff int not null check (diff between 0 and 2),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  won boolean, time int, kills int, base int, hp int, score int
);
create unique index if not exists ace3d_runs_open on public.ace3d_runs (user_id) where finished_at is null;
create index if not exists ace3d_runs_user on public.ace3d_runs (user_id, finished_at);
alter table public.ace3d_runs enable row level security;
revoke all on public.ace3d_runs from anon, authenticated;

create table if not exists public.ace3d_best (
  user_id uuid not null references public.profiles(id) on delete cascade,
  mission int not null check (mission between 0 and 2),
  score int not null,
  diff int not null,
  achieved_at timestamptz not null default now(),
  primary key (user_id, mission)
);
alter table public.ace3d_best enable row level security;
revoke all on public.ace3d_best from anon, authenticated;

-- 임무별 범위 (rules.ts 의 MISSION)
-- win_kills = 이기려면 격추해야 하는 수, top = 한 대의 가장 높은 점수
create or replace function public._ace3d_missions() returns table (mission int, lim int, kills int, base_min int, base_max int, win_kills int, top int)
language sql immutable as $$
  values (0, 300, 9, 4500, 4500, 9, 500), (1, 240, 7, 4800, 6300, 4, 1200), (2, 420, 7, 7000, 8000, 5, 3000)
$$;
revoke all on function public._ace3d_missions() from public, anon, authenticated;

-- 점수 (rules.ts 의 scoreOf). 난이도 배수는 10분의 몇
create or replace function public._ace3d_score(p_lim int, p_diff int, p_time int, p_base int, p_hp int) returns int
language sql immutable as $$
  select (p_base + (p_lim - p_time) * 15 + p_hp * 20) * (array[7, 10, 14])[p_diff + 1] / 10
$$;
revoke all on function public._ace3d_score(int, int, int, int, int) from public, anon, authenticated;

-- 랭킹: 임무별 최고 점수의 합 → 먼저 달성한 순. 관리자는 없다 (rank_profiles)
create or replace view public.ace3d_ranking as
  select t.user_id, p.nickname, t.score, t.missions, t.achieved_at,
    (row_number() over (order by t.score desc, t.achieved_at asc, t.user_id))::int as place,
    (count(*) over ())::int as total
  from (select b.user_id, sum(b.score)::int as score, count(*)::int as missions, max(b.achieved_at) as achieved_at
        from public.ace3d_best b group by b.user_id) t
  join public.rank_profiles p on p.id = t.user_id;
revoke all on public.ace3d_ranking from anon, authenticated;
grant select on public.ace3d_ranking to anon, authenticated;

create or replace function public._ace3d_json(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'best', coalesce((select jsonb_object_agg(b.mission, b.score) from public.ace3d_best b where b.user_id = p_user), '{}'::jsonb),
    'siaCoins', coalesce((select w.sia_coins from public.wallets w where w.user_id = p_user), 0))
$$;
revoke all on function public._ace3d_json(uuid) from public, anon, authenticated;

create or replace function public.ace3d_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  return public._ace3d_json(me);
end $$;
revoke all on function public.ace3d_state() from public, anon;
grant execute on function public.ace3d_state() to authenticated;

create or replace function public.ace3d_start(p_mission int, p_diff int) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid;
begin
  perform public._require_open('ace3d');
  if me is null then raise exception 'need login'; end if;
  -- 같은 사람의 시작은 한 번에 하나씩 (열린 판 하나)
  -- no key update: 끝내기(ace3d_finish)가 기록 · 코인 줄을 넣으며 profiles 에 거는 FK 잠금과 부딪치지 않게 (교착 방지)
  perform 1 from public.profiles where id = me for no key update;
  if not found then raise exception 'need login'; end if;
  if p_mission is null or p_mission not between 0 and 2 or p_diff is null or p_diff not between 0 and 2 then raise exception 'bad mission'; end if;
  -- 끝내지 않은 판은 버리고, 오래된 판은 지운다
  delete from public.ace3d_runs where user_id = me and (finished_at is null or finished_at < now() - interval '30 days');
  insert into public.ace3d_runs (user_id, mission, diff) values (me, p_mission, p_diff) returning id into rid;
  return rid;
end $$;
revoke all on function public.ace3d_start(int, int) from public, anon;
grant execute on function public.ace3d_start(int, int) to authenticated;

create or replace function public.ace3d_finish(p_run uuid, p_won boolean, p_time int, p_kills int, p_base int, p_hp int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); ru public.ace3d_runs; m record; elapsed numeric; s int := 0; better boolean := false; got boolean := false; n int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into ru from public.ace3d_runs where id = p_run and user_id = me for update;
  if not found then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  select * into m from public._ace3d_missions() x where x.mission = ru.mission;
  if p_won is null or p_time is null or p_kills is null or p_base is null or p_hp is null
    or p_time not between 0 and m.lim or p_kills not between 0 and m.kills or p_base not between 0 and m.base_max or p_hp not between 0 and 100
    or p_base < p_kills * 500 or p_base > p_kills * m.top then raise exception 'bad result'; end if;
  -- 이긴 판: 목표를 다 격추했고 기체가 남아 있다 (적과 만나고 모두 떨어뜨리는 데 40초는 걸린다 — 자동 조종으로 51초가 가장 빨랐다)
  if p_won and (p_base < m.base_min or p_kills < m.win_kills or p_hp < 1 or p_time < 40) then raise exception 'bad result'; end if;
  -- 서버가 잰 시간: 판에 쓴 시간보다 짧을 수 없다 (여유 3초). 멈춘 시간이 있어 길 수는 있다
  elapsed := extract(epoch from (now() - ru.started_at));
  if elapsed < p_time - 3 then raise exception 'too early'; end if;
  if elapsed > 21600 then raise exception 'too late'; end if;

  if p_won then s := public._ace3d_score(m.lim, ru.diff, p_time, p_base, p_hp); end if;
  update public.ace3d_runs set finished_at = now(), won = p_won, time = p_time, kills = p_kills, base = p_base, hp = p_hp, score = s where id = ru.id;
  if p_won then
    insert into public.ace3d_best as b (user_id, mission, score, diff) values (me, ru.mission, s, ru.diff)
      on conflict (user_id, mission) do update set score = excluded.score, diff = excluded.diff, achieved_at = now() where excluded.score > b.score;
    get diagnostics n = row_count;
    better := n > 0;
  end if;
  -- 해피코인: 60초 이상 싸우고 하나라도 격추한 판 (서버 시간 60초 · 간격 · 하루 한도는 _grant_sia_coin 안에서)
  if p_time >= 60 and p_kills >= 1 then got := public._grant_sia_coin(me, 'ace3d', 'run:' || ru.id::text); end if;
  return jsonb_build_object('score', s, 'newBest', better, 'gotCoin', got,
    'place', (select r.place from public.ace3d_ranking r where r.user_id = me), 'info', public._ace3d_json(me));
end $$;
revoke all on function public.ace3d_finish(uuid, boolean, int, int, int, int) from public, anon;
grant execute on function public.ace3d_finish(uuid, boolean, int, int, int, int) to authenticated;

-- 처음에는 닫힌 상태 (관리자가 로비에서 연다)
insert into public.app_settings (key, value) values ('game_open:ace3d', 'false'::jsonb) on conflict (key) do nothing;

-- ---------- 판당 코인 최소 시간 (← 20261223080556_hduel.sql, ace3d 더함) ----------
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
    when 'ace3d' then 60    -- 해피에이스 3D: 서버가 다시 돌려 보지 않는 게임, 서버 시간 60초 이상 (ace3d_runs 의 시작 · 끝)
  end
$$;
revoke all on function public._coin_min_sec(text) from public, anon, authenticated;

-- ---------- 새 계정 보상 잠금의 판 수: 다시 돌려 보지 않는 게임은 빼고 (← 20261218035941_review_2026_12_18.sql, ace3d 더함) ----------
create or replace function public._reward_lock(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pr public.profiles; plays int; need_days int := 3; need_plays int := 10;
begin
  select * into pr from public.profiles where id = p_user;
  if not found or pr.is_admin or pr.created_at < public._reward_lock_from() then return null; end if;
  select count(*) into plays from (
    select l.game, l.ref from public.sia_coin_logs l where l.user_id = p_user
    union
    select m.game, m.ref from public.play_marks m where m.user_id = p_user) x
  -- 서버가 판을 다시 돌려 확인하지 않는 게임은 세지 않는다 (기기가 보낸 결과만으로 '끝낸 판'이 되는 게임)
  where x.game not in ('survival', 'defense', 'dodge', 'fruit', 'openvillage', 'ace3d');
  if plays >= need_plays and now() >= pr.created_at + make_interval(days => need_days) then return null; end if;
  return jsonb_build_object('plays', least(plays, need_plays), 'needPlays', need_plays, 'needDays', need_days,
    'unlockAt', pr.created_at + make_interval(days => need_days));
end $$;
revoke all on function public._reward_lock(uuid) from public, anon, authenticated;

-- ---------- 전체랭킹 1위 수 (업적, ← 20261223080556_hduel.sql, ace3d 더함) ----------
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
      ('ace3d', 'select 1 from public.ace3d_ranking where place = 1 and user_id = $1'),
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
