-- 엘리멘탈 소환사 아레나 (games/hsummon/PRD.md '아레나'): 다른 사람이 저장해 둔 방어 팀과 싸우는 비동기 PvP.
-- 규칙 · 숫자는 supabase/functions/_shared/hsummon/arena.ts 한 벌 (화면 · 테스트 모드 · 서버 공용). 여기는 저장 · 권한 · 여러 사람을 한꺼번에 봐야 하는 것만.
--
-- 흐름 (Edge Function hsummon-action, service_role):
--   1) hsummon_load(user)            → 이제 'ar' 도 준다: { on(운영 설정), rating(내 점수, 줄이 없으면 null), log(나를 공격한 최근 10판) }
--      (arFind 일 때) hsummon_arena_pool(user) → 내 점수 가까이의 방어 팀 후보 (남의 저장 전체가 아니라 공개 스냅숏만)
--      (arRank 일 때) hsummon_arena_rank(user) → 순위 50명 + 내 등수
--   2) 규칙이 상대 고르기 · 전투 다시 돌리기 · 보상을 처리하고, 한 판이 끝났으면 '점수를 얼마 바꿀지' { f: { def, win, d, dd } } 를 돌려준다
--   3) hsummon_commit_ar(user, version, state, spend, took, ar) → hsummon_commit 그대로 (version 낙관적 잠금 · 해피코인) + 아레나 표 고치기
--
-- 점수의 주인은 이 파일의 표 hsummon_arena.rating 이다. 상태(JSON) 안의 점수는 화면에 보여 주려고 받아 적은 값일 뿐이고,
--   표의 점수는 hsummon_commit_ar 이 한 판의 결과만큼(범위를 확인해) 더하거나 뺄 때만 바뀐다 — 저장된 상태를 어떻게 바꿔도 점수는 따라 바뀌지 않는다.
--   한 판은 상태의 run 이 사라지는 것과 같은 저장(같은 version)에서만 반영되므로 같은 결과를 두 번 보내도 한 번만 들어간다.
-- 방어자: 지면 공격자가 얻은 점수의 1/4 만큼 잃는다 (하루 −15 까지 — 자는 동안 무너지지 않게), 이겨도 오르지 않는다 (일부러 져 주는 짝이 생기지 않게).
-- 주간 정산: pg_cron 'sia-hsummon-arena-weekly' 월요일 05:06 KST → 지난주에 5판 이상 싸운 사람에게 티어 보상 + 순위 보상(관리자 제외)을
--   hsummon_grants 에 넣고 (다음 hsummon_load 의 inbox → 게임 우편), 모든 점수를 조금 되돌린다 (1300 을 넘는 만큼은 절반).
-- 연습 상대(AI)는 규칙이 만든다 — 표에 없으므로 순위에도 없다.
-- 해피코인은 쓰지도 주지도 않는다 (입장 추가는 다이아). 새 계정 보상 잠금(_reward_lock)은 20261224165927_hsummon_events.sql 과 같은 까닭으로 걸지 않는다.

-- ---------- 운영 설정: 아레나 켜기 · 끄기 ----------
insert into public.app_settings (key, value) values ('hsummon_arena', '{"on": true}'::jsonb) on conflict (key) do nothing;

