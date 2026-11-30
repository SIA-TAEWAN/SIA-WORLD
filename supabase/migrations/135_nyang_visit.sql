-- 135: 시아집사 — 다른 집사의 집 구경 · 칭찬 (시아마을 052 · 091 과 같은 방식, games/nyang)
--
--   · nyang_visit(p_user): 그 집 거실을 읽기 전용으로 본다. 방을 그리는 데 필요한 것만 — 닉네임 · 거실 배치(가구 칸 · 벽지 · 바닥 · 창문 · 꽃병의 꽃) ·
--     고양이(자리 · 이름 · 털 색 · 무늬 · 성격 · 친밀도 점수) · 칭찬 정보. 엽전 · 보관함 · 정원 · 돌보기 기록은 주지 않는다. 아무것도 바꾸지 않는다.
--     가구 배치를 한 번도 저장하지 않은 집은 기본 배치 중 가진 것 (rules.ts 의 layoutItems — 다락방에 놓은 것은 뺀다).
--     답: { userId, nickname, mine, praised(오늘 내가 칭찬했는지), praiseLeft(오늘 남은 칭찬), praiseCount(그 집이 받은 칭찬 수),
--           layout: { items, wall, floor, window, vase }, cats: [{ slot, name, color, pattern, personality, love }] }
--     거절: 'need login' · 'no home'(고양이가 없는 집)
--   · nyang_praise(p_user): 칭찬. 하루(한국 날짜)에 같은 집은 한 번, 모두 합쳐 praise_per_day(5)번. 내 집은 안 된다.
--     엽전 · 시아코인은 주고받지 않는다 (마을과 다르다). 답 = { visit: 칭찬한 집의 새 모습 }.
--     거절: 'need login' · 'self' · 'no home' · 'already praised' · 'praise limit'
--   · nyang_praise_inbox(): 내가 받은 칭찬 최근 20개 (준 사람의 닉네임과 함께). 시각은 nyang 의 다른 답처럼 초.
--     답: { now, seenAt, fresh(새로 받은 수), freshUsers(새로 칭찬한 사람 수), rows: [{ userId, nickname, at, fresh }] }
--   · nyang_praise_seen(p_at): "다 봤음". p_at = 목록을 받았을 때의 서버 시각(inbox 의 now, 초). 뒤로는 가지 않고 지금보다 앞서지도 않는다.
--     p_at 이 없거나 이상하면 지금. 집(nyang_profiles 줄)이 없으면 아무것도 하지 않는다.
--   새 표 nyang_praises · nyang_profiles 의 새 칸 praise_seen_at 하나 · 새 함수만 (다시 정의하는 함수 없음).
-- 같은 규칙이 games/nyang/src/game/visit.ts 에 있고 (테스트 모드 · scripts/pg-expect.ts), tests/sql.test.ts 가 값 · 권한을 맞춰 본다.

create table if not exists public.nyang_praises (
  from_user_id uuid not null references public.profiles(id) on delete cascade,
  to_user_id uuid not null references public.profiles(id) on delete cascade,
  day int not null,                     -- 한국 날짜 번호 (_nyang_day)
  at bigint not null,                   -- 칭찬한 서버 시각 (초, _nyang_now)
  primary key (from_user_id, to_user_id, day)
);
alter table public.nyang_praises enable row level security;
drop policy if exists nyang_praises_read_own on public.nyang_praises;
create policy nyang_praises_read_own on public.nyang_praises for select using (auth.uid() = from_user_id or auth.uid() = to_user_id);
revoke all on public.nyang_praises from anon, authenticated;
grant select on public.nyang_praises to authenticated;
create index if not exists nyang_praises_to_at_idx on public.nyang_praises (to_user_id, at desc);
create index if not exists nyang_praises_from_day_idx on public.nyang_praises (from_user_id, day);

-- 받은 칭찬을 마지막으로 본 때 (초). 새 표라 예전에 받은 칭찬은 없다 → 0 부터
alter table public.nyang_profiles add column if not exists praise_seen_at bigint not null default 0;

-- 하루 칭찬 수 (visit.ts 의 PRAISE_PER_DAY)
create or replace function public._nyang_praise_per_day() returns int
language sql immutable as $$ select 5 $$;
revoke all on function public._nyang_praise_per_day() from public, anon, authenticated;

-- 그 집 거실에 지금 놓인 가구 (rules.ts 의 layoutItems): 저장한 배치, 없으면 기본 배치(balance.ts 의 DEFAULT_ITEMS) 중 가진 것 · 다락방에 없는 것
create or replace function public._nyang_room_items(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when pr.layout ? 'items' then pr.layout->'items' else coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'x', d.x, 'y', d.y) order by d.ord)
    from (values (1, 'desk', 0, 0), (2, 'cushion', 3, 4), (3, 'box', 6, 3)) as d(ord, id, x, y)
    where public._nyang_owns_furniture(p_user, d.id)
      and not exists (select 1 from jsonb_array_elements(coalesce(pr.attic->'items', '[]'::jsonb)) a where a->>'id' = d.id)), '[]'::jsonb) end
  from public.nyang_profiles pr where pr.user_id = p_user
