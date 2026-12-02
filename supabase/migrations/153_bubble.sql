-- 153 시아보글 (games/bubble): 십이지 친구들이 거품으로 요괴를 가두고 터뜨리는 보글보글풍 액션 · 1인 / 2인 협동, 12지역 × 8라운드
--
-- 규칙은 supabase/functions/_shared/bubble 에만 있다 (끝나면 다시 돌려 보기 방식). SQL 은 판 · 기록 · 해금 · 시아코인만.
-- 판 하나를 여러 조각으로 나눠 보낸다: 기기가 지역을 깰 때마다(그리고 끝날 때) 그때까지의 입력 기록 조각을 bubble-finish 로 보내면,
-- 함수가 앞 조각까지 돌린 상태(bubble_runs.state, JSON)에서 이어서 돌리고 bubble_finish_verified 로 저장한다.
-- (한 판 전체 기록은 한 시간이 넘을 수 있어 한 번에 다시 돌리면 Edge Function CPU 한도를 넘는다 → 조각마다 짧게)
--
--   bubble_state()                              → { unlockedRegion, chars, cleared, titles, bestSolo, bestSoloRound, bestDuo, normalEnding, trueEnding,
--                                                    soloRank, siaCoins, isAdmin, rules }
--   bubble_start(p_character, p_start_region, p_mode default 'solo')
--                                               → { run, seed, startRegion, mode, rules, players: [{ character }] }
--       시작 지역은 내가 연 지역(unlockedRegion)까지. 캐릭터: 쥐 · 깬 지역의 띠 · 산 고양이(_check_character).
--       mode 'duo' 는 방장이 부르고, 손님이 bubble_join 으로 들어온다 (같은 seed · 같은 run).
--       'bad mode' · 'bad region' · 'locked region' · 'bad character' · 'locked character'
--   bubble_join(p_run, p_character)             → { run, seed, startRegion, mode, rules, players: [{ character }, { character }] }
--       시작 지역은 손님도 연 지역이어야 하고, 캐릭터는 방장과 달라야 한다. 'no run' · 'not duo' · 'full' · 'own run' · 'same character' · 'locked region' · 'started'
--   bubble_finish_verified(p_user, p_run, p_seq, p_ticks, p_state, p_log, p_final, p_result) : service_role 만 (bubble-finish 가 부른다)
--       p_seq = 이미 받은 조각 수 (같은 조각을 두 번 저장하지 않게 — 낙관적 잠금), p_ticks = 이 조각까지의 입력 틱 합,
--       p_state = 이 조각까지 돌린 엔진 상태, p_result = { scores: [..], round, regionsCleared: [..], ending, over, done }
--       조각마다: 깬 지역 → 판에 있는 사람 모두 해금 (다음 지역 · 그 지역 띠 캐릭터 · 1지역은 칭호 'rat_master').
--       p_final: 판 끝 (게임오버 · 엔딩 · 나가기) → 최고 점수 (혼자 / 둘이 팀) · 엔딩 기록 · 시아코인 사람마다 1개 (ref 'run:<id>').
--       → { seq, ticks, final, round, players: [{ user, score, gotCoin, best, rank }], unlockedRegion }
--       'no run' · 'not host' · 'no partner' · 'already finished' · 'stale seq' · 'too fast' · 'too late' · 'bad result'
-- 확인: 입력 틱 합 / 60 ≤ 시작부터 지난 초 + 60 (기기를 빨리 돌려 만든 기록 막기), 시작 8시간 안 (_bubble_const = LIMITS, tests/sql.test.ts).
-- 시아코인: 판이 끝날 때 판에 있던 사람마다 1개. _grant_sia_coin 의 15초 · 하루 100개 제한으로 못 준 것은
--   다음 bubble_start · bubble_join · bubble_finish_verified 때 _bubble_pay_owed 가 하나씩 준다 (7일 안의 판).
-- 랭킹 (관리자도 넣는다): bubble_solo_ranking (혼자 최고 점수 → 도달 라운드 → 먼저), bubble_duo_ranking (두 사람 팀 최고 합 점수).
-- 고양이: 지역 3개를 깨면 살 수 있다 (_cat_progress_bubble, CAT_NEED).

-- ---------- 1. 상수 ----------

-- 한계 (supabase/functions/_shared/bubble/config.ts 의 BUBBLE_RULES · LIMITS · CAT_NEED 와 같다 — games/bubble/tests/sql.test.ts)
create or replace function public._bubble_const() returns jsonb language sql immutable as $$
  select '{"rules": 1, "regions": 12, "catNeed": 3, "chunkTicks": 108000, "runTicks": 1296000, "maxHours": 8}'::jsonb
