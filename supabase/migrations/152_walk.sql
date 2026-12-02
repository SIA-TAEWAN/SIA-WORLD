-- 152 시아산책 (games/walk): 십이지 친구와 공원 산책 · 횡스크롤 점프 · 12지역 × 3스테이지 + 끝없는 산책 · 1인용
--
-- 판은 기기에서 돌아가고(1초 60틱 정수 시뮬레이션), 서버는 목숨 · 진행 · 기록 · 랭킹 · 시아코인을 맡는다 (규칙 숫자는 SQL 에 없다).
-- 끝은 Edge Function walk-finish 가 supabase/functions/_shared/walk 로 입력 기록을 처음부터 다시 돌려 확인한 결과만 받는다.
--
--   walk_state()  → { lives, nextLife(초, 다 찼으면 0), maxLives, cleared(깬 판 수 = 깬 가장 뒤 판), lastStage(36),
--                     best: {판: 최고 점수}, stars: {판: 별 1~3}, total(최고 점수 합), endlessBest(m), endlessOpen,
--                     regions(깬 지역 수), unlocked: [캐릭터 id], title('첫걸음' | null), character(마지막에 고른 것),
--                     siaCoins, isAdmin, rank, endlessRank, weekRank, weekEndlessRank, weekTotal, weekEndless }
--   walk_start(p_stage int default null, p_character text default 'rat')
--                 → { run, stage(null = 끝없는 모드), seed, lives, nextLife }
--                   'bad stage' · 'locked stage' (앞 판을 안 깸) · 'locked endless' (36판을 다 안 깸) · 'no lives' ·
--                   'bad character' · 'locked character' (그 띠 지역을 안 깸, 또는 고양이를 안 삼 — 071 _check_character)
--                   시작할 때마다 목숨 1개 (끝없는 모드도, 돌려받지 않음). 관리자는 목숨이 줄지 않고 모든 판 · 끝없는 모드 · 십이지가 열려 있다.
--                   안 끝난 판을 다시 주지 않는다 (실시간 게임이라 이어하기가 없고, 다시 주면 목숨을 안 쓰고 다시 할 수 있다).
--   walk_finish_verified(user, run, result, score, stars, ticks, distance, log)   service_role 만 (walk-finish 가 부른다)
--                 → { verified, result, stage, score, stars, best, bestStars, newRecord, cleared, regions, unlocked, newUnlock,
--                     title, total, endlessBest, lives, nextLife, lifeBack, gotCoin, siaCoins, rank, endlessRank, weekRank, weekEndlessRank }
--                   'no run' · 'already finished' · 'too late' · 'too fast' · 'bad result'
--   확인: 내 판, 안 끝남, 시작한 지 6시간 안, 실제 걸린 시간 ≥ 틱 × 0.015초, 점수 ≤ 50000 (판) · 거리 ≤ 틱 ÷ 4 (끝없는 모드, m).
--   깸: 목숨 +1 (최대 5), 판 최고 점수 · 별(★ 깸 · ★★ 노미스 · ★★★ 노미스 + 금 복주머니), 지역 3판째를 깨면 그 지역 띠가 열림
--       (1지역 쥐는 처음부터 · 칭호 '첫걸음'). 실패(시간 끝 · 포기) · 끝없는 모드: 점수 없이 기록만.
--   시아코인: 끝난 판(깸 · 실패 · 끝없는 모드)마다 1개 (ref 'run:<id>', 판마다 한 번. _grant_sia_coin 의 15초 · 하루 100개 제한은 그대로,
--       15초 규칙으로 못 준 판 코인은 다음 walk_start · walk_finish_verified 때 하나씩 _walk_pay_owed 가 준다 — 3일 안의 판만).
-- 목숨: 최대 5개, 5개보다 적으면 20분마다 1개 (113 시아팡팡과 같은 방식, games/walk 의 LIVES 와 같다 — tests/sql.test.ts).
-- 랭킹 (관리자도 넣는다, 132 이후 규칙): walk_ranking (mode 'adventure' = 판 최고 점수 합, 'endless' = 끝없는 모드 최고 거리),
--       walk_weekly_ranking (같은 두 가지, 이번 주 = 한국 시간 월요일부터 그 주에 낸 기록).
-- 고양이: 3지역(호랑이)까지 깨면 buy_character('walk', 'cat') 로 시아코인 100개 (_cat_progress_walk = 깬 지역 수 / 3).

