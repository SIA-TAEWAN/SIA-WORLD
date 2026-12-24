-- 해피소환사 (games/hsummon): 캐릭터 41종을 뽑아 4명 팀으로 턴제 전투를 하는 세로 화면 가챠 RPG. 상태를 서버가 계산한다
-- (엘리멘탈 나이츠 키우기 20261223053558_idle.sql 과 같은 틀).
--
-- 규칙은 supabase/functions/_shared/hsummon 한 벌 (화면 · 테스트 모드 · 서버 공용). Edge Function hsummon-action 이 서버 시각 · 서버 난수로 돌린다:
--   1) hsummon_load(user)                                  → { state(없으면 null), version, now(ms), sia, inbox[서버 우편] }
--   2) 함수가 규칙(runAction)으로 새 상태를 만든다 — 뽑기 결과 · 전투 다시 돌리기 · 보상 (거절은 규칙의 글자 그대로)
--   3) hsummon_commit(user, version, state, spend, took)   → { version, sia }
--        version 이 그사이 바뀌었으면 'conflict' (함수가 처음부터 다시 한다 — 낙관적 잠금)
-- 두 함수는 service_role(Edge Function)만 부른다. 기기는 표를 직접 읽거나 쓰지 못한다.
--
-- 해피코인: 이 게임은 해피코인을 주지 않는다. 쓰기만 한다 (다이아 충전 · 월정액 · 시즌 패스 · 꾸러미): 규칙이 값(spend)을 정하고
--   hsummon_commit 이 _spend_sia_coin 으로 지갑에서 뺀다 (모자라면 'no coins', 상태도 저장하지 않는다). sia_coin_spends 에 game 'hsummon' 으로 남는다.
-- 랭킹 (관리자 빼고, rank_profiles): hsummon_ranking — 끝없는 탑 최고 층, 같으면 먼저 오른 사람. 그 층을 깬 팀도 보인다.
-- 주간 순위: 한 주(월요일 새벽 5시 KST 에 바뀜)에 새로 오른 층수. pg_cron 'sia-hsummon-weekly' 가 월요일 05:05 KST 에 지난주를 정산해
--   1 · 2 · 3등 다이아 100 · 70 · 50, 4 ~ 10등 20 을 hsummon_grants 에 넣고, 다음 hsummon_load 가 inbox 로 내보내 규칙이 게임 우편에 넣는다.

insert into public.app_settings (key, value) values ('game_open:hsummon', 'false'::jsonb) on conflict (key) do nothing;

create table if not exists public.hsummon_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  state jsonb,
  version bigint not null default 0 check (version >= 0),
  best_floor int not null default 0 check (best_floor >= 0),
  best_at timestamptz,
  best_team jsonb not null default '[]'::jsonb,
  -- 이번 주(규칙의 주 번호)와 그 주에 오른 층수, 바로 앞에 활동한 주의 것
  week int not null default 0,
  week_gain int not null default 0 check (week_gain >= 0),
  week_at timestamptz,
  pweek int not null default 0,
  pweek_gain int not null default 0 check (pweek_gain >= 0),
  pweek_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hsummon_profiles_rank_idx on public.hsummon_profiles (best_floor desc, best_at);
create index if not exists hsummon_profiles_week_idx on public.hsummon_profiles (week, week_gain desc);
alter table public.hsummon_profiles enable row level security;
revoke all on public.hsummon_profiles from anon, authenticated;

-- 서버가 보내는 우편 (주간 순위 보상). 받아 간 뒤에는 delivered_at 이 찬다
create table if not exists public.hsummon_grants (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  week int not null,
  place int not null,
  title text not null,
  dia int not null check (dia > 0),
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  unique (user_id, week)
);
create index if not exists hsummon_grants_wait_idx on public.hsummon_grants (user_id) where delivered_at is null;
alter table public.hsummon_grants enable row level security;
revoke all on public.hsummon_grants from anon, authenticated;

-- 정산을 끝낸 주
create table if not exists public.hsummon_weeks_done (
  week int primary key,
  done_at timestamptz not null default now()
);
alter table public.hsummon_weeks_done enable row level security;
revoke all on public.hsummon_weeks_done from anon, authenticated;

-- 규칙의 주 번호 (supabase/functions/_shared/hsummon/data.ts 의 weekOf(dayOf(ms)) 와 같다: 하루는 새벽 5시 KST, 주는 월요일)
create or replace function public._hsummon_week(p_at timestamptz) returns int language sql immutable as $$
  select floor((floor((extract(epoch from p_at) + 14400) / 86400) + 3) / 7)::int
$$;
revoke all on function public._hsummon_week(timestamptz) from public, anon, authenticated;

-- 읽기: 처음이면 프로필 줄 · 지갑을 만든다. 시각은 서버 시각(ms)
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
    'inbox', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title, 'dia', g.dia) order by g.id)
                       from public.hsummon_grants g where g.user_id = p_user and g.delivered_at is null), '[]'::jsonb));
end $$;
revoke all on function public.hsummon_load(uuid) from public, anon, authenticated;
grant execute on function public.hsummon_load(uuid) to service_role;

