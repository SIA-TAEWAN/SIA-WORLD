-- 엘리멘탈 던전 (games/edungeon): 3D 핵앤슬래시 액션 RPG · 1인용. 상태(레벨 · 장비 · 진행)는 서버가 계산한다 (idle · hsummon 과 같은 틀).
--
-- 규칙은 supabase/functions/_shared/edungeon 한 벌 (화면 · 로컬 모드 · 서버 공용). Edge Function edungeon-action 이 서버 시각으로 돌린다:
--   1) edungeon_load(user)                             → { state(없으면 null), version, now(ms) }
--   2) 함수가 규칙(runAction)으로 새 상태를 만든다. 층 · 드롭은 시작할 때 서버가 정해 상태에 둔다
--   3) edungeon_commit(user, version, state, run)      → { version, paid }
--        version 이 그사이 바뀌었으면 'conflict' (함수가 처음부터 다시 한다 — 낙관적 잠금)
-- 두 함수는 service_role(Edge Function)만 부른다. 기기는 표를 직접 읽거나 쓰지 못한다.
--
-- 전투는 실시간 3D 라 서버가 다시 돌려 보지 않는다 (해피에이스 3D 와 같은 방식): 잡은 몬스터 번호 · 주운 번호 · 시간의 범위만 규칙이 본다.
--   그래서 해피코인 규칙도 ace3d 와 같다: 60초 이상 싸우고 10마리 이상 잡은 판에 1개, 새 계정 잠금 동안은 없음, 잠금의 '끝낸 판'에도 안 들어간다.
-- 랭킹 (관리자 빼고, rank_profiles): edungeon_ranking — 끝없는 심연의 가장 깊은 층, 같으면 깬 시간이 짧은 순.
-- 다시 정의하는 함수 (그대로 복사 + 한 줄): _coin_min_sec · _coin_unverified_games ← 20261224234105_sec_coin_lock.sql,
--   _reward_lock ← 20261223091817_ace3d.sql, _ach_firsts ← 20261225025137_lock_notice_firsts_disputes.sql
-- 확인: node --experimental-strip-types scripts/pg-edungeon.ts <pglite 폴더>

-- 처음에는 닫힌 상태 (관리자가 로비에서 연다)
insert into public.app_settings (key, value) values ('game_open:edungeon', 'false'::jsonb) on conflict (key) do nothing;

create table if not exists public.edungeon_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  state jsonb,
  version bigint not null default 0 check (version >= 0),
  best_depth int not null default 0 check (best_depth >= 0),
  best_ms int not null default 0 check (best_ms >= 0),
  best_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists edungeon_profiles_rank_idx on public.edungeon_profiles (best_depth desc, best_ms, best_at);
alter table public.edungeon_profiles enable row level security;
revoke all on public.edungeon_profiles from anon, authenticated;

-- 판 하나 (해피코인의 서버 시간 확인 · 한 사람에 열린 판 하나)
create table if not exists public.edungeon_runs (
  id uuid primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ms int, kills int, won boolean
);
create unique index if not exists edungeon_runs_open on public.edungeon_runs (user_id) where finished_at is null;
create index if not exists edungeon_runs_user on public.edungeon_runs (user_id, finished_at);
alter table public.edungeon_runs enable row level security;
revoke all on public.edungeon_runs from anon, authenticated;