$$;
revoke all on function public._nyang_room_items(uuid) from public, anon, authenticated;

-- 구경하는 집 (p_me 가 p_user 의 집을 p_t 에 본다). 고양이가 없으면 null
create or replace function public._nyang_visit_json(p_me uuid, p_user uuid, p_t bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'userId', pr.user_id, 'nickname', p.nickname, 'mine', pr.user_id = p_me,
    'praised', exists (select 1 from public.nyang_praises x where x.from_user_id = p_me and x.to_user_id = p_user and x.day = public._nyang_day(p_t)),
    'praiseLeft', greatest(0, public._nyang_praise_per_day()
      - (select count(*) from public.nyang_praises x where x.from_user_id = p_me and x.day = public._nyang_day(p_t)))::int,
    'praiseCount', (select count(*) from public.nyang_praises x where x.to_user_id = p_user)::int,
    'layout', jsonb_build_object(
      'items', public._nyang_room_items(p_user),
      'wall', coalesce(pr.layout->>'wall', 'wall_cream'), 'floor', coalesce(pr.layout->>'floor', 'floor_wood'),
      'window', coalesce(pr.layout->>'window', 'window_basic'), 'vase', pr.layout->'vase'),
    'cats', (select jsonb_agg(jsonb_build_object('slot', c.slot, 'name', c.name, 'color', c.color, 'pattern', c.pattern, 'personality', c.personality, 'love', c.love) order by c.slot)
      from public.nyang_cats c where c.user_id = p_user))
  from public.nyang_profiles pr join public.profiles p on p.id = pr.user_id
  where pr.user_id = p_user and exists (select 1 from public.nyang_cats c where c.user_id = p_user)
$$;
revoke all on function public._nyang_visit_json(uuid, uuid, bigint) from public, anon, authenticated;

create or replace function public.nyang_visit(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); t bigint := public._nyang_now(); res jsonb;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  res := public._nyang_visit_json(me, p_user, t);
  if res is null then raise exception 'no home'; end if;
  return res;
end $$;
revoke all on function public.nyang_visit(uuid) from public, anon;
grant execute on function public.nyang_visit(uuid) to authenticated;

create or replace function public.nyang_praise(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t bigint := public._nyang_now(); today int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_user = me then raise exception 'self'; end if;
  if p_user is null or not exists (select 1 from public.nyang_cats c where c.user_id = p_user) then raise exception 'no home'; end if;
  -- 내 칭찬 기록을 한 줄씩 (두 기기에서 한꺼번에 눌러도 하루 수를 넘지 않게) — 내 profiles 줄을 잠근다
  perform 1 from public.profiles where id = me for update;
  today := public._nyang_day(t);
  if exists (select 1 from public.nyang_praises x where x.from_user_id = me and x.to_user_id = p_user and x.day = today) then raise exception 'already praised'; end if;
  if (select count(*) from public.nyang_praises x where x.from_user_id = me and x.day = today) >= public._nyang_praise_per_day() then raise exception 'praise limit'; end if;
  insert into public.nyang_praises (from_user_id, to_user_id, day, at) values (me, p_user, today, t);
  return jsonb_build_object('visit', public._nyang_visit_json(me, p_user, t));
end $$;
revoke all on function public.nyang_praise(uuid) from public, anon;
grant execute on function public.nyang_praise(uuid) to authenticated;

create or replace function public.nyang_praise_inbox() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); t bigint := public._nyang_now(); seen bigint;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select praise_seen_at into seen from public.nyang_profiles where user_id = me;
  if not found then seen := t; end if;
  return jsonb_build_object(
    'now', t, 'seenAt', seen,
    'fresh', (select count(*) from public.nyang_praises x where x.to_user_id = me and x.at > seen)::int,
    'freshUsers', (select count(distinct x.from_user_id) from public.nyang_praises x where x.to_user_id = me and x.at > seen)::int,
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('userId', r.from_user_id, 'nickname', r.nickname, 'at', r.at, 'fresh', r.at > seen) order by r.at desc, r.from_user_id)
      from (
        select x.from_user_id, x.at, p.nickname
        from public.nyang_praises x join public.profiles p on p.id = x.from_user_id
        where x.to_user_id = me
        order by x.at desc, x.from_user_id
        limit 20) r), '[]'::jsonb));
end $$;
revoke all on function public.nyang_praise_inbox() from public, anon;
grant execute on function public.nyang_praise_inbox() to authenticated;

create or replace function public.nyang_praise_seen(p_at double precision default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t bigint := public._nyang_now(); want bigint; seen bigint;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  want := case when p_at is null or not (p_at >= 0 and p_at <= 1e11) then t else least(t, floor(p_at)::bigint) end;
  update public.nyang_profiles set praise_seen_at = greatest(praise_seen_at, want) where user_id = me returning praise_seen_at into seen;
  return jsonb_build_object('now', t, 'seenAt', coalesce(seen, t));
end $$;
revoke all on function public.nyang_praise_seen(double precision) from public, anon;
grant execute on function public.nyang_praise_seen(double precision) to authenticated;