$$;
revoke all on function public._bubble_const() from public, anon, authenticated;

-- 지역 n 의 띠 (config.ts REGION_CHAR). 1지역(쥐)은 시작 캐릭터라 깨면 칭호
create or replace function public._bubble_region_char(p_region int) returns text language sql immutable as $$
  select (array['rat','ox','tiger','rabbit','dragon','snake','horse','sheep','monkey','rooster','dog','pig'])[p_region]
$$;
revoke all on function public._bubble_region_char(int) from public, anon, authenticated;

-- ---------- 2. 표 ----------

create table if not exists public.bubble_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  unlocked_region int not null default 1 check (unlocked_region between 1 and 12),
  -- 깬 지역 (비트 n-1 = n지역)
  cleared_mask int not null default 0 check (cleared_mask >= 0),
  chars text[] not null default array['rat']::text[],
  titles text[] not null default '{}'::text[],
  best_solo int not null default 0 check (best_solo >= 0),
  best_solo_round int not null default 0,
  best_solo_at timestamptz,
  best_duo int not null default 0 check (best_duo >= 0),
  normal_ending boolean not null default false,
  true_ending boolean not null default false,
  plays int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.bubble_profiles enable row level security;
revoke all on public.bubble_profiles from anon, authenticated;

create table if not exists public.bubble_runs (
  id uuid primary key default gen_random_uuid(),
  host uuid not null references public.profiles(id) on delete cascade,
  guest uuid references public.profiles(id) on delete cascade,
  mode text not null check (mode in ('solo', 'duo')),
  seed int not null,
  start_region int not null check (start_region between 1 and 12),
  host_char text not null,
  guest_char text,
  rules int not null,
  -- 받은 조각 수 · 입력 틱 합 · 이어서 돌릴 엔진 상태
  seq int not null default 0,
  ticks int not null default 0,
  state jsonb,
  round int,
  scores int[],
  result jsonb,
  started_at timestamptz not null default now(),
  joined_at timestamptz,
  finished_at timestamptz
);
create index if not exists bubble_runs_host_idx on public.bubble_runs (host, started_at desc);
create index if not exists bubble_runs_guest_idx on public.bubble_runs (guest, started_at desc);
alter table public.bubble_runs enable row level security;
revoke all on public.bubble_runs from anon, authenticated;

-- 받은 기록 조각 (확인 · 다시 보기용, 14일 뒤 지운다)
create table if not exists public.bubble_run_logs (
  run_id uuid not null references public.bubble_runs(id) on delete cascade,
  seq int not null,
  log text not null,
  created_at timestamptz not null default now(),
  primary key (run_id, seq)
);
alter table public.bubble_run_logs enable row level security;
revoke all on public.bubble_run_logs from anon, authenticated;

-- 둘이 하기 팀 최고 (user_a < user_b)
create table if not exists public.bubble_duo_best (
  user_a uuid not null references public.profiles(id) on delete cascade,
  user_b uuid not null references public.profiles(id) on delete cascade,
  score int not null check (score >= 0),
  round int not null,
  run_id uuid,
  achieved_at timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);
alter table public.bubble_duo_best enable row level security;
revoke all on public.bubble_duo_best from anon, authenticated;

-- ---------- 3. 안에서 쓰는 것 ----------

create or replace function public._bubble_profile(p_user uuid) returns public.bubble_profiles
language plpgsql security definer set search_path = public as $$
declare r public.bubble_profiles;
begin
  insert into public.bubble_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into r from public.bubble_profiles where user_id = p_user;
  return r;
end $$;
revoke all on function public._bubble_profile(uuid) from public, anon, authenticated;

-- 캐릭터 검사: 십이지는 깬 지역의 띠 (+ 쥐), 고양이는 산 것 (_check_character 가 'bad character' · 'locked character')
create or replace function public._bubble_check_char(p_user uuid, p_character text) returns void
language plpgsql security definer set search_path = public as $$
declare pr public.bubble_profiles := public._bubble_profile(p_user);
begin
  perform public._check_character(p_user, p_character, 'bubble');
  if p_character <> 'cat' and not (p_character = any(pr.chars)) then raise exception 'locked character'; end if;
end $$;
revoke all on function public._bubble_check_char(uuid, text) from public, anon, authenticated;

