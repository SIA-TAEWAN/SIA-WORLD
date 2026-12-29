-- 엘리멘탈 소환사: 주간 보스 순위 (games/hsummon/PRD.md '주간 보스'). 추가만 한다 — 있던 표 · 함수는 그대로다.
--   표   hsummon_wboss (사람 · 주마다 한 줄: 누적 점수) · hsummon_wboss_weeks_done (정산을 끝낸 주)
--   함수 hsummon_commit_soc (= hsummon_commit_ar + 주간 보스 점수) · hsummon_wboss_rank (순위 창) · _hsummon_wboss_settle_due (주간 정산)
--   크론 sia-hsummon-wboss-weekly (월요일 05:07 KST)
-- 점수는 서버(hsummon-action)가 전투를 다시 돌려 상태(wb.pts)에 쌓은 값만 옮겨 적는다. 기기는 표도 함수도 건드리지 못한다.
-- 배포 순서: 이 파일 → hsummon-action → 화면. 옛 hsummon-action 은 hsummon_commit_ar 를 그대로 부른다 (그동안의 점수는 새 함수의 첫 저장 때 올라온다).

create table if not exists public.hsummon_wboss (
  user_id uuid not null references public.profiles(id) on delete cascade,
  week int not null,
  pts int not null check (pts > 0),
  -- 지금 점수가 된 때 (같은 점수면 먼저 된 사람이 앞)
  at timestamptz not null default now(),
  primary key (user_id, week)
);
create index if not exists hsummon_wboss_rank_idx on public.hsummon_wboss (week, pts desc, at);
alter table public.hsummon_wboss enable row level security;
revoke all on public.hsummon_wboss from public, anon, authenticated;

create table if not exists public.hsummon_wboss_weeks_done (
  week int primary key,
  done_at timestamptz not null default now()
);
alter table public.hsummon_wboss_weeks_done enable row level security;
revoke all on public.hsummon_wboss_weeks_done from public, anon, authenticated;

-- 순위 보상 (다이아): 규칙의 wbPrize (WB.rankDia · WB.rank10) 와 같다 — scripts/pg-hsummon.ts 가 견준다.
-- 가장 큰 것이 단계 보상 (다이아 45 + 뽑기권 1) 의 절반 아래다
create or replace function public._hsummon_wboss_prize(p_place int) returns int language sql immutable as $$
  select case when p_place = 1 then 20 when p_place = 2 then 15 when p_place = 3 then 10 when p_place between 4 and 10 then 5 else 0 end
$$;
revoke all on function public._hsummon_wboss_prize(int) from public, anon, authenticated;