-- ---------- 표 ----------
create table if not exists public.hsummon_arena (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  -- 점수 (규칙 AR.start · AR.min · AR.max)
  rating int not null default 1000 check (rating between 0 and 9999),
  -- 방어 팀의 공개 스냅숏 (규칙의 Spec 배열: 캐릭터 · 단계 · 레벨 · 초월 · 장비 · 도감 칸 수) 과 전투력. 규칙이 서버의 저장에서 만든다
  def jsonb not null default '[]'::jsonb check (jsonb_typeof(def) = 'array' and jsonb_array_length(def) <= 4),
  power int not null default 0 check (power >= 0),
  wins int not null default 0 check (wins >= 0),
  losses int not null default 0 check (losses >= 0),
  -- 이번 주(규칙의 주 번호)에 싸운 횟수와 바로 앞에 활동한 주의 것 (정산 대상인지 본다)
  week int not null default 0,
  week_fights int not null default 0 check (week_fights >= 0),
  pweek int not null default 0,
  pweek_fights int not null default 0 check (pweek_fights >= 0),
  -- 오늘(규칙의 날 번호) 방어로 잃은 점수
  def_day int not null default 0,
  def_lost int not null default 0 check (def_lost >= 0),
  -- 지금 점수가 된 때 (같은 점수면 먼저 오른 사람이 위)
  rated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hsummon_arena_rating_idx on public.hsummon_arena (rating desc, rated_at);
alter table public.hsummon_arena enable row level security;
revoke all on public.hsummon_arena from anon, authenticated;

-- 방어 기록: 누가 나를 공격했나 (다시 보기는 없다). 공격자가 계정을 지워도 줄은 남는다 (이름은 그때의 것)
create table if not exists public.hsummon_arena_log (
  id bigint generated always as identity primary key,
  def_user uuid not null references public.profiles(id) on delete cascade,
  atk_user uuid references public.profiles(id) on delete set null,
  atk_name text not null,
  atk_rating int not null,
  -- 공격자가 이겼나 · 방어자의 점수 변화 (0 이하)
  win boolean not null,
  delta int not null check (delta between -99 and 0),
  at timestamptz not null default now()
);
create index if not exists hsummon_arena_log_def_idx on public.hsummon_arena_log (def_user, id desc);
create index if not exists hsummon_arena_log_atk_idx on public.hsummon_arena_log (atk_user) where atk_user is not null;
alter table public.hsummon_arena_log enable row level security;
revoke all on public.hsummon_arena_log from anon, authenticated;

-- 정산을 끝낸 주
create table if not exists public.hsummon_arena_weeks_done (
  week int primary key,
  done_at timestamptz not null default now()
);
alter table public.hsummon_arena_weeks_done enable row level security;
revoke all on public.hsummon_arena_weeks_done from anon, authenticated;

-- ---------- 규칙에서 옮겨 적은 숫자 (scripts/pg-hsummon.ts 가 arena.ts 와 견준다) ----------
-- 규칙의 날 번호 (data.ts 의 dayOf: 새벽 5시 KST)
create or replace function public._hsummon_day(p_at timestamptz) returns int language sql immutable as $$
  select floor((extract(epoch from p_at) + 14400) / 86400)::int
$$;
revoke all on function public._hsummon_day(timestamptz) from public, anon, authenticated;

-- 티어 0 브론즈 · 1 실버 · 2 골드 · 3 플래티넘 · 4 다이아 · 5 마스터 (AR.tiers)
create or replace function public._hsummon_arena_tier(p_rating int) returns int language sql immutable as $$
  select case when p_rating >= 1900 then 5 when p_rating >= 1700 then 4 when p_rating >= 1500 then 3 when p_rating >= 1300 then 2 when p_rating >= 1100 then 1 else 0 end
$$;
revoke all on function public._hsummon_arena_tier(int) from public, anon, authenticated;

create or replace function public._hsummon_arena_tier_name(p_tier int) returns text language sql immutable as $$
  select (array['브론즈', '실버', '골드', '플래티넘', '다이아', '마스터'])[least(greatest(p_tier, 0), 5) + 1]
$$;
revoke all on function public._hsummon_arena_tier_name(int) from public, anon, authenticated;

-- 주간 보상: 티어 보상 (AR.weekR) + 순위 보상 (AR.rankDia · AR.rank10; p_place 0 = 순위 밖). 규칙의 weekReward 와 같다
create or replace function public._hsummon_arena_week_reward(p_tier int, p_place int) returns jsonb language sql immutable as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'dia', (array[20, 40, 60, 80, 100, 150])[least(greatest(p_tier, 0), 5) + 1]
      + case when p_place = 1 then 200 when p_place = 2 then 150 when p_place = 3 then 100 when p_place between 4 and 10 then 50 else 0 end,
    'tc', nullif((array[0, 0, 1, 2, 3, 5])[least(greatest(p_tier, 0), 5) + 1], 0)))
$$;
revoke all on function public._hsummon_arena_week_reward(int, int) from public, anon, authenticated;

-- 정산 뒤의 점수: 1300 을 넘는 만큼은 절반 (AR.soft, 규칙의 softReset)
create or replace function public._hsummon_arena_soft(p_rating int) returns int language sql immutable as $$
  select case when p_rating > 1300 then 1300 + (p_rating - 1300) / 2 else p_rating end
