-- 시아요괴행 (games/yokai): 십이지 친구와 요괴 길을 가는 가로본능 횡스크롤 액션 · 12맵 · 1인용
--
-- 판은 기기에서 돌아가고(1초 60틱 정수 시뮬레이션), 서버는 진행 · 기록 · 랭킹 · 해피코인을 맡는다 (규칙 숫자는 SQL 에 없다).
-- 끝은 Edge Function yokai-finish 가 supabase/functions/_shared/yokai 로 입력 기록을 처음부터 다시 돌려 확인한 결과만 받는다.
-- 한 판 = 한 맵을 처음부터 한 번 (목숨 3개 · 체크포인트 · 시간 제한은 모두 판 안). 판 밖 목숨은 없고, 시작할 때마다 새 판.
--
--   yokai_state() → { maps: 12, rules, cleared: [깬 맵 번호], unlocked: [캐릭터 id], best: { "<맵>": { ticks, deaths, character, at, score, scoreAt } },
--                     total(맵마다 최고 점수의 합), codex: { <종류>: [id …] }, character(마지막에 고른 것), plays,
--                     siaCoins, isAdmin, totalRank, catHave, catNeed }
--   yokai_start(p_map int, p_character text default 'rat', p_rules int default null)
--                 → { run, seed, map, character, rules }
--                   'game closed' · 'need login' · 'old rules' (p_rules 가 있고 서버 규칙 판과 다름) · 'bad map' ·
--                   'bad character' · 'locked character' (그 띠를 아직 못 엶, 고양이를 안 삼 — 071 _check_character) ·
--                   'locked map' (앞 맵을 안 깸). 관리자는 모든 맵 · 십이지가 열려 있다 (고양이는 사야 한다, 산책과 같다).
--   yokai_finish_verified(p_user, p_run, p_result, p_ticks, p_deaths, p_score, p_codex, p_log)   service_role 만 (yokai-finish 가 부른다)
--                 → { verified, result, map, ticks, deaths, score, newBestTime, newBestScore, bestTicks, bestScore, unlocked, cleared,
--                     newClear, total, coin, siaCoins, mapRank, totalRank }
--                   'no run' · 'already finished' · 'too late' (시작한 지 6시간 넘음) · 'too fast' · 'bad result'
--   확인: 내 판, 안 끝남, 실제 걸린 초 ≥ 틱 ÷ 60 × 0.9 − 2, 점수는 맵 상한으로 자른다 (_yokai_const maxScore).
--   깸: 맵을 깬 것으로 (맵 n+1 이 열림, 맵 1~8 을 처음 깨면 용 · 뱀 · 말 · 양 · 원숭이 · 닭 · 개 · 돼지가 열림),
--       맵 최단 시간(틱, 같으면 먼저) · 맵 최고 점수 · 합. 도감(codex)은 깸 · 실패 모두 합친다 (본 요괴는 본 것).
--   해피코인: 끝난 판(깸 · 실패 · 포기)이 15초(900틱) 이상이면 1개 (ref 'run:<id>'). _grant_sia_coin 의 15초 · 하루 100개 제한은 그대로,
--       그 제한으로 못 준 판 코인은 다음 yokai_start · yokai_finish_verified 때 하나씩 _yokai_pay_owed 가 준다 — 3일 안의 판만 (산책과 같다).
--       15초가 안 되는 판은 코인 없이 _mark_play 만 (주말 이벤트의 '한 판').
-- 랭킹 (관리자도 넣는다, 132 이후 규칙): yokai_time_ranking (맵별 최단 시간 → 먼저), yokai_score_ranking (맵마다 최고 점수 합 → 먼저 달성).
--       화면용 묶음 RPC: yokai_map_ranking(p_map, p_limit) · yokai_total_ranking(p_limit) → { rows, mine, total }.
-- 고양이: 3맵을 깨면 buy_character('yokai', 'cat') (_cat_progress_yokai = 깬 맵 수 / 3).

-- ---------- 표 ----------

create table if not exists public.yokai_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  cleared int[] not null default '{}',          -- 깬 맵 번호 (오름차순, 겹침 없음)
  codex jsonb not null default '{}'::jsonb,     -- { 종류: [id …] } — 확인된 끝(yokai_finish_verified)에서만 쓴다
  total int not null default 0 check (total >= 0),
  total_at timestamptz,
  character text not null default 'rat',
  plays int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.yokai_profiles enable row level security;