-- ---------- 표 ----------

create table if not exists public.walk_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  lives int not null default 5 check (lives between 0 and 5),
  lives_at timestamptz,                       -- 다음 목숨이 차기 시작한 때 (다 찼으면 null)
  cleared int not null default 0 check (cleared between 0 and 36),
  best jsonb not null default '{}'::jsonb,
  stars jsonb not null default '{}'::jsonb,
  total int not null default 0 check (total >= 0),
  total_at timestamptz,
  endless_best int not null default 0 check (endless_best >= 0),
  endless_at timestamptz,
  character text not null default 'rat',
  plays int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.walk_profiles enable row level security;
revoke all on public.walk_profiles from anon, authenticated;

create table if not exists public.walk_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  stage int check (stage between 1 and 36),   -- null = 끝없는 모드
  seed bigint not null,
  character text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  result text check (result in ('clear', 'fail')),
  score int,
  stars int,
  ticks int,
  distance int,
  log text
);
create index if not exists walk_runs_user_idx on public.walk_runs (user_id, started_at desc);
alter table public.walk_runs enable row level security;
revoke all on public.walk_runs from anon, authenticated;

-- (주, 사람)마다 그 주의 판 최고 점수 · 합 · 끝없는 모드 최고 거리. 주 = 한국 시간 월요일
create table if not exists public.walk_weekly (
  week date not null check (extract(isodow from week) = 1),
  user_id uuid not null references public.profiles(id) on delete cascade,
  best jsonb not null default '{}'::jsonb,
  total int not null default 0,
  total_at timestamptz,
  endless int not null default 0,
  endless_at timestamptz,
  primary key (week, user_id)
);
alter table public.walk_weekly enable row level security;
revoke all on public.walk_weekly from anon, authenticated;

-- ---------- 상수 · 도우미 ----------

-- rules = supabase/functions/_shared/walk/config.ts 의 WALK_RULES, 나머지는 games/walk/src/net/api.ts 의 LIMITS · LIVES (tests/sql.test.ts)
create or replace function public._walk_const() returns jsonb language sql immutable as $$
  select '{"rules": 1, "stages": 36, "maxScore": 50000, "secPerTick": 0.015, "maxHours": 6, "catNeed": 3, "livesMax": 5, "regenSec": 1200}'::jsonb
$$;
revoke all on function public._walk_const() from public, anon, authenticated;

-- 지역 띠 (1지역 = 쥐 … 12지역 = 돼지). config.ts ZODIAC 과 같다
create or replace function public._walk_zodiac() returns text[] language sql immutable as $$
  select array['rat','ox','tiger','rabbit','dragon','snake','horse','sheep','monkey','rooster','dog','pig']::text[]
$$;
revoke all on function public._walk_zodiac() from public, anon, authenticated;

-- 쓸 수 있는 십이지: 쥐 + 깬 지역의 띠 (관리자는 모두)
create or replace function public._walk_unlocked(p_cleared int, p_admin boolean) returns text[] language sql immutable as $$
  select array_agg(z order by i) from unnest(public._walk_zodiac()) with ordinality as u(z, i)
  where p_admin or i = 1 or p_cleared >= 3 * i
$$;
revoke all on function public._walk_unlocked(int, boolean) from public, anon, authenticated;

create or replace function public._walk_week() returns date language sql stable as $$
  select date_trunc('week', (now() at time zone 'Asia/Seoul'))::date
$$;
revoke all on function public._walk_week() from public, anon, authenticated;

create or replace function public._walk_is_admin(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = p_user), false)
$$;
revoke all on function public._walk_is_admin(uuid) from public, anon, authenticated;