-- 저장: 규칙이 만든 상태를 쓴다. 값 확인은 규칙이 이미 했다. p_spend = 이번 동작에 쓰는 해피코인, p_took = 게임 우편에 넣은 서버 우편 번호
create or replace function public.hsummon_commit(p_user uuid, p_version bigint, p_state jsonb, p_spend int, p_took bigint[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pr public.hsummon_profiles;
  best int;
  wk int;
  gain int;
begin
  if p_state is null or jsonb_typeof(p_state) <> 'object' then raise exception 'bad state'; end if;
  select * into pr from public.hsummon_profiles where user_id = p_user for update;
  if not found then raise exception 'need login'; end if;
  if pr.version <> p_version then raise exception 'conflict'; end if;

  if coalesce(p_spend, 0) > 0 then
    if p_spend > 1000 then raise exception 'bad state'; end if;
    begin
      perform public._spend_sia_coin(p_user, p_spend, 'hsummon', 'v' || (pr.version + 1)::text);
    exception when others then
      if sqlerrm = 'not enough coin' then raise exception 'no coins'; end if;
      raise;
    end;
  end if;

  best := greatest(pr.best_floor, least(coalesce((p_state #>> '{tower,best}')::int, 0), 100000));
  wk := coalesce((p_state ->> 'week')::int, 0);
  gain := greatest(0, least(coalesce((p_state #>> '{tower,best}')::int, 0) - coalesce((p_state #>> '{tower,base}')::int, 0), 100000));
  update public.hsummon_profiles set
    state = p_state, version = version + 1, updated_at = now(),
    best_floor = best,
    best_at = case when best > pr.best_floor then now() else best_at end,
    best_team = case when best > pr.best_floor and jsonb_typeof(p_state #> '{tower,team}') = 'array' then p_state #> '{tower,team}' else best_team end,
    pweek = case when wk > pr.week then pr.week else pweek end,
    pweek_gain = case when wk > pr.week then pr.week_gain else pweek_gain end,
    pweek_at = case when wk > pr.week then pr.week_at else pweek_at end,
    week = greatest(wk, pr.week),
    week_gain = case when wk > pr.week then gain when wk = pr.week then greatest(gain, pr.week_gain) else week_gain end,
    week_at = case when (wk > pr.week and gain > 0) or (wk = pr.week and gain > pr.week_gain) then now() when wk > pr.week then null else week_at end
  where user_id = p_user;

  if p_took is not null and array_length(p_took, 1) > 0 then
    update public.hsummon_grants set delivered_at = now() where user_id = p_user and delivered_at is null and id = any(p_took);
  end if;

  return jsonb_build_object(
    'version', pr.version + 1,
    'sia', coalesce((select sia_coins from public.wallets where user_id = p_user), 0));
end $$;
revoke all on function public.hsummon_commit(uuid, bigint, jsonb, int, bigint[]) from public, anon, authenticated;
grant execute on function public.hsummon_commit(uuid, bigint, jsonb, int, bigint[]) to service_role;

-- 주간 순위 보상 (다이아): 1 · 2 · 3등, 4 ~ 10등
create or replace function public._hsummon_week_prize(p_place int) returns int language sql immutable as $$
  select case when p_place = 1 then 100 when p_place = 2 then 70 when p_place = 3 then 50 when p_place <= 10 then 20 else 0 end
$$;
revoke all on function public._hsummon_week_prize(int) from public, anon, authenticated;

-- 지난주 정산 (한 번만): 그 주에 새로 오른 층수 → 먼저 오른 사람. 관리자는 뺀다 (rank_profiles)
create or replace function public._hsummon_settle_due() returns int
language plpgsql security definer set search_path = public as $$
declare w int := public._hsummon_week(now()) - 1; n int := 0;
begin
  insert into public.hsummon_weeks_done (week) values (w) on conflict (week) do nothing;
  if not found then return 0; end if;
  with gains as (
    select b.user_id,
      case when b.week = w then b.week_gain else b.pweek_gain end as gain,
      case when b.week = w then b.week_at else b.pweek_at end as at
    from public.hsummon_profiles b join public.rank_profiles p on p.id = b.user_id
    where (b.week = w and b.week_gain > 0) or (b.pweek = w and b.pweek_gain > 0)
  ), ranked as (
    select user_id, gain, (row_number() over (order by gain desc, at asc nulls last, user_id))::int as place from gains
  )
  insert into public.hsummon_grants (user_id, week, place, title, dia)
    select user_id, w, place, '끝없는 탑 주간 ' || place || '위 보상', public._hsummon_week_prize(place)
    from ranked where place <= 10
    on conflict (user_id, week) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public._hsummon_settle_due() from public, anon, authenticated;

-- 월요일 05:05 KST = 일요일 20:05 UTC (주가 바뀐 5분 뒤)
select cron.schedule('sia-hsummon-weekly', '5 20 * * 0', 'select public._hsummon_settle_due()');

-- 랭킹: 끝없는 탑 최고 층 (관리자 제외)
create or replace view public.hsummon_ranking as
  select b.user_id, p.nickname, b.best_floor as floor, b.best_team as team, b.best_at as achieved_at,
    (row_number() over (order by b.best_floor desc, b.best_at asc, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.hsummon_profiles b join public.rank_profiles p on p.id = b.user_id
  where b.best_floor > 0;
revoke all on public.hsummon_ranking from anon, authenticated;
grant select on public.hsummon_ranking to anon, authenticated;

-- 이번 주 순위: 이번 주에 새로 오른 층수
create or replace view public.hsummon_week_ranking as
  select b.user_id, p.nickname, b.week_gain as gain, b.best_floor as floor, b.week_at as achieved_at,
    (row_number() over (order by b.week_gain desc, b.week_at asc nulls last, b.user_id))::int as place,
    (count(*) over ())::int as total
  from public.hsummon_profiles b join public.rank_profiles p on p.id = b.user_id
  where b.week = public._hsummon_week(now()) and b.week_gain > 0;
revoke all on public.hsummon_week_ranking from anon, authenticated;
grant select on public.hsummon_week_ranking to anon, authenticated;
