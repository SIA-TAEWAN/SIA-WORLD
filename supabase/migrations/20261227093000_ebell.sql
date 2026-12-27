-- 엘리멘탈 나이츠: 멈춘 종 (games/ebell): 1인용 3D 액션 RPG · 8장 56구역 · 보스 9.
-- 실시간 전투라 서버가 판을 다시 돌려 보지 않는다 (에이스 3D · 피구와 같은 방식). 서버가 보는 것:
--   구역 순서 (앞 싸움 구역을 깨야 다음 구역의 판을 연다) · 서버가 잰 시간 · 열린 판은 한 사람에 하나.
-- 해피코인: 구역을 처음 깼을 때와 보스를 이겼을 때 한 개 (서버 시간 60초 미만인 판은 없음, 간격 · 하루 한도는 _grant_sia_coin 안에서).
-- 저장 값(진행 상태)은 그 사람만 읽고 쓴다. 돈과 순위는 저장 값이 아니라 서버가 적은 ebell_cleared · ebell_best 로만 정한다.
-- 확인: node --experimental-strip-types scripts/pg-ebell.ts <pglite 폴더>

-- 처음에는 닫힌 상태 (관리자가 로비에서 연다)
insert into public.app_settings (key, value) values ('game_open:ebell', 'false'::jsonb) on conflict (key) do nothing;

-- 저장 칸: 0 … 2 는 고르는 칸, 3 은 되돌릴 수 없는 선택 직전에 남기는 칸
create table if not exists public.ebell_saves (
  user_id uuid not null references public.profiles(id) on delete cascade,
  slot int not null check (slot between 0 and 3),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, slot)
);
alter table public.ebell_saves enable row level security;
revoke all on public.ebell_saves from anon, authenticated;

create table if not exists public.ebell_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  zone text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  won boolean, secs int, challenge boolean
);
create unique index if not exists ebell_runs_open on public.ebell_runs (user_id) where finished_at is null;
create index if not exists ebell_runs_user on public.ebell_runs (user_id, finished_at);
alter table public.ebell_runs enable row level security;
revoke all on public.ebell_runs from anon, authenticated;

-- 처음 깬 구역 (계정에 한 번: 새로 시작해도 다시 주지 않는다)
create table if not exists public.ebell_cleared (
  user_id uuid not null references public.profiles(id) on delete cascade,
  zone text not null,
  cleared_at timestamptz not null default now(),
  primary key (user_id, zone)
);
alter table public.ebell_cleared enable row level security;
revoke all on public.ebell_cleared from anon, authenticated;

-- 보스 기록 도전의 가장 빠른 시간 (초)
create table if not exists public.ebell_best (
  user_id uuid not null references public.profiles(id) on delete cascade,
  zone text not null,
  secs int not null check (secs > 0),
  achieved_at timestamptz not null default now(),
  primary key (user_id, zone)
);
alter table public.ebell_best enable row level security;
revoke all on public.ebell_best from anon, authenticated;