create or replace function public._walk_row(p_user uuid) returns public.walk_profiles
language plpgsql security definer set search_path = public as $$
declare r public.walk_profiles;
begin
  insert into public.walk_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into r from public.walk_profiles where user_id = p_user;
  return r;
end $$;
revoke all on function public._walk_row(uuid) from public, anon, authenticated;

-- 시간이 지나 찬 목숨을 반영해 저장하고 (lives, nextLife 초) 를 돌려준다. 행을 잠근다 (113 _pang_refill 과 같다)
create or replace function public._walk_refill(p_user uuid, out o_lives int, out o_next int)
language plpgsql security definer set search_path = public as $$
declare k jsonb := public._walk_const(); mx int := (k->>'livesMax')::int; rg int := (k->>'regenSec')::int;
  r public.walk_profiles; gained int; at timestamptz;
begin
  select * into r from public.walk_profiles where user_id = p_user for update;
  o_lives := r.lives; at := r.lives_at;
  if o_lives >= mx then o_lives := mx; at := null;
  elsif at is null then at := now();
  else
    gained := floor(extract(epoch from (now() - at)) / rg)::int;
    if gained > 0 then
      o_lives := least(mx, o_lives + gained);
      at := case when o_lives >= mx then null else at + make_interval(secs => gained * rg) end;
    end if;
  end if;
  if o_lives is distinct from r.lives or at is distinct from r.lives_at then
    update public.walk_profiles set lives = o_lives, lives_at = at where user_id = p_user;
  end if;
  o_next := case when at is null then 0 else greatest(1, ceil(rg - extract(epoch from (now() - at)))::int) end;
end $$;
revoke all on function public._walk_refill(uuid) from public, anon, authenticated;

-- 15초 규칙 · 하루 한도로 못 준 판 코인 하나 (3일 안에 끝난 판). 줬으면 true
create or replace function public._walk_pay_owed(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select r.id into o from public.walk_runs r
    where r.user_id = p_user and r.finished_at is not null and r.finished_at > now() - interval '3 days'
      and not exists (select 1 from public.sia_coin_logs l where l.user_id = p_user and l.game = 'walk' and l.ref = 'run:' || r.id::text)
    order by r.finished_at limit 1;
  if o is null then return false; end if;
  return public._grant_sia_coin(p_user, 'walk', 'run:' || o::text);
end $$;
revoke all on function public._walk_pay_owed(uuid) from public, anon, authenticated;

-- ---------- 랭킹 ----------

create or replace view public.walk_ranking as
  select r.mode, r.user_id, r.nickname, r.value, r.achieved_at,
    (row_number() over (partition by r.mode order by r.value desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over (partition by r.mode))::int as total
  from (
    select 'adventure'::text as mode, w.user_id, p.nickname, w.total as value, w.total_at as achieved_at
      from public.walk_profiles w join public.profiles p on p.id = w.user_id where w.total > 0
    union all
    select 'endless'::text, w.user_id, p.nickname, w.endless_best, w.endless_at
      from public.walk_profiles w join public.profiles p on p.id = w.user_id where w.endless_best > 0
  ) r;
revoke all on public.walk_ranking from anon, authenticated;
grant select on public.walk_ranking to anon, authenticated;

create or replace view public.walk_weekly_ranking as
  select r.mode, r.user_id, r.nickname, r.value, r.achieved_at,
    (row_number() over (partition by r.mode order by r.value desc, r.achieved_at asc, r.user_id))::int as place,
    (count(*) over (partition by r.mode))::int as total
  from (
    -- 이번 주 (_walk_week() 와 같은 식. 뷰는 보는 사람 권한으로 함수를 불러 여기서는 직접 쓴다)
    select 'adventure'::text as mode, w.user_id, p.nickname, w.total as value, w.total_at as achieved_at
      from public.walk_weekly w join public.profiles p on p.id = w.user_id
      where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.total > 0
    union all
    select 'endless'::text, w.user_id, p.nickname, w.endless, w.endless_at
      from public.walk_weekly w join public.profiles p on p.id = w.user_id
      where w.week = date_trunc('week', (now() at time zone 'Asia/Seoul'))::date and w.endless > 0
  ) r;
revoke all on public.walk_weekly_ranking from anon, authenticated;
grant select on public.walk_weekly_ranking to anon, authenticated;

-- 순위 묶음 (state · finish 가 같이 쓴다)
create or replace function public._walk_ranks(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'rank', (select place from public.walk_ranking where user_id = p_user and mode = 'adventure'),
    'endlessRank', (select place from public.walk_ranking where user_id = p_user and mode = 'endless'),
    'weekRank', (select place from public.walk_weekly_ranking where user_id = p_user and mode = 'adventure'),
    'weekEndlessRank', (select place from public.walk_weekly_ranking where user_id = p_user and mode = 'endless'))
$$;
revoke all on function public._walk_ranks(uuid) from public, anon, authenticated;

-- ---------- 상태 · 시작 ----------

create or replace function public.walk_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.walk_profiles; lv record; adm boolean; k jsonb := public._walk_const(); wk public.walk_weekly;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._walk_row(me);
  perform public._ensure_wallet(me);
  select * into lv from public._walk_refill(me);
  select * into r from public.walk_profiles where user_id = me;
  adm := public._walk_is_admin(me);
  select * into wk from public.walk_weekly where week = public._walk_week() and user_id = me;
  return jsonb_build_object(
    'lives', lv.o_lives, 'nextLife', lv.o_next, 'maxLives', (k->>'livesMax')::int,
    'cleared', r.cleared, 'lastStage', (k->>'stages')::int, 'best', r.best, 'stars', r.stars, 'total', r.total,
    'endlessBest', r.endless_best, 'endlessOpen', adm or r.cleared >= (k->>'stages')::int,
    'regions', r.cleared / 3, 'unlocked', to_jsonb(public._walk_unlocked(r.cleared, adm)),
    'title', case when r.cleared >= 3 then '첫걸음' end, 'character', r.character,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = me), 0), 'isAdmin', adm,
    'weekTotal', coalesce(wk.total, 0), 'weekEndless', coalesce(wk.endless, 0)) || public._walk_ranks(me);