-- 저장한 상태의 주간 보스 점수를 옮겨 적는다. 이번 주 것만 (주가 바뀌는 순간에 저장한 지난주 점수는 아직 정산 전이면 받는다). 점수는 내려가지 않는다
create or replace function public._hsummon_wboss_put(p_user uuid, p_state jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare cur int := public._hsummon_week(now()); w numeric; p numeric;
begin
  if jsonb_typeof(p_state #> '{wb,week}') is distinct from 'number' or jsonb_typeof(p_state #> '{wb,pts}') is distinct from 'number' then return; end if;
  w := (p_state #>> '{wb,week}')::numeric;
  p := floor((p_state #>> '{wb,pts}')::numeric);
  if p < 1 or (w <> cur and w <> cur - 1) then return; end if;
  if w = cur - 1 and exists (select 1 from public.hsummon_wboss_weeks_done d where d.week = cur - 1) then return; end if;
  insert into public.hsummon_wboss as t (user_id, week, pts) values (p_user, w::int, least(p, 1000000000)::int)
    on conflict (user_id, week) do update set pts = excluded.pts, at = now() where excluded.pts > t.pts;
end $$;
revoke all on function public._hsummon_wboss_put(uuid, jsonb) from public, anon, authenticated;

-- 저장: hsummon_commit_ar 를 그대로 부르고 (version 이 다르면 'conflict'), 같은 트랜잭션에서 다른 사람과 이어지는 것을 적는다.
-- p_soc 는 뒤의 마이그레이션 (도우미 · 다시 보기) 이 쓴다
create or replace function public.hsummon_commit_soc(p_user uuid, p_version bigint, p_state jsonb, p_spend int, p_took bigint[], p_ar jsonb, p_soc jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare res jsonb;
begin
  res := public.hsummon_commit_ar(p_user, p_version, p_state, p_spend, p_took, p_ar);
  perform public._hsummon_wboss_put(p_user, p_state);
  return res;
end $$;
revoke all on function public.hsummon_commit_soc(uuid, bigint, jsonb, int, bigint[], jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.hsummon_commit_soc(uuid, bigint, jsonb, int, bigint[], jsonb, jsonb) to service_role;

-- 한 주의 순위 (관리자 제외): 점수 → 먼저 된 사람
create or replace function public._hsummon_wboss_places(p_week int) returns table (user_id uuid, nickname text, pts int, place int, total int)
language sql stable security definer set search_path = public as $$
  select b.user_id, p.nickname, b.pts, (row_number() over (order by b.pts desc, b.at asc, b.user_id))::int, (count(*) over ())::int
  from public.hsummon_wboss b join public.rank_profiles p on p.id = b.user_id where b.week = p_week
$$;
revoke all on function public._hsummon_wboss_places(int) from public, anon, authenticated;

-- 순위 창: 이번 주 위 50명 · 지난주 위 10명, 저마다 내 등수와 모두 몇 명. 나가는 것은 등수 · 닉네임 · 점수뿐이다
create or replace function public.hsummon_wboss_rank(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cur int := public._hsummon_week(now()); r jsonb := '{}'::jsonb; k text; w int; n int;
begin
  perform public._require_open('hsummon', p_user);
  foreach k in array array['now', 'last'] loop
    w := case when k = 'now' then cur else cur - 1 end;
    n := case when k = 'now' then 50 else 10 end;
    r := r || jsonb_build_object(k, (
      with x as materialized (select * from public._hsummon_wboss_places(w))
      select jsonb_build_object('week', w,
        'rows', coalesce((select jsonb_agg(jsonb_build_object('place', x.place, 'n', x.nickname, 'p', x.pts, 'me', x.user_id = p_user) order by x.place) from x where x.place <= n), '[]'::jsonb),
        'me', (select jsonb_build_object('place', x.place, 'p', x.pts) from x where x.user_id = p_user),
        'total', (select count(*)::int from x))));
  end loop;
  return r;
end $$;
revoke all on function public.hsummon_wboss_rank(uuid) from public, anon, authenticated;
grant execute on function public.hsummon_wboss_rank(uuid) to service_role;

-- 주간 정산 (아레나 _hsummon_arena_settle_due 와 같은 방식): 아직 정산하지 않은 지난 주 (최근 8주) 를 모두 본다. 주마다 먼저 줄을 넣은 쪽만 보상을 만들고,
-- 보상 줄도 unique (user_id, kind, ref) 라 늦게 · 두 번 · 동시에 돌아도 한 번만 간다. 보상은 서버 우편 → 다음 접속 때 게임 우편함
create or replace function public._hsummon_wboss_settle_due() returns int
language plpgsql security definer set search_path = public as $$
declare cur int := public._hsummon_week(now()); w int; n int := 0; k int;
begin
  for w in
    select x.w from (select distinct b.week as w from public.hsummon_wboss b union select cur - 1) x
    where x.w < cur and x.w >= cur - 8 and not exists (select 1 from public.hsummon_wboss_weeks_done d where d.week = x.w)
    order by x.w
  loop
    insert into public.hsummon_wboss_weeks_done (week) values (w) on conflict (week) do nothing;
    if not found then continue; end if;
    insert into public.hsummon_grants (user_id, kind, ref, title, reward)
      select x.user_id, 'wboss', w::text, '주간 보스 ' || x.place || '위 보상', jsonb_build_object('dia', public._hsummon_wboss_prize(x.place))
      from public._hsummon_wboss_places(w) x where x.place <= 10
      on conflict (user_id, kind, ref) where ref is not null do nothing;
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  -- 이 표의 오래된 기록은 정산이 끝난 뒤 지운다 (순위 창은 이번 주 · 지난주만 본다)
  delete from public.hsummon_wboss where week < cur - 8;
  return n;
end $$;
revoke all on function public._hsummon_wboss_settle_due() from public, anon, authenticated;

-- 월요일 05:07 KST = 일요일 20:07 UTC (탑 05:05 · 아레나 05:06 다음)
select cron.schedule('sia-hsummon-wboss-weekly', '7 20 * * 0', 'select public._hsummon_wboss_settle_due()');