revoke all on public.yokai_profiles from anon, authenticated;

create table if not exists public.yokai_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  map int not null check (map between 1 and 12),
  character text not null,
  seed bigint not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  result text check (result in ('clear', 'fail')),
  ticks int,
  deaths int,
  score int,
  log text
);
create index if not exists yokai_runs_user_idx on public.yokai_runs (user_id, started_at desc);
alter table public.yokai_runs enable row level security;
revoke all on public.yokai_runs from anon, authenticated;

-- (사람, 맵)마다 최단 깬 시간 · 최고 점수 (깬 판만)
create table if not exists public.yokai_best (
  user_id uuid not null references public.profiles(id) on delete cascade,
  map int not null check (map between 1 and 12),
  best_ticks int,
  best_ticks_char text,
  best_ticks_deaths int,
  best_ticks_at timestamptz,
  best_score int not null default 0,
  best_score_at timestamptz,
  primary key (user_id, map)
);
create index if not exists yokai_best_map_idx on public.yokai_best (map, best_ticks, best_ticks_at);
alter table public.yokai_best enable row level security;
revoke all on public.yokai_best from anon, authenticated;

-- ---------- 상수 · 도우미 ----------

-- rules = supabase/functions/_shared/yokai 의 YOKAI_RULES (같은 입력이 다른 결과를 내면 둘 다 올린다).
-- maxScore = 맵 1~12 점수 상한 (넘으면 자른다), realRatio · slackSec = 'too fast' (실제 초 ≥ 틱 ÷ 60 × realRatio − slackSec),
-- coinTicks = 해피코인을 주는 가장 짧은 판 (15초)
create or replace function public._yokai_const() returns jsonb language sql immutable as $$
  select '{"rules": 1, "maps": 12, "tickHz": 60, "realRatio": 0.9, "slackSec": 2, "maxHours": 6, "coinTicks": 900, "catNeed": 3,
    "maxScore": [200000, 200000, 200000, 200000, 200000, 200000, 200000, 200000, 200000, 200000, 200000, 200000]}'::jsonb
$$;
revoke all on function public._yokai_const() from public, anon, authenticated;

-- 십이지 순서. 앞의 넷(쥐 · 소 · 호랑이 · 토끼)은 처음부터, 5번째(용)부터는 맵 1~8 을 깨면 차례로
create or replace function public._yokai_zodiac() returns text[] language sql immutable as $$
  select array['rat','ox','tiger','rabbit','dragon','snake','horse','sheep','monkey','rooster','dog','pig']::text[]
$$;
revoke all on function public._yokai_zodiac() from public, anon, authenticated;

-- 쓸 수 있는 십이지 (관리자는 모두). 고양이는 owned_characters 를 따로 본다
create or replace function public._yokai_unlocked(p_cleared int[], p_admin boolean) returns text[] language sql immutable as $$
  select array_agg(z order by i) from unnest(public._yokai_zodiac()) with ordinality as u(z, i)
  where p_admin or i <= 4 or (i - 4)::int = any(coalesce(p_cleared, '{}'::int[]))
$$;
revoke all on function public._yokai_unlocked(int[], boolean) from public, anon, authenticated;

create or replace function public._yokai_is_admin(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = p_user), false)
$$;
revoke all on function public._yokai_is_admin(uuid) from public, anon, authenticated;

create or replace function public._yokai_row(p_user uuid) returns public.yokai_profiles
language plpgsql security definer set search_path = public as $$
declare r public.yokai_profiles;
begin
  insert into public.yokai_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into r from public.yokai_profiles where user_id = p_user;
  return r;
end $$;
revoke all on function public._yokai_row(uuid) from public, anon, authenticated;