-- 구역 목록 (games/ebell/src/data 의 ZONES 와 같다 — games/ebell/tests/sql.test.ts 가 본다). ord = 이야기 순서, kind = town 은 판이 없다
create or replace function public._ebell_zones() returns table (zone text, ord int, kind text)
language sql immutable as $$
  values ('1-1', 0, 'town'), ('1-2', 1, 'field'), ('1-3', 2, 'dungeon'), ('1-4', 3, 'dungeon'), ('1-5', 4, 'boss'), ('2-1', 5, 'town'), ('2-2', 6, 'town'), ('2-3', 7, 'dungeon'), ('2-4', 8, 'dungeon'), ('2-5', 9, 'dungeon'), ('2-6', 10, 'dungeon'), ('2-7', 11, 'boss'), ('3-1', 12, 'town'), ('3-2', 13, 'field'), ('3-3', 14, 'field'), ('3-4', 15, 'field'), ('3-5', 16, 'dungeon'), ('3-6', 17, 'dungeon'), ('3-7', 18, 'dungeon'), ('3-8', 19, 'boss'), ('4-1', 20, 'town'), ('4-2', 21, 'town'), ('4-3', 22, 'field'), ('4-4', 23, 'field'), ('4-5', 24, 'field'), ('4-6', 25, 'dungeon'), ('4-7', 26, 'dungeon'), ('4-8', 27, 'boss'), ('5-1', 28, 'field'), ('5-2', 29, 'field'), ('5-3', 30, 'dungeon'), ('5-4', 31, 'field'), ('5-5', 32, 'dungeon'), ('5-6', 33, 'boss'), ('6-1', 34, 'town'), ('6-2', 35, 'dungeon'), ('6-3', 36, 'dungeon'), ('6-4', 37, 'dungeon'), ('6-5', 38, 'dungeon'), ('6-6', 39, 'dungeon'), ('6-7', 40, 'town'), ('6-8', 41, 'boss'), ('7-1', 42, 'field'), ('7-2', 43, 'dungeon'), ('7-3', 44, 'dungeon'), ('7-4', 45, 'dungeon'), ('7-5', 46, 'boss'), ('7-6', 47, 'field'), ('7-7', 48, 'town'), ('7-8', 49, 'dungeon'), ('8-1', 50, 'town'), ('8-2', 51, 'field'), ('8-3', 52, 'dungeon'), ('8-4', 53, 'dungeon'), ('8-5', 54, 'dungeon'), ('8-6', 55, 'boss'), ('x-1', 56, 'boss')
$$;
revoke all on function public._ebell_zones() from public, anon, authenticated;

-- 랭킹: 기록을 세운 보스 수 → 그 기록의 합이 짧은 순 → 먼저 달성한 순. 관리자는 없다 (rank_profiles)
create or replace view public.ebell_ranking as
  select t.user_id, p.nickname, t.bosses, t.secs, t.achieved_at,
    (row_number() over (order by t.bosses desc, t.secs asc, t.achieved_at asc, t.user_id))::int as place,
    (count(*) over ())::int as total
  from (select b.user_id, count(*)::int as bosses, sum(b.secs)::int as secs, max(b.achieved_at) as achieved_at
        from public.ebell_best b group by b.user_id) t
  join public.rank_profiles p on p.id = t.user_id;
revoke all on public.ebell_ranking from anon, authenticated;
grant select on public.ebell_ranking to anon, authenticated;

create or replace function public._ebell_json(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'slots', (select jsonb_agg((select s.data from public.ebell_saves s where s.user_id = p_user and s.slot = n) order by n) from generate_series(0, 3) n),
    'times', (select jsonb_agg((select s.updated_at from public.ebell_saves s where s.user_id = p_user and s.slot = n) order by n) from generate_series(0, 3) n),
    'best', coalesce((select jsonb_object_agg(b.zone, b.secs) from public.ebell_best b where b.user_id = p_user), '{}'::jsonb),
    'cleared', coalesce((select jsonb_agg(c.zone order by c.cleared_at) from public.ebell_cleared c where c.user_id = p_user), '[]'::jsonb),
    'coins', coalesce((select w.sia_coins from public.wallets w where w.user_id = p_user), 0))
$$;
revoke all on function public._ebell_json(uuid) from public, anon, authenticated;

-- 들어오기: 저장 칸 · 기록. 닫혀 있으면 들어오지 못한다
create or replace function public.ebell_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  perform public._require_open('ebell');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  return public._ebell_json(me);
end $$;
revoke all on function public.ebell_state() from public, anon;
grant execute on function public.ebell_state() to authenticated;