-- 못 준 판 코인 하나 (7일 안에 끝난, 내가 있던 판). 줬으면 true
create or replace function public._bubble_pay_owed(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  select r.id into rid from public.bubble_runs r
    where (r.host = p_user or r.guest = p_user) and r.finished_at is not null and r.finished_at > now() - interval '7 days'
      and not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'bubble' and l.ref = 'run:' || r.id)
    order by r.finished_at asc limit 1;
  if rid is null then return false; end if;
  return public._grant_sia_coin(p_user, 'bubble', 'run:' || rid);
end $$;
revoke all on function public._bubble_pay_owed(uuid) from public, anon, authenticated;

-- 판 시작 JSON
create or replace function public._bubble_run_json(r public.bubble_runs) returns jsonb language sql stable as $$
  select jsonb_build_object('run', r.id, 'seed', r.seed, 'startRegion', r.start_region, 'mode', r.mode, 'rules', r.rules,
    'players', case when r.guest_char is null then jsonb_build_array(jsonb_build_object('character', r.host_char))
      else jsonb_build_array(jsonb_build_object('character', r.host_char), jsonb_build_object('character', r.guest_char)) end)
$$;
revoke all on function public._bubble_run_json(public.bubble_runs) from public, anon, authenticated;

-- 깬 지역(비트) → 해금 (다음 지역 · 띠 캐릭터 · 1지역 칭호)
create or replace function public._bubble_unlock(p_user uuid, p_mask int) returns void
language plpgsql security definer set search_path = public as $$
declare pr public.bubble_profiles := public._bubble_profile(p_user); m int; top int := 0; i int; cs text[]; ts text[];
begin
  m := pr.cleared_mask | p_mask;
  cs := pr.chars; ts := pr.titles;
  for i in 1..12 loop
    if (m >> (i - 1)) & 1 = 1 then
      top := i;
      if i = 1 then
        if not ('rat_master' = any(ts)) then ts := array_append(ts, 'rat_master'::text); end if;
      elsif not (public._bubble_region_char(i) = any(cs)) then
        cs := array_append(cs, public._bubble_region_char(i));
      end if;
    end if;
  end loop;
  update public.bubble_profiles set cleared_mask = m, chars = cs, titles = ts,
    unlocked_region = greatest(unlocked_region, least(12, top + 1))
  where user_id = p_user;
end $$;
revoke all on function public._bubble_unlock(uuid, int) from public, anon, authenticated;

-- ---------- 4. 화면이 부르는 것 ----------

create or replace function public.bubble_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr public.bubble_profiles; rk int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._ensure_wallet(me);
  pr := public._bubble_profile(me);
  select place into rk from public.bubble_solo_ranking where user_id = me;
  return jsonb_build_object(
    'unlockedRegion', pr.unlocked_region, 'chars', to_jsonb(pr.chars), 'titles', to_jsonb(pr.titles),
    'cleared', (select coalesce(jsonb_agg(i order by i), '[]'::jsonb) from generate_series(1, 12) i where (pr.cleared_mask >> (i - 1)) & 1 = 1),
    'bestSolo', pr.best_solo, 'bestSoloRound', pr.best_solo_round, 'bestDuo', pr.best_duo,
    'normalEnding', pr.normal_ending, 'trueEnding', pr.true_ending, 'soloRank', rk,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0),
    'isAdmin', coalesce((select is_admin from public.profiles where id = me), false),
    'rules', (public._bubble_const()->>'rules')::int);
end $$;
revoke all on function public.bubble_state() from public, anon;
grant execute on function public.bubble_state() to authenticated;

create or replace function public.bubble_start(p_character text, p_start_region int, p_mode text default 'solo') returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr public.bubble_profiles; r public.bubble_runs;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_mode is null or p_mode not in ('solo', 'duo') then raise exception 'bad mode'; end if;
  if p_start_region is null or p_start_region < 1 or p_start_region > 12 then raise exception 'bad region'; end if;
  pr := public._bubble_profile(me);
  if p_start_region > pr.unlocked_region then raise exception 'locked region'; end if;
  perform public._bubble_check_char(me, p_character);
  -- 오래된 기록 조각 · 끝내지 않은 판 정리
  delete from public.bubble_run_logs l using public.bubble_runs r2 where l.run_id = r2.id and r2.host = me and l.created_at < now() - interval '14 days';
  delete from public.bubble_runs where host = me and finished_at is null and started_at < now() - interval '2 days';
  perform public._bubble_pay_owed(me);
  insert into public.bubble_runs (host, mode, seed, start_region, host_char, rules)
    values (me, p_mode, floor(random() * 2147483647)::int, p_start_region, p_character, (public._bubble_const()->>'rules')::int)
    returning * into r;
  return public._bubble_run_json(r);