-- 도감 합치기: { 종류: [id …] } 끼리 종류마다 합집합 (종류 16개 · 종류마다 300개 · 글자 40자까지, 배열이 아닌 값은 버린다)
create or replace function public._yokai_codex_merge(p_old jsonb, p_add jsonb) returns jsonb
language plpgsql immutable as $$
declare out_ jsonb := coalesce(p_old, '{}'::jsonb); k text; v jsonb; ids text[];
begin
  if p_add is null or jsonb_typeof(p_add) <> 'object' then return out_; end if;
  for k, v in select key, value from jsonb_each(p_add) loop
    continue when jsonb_typeof(v) <> 'array' or length(k) not between 1 and 20;
    continue when not (out_ ? k) and (select count(*) from jsonb_object_keys(out_)) >= 16;
    select array(
      select distinct e from (
        select jsonb_array_elements_text(case when jsonb_typeof(out_->k) = 'array' then out_->k else '[]'::jsonb end) e
        union
        select x #>> '{}' from jsonb_array_elements(v) x where jsonb_typeof(x) = 'string'
      ) s where length(e) between 1 and 40 order by e limit 300) into ids;
    out_ := out_ || jsonb_build_object(k, to_jsonb(ids));
  end loop;
  return out_;
end $$;
revoke all on function public._yokai_codex_merge(jsonb, jsonb) from public, anon, authenticated;

-- 15초 · 하루 한도로 못 준 판 코인 하나 (3일 안에 끝난 15초 이상 판). 줬으면 true
create or replace function public._yokai_pay_owed(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select r.id into o from public.yokai_runs r
    where r.user_id = p_user and r.finished_at is not null and r.finished_at > now() - interval '3 days'
      and r.ticks >= (public._yokai_const()->>'coinTicks')::int
      and not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'yokai' and l.ref = 'run:' || r.id::text)
    order by r.finished_at limit 1;
  if o is null then return false; end if;
  return public._grant_sia_coin(p_user, 'yokai', 'run:' || o::text);
end $$;
revoke all on function public._yokai_pay_owed(uuid) from public, anon, authenticated;

-- ---------- 랭킹 ----------

-- 맵별 최단 깬 시간 (틱 오름차순 → 먼저 달성)
create or replace view public.yokai_time_ranking as
  select b.map, b.user_id, p.nickname, b.best_ticks as ticks, b.best_ticks_deaths as deaths, b.best_ticks_char as character,
    b.best_ticks_at as achieved_at,
    (row_number() over (partition by b.map order by b.best_ticks asc, b.best_ticks_at asc, b.user_id))::int as place,
    (count(*) over (partition by b.map))::int as total
  from public.yokai_best b join public.profiles p on p.id = b.user_id
  where b.best_ticks is not null;
revoke all on public.yokai_time_ranking from anon, authenticated;
grant select on public.yokai_time_ranking to anon, authenticated;

-- 전체 점수 = 맵마다 최고 점수의 합 (높은 순 → 그 합에 먼저 닿은 순). 🏆 전체랭킹의 대표 판
create or replace view public.yokai_score_ranking as
  select w.user_id, p.nickname, w.total as score, cardinality(w.cleared) as maps, w.total_at as achieved_at,
    (row_number() over (order by w.total desc, w.total_at asc, w.user_id))::int as place,
    (count(*) over ())::int as total
  from public.yokai_profiles w join public.profiles p on p.id = w.user_id
  where w.total > 0;
revoke all on public.yokai_score_ranking from anon, authenticated;
grant select on public.yokai_score_ranking to anon, authenticated;

create or replace function public._yokai_ranks(p_user uuid, p_map int) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'mapRank', (select place from public.yokai_time_ranking where user_id = p_user and map = p_map),
    'totalRank', (select place from public.yokai_score_ranking where user_id = p_user))
$$;
revoke all on function public._yokai_ranks(uuid, int) from public, anon, authenticated;

-- → { map, rows: [{ place, userId, nickname, ticks, deaths, character, achievedAt }], mine: 같은 모양 | null, total }
create or replace function public.yokai_map_ranking(p_map int, p_limit int default 100) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('map', p_map,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('place', t.place, 'userId', t.user_id, 'nickname', t.nickname, 'ticks', t.ticks,
        'deaths', t.deaths, 'character', t.character, 'achievedAt', t.achieved_at) order by t.place)
      from (select * from public.yokai_time_ranking where map = p_map order by place limit greatest(1, least(coalesce(p_limit, 100), 100))) t), '[]'::jsonb),
    'mine', (select jsonb_build_object('place', t.place, 'userId', t.user_id, 'nickname', t.nickname, 'ticks', t.ticks,
        'deaths', t.deaths, 'character', t.character, 'achievedAt', t.achieved_at)
      from public.yokai_time_ranking t where t.map = p_map and t.user_id = auth.uid()),
    'total', coalesce((select count(*) from public.yokai_best where map = p_map and best_ticks is not null), 0))