end $$;
revoke all on function public.walk_state() from public, anon;
grant execute on function public.walk_state() to authenticated;

create or replace function public.walk_start(p_stage int default null, p_character text default 'rat') returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.walk_profiles; adm boolean; lv record; left_ int; nxt int; at timestamptz; rid uuid; sd bigint;
  k jsonb := public._walk_const(); n int := (k->>'stages')::int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_stage is not null and (p_stage < 1 or p_stage > n) then raise exception 'bad stage'; end if;
  perform public._check_character(me, p_character, 'walk');
  r := public._walk_row(me);
  adm := public._walk_is_admin(me);
  if not adm then
    if p_stage is null and r.cleared < n then raise exception 'locked endless'; end if;
    if p_stage is not null and p_stage > r.cleared + 1 then raise exception 'locked stage'; end if;
    if p_character = any(public._walk_zodiac()) and not (p_character = any(public._walk_unlocked(r.cleared, false))) then
      raise exception 'locked character';
    end if;
  end if;
  select * into lv from public._walk_refill(me);
  left_ := lv.o_lives; nxt := lv.o_next;
  if not adm then
    if left_ < 1 then raise exception 'no lives'; end if;
    select lives_at into at from public.walk_profiles where user_id = me;
    left_ := left_ - 1;
    update public.walk_profiles set lives = left_, lives_at = coalesce(at, now()) where user_id = me;
    if at is null then nxt := (k->>'regenSec')::int; end if;
  end if;
  perform public._walk_pay_owed(me);
  -- 끝을 보내지 않은 오래된 판 정리
  delete from public.walk_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  sd := floor(random() * 2147483647)::bigint;
  insert into public.walk_runs (user_id, stage, seed, character) values (me, p_stage, sd, p_character) returning walk_runs.id into rid;
  update public.walk_profiles set character = p_character, updated_at = now() where user_id = me;
  return jsonb_build_object('run', rid, 'stage', p_stage, 'seed', sd, 'lives', left_, 'nextLife', nxt);