$$;
revoke all on function public._hsummon_arena_soft(int) from public, anon, authenticated;

-- 아레나가 켜져 있나 (설정이 없거나 꼴이 이상하면 켜진 것으로)
create or replace function public._hsummon_arena_on() returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.app_settings where key = 'hsummon_arena' and value -> 'on' = 'false'::jsonb)
$$;
revoke all on function public._hsummon_arena_on() from public, anon, authenticated;

-- ---------- 읽기 ----------
-- 규칙에 넘길 내 아레나 사정: 켜짐 · 점수 · 방어 기록 10줄 (AR.log)
create or replace function public._hsummon_arena_ctx(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'on', public._hsummon_arena_on(),
    'rating', (select rating from public.hsummon_arena where user_id = p_user),
    'log', coalesce((select jsonb_agg(jsonb_build_object('i', l.id, 'n', l.atk_name, 'r', l.atk_rating, 'win', l.win, 'd', l.delta,
        'at', floor(extract(epoch from l.at) * 1000)::bigint) order by l.id desc)
      from (select * from public.hsummon_arena_log where def_user = p_user order by id desc limit 10) l), '[]'::jsonb))
$$;
revoke all on function public._hsummon_arena_ctx(uuid) from public, anon, authenticated;

-- 읽기 (20261224165927_hsummon_events.sql 그대로 + ar)
create or replace function public.hsummon_load(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr public.hsummon_profiles;
begin
  perform public._require_open('hsummon', p_user);
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'need login'; end if;
  perform public._ensure_wallet(p_user);
  insert into public.hsummon_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into pr from public.hsummon_profiles where user_id = p_user;
  return jsonb_build_object(
    'state', pr.state, 'version', pr.version,
    'now', floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'sia', coalesce((select sia_coins from public.wallets where user_id = p_user), 0),
    'ev', (select value from public.app_settings where key = 'hsummon_events'),
    'ar', public._hsummon_arena_ctx(p_user),
    'inbox', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title, 'dia', g.dia, 'reward', g.reward) order by g.id)
                       from (select * from public.hsummon_grants where user_id = p_user and delivered_at is null order by id limit 20) g), '[]'::jsonb));
end $$;
revoke all on function public.hsummon_load(uuid) from public, anon, authenticated;
grant execute on function public.hsummon_load(uuid) to service_role;

-- 상대 후보: 내 점수 ±200 안에서 방어 팀이 있는 다른 사람 12명까지 (무작위). 이름 · 점수 · 전투력 · 방어 팀 스냅숏만 나간다.
-- 관리자는 다른 사람의 상대로 나오지 않는다 (순위에도 없다) — 관리자끼리는 서로 보인다 (열기 전 시험용).
create or replace function public.hsummon_arena_pool(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare my int; adm boolean;
begin
  perform public._require_open('hsummon', p_user);
  select coalesce(is_admin, false) into adm from public.profiles where id = p_user;
  if not found then raise exception 'need login'; end if;
  select rating into my from public.hsummon_arena where user_id = p_user;
  my := coalesce(my, 1000);
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.user_id, 'n', t.nickname, 'r', t.rating, 'pw', t.power, 'team', t.def))
    from (select a.user_id, p.nickname, a.rating, a.power, a.def
          from public.hsummon_arena a join public.profiles p on p.id = a.user_id
          where a.user_id <> p_user and a.rating between my - 200 and my + 200 and jsonb_array_length(a.def) > 0
            and (adm or not coalesce(p.is_admin, false))
          order by random() limit 12) t), '[]'::jsonb);
end $$;
revoke all on function public.hsummon_arena_pool(uuid) from public, anon, authenticated;
grant execute on function public.hsummon_arena_pool(uuid) to service_role;