$$;
revoke all on function public.yokai_map_ranking(int, int) from public, anon;
grant execute on function public.yokai_map_ranking(int, int) to anon, authenticated;

-- → { rows: [{ place, userId, nickname, score, maps, achievedAt }], mine: 같은 모양 | null, total }
create or replace function public.yokai_total_ranking(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object('place', t.place, 'userId', t.user_id, 'nickname', t.nickname, 'score', t.score,
        'maps', t.maps, 'achievedAt', t.achieved_at) order by t.place)
      from (select * from public.yokai_score_ranking order by place limit greatest(1, least(coalesce(p_limit, 100), 100))) t), '[]'::jsonb),
    'mine', (select jsonb_build_object('place', t.place, 'userId', t.user_id, 'nickname', t.nickname, 'score', t.score,
        'maps', t.maps, 'achievedAt', t.achieved_at)
      from public.yokai_score_ranking t where t.user_id = auth.uid()),
    'total', coalesce((select count(*) from public.yokai_profiles where total > 0), 0))
$$;
revoke all on function public.yokai_total_ranking(int) from public, anon;
grant execute on function public.yokai_total_ranking(int) to anon, authenticated;

-- ---------- 상태 · 시작 ----------

-- 쓸 수 있는 캐릭터: 열린 십이지 + 산 고양이
create or replace function public._yokai_characters(p_user uuid, p_cleared int[], p_admin boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(public._yokai_unlocked(p_cleared, p_admin)
    || coalesce(array(select o.character_id from public.owned_characters o where o.user_id = p_user and o.game = 'yokai' order by o.character_id), '{}'::text[]))
$$;
revoke all on function public._yokai_characters(uuid, int[], boolean) from public, anon, authenticated;

create or replace function public.yokai_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.yokai_profiles; adm boolean; k jsonb := public._yokai_const(); best jsonb;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  r := public._yokai_row(me);
  perform public._ensure_wallet(me);
  adm := public._yokai_is_admin(me);
  select coalesce(jsonb_object_agg(b.map::text, jsonb_build_object('ticks', b.best_ticks, 'deaths', b.best_ticks_deaths,
      'character', b.best_ticks_char, 'at', b.best_ticks_at, 'score', b.best_score, 'scoreAt', b.best_score_at)), '{}'::jsonb)
    into best from public.yokai_best b where b.user_id = me;
  return jsonb_build_object('maps', (k->>'maps')::int, 'rules', (k->>'rules')::int,
    'cleared', to_jsonb(r.cleared), 'unlocked', public._yokai_characters(me, r.cleared, adm),
    'best', best, 'total', r.total, 'codex', r.codex, 'character', r.character, 'plays', r.plays,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0), 'isAdmin', adm,
    'totalRank', (select place from public.yokai_score_ranking where user_id = me),
    'catHave', least(cardinality(r.cleared), (k->>'catNeed')::int), 'catNeed', (k->>'catNeed')::int);
end $$;
revoke all on function public.yokai_state() from public, anon;
grant execute on function public.yokai_state() to authenticated;