-- 저장: 그 사람의 칸에만. 크기와 겉모양만 본다 (내용은 기기가 읽을 때 다시 맞춘다 — games/ebell/src/game/state.ts 의 fixSave)
create or replace function public.ebell_save(p_slot int, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  perform public._require_open('ebell');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_slot is null or p_slot not between 0 and 3 then raise exception 'bad slot'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or jsonb_typeof(p_data->'v') is distinct from 'number'
    or jsonb_typeof(p_data->'zone') is distinct from 'string' or not exists (select 1 from public._ebell_zones() z where z.zone = p_data->>'zone')
    or octet_length(p_data::text) > 60000 then raise exception 'bad save'; end if;
  insert into public.ebell_saves as s (user_id, slot, data) values (me, p_slot, p_data)
    on conflict (user_id, slot) do update set data = excluded.data, updated_at = now();
end $$;
revoke all on function public.ebell_save(int, jsonb) from public, anon;
grant execute on function public.ebell_save(int, jsonb) to authenticated;

create or replace function public.ebell_drop(p_slot int) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'need login'; end if;
  delete from public.ebell_saves where user_id = me and slot = p_slot;
end $$;
revoke all on function public.ebell_drop(int) from public, anon;
grant execute on function public.ebell_drop(int) to authenticated;

-- 싸움 구역에 들어간다. 앞의 싸움 구역을 모두 깬 사람만 (숨은 보스방 x-1 은 4장을 끝낸 사람)
create or replace function public.ebell_start(p_zone text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); z record; rid uuid; need int;
begin
  perform public._require_open('ebell');
  if me is null then raise exception 'need login'; end if;
  -- 같은 사람의 시작은 한 번에 하나씩 (열린 판 하나). no key update: 끝내기가 기록 · 코인 줄을 넣으며 profiles 에 거는 FK 잠금과 부딪치지 않게
  perform 1 from public.profiles where id = me for no key update;
  if not found then raise exception 'need login'; end if;
  select * into z from public._ebell_zones() x where x.zone = p_zone;
  if not found or z.kind = 'town' then raise exception 'bad zone'; end if;
  need := case when p_zone = 'x-1' then 28 else z.ord end;   -- 28 = 5-1 (4장의 끝 4-8 까지)
  if exists (select 1 from public._ebell_zones() x where x.kind <> 'town' and x.ord < need
      and not exists (select 1 from public.ebell_cleared c where c.user_id = me and c.zone = x.zone)) then raise exception 'locked zone'; end if;
  -- 끝내지 않은 판은 버리고, 오래된 판은 지운다
  delete from public.ebell_runs where user_id = me and (finished_at is null or finished_at < now() - interval '30 days');
  insert into public.ebell_runs (user_id, zone) values (me, p_zone) returning id into rid;
  return rid;
end $$;
revoke all on function public.ebell_start(text) from public, anon;
grant execute on function public.ebell_start(text) to authenticated;

-- 판을 끝낸다. p_secs = 싸운 시간(초), p_challenge = 보스 기록 도전 (모두 같은 조건으로 싸운 판만 기록에 든다)
create or replace function public.ebell_finish(p_run uuid, p_won boolean, p_secs int, p_challenge boolean, p_diff int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); ru public.ebell_runs; z record; elapsed numeric; first boolean := false; better boolean := false; got boolean := false; n int; lo int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into ru from public.ebell_runs where id = p_run and user_id = me for update;
  if not found then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  select * into z from public._ebell_zones() x where x.zone = ru.zone;
  if p_won is null or p_secs is null or p_challenge is null or p_diff is null or p_diff not between 0 and 2 or p_secs not between 0 and 3600 then raise exception 'bad result'; end if;
  if p_challenge and z.kind <> 'boss' then raise exception 'bad result'; end if;
  -- 이긴 판의 가장 짧은 시간: 보스는 20초 (자동 조종으로 가장 빠른 것이 40초대), 그 밖의 구역은 8초
  lo := case when z.kind = 'boss' then 20 else 8 end;
  if p_won and p_secs < lo then raise exception 'bad result'; end if;
  -- 서버가 잰 시간: 싸운 시간보다 짧을 수 없다 (여유 3초). 대화 · 멈춘 시간이 있어 길 수는 있다
  elapsed := extract(epoch from (now() - ru.started_at));
  if elapsed < p_secs - 3 then raise exception 'too early'; end if;
  if elapsed > 21600 then raise exception 'too late'; end if;

  update public.ebell_runs set finished_at = now(), won = p_won, secs = p_secs, challenge = p_challenge where id = ru.id;
  if p_won then
    if p_challenge then
      -- 기록 도전은 이미 깬 보스만
      if not exists (select 1 from public.ebell_cleared c where c.user_id = me and c.zone = ru.zone) then raise exception 'locked zone'; end if;
      insert into public.ebell_best as b (user_id, zone, secs) values (me, ru.zone, p_secs)
        on conflict (user_id, zone) do update set secs = excluded.secs, achieved_at = now() where excluded.secs < b.secs;
      get diagnostics n = row_count; better := n > 0;
    else
      insert into public.ebell_cleared (user_id, zone) values (me, ru.zone) on conflict do nothing;
      get diagnostics n = row_count; first := n > 0;
    end if;
    -- 해피코인: 처음 깬 구역 · 이긴 보스 (서버 시간 60초 · 간격 · 하루 한도 · 새 계정 잠금은 _grant_sia_coin 안에서)
    if first or z.kind = 'boss' then got := public._grant_sia_coin(me, 'ebell', 'run:' || ru.id::text); end if;
  end if;
  return jsonb_build_object('gotCoin', got, 'first', first, 'newBest', better,
    'place', (select r.place from public.ebell_ranking r where r.user_id = me),
    'coins', (select w.sia_coins from public.wallets w where w.user_id = me));
end $$;
revoke all on function public.ebell_finish(uuid, boolean, int, boolean, int) from public, anon;
grant execute on function public.ebell_finish(uuid, boolean, int, boolean, int) to authenticated;

-- ---------- 판당 코인 최소 시간 (← 20261226075350_edungeon.sql, ebell 더함) ----------
create or replace function public._coin_min_sec(p_game text) returns int
language sql immutable as $$
  select case p_game
    when 'walk' then 20     -- 한 판이 35초쯤이라 짧게
    when 'dodge' then 60    -- 진 판. 서버가 다시 돌려 보지 않는 게임이라 다른 그런 게임과 같게. 이긴 판 · 1:1 은 _dodge_const 의 minWinSec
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
    when 'ebell' then 60    -- 더한 줄 · 멈춘 종: 서버가 다시 돌려 보지 않는 게임, 서버 시간 60초 이상 (ebell_runs 의 시작 · 끝)
  end
$$;
revoke all on function public._coin_min_sec(text) from public, anon, authenticated;

-- ---------- 서버가 판을 다시 돌려 확인하지 않는 게임 (← 20261226075350_edungeon.sql, ebell 더함) ----------
create or replace function public._coin_unverified_games() returns text[]
language sql immutable as $$ select array['survival', 'defense', 'dodge', 'fruit', 'openvillage', 'ace3d', 'edungeon', 'ebell']::text[] $$;
revoke all on function public._coin_unverified_games() from public, anon, authenticated;

-- ---------- 새 계정 보상 잠금의 판 수 (← 20261226075350_edungeon.sql, ebell 더함) ----------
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
  where x.game not in ('survival', 'defense', 'dodge', 'fruit', 'openvillage', 'ace3d', 'edungeon', 'ebell');
  if plays >= need_plays and now() >= pr.created_at + make_interval(days => need_days) then return null; end if;
  return jsonb_build_object('plays', least(plays, need_plays), 'needPlays', need_plays, 'needDays', need_days,
    'unlockAt', pr.created_at + make_interval(days => need_days));
end $$;
revoke all on function public._reward_lock(uuid) from public, anon, authenticated;

-- ---------- 전체랭킹 1위 수 (업적, ← 20261226075350_edungeon.sql, ebell 더함) ----------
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
      ('ebell', 'select 1 from public.ebell_ranking where place = 1 and user_id = $1'),       -- 더한 줄 · 멈춘 종: 보스 기록 1위
      ('idle', 'select 1 from public.idle_ranking where place = 1 and user_id = $1'),
      ('hsummon', 'select 1 from public.hsummon_ranking where place = 1 and user_id = $1'),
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