-- 아레나 순위 (관리자 제외, 한 판이라도 싸운 사람): 점수 → 먼저 오른 사람. team = '캐릭터:단계' 목록
create or replace view public.hsummon_arena_ranking as
  select a.user_id, p.nickname, a.rating, public._hsummon_arena_tier(a.rating) as tier, a.wins,
    coalesce((select jsonb_agg((e ->> 'c') || ':' || coalesce(e ->> 'st', '1')) from jsonb_array_elements(a.def) e), '[]'::jsonb) as team,
    a.rated_at as achieved_at,
    (row_number() over (order by a.rating desc, a.rated_at asc, a.user_id))::int as place,
    (count(*) over ())::int as total
  from public.hsummon_arena a join public.rank_profiles p on p.id = a.user_id
  where a.wins + a.losses > 0;
revoke all on public.hsummon_arena_ranking from anon, authenticated;
grant select on public.hsummon_arena_ranking to anon, authenticated;

-- 순위 창에 보여 줄 것: 위 50명 + 내 등수 (규칙이 그대로 화면에 넘긴다)
create or replace function public.hsummon_arena_rank(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_open('hsummon', p_user);
  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object('place', r.place, 'n', r.nickname, 'r', r.rating, 'w', r.wins, 'team', r.team, 'me', r.user_id = p_user) order by r.place)
      from (select * from public.hsummon_arena_ranking order by place limit 50) r), '[]'::jsonb),
    'me', (select jsonb_build_object('place', r.place, 'r', r.rating) from public.hsummon_arena_ranking r where r.user_id = p_user),
    'total', coalesce((select max(total) from public.hsummon_arena_ranking), 0));
end $$;
revoke all on function public.hsummon_arena_rank(uuid) from public, anon, authenticated;
grant execute on function public.hsummon_arena_rank(uuid) to service_role;