create or replace function public.yokai_start(p_map int, p_character text default 'rat', p_rules int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.yokai_profiles; adm boolean; rid uuid; sd bigint; k jsonb := public._yokai_const();
begin
  perform public._require_open('yokai');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- 이 탭의 규칙 판이 서버와 다르면 판을 만들기 전에 거절 (끝을 보내도 yokai-finish 가 'old rules' 로 버린다)
  if p_rules is not null and p_rules <> (k->>'rules')::int then raise exception 'old rules'; end if;
  if p_map is null or p_map < 1 or p_map > (k->>'maps')::int then raise exception 'bad map'; end if;
  perform public._check_character(me, p_character, 'yokai');
  r := public._yokai_row(me);
  adm := public._yokai_is_admin(me);
  if not adm then
    if p_character = any(public._yokai_zodiac()) and not (p_character = any(public._yokai_unlocked(r.cleared, false))) then
      raise exception 'locked character';
    end if;
    if p_map > 1 and not ((p_map - 1) = any(r.cleared)) then raise exception 'locked map'; end if;
  end if;
  perform public._yokai_pay_owed(me);
  -- 끝을 보내지 않은 오래된 판 정리
  delete from public.yokai_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  sd := floor(random() * 2147483647)::bigint;
  insert into public.yokai_runs (user_id, map, seed, character) values (me, p_map, sd, p_character) returning yokai_runs.id into rid;
  update public.yokai_profiles set character = p_character, updated_at = now() where user_id = me;
  return jsonb_build_object('run', rid, 'seed', sd, 'map', p_map, 'character', p_character, 'rules', (k->>'rules')::int);
end $$;
revoke all on function public.yokai_start(int, text, int) from public, anon;
grant execute on function public.yokai_start(int, text, int) to authenticated;

-- ---------- 끝 (yokai-finish 만) ----------

create or replace function public.yokai_finish_verified(p_user uuid, p_run uuid, p_result text, p_ticks int, p_deaths int, p_score int,
  p_codex jsonb, p_log text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._yokai_const(); ru public.yokai_runs; r public.yokai_profiles; b public.yokai_best;
  sc int; new_time boolean := false; new_score boolean := false; new_clear boolean := false; unlock text; tot int; got boolean := false;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'no run'; end if;
  if p_result is null or p_result not in ('clear', 'fail') or p_ticks is null or p_ticks < 0 or p_deaths is null or p_deaths < 0
     or p_score is null or p_score < 0 or (p_result = 'clear' and p_ticks < 1) then
    raise exception 'bad result';
  end if;
  perform public._yokai_row(p_user);
  -- 진행 줄을 잠근다 (같은 사람의 기록은 하나씩)
  select * into r from public.yokai_profiles where user_id = p_user for update;
  select * into ru from public.yokai_runs where id = p_run and user_id = p_user for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
  if extract(epoch from (now() - ru.started_at)) < p_ticks::numeric / (k->>'tickHz')::int * (k->>'realRatio')::numeric - (k->>'slackSec')::numeric then
    raise exception 'too fast';
  end if;
  sc := least(p_score, (k->'maxScore'->>(ru.map - 1))::int);

  update public.yokai_runs set finished_at = now(), result = p_result, ticks = p_ticks, deaths = p_deaths, score = sc,
    log = left(p_log, 600000) where id = ru.id;

  if p_result = 'clear' then
    new_clear := not (ru.map = any(r.cleared));
    insert into public.yokai_best (user_id, map) values (p_user, ru.map) on conflict (user_id, map) do nothing;
    select * into b from public.yokai_best where user_id = p_user and map = ru.map for update;
    new_time := b.best_ticks is null or p_ticks < b.best_ticks;
    new_score := sc > b.best_score;
    update public.yokai_best set
      best_ticks = case when new_time then p_ticks else best_ticks end,
      best_ticks_char = case when new_time then ru.character else best_ticks_char end,
      best_ticks_deaths = case when new_time then p_deaths else best_ticks_deaths end,
      best_ticks_at = case when new_time then now() else best_ticks_at end,
      best_score = case when new_score then sc else best_score end,
      best_score_at = case when new_score then now() else best_score_at end
    where user_id = p_user and map = ru.map;
    select coalesce(sum(best_score), 0)::int into tot from public.yokai_best where user_id = p_user;
    if new_clear and ru.map <= 8 then unlock := (public._yokai_zodiac())[ru.map + 4]; end if;
    update public.yokai_profiles set
      cleared = case when new_clear then array(select distinct x from unnest(cleared || ru.map) x order by x) else cleared end,
      total = tot, total_at = case when tot > total then now() else total_at end
    where user_id = p_user;
  end if;
  update public.yokai_profiles set codex = public._yokai_codex_merge(codex, p_codex), plays = plays + 1, updated_at = now()
    where user_id = p_user;

  -- 해피코인: 15초 이상인 판마다 1개 (못 주면 밀린 판 하나), 짧은 판은 '한 판' 표시만
  if p_ticks >= (k->>'coinTicks')::int then
    got := public._grant_sia_coin(p_user, 'yokai', 'run:' || ru.id::text);
    if not got then perform public._yokai_pay_owed(p_user); end if;
  else
    perform public._mark_play(p_user, 'yokai', 'run:' || ru.id::text);
  end if;

  select * into r from public.yokai_profiles where user_id = p_user;
  select * into b from public.yokai_best where user_id = p_user and map = ru.map;
  return jsonb_build_object('verified', true, 'result', p_result, 'map', ru.map, 'ticks', p_ticks, 'deaths', p_deaths, 'score', sc,
    'newBestTime', new_time, 'newBestScore', new_score, 'bestTicks', b.best_ticks, 'bestScore', coalesce(b.best_score, 0),
    'unlocked', unlock, 'cleared', to_jsonb(r.cleared), 'newClear', new_clear, 'total', r.total, 'coin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0)) || public._yokai_ranks(p_user, ru.map);
end $$;
revoke all on function public.yokai_finish_verified(uuid, uuid, text, int, int, int, jsonb, text) from public, anon, authenticated;
grant execute on function public.yokai_finish_verified(uuid, uuid, text, int, int, int, jsonb, text) to service_role;

-- ---------- 고양이 ----------

-- 고양이 구매 조건: 3맵을 깸 (071 의 _character_progress 가 찾아 부른다)
create or replace function public._cat_progress_yokai(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('have', least(coalesce((select cardinality(cleared) from public.yokai_profiles where user_id = p_user), 0),
      (public._yokai_const()->>'catNeed')::int),
    'need', (public._yokai_const()->>'catNeed')::int)
$$;
revoke all on function public._cat_progress_yokai(uuid) from public, anon, authenticated;

-- 156_war.sql 의 목록에 'yokai' 를 더한다 (shared/characters.js CHARACTER_GAMES 와 같게)
create or replace function public._character_games() returns text[]
language sql immutable as $$
  select array['tank','race','volleyball','survival','defense','charge','finger','village','twelve','card','ace','walk','bubble','war','dodge','siege','yokai']::text[]
$$;
revoke all on function public._character_games() from public, anon, authenticated;

-- ---------- 주말 이벤트 후보 ----------

-- 20261207020548_weekend_event.sql 의 목록 그대로 + yokai (판마다 해피코인 'yokai')
create or replace function public._weekend_games() returns table (id text, plays text[], ord int)
language sql immutable as $$
  select t.id, t.plays, t.ord::int from (values
    ('tank', array['tank', 'target'], 1), ('matgo', array['matgo'], 2), ('casino', array['poker', 'holdem', 'blackjack', 'roulette'], 3),
    ('race', array['race'], 4), ('volleyball', array['volleyball'], 5), ('survival', array['survival'], 6), ('defense', array['defense'], 7),
    ('charge', array['charge'], 8), ('finger', array['finger'], 9), ('twelve', array['twelve'], 10), ('tower', array['tower'], 11),
    ('card', array['card'], 12), ('pang', array['pang'], 13), ('ace', array['ace'], 14), ('block', array['block'], 15),
    ('swipe', array['swipe'], 16), ('fruit', array['fruit'], 17), ('box', array['box'], 18), ('traffic', array['traffic'], 19),
    ('wall', array['wall'], 20), ('walk', array['walk'], 21), ('bubble', array['bubble'], 22), ('war', array['war'], 23),
    ('dungeon', array['dungeon'], 24), ('dodge', array['dodge'], 25), ('siege', array['siege'], 26), ('yokai', array['yokai'], 27)
  ) as t(id, plays, ord)
$$;
revoke all on function public._weekend_games() from public, anon, authenticated;

insert into public.app_settings (key, value) values ('game_open:yokai', 'false'::jsonb) on conflict (key) do nothing;

-- ---------- 전체랭킹 1위 수 (업적): 로비 getOverallRanking BOARDS 와 같은 판 — 요괴행 전체 점수 추가 ----------
-- (20261207023636_achievements_profile_shop.sql 정의 위에 yokai 한 줄)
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
      ('yokai', 'select 1 from public.yokai_score_ranking where place = 1 and user_id = $1'),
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