end $$;
revoke all on function public.walk_start(int, text) from public, anon;
grant execute on function public.walk_start(int, text) to authenticated;

-- ---------- 끝 (walk-finish 만) ----------

create or replace function public.walk_finish_verified(p_user uuid, p_run uuid, p_result text, p_score int, p_stars int, p_ticks int, p_distance int, p_log text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  k jsonb := public._walk_const(); mx int := (k->>'livesMax')::int; ru public.walk_runs; r public.walk_profiles; lv record;
  key text; prev int; nb jsonb; ns jsonb; tot int; cl int; regs0 int; regs1 int; unlock text; back boolean := false; newrec boolean := false;
  wk date := public._walk_week(); wr public.walk_weekly; wbest jsonb; wtot int; got boolean; adm boolean;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'no run'; end if;
  if p_result is null or p_result not in ('clear', 'fail') or p_ticks is null or p_ticks < 0 or p_score is null or p_score < 0
     or p_score > (k->>'maxScore')::int or p_stars is null or p_stars < 0 or p_stars > 3 or p_distance is null or p_distance < 0 then
    raise exception 'bad result';
  end if;
  perform public._walk_row(p_user);
  select * into lv from public._walk_refill(p_user);   -- 진행 줄을 잠근다 (같은 사람의 기록은 하나씩)
  select * into ru from public.walk_runs where id = p_run and user_id = p_user for update;
  if ru.id is null then raise exception 'no run'; end if;
  if ru.finished_at is not null then raise exception 'already finished'; end if;
  if ru.started_at < now() - make_interval(hours => (k->>'maxHours')::int) then raise exception 'too late'; end if;
  if extract(epoch from (now() - ru.started_at)) < p_ticks * (k->>'secPerTick')::numeric then raise exception 'too fast'; end if;
  if ru.stage is null then
    -- 끝없는 모드는 늘 '걸려서 끝' (실패), 점수 = 거리
    if p_result <> 'fail' or p_score <> p_distance or p_distance * 4 > p_ticks or p_stars <> 0 then raise exception 'bad result'; end if;
  elsif p_result = 'clear' then
    if p_stars < 1 or p_distance <> 0 then raise exception 'bad result'; end if;
  elsif p_score <> 0 or p_stars <> 0 or p_distance <> 0 then
    raise exception 'bad result';
  end if;

  update public.walk_runs set finished_at = now(), result = p_result, score = p_score, stars = p_stars, ticks = p_ticks,
    distance = p_distance, log = left(p_log, 300000) where id = ru.id;
  select * into r from public.walk_profiles where user_id = p_user;
  adm := public._walk_is_admin(p_user);
  nb := r.best; ns := r.stars; tot := r.total; cl := r.cleared;
  regs0 := r.cleared / 3;
  select * into wr from public.walk_weekly where week = wk and user_id = p_user;

  if ru.stage is not null and p_result = 'clear' then
    key := ru.stage::text;
    prev := coalesce((r.best->>key)::int, -1);
    if p_score > prev then nb := jsonb_set(r.best, array[key], to_jsonb(p_score)); newrec := true; end if;
    if p_stars > coalesce((r.stars->>key)::int, 0) then ns := jsonb_set(r.stars, array[key], to_jsonb(p_stars)); end if;
    select coalesce(sum(value::int), 0) into tot from jsonb_each_text(nb);
    cl := greatest(r.cleared, ru.stage);
    back := true;
    update public.walk_profiles set best = nb, stars = ns, total = tot,
      total_at = case when tot > r.total then now() else total_at end, cleared = cl,
      lives = least(mx, lives + 1), lives_at = case when lives + 1 >= mx then null else lives_at end,
      plays = plays + 1, updated_at = now()
    where user_id = p_user;
    -- 이번 주 최고 점수 합
    wbest := coalesce(wr.best, '{}'::jsonb);
    if p_score > coalesce((wbest->>key)::int, -1) then wbest := jsonb_set(wbest, array[key], to_jsonb(p_score)); end if;
    select coalesce(sum(value::int), 0) into wtot from jsonb_each_text(wbest);
    insert into public.walk_weekly as w (week, user_id, best, total, total_at) values (wk, p_user, wbest, wtot, now())
      on conflict (week, user_id) do update set best = excluded.best, total = excluded.total,
        total_at = case when excluded.total > w.total then now() else w.total_at end;
  elsif ru.stage is null then
    -- 신기록 = 전 최고 거리보다 멀리 (같으면 아님, 판 점수와 같은 규칙)
    newrec := p_distance > 0 and p_distance > r.endless_best;
    update public.walk_profiles set
      endless_at = case when p_distance > endless_best then now() else endless_at end,
      endless_best = greatest(endless_best, p_distance), plays = plays + 1, updated_at = now()
    where user_id = p_user;
    if p_distance > 0 then
      insert into public.walk_weekly as w (week, user_id, endless, endless_at) values (wk, p_user, p_distance, now())
        on conflict (week, user_id) do update set endless = greatest(w.endless, excluded.endless),
          endless_at = case when excluded.endless > w.endless then now() else w.endless_at end;
    end if;
  else
    update public.walk_profiles set plays = plays + 1, updated_at = now() where user_id = p_user;
  end if;
  -- 5주 지난 주간 줄 정리
  delete from public.walk_weekly where week <= wk - 35;

  regs1 := cl / 3;
  -- 새로 깬 지역의 띠 (1지역 쥐는 처음부터라 칭호만)
  unlock := case when regs1 > regs0 and regs1 >= 2 then (public._walk_zodiac())[regs1] end;

  got := public._grant_sia_coin(p_user, 'walk', 'run:' || ru.id::text);
  if not got then perform public._walk_pay_owed(p_user); end if;
  select * into lv from public._walk_refill(p_user);
  select * into r from public.walk_profiles where user_id = p_user;
  return jsonb_build_object('verified', true, 'result', p_result, 'stage', ru.stage, 'score', p_score, 'stars', p_stars,
    'best', case when ru.stage is null then r.endless_best else coalesce((r.best->>ru.stage::text)::int, 0) end,
    'bestStars', case when ru.stage is null then 0 else coalesce((r.stars->>ru.stage::text)::int, 0) end,
    'newRecord', newrec,
    'cleared', r.cleared, 'regions', r.cleared / 3, 'unlocked', to_jsonb(public._walk_unlocked(r.cleared, adm)), 'newUnlock', unlock,
    'title', case when r.cleared >= 3 then '첫걸음' end, 'total', r.total, 'endlessBest', r.endless_best,
    'lives', lv.o_lives, 'nextLife', lv.o_next, 'lifeBack', back, 'gotCoin', got,
    'siaCoins', coalesce((select sia_coins from public.wallets where user_id = p_user), 0)) || public._walk_ranks(p_user);
end $$;
revoke all on function public.walk_finish_verified(uuid, uuid, text, int, int, int, int, text) from public, anon, authenticated;
grant execute on function public.walk_finish_verified(uuid, uuid, text, int, int, int, int, text) to service_role;

-- ---------- 고양이 ----------

-- 고양이 구매 조건: 3지역(호랑이)까지 깸 (071 의 _character_progress 가 찾아 부른다)
create or replace function public._cat_progress_walk(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('have', least(coalesce((select cleared from public.walk_profiles where user_id = p_user), 0) / 3, (public._walk_const()->>'catNeed')::int),
    'need', (public._walk_const()->>'catNeed')::int)
$$;
revoke all on function public._cat_progress_walk(uuid) from public, anon, authenticated;

-- 121 의 목록에 'walk' 를 더한다 (shared/characters.js CHARACTER_GAMES 와 같게)
create or replace function public._character_games() returns text[]
language sql immutable as $$
  select array['tank','race','volleyball','survival','defense','charge','finger','village','twelve','card','ace','walk']::text[]
$$;
revoke all on function public._character_games() from public, anon, authenticated;

insert into public.app_settings (key, value) values ('game_open:walk', 'false'::jsonb) on conflict (key) do nothing;