-- 읽기: 처음이면 프로필 줄 · 지갑을 만든다. 시각은 서버 시각(ms) — 규칙은 이 시각으로 돈다
create or replace function public.edungeon_load(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr public.edungeon_profiles;
begin
  perform public._require_open('edungeon', p_user);
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'need login'; end if;
  perform public._ensure_wallet(p_user);
  insert into public.edungeon_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into pr from public.edungeon_profiles where user_id = p_user;
  return jsonb_build_object('state', pr.state, 'version', pr.version,
    'now', floor(extract(epoch from clock_timestamp()) * 1000)::bigint);
end $$;
revoke all on function public.edungeon_load(uuid) from public, anon, authenticated;
grant execute on function public.edungeon_load(uuid) to service_role;

-- 저장: 규칙이 만든 상태를 쓴다 (값 확인은 규칙이 이미 했다).
-- p_run = 이번 동작이 판을 시작했거나 끝냈으면 { op: 'start' | 'end', id, ms, kills, won }, 아니면 null. id 는 '<uuid>:<층 표시>'
create or replace function public.edungeon_commit(p_user uuid, p_version bigint, p_state jsonb, p_run jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pr public.edungeon_profiles;
  depth int; dms int; better boolean; rid uuid; n int; paid int := 0;
begin
  if p_state is null or jsonb_typeof(p_state) <> 'object' then raise exception 'bad state'; end if;
  select * into pr from public.edungeon_profiles where user_id = p_user for update;
  if not found then raise exception 'need login'; end if;
  if pr.version <> p_version then raise exception 'conflict'; end if;

  depth := least(greatest(coalesce((p_state->'abyss'->>'best')::int, 0), 0), 9999);
  dms := greatest(coalesce((p_state->'abyss'->>'ms')::int, 0), 0);
  better := depth > pr.best_depth or (depth = pr.best_depth and depth > 0 and dms < pr.best_ms);
  update public.edungeon_profiles set
    state = p_state, version = version + 1, updated_at = now(),
    best_depth = case when better then depth else best_depth end,
    best_ms = case when better then dms else best_ms end,
    best_at = case when better then now() else best_at end
  where user_id = p_user;

  if p_run is not null and jsonb_typeof(p_run) = 'object' then
    rid := split_part(p_run->>'id', ':', 1)::uuid;
    if p_run->>'op' = 'start' then
      -- 끝내지 않은 판은 버리고, 오래된 판은 지운다
      delete from public.edungeon_runs where user_id = p_user and (finished_at is null or finished_at < now() - interval '30 days');
      insert into public.edungeon_runs (id, user_id) values (rid, p_user);
    elsif p_run->>'op' = 'end' then
      update public.edungeon_runs set finished_at = now(), ms = (p_run->>'ms')::int, kills = (p_run->>'kills')::int, won = (p_run->>'won')::boolean
        where id = rid and user_id = p_user and finished_at is null;
      get diagnostics n = row_count;
      -- 해피코인: 60초 이상 싸우고 10마리 이상 잡은 판 (서버 시간 60초 · 간격 · 하루 한도 · 새 계정 잠금은 _grant_sia_coin 안에서).
      -- 두 수는 supabase/functions/_shared/edungeon/data.ts 의 K.coinMs · K.coinKills 와 같다 (scripts/pg-edungeon.ts 가 본다)
      if n = 1 and coalesce((p_run->>'ms')::int, 0) >= 60000 and coalesce((p_run->>'kills')::int, 0) >= 10
        and public._grant_sia_coin(p_user, 'edungeon', 'run:' || rid::text) then paid := 1; end if;
    end if;
  end if;
  return jsonb_build_object('version', pr.version + 1, 'paid', paid);
end $$;
revoke all on function public.edungeon_commit(uuid, bigint, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.edungeon_commit(uuid, bigint, jsonb, jsonb) to service_role;

-- 랭킹: 끝없는 심연의 가장 깊은 층 → 깬 시간이 짧은 순 → 먼저 달성한 순 (관리자 제외)
create or replace view public.edungeon_ranking as
  select b.user_id, p.nickname, b.best_depth as depth, b.best_ms as ms, b.best_at as achieved_at,
    (row_number() over (order by b.best_depth desc, b.best_ms asc, b.best_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.edungeon_profiles b join public.rank_profiles p on p.id = b.user_id
  where b.best_depth > 0;
revoke all on public.edungeon_ranking from anon, authenticated;
grant select on public.edungeon_ranking to anon, authenticated;

-- ---------- 판당 코인 최소 시간 (← 20261224234105_sec_coin_lock.sql, edungeon 더함) ----------
create or replace function public._coin_min_sec(p_game text) returns int
language sql immutable as $$
  select case p_game
    when 'walk' then 20     -- 한 판이 35초쯤이라 짧게
    when 'dodge' then 60    -- 바뀐 곳(20 → 60): 진 판. 서버가 다시 돌려 보지 않는 게임이라 다른 그런 게임과 같게. 이긴 판 · 1:1 은 _dodge_const 의 minWinSec
    when 'charge' then 20 when 'finger' then 20   -- 두 게임이 원래 보던 코인 최소 시간과 같게
    when 'bubble' then 30 when 'war' then 30 when 'ace' then 30
    when 'block' then 30 when 'swipe' then 30 when 'siege' then 30
    when 'fruit' then 30    -- 서버가 물리를 다시 돌리지 않는 게임: 과일 하나만 떨어뜨리고 끝낸 판으로 15초마다 받던 길 막기
    -- 서버가 다시 돌려 보지 않는 두 게임: 코인 한 개에 실제 60초 (판을 여러 개 열어 두고 15초마다 받는 것 방지).
    -- 판 번호가 'run:' 꼴이 아니라 _coin_play_ok 는 그대로 통과하고(60초는 각 finish 가 이미 본다) 같은 게임 코인 사이 간격만 60초가 된다
    when 'survival' then 60 when 'defense' then 60
    when 'hduel' then 60    -- 해피듀얼: 서버가 다시 돌린 판, 서버 시간 60초 이상 (hduel_runs 의 시작 · 끝, _coin_play_ok 의 run 갈래)
    when 'ace3d' then 60    -- 해피에이스 3D: 서버가 다시 돌려 보지 않는 게임, 서버 시간 60초 이상 (ace3d_runs 의 시작 · 끝)
    when 'edungeon' then 60 -- 엘리멘탈 던전: 전투를 서버가 다시 돌려 보지 않는 게임, 서버 시간 60초 이상 (edungeon_runs 의 시작 · 끝)
  end
$$;
revoke all on function public._coin_min_sec(text) from public, anon, authenticated;

-- ---------- 서버가 판을 다시 돌려 확인하지 않는 게임 (← 20261224234105_sec_coin_lock.sql, edungeon 더함) ----------
create or replace function public._coin_unverified_games() returns text[]
language sql immutable as $$ select array['survival', 'defense', 'dodge', 'fruit', 'openvillage', 'ace3d', 'edungeon']::text[] $$;
revoke all on function public._coin_unverified_games() from public, anon, authenticated;

-- ---------- 새 계정 보상 잠금의 판 수 (← 20261223091817_ace3d.sql, edungeon 더함) ----------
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
  where x.game not in ('survival', 'defense', 'dodge', 'fruit', 'openvillage', 'ace3d', 'edungeon');
  if plays >= need_plays and now() >= pr.created_at + make_interval(days => need_days) then return null; end if;
  return jsonb_build_object('plays', least(plays, need_plays), 'needPlays', need_plays, 'needDays', need_days,
    'unlockAt', pr.created_at + make_interval(days => need_days));
end $$;
revoke all on function public._reward_lock(uuid) from public, anon, authenticated;

-- ---------- 전체랭킹 1위 수 (업적, ← 20261225025137_lock_notice_firsts_disputes.sql, edungeon 더함) ----------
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
      ('edungeon', 'select 1 from public.edungeon_ranking where place = 1 and user_id = $1'),
      ('idle', 'select 1 from public.idle_ranking where place = 1 and user_id = $1'),       -- 더한 줄: 가장 멀리 깬 스테이지 1위
      ('hsummon', 'select 1 from public.hsummon_ranking where place = 1 and user_id = $1'), -- 더한 줄: 끝없는 탑 최고 층 1위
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