-- ---------- 저장 ----------
-- hsummon_commit 을 그대로 부르고 (version 이 다르면 'conflict' — 아래도 함께 되돌아간다), 같은 트랜잭션에서 아레나 표를 고친다.
--   p_state.ar.on = 1 이면 방어 팀 스냅숏 · 전투력을 옮겨 적는다 (점수는 옮겨 적지 않는다).
--   p_ar = { "f": { "def": <방어자 uuid 또는 null(연습 상대)>, "win": bool, "d": 내 점수 변화, "dd": 방어자 점수 변화 } } — 한 판의 결과.
--     범위: 이기면 0 ≤ d ≤ 40 · −10 ≤ dd ≤ 0, 지면 −40 ≤ d ≤ 0 · dd = 0. 방어자가 오늘 방어로 잃은 점수가 15 를 넘지 않게 깎는다.
--     두 사람의 줄은 아레나 표를 고치기 전에 계정 번호 순서로 잠근다 (서로를 동시에 공격해도 엇갈려 멈추지 않게).
create or replace function public.hsummon_commit_ar(p_user uuid, p_version bigint, p_state jsonb, p_spend int, p_took bigint[], p_ar jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  res jsonb;
  cur int := public._hsummon_week(now());
  today int := public._hsummon_day(now());
  snap jsonb;
  pw int;
  f jsonb;
  v_def uuid;
  v_win boolean;
  v_d int;
  v_dd int;
  mine public.hsummon_arena;
  theirs public.hsummon_arena;
  nm text;
  joined boolean;
begin
  res := public.hsummon_commit(p_user, p_version, p_state, p_spend, p_took);

  -- 한 판의 결과: 먼저 꼴과 범위를 본다 (틀리면 위의 저장까지 모두 되돌아간다)
  f := case when p_ar is not null and jsonb_typeof(p_ar) = 'object' then p_ar -> 'f' end;
  if f is not null and jsonb_typeof(f) = 'object' then
    if jsonb_typeof(f -> 'win') is distinct from 'boolean' or jsonb_typeof(f -> 'd') is distinct from 'number' or jsonb_typeof(f -> 'dd') is distinct from 'number' then raise exception 'bad state'; end if;
    v_win := (f ->> 'win')::boolean;
    if (f ->> 'd')::numeric <> floor((f ->> 'd')::numeric) or (f ->> 'dd')::numeric <> floor((f ->> 'dd')::numeric)
      or abs((f ->> 'd')::numeric) > 40 or abs((f ->> 'dd')::numeric) > 10 then raise exception 'bad state'; end if;
    v_d := (f ->> 'd')::int;
    v_dd := (f ->> 'dd')::int;
    if (v_win and (v_d < 0 or v_dd > 0)) or (not v_win and (v_d > 0 or v_dd <> 0)) then raise exception 'bad state'; end if;
    if jsonb_typeof(f -> 'def') = 'string' then
      if (f ->> 'def') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'bad state'; end if;
      v_def := (f ->> 'def')::uuid;
      if v_def = p_user then raise exception 'bad state'; end if;
    end if;
  else
    f := null;
  end if;
  joined := jsonb_typeof(p_state -> 'ar') = 'object' and (p_state #>> '{ar,on}') = '1';
  if not joined and f is null then return res; end if;

  -- 내 줄을 만들고, 이 저장이 건드릴 줄(나 · 방어자)을 계정 번호 순서로 잠근다. 다른 것을 고치기 전에 잠가야 서로를 동시에 공격해도 엇갈리지 않는다
  insert into public.hsummon_arena (user_id) values (p_user) on conflict (user_id) do nothing;
  perform 1 from public.hsummon_arena where user_id = p_user or (v_def is not null and user_id = v_def) order by user_id for update;

  if joined then
    snap := p_state #> '{ar,snap}';
    if snap is null or jsonb_typeof(snap) <> 'array' or jsonb_array_length(snap) > 4 or pg_column_size(snap) > 4000 then snap := '[]'::jsonb; end if;
    pw := case when jsonb_typeof(p_state #> '{ar,pw}') = 'number' then least(greatest(floor((p_state #>> '{ar,pw}')::numeric), 0), 100000000)::int else 0 end;
    update public.hsummon_arena set def = snap, power = pw, updated_at = now()
      where user_id = p_user and (def is distinct from snap or power <> pw);
  end if;

  if f is not null then
    select * into mine from public.hsummon_arena where user_id = p_user;
    update public.hsummon_arena set
      rating = least(9999, greatest(0, mine.rating + v_d)),
      rated_at = case when least(9999, greatest(0, mine.rating + v_d)) <> mine.rating then now() else rated_at end,
      wins = wins + case when v_win then 1 else 0 end,
      losses = losses + case when v_win then 0 else 1 end,
      pweek = case when cur > mine.week then mine.week else pweek end,
      pweek_fights = case when cur > mine.week then mine.week_fights else pweek_fights end,
      week = greatest(cur, mine.week),
      week_fights = case when cur > mine.week then 1 else week_fights + 1 end,
      updated_at = now()
    where user_id = p_user;

    if v_def is not null then
      select * into theirs from public.hsummon_arena where user_id = v_def;
      if found then
        -- 오늘 방어로 잃은 점수의 상한 (AR.defDayCap)
        if theirs.def_day <> today then theirs.def_lost := 0; end if;
        v_dd := -least(-v_dd, greatest(0, 15 - theirs.def_lost), theirs.rating);
        update public.hsummon_arena set
          rating = theirs.rating + v_dd,
          rated_at = case when v_dd <> 0 then now() else rated_at end,
          def_day = today, def_lost = theirs.def_lost - v_dd, updated_at = now()
        where user_id = v_def;
        select nickname into nm from public.profiles where id = p_user;
        insert into public.hsummon_arena_log (def_user, atk_user, atk_name, atk_rating, win, delta)
          values (v_def, p_user, coalesce(nm, ''), mine.rating, v_win, v_dd);
        -- 한 사람의 기록은 최근 30줄만 둔다
        delete from public.hsummon_arena_log where def_user = v_def
          and id < (select id from public.hsummon_arena_log where def_user = v_def order by id desc offset 29 limit 1);
      end if;
    end if;
  end if;

  return res || jsonb_build_object('rating', (select rating from public.hsummon_arena where user_id = p_user));
end $$;
revoke all on function public.hsummon_commit_ar(uuid, bigint, jsonb, int, bigint[], jsonb) from public, anon, authenticated;
grant execute on function public.hsummon_commit_ar(uuid, bigint, jsonb, int, bigint[], jsonb) to service_role;

-- ---------- 주간 정산 ----------
-- 아직 정산하지 않은 지난 주(최근 8주 안)를 모두 본다. 주마다 hsummon_arena_weeks_done 에 먼저 줄을 넣고, 넣은 쪽만 보상을 만든다
-- (늦게 돌아도 · 두 번 돌아도 · 동시에 돌아도 한 주에 한 번). 보상 줄도 unique (user_id, kind, ref) 라 두 번 들어가지 않는다.
-- 대상: 그 주에 5판 이상 싸운 사람 (AR.minFights). 티어는 정산하는 때의 점수로 본다 (점수는 지난 주의 것을 따로 남기지 않는다).
-- 순위 보상은 관리자를 뺀 대상자끼리. 바로 지난주를 정산했으면 끝에 모든 사람의 점수를 한 번 되돌린다 (_hsummon_arena_soft) —
-- 여러 주가 밀려 있었어도 한 번뿐이다.
create or replace function public._hsummon_arena_settle_due() returns int
language plpgsql security definer set search_path = public as $$
declare cur int := public._hsummon_week(now()); w int; n int := 0; k int; did boolean := false;
begin
  for w in
    select x.w from (
      select a.week as w from public.hsummon_arena a where a.week_fights >= 5
      union select a.pweek from public.hsummon_arena a where a.pweek_fights >= 5
      union select cur - 1) x
    where x.w < cur and x.w >= cur - 8 and not exists (select 1 from public.hsummon_arena_weeks_done d where d.week = x.w)
    order by x.w
  loop
    insert into public.hsummon_arena_weeks_done (week) values (w) on conflict (week) do nothing;
    if not found then continue; end if;
    if w = cur - 1 then did := true; end if;
    with played as (
      select a.user_id, a.rating, a.rated_at, coalesce(p.is_admin, false) as adm
      from public.hsummon_arena a join public.profiles p on p.id = a.user_id
      where (a.week = w and a.week_fights >= 5) or (a.pweek = w and a.pweek_fights >= 5)
    ), ranked as (
      select user_id, rating, adm,
        case when adm then 0 else (row_number() over (partition by adm order by rating desc, rated_at asc, user_id))::int end as place
      from played
    )
    insert into public.hsummon_grants (user_id, kind, ref, title, reward)
      select user_id, 'arena', w::text,
        '아레나 주간 보상 (' || public._hsummon_arena_tier_name(public._hsummon_arena_tier(rating)) || case when place between 1 and 10 then ' · ' || place || '위' else '' end || ')',
        public._hsummon_arena_week_reward(public._hsummon_arena_tier(rating), case when place between 1 and 10 then place else 0 end)
      from ranked
      on conflict (user_id, kind, ref) where ref is not null do nothing;
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  if did then
    -- 고칠 줄을 계정 번호 순서로 먼저 잠근다 (hsummon_commit_ar 과 같은 순서 → 그 순간에 끝난 전투의 저장과 엇갈려 멈추지 않는다)
    perform 1 from public.hsummon_arena where rating <> public._hsummon_arena_soft(rating) order by user_id for update;
    update public.hsummon_arena set rating = public._hsummon_arena_soft(rating), updated_at = now() where rating <> public._hsummon_arena_soft(rating);
  end if;
  return n;
end $$;
revoke all on function public._hsummon_arena_settle_due() from public, anon, authenticated;

-- 월요일 05:06 KST = 일요일 20:06 UTC (탑 정산 1분 뒤)
select cron.schedule('sia-hsummon-arena-weekly', '6 20 * * 0', 'select public._hsummon_arena_settle_due()');

-- ---------- 관리자 ----------
-- 아레나 켜기 · 끄기 (p_on null = 보기만). 끄면 아레나 동작이 'arena off' 로 거절된다 (다른 것은 그대로).
create or replace function public.admin_hsummon_arena(p_on boolean default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  if p_on is not null then
    insert into public.app_settings (key, value) values ('hsummon_arena', jsonb_build_object('on', p_on)) on conflict (key) do nothing;
    update public.app_settings set value = jsonb_build_object('on', p_on), updated_at = now(), updated_by = auth.uid() where key = 'hsummon_arena';
  end if;
  return jsonb_build_object(
    'on', public._hsummon_arena_on(),
    'players', (select count(*)::int from public.hsummon_arena),
    'week', public._hsummon_week(now()),
    'settled', (select max(week) from public.hsummon_arena_weeks_done));
end $$;
revoke all on function public.admin_hsummon_arena(boolean) from public, anon;
grant execute on function public.admin_hsummon_arena(boolean) to authenticated;