end $$;
revoke all on function public.bubble_start(text, int, text) from public, anon;
grant execute on function public.bubble_start(text, int, text) to authenticated;

create or replace function public.bubble_join(p_run uuid, p_character text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr public.bubble_profiles; r public.bubble_runs;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into r from public.bubble_runs where id = p_run for update;
  if r.id is null then raise exception 'no run'; end if;
  if r.mode <> 'duo' then raise exception 'not duo'; end if;
  if r.host = me then raise exception 'own run'; end if;
  if r.finished_at is not null or r.seq > 0 then raise exception 'started'; end if;
  if r.guest is not null and r.guest <> me then raise exception 'full'; end if;
  if r.started_at < now() - interval '2 hours' then raise exception 'started'; end if;
  if p_character = r.host_char then raise exception 'same character'; end if;
  pr := public._bubble_profile(me);
  if r.start_region > pr.unlocked_region then raise exception 'locked region'; end if;
  perform public._bubble_check_char(me, p_character);
  perform public._bubble_pay_owed(me);
  update public.bubble_runs set guest = me, guest_char = p_character, joined_at = now() where id = r.id returning * into r;
  return public._bubble_run_json(r);
end $$;
revoke all on function public.bubble_join(uuid, text) from public, anon;
grant execute on function public.bubble_join(uuid, text) to authenticated;

-- ---------- 5. 랭킹 ----------

create or replace view public.bubble_solo_ranking as
  select b.user_id, p.nickname, b.best_solo as score, b.best_solo_round as round, b.best_solo_at as achieved_at,
    (row_number() over (order by b.best_solo desc, b.best_solo_round desc, b.best_solo_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.bubble_profiles b join public.profiles p on p.id = b.user_id
  where b.best_solo > 0;
revoke all on public.bubble_solo_ranking from anon, authenticated;
grant select on public.bubble_solo_ranking to anon, authenticated;

create or replace view public.bubble_duo_ranking as
  select d.user_a, pa.nickname as nickname_a, d.user_b, pb.nickname as nickname_b, d.score, d.round, d.achieved_at,
    (row_number() over (order by d.score desc, d.round desc, d.achieved_at asc, d.user_a, d.user_b))::int as place,
    (count(*) over ())::int as total
  from public.bubble_duo_best d join public.profiles pa on pa.id = d.user_a join public.profiles pb on pb.id = d.user_b
  where d.score > 0;
revoke all on public.bubble_duo_ranking from anon, authenticated;
grant select on public.bubble_duo_ranking to anon, authenticated;

-- ---------- 6. 기록 (bubble-finish 만) ----------

create or replace function public.bubble_finish_verified(p_user uuid, p_run uuid, p_seq int, p_ticks int, p_state jsonb, p_log text, p_final boolean, p_result jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._bubble_const(); r public.bubble_runs; mask int := 0; reg jsonb; rd int; sc int[]; users uuid[]; u uuid; i int;
  out jsonb := '[]'::jsonb; got boolean; pr public.bubble_profiles; rk int; total int; ending text; lo uuid; hi uuid;
begin
  select * into r from public.bubble_runs where id = p_run for update;
  if r.id is null then raise exception 'no run'; end if;
  if r.host <> p_user then raise exception 'not host'; end if;
  if r.finished_at is not null then raise exception 'already finished'; end if;
  if r.mode = 'duo' and r.guest is null then raise exception 'no partner'; end if;
  if p_seq is null or p_seq <> r.seq then raise exception 'stale seq'; end if;
  if r.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
  if p_ticks is null or p_ticks < r.ticks or p_ticks > (k->>'runTicks')::int then raise exception 'bad result'; end if;
  if p_ticks::numeric / 60 > extract(epoch from (now() - r.started_at)) + 60 then raise exception 'too fast'; end if;
  if p_result is null or jsonb_typeof(p_result->'scores') <> 'array' or jsonb_typeof(p_result->'regionsCleared') <> 'array' then raise exception 'bad result'; end if;
  select array_agg(least(greatest(v::int, 0), 2000000000) order by o) into sc from jsonb_array_elements_text(p_result->'scores') with ordinality t(v, o);
  if coalesce(array_length(sc, 1), 0) <> (case when r.mode = 'duo' then 2 else 1 end) then raise exception 'bad result'; end if;
  for reg in select * from jsonb_array_elements(p_result->'regionsCleared') loop
    rd := (reg #>> '{}')::int;
    if rd between 1 and 12 then mask := mask | (1 << (rd - 1)); end if;
  end loop;
  rd := coalesce((p_result->>'round')::int, r.start_region * 8 - 7);
  ending := coalesce(p_result->>'ending', 'none');

  update public.bubble_runs set seq = seq + 1, ticks = p_ticks, state = p_state, round = rd, scores = sc,
    result = p_result, finished_at = case when p_final then now() end
  where id = r.id;
  insert into public.bubble_run_logs (run_id, seq, log) values (r.id, p_seq, left(coalesce(p_log, ''), 200000));

  users := case when r.mode = 'duo' then array[r.host, r.guest] else array[r.host] end;
  -- 깬 지역 해금: 판에 있는 사람 모두 (조각마다 — 끝을 못 보내도 깬 지역은 남는다)
  if mask <> 0 then
    foreach u in array users loop perform public._bubble_unlock(u, mask); end loop;
  end if;

  if p_final then
    total := (select coalesce(sum(x), 0) from unnest(sc) x);
    for i in 1..array_length(users, 1) loop
      u := users[i];
      pr := public._bubble_profile(u);
      update public.bubble_profiles set plays = plays + 1,
        normal_ending = normal_ending or ending in ('normal', 'true'), true_ending = true_ending or ending = 'true'
      where user_id = u;
      if r.mode = 'solo' and sc[i] > pr.best_solo then
        update public.bubble_profiles set best_solo = sc[i], best_solo_round = rd, best_solo_at = now() where user_id = u;
      end if;
      if r.mode = 'duo' and total > pr.best_duo then
        update public.bubble_profiles set best_duo = total where user_id = u;
      end if;
      got := public._grant_sia_coin(u, 'bubble', 'run:' || r.id);
      if not got then perform public._bubble_pay_owed(u); end if;
      select place into rk from public.bubble_solo_ranking where user_id = u;
      out := out || jsonb_build_object('user', u, 'score', sc[i], 'gotCoin', got,
        'best', (select case when r.mode = 'solo' then best_solo else best_duo end from public.bubble_profiles where user_id = u), 'rank', rk,
        'siaCoins', coalesce((select sia_coins from public.wallets where user_id = u), 0));
    end loop;
    if r.mode = 'duo' then
      lo := least(r.host, r.guest); hi := greatest(r.host, r.guest);
      insert into public.bubble_duo_best as d (user_a, user_b, score, round, run_id, achieved_at) values (lo, hi, total, rd, r.id, now())
        on conflict (user_a, user_b) do update set score = excluded.score, round = excluded.round, run_id = excluded.run_id, achieved_at = excluded.achieved_at
        where excluded.score > d.score;
    end if;
  else
    -- 조각만: 밀린 코인 하나
    perform public._bubble_pay_owed(p_user);
  end if;

  return jsonb_build_object('seq', p_seq + 1, 'ticks', p_ticks, 'final', coalesce(p_final, false), 'round', rd, 'players', out,
    'unlockedRegion', (select unlocked_region from public.bubble_profiles where user_id = p_user),
    'duoRank', case when r.mode = 'duo' and p_final then (select place from public.bubble_duo_ranking where user_a = least(r.host, r.guest) and user_b = greatest(r.host, r.guest)) end);
end $$;
-- 뷰를 읽으므로 뷰 다음에 권한을 정한다
revoke all on function public.bubble_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.bubble_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb) to service_role;

-- ---------- 7. 고양이 · 캐릭터 게임 목록 · 열기 ----------

-- 고양이 구매 조건: 지역 3개 클리어 (071 의 _character_progress 가 찾아 부른다)
create or replace function public._cat_progress_bubble(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'have', least((select count(*) from generate_series(1, 12) i
      where ((select coalesce(cleared_mask, 0) from public.bubble_profiles where user_id = p_user) >> (i - 1)) & 1 = 1)::int, (public._bubble_const()->>'catNeed')::int),
    'need', (public._bubble_const()->>'catNeed')::int)
$$;
revoke all on function public._cat_progress_bubble(uuid) from public, anon, authenticated;

-- 152(시아산책)의 목록에 'bubble' 을 더한다 (shared/characters.js CHARACTER_GAMES 와 같게). 'walk' 를 빼면 152 가 연 시아산책 고양이 사기가 'bad game' 이 된다
create or replace function public._character_games() returns text[]
language sql immutable as $$
  select array['tank','race','volleyball','survival','defense','charge','finger','village','twelve','card','ace','walk','bubble']::text[]
$$;
revoke all on function public._character_games() from public, anon, authenticated;

insert into public.app_settings (key, value) values ('game_open:bubble', 'false'::jsonb) on conflict (key) do nothing;
