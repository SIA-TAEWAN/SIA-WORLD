-- 엘리멘탈 소환사: 도우미 (다른 소환사의 대표 캐릭터 빌리기, games/hsummon/PRD.md '도우미'). 추가만 한다.
--   표   hsummon_lend (사람마다 한 줄: 내놓은 대표 캐릭터의 능력치) · hsummon_lend_uses (누가 어느 날 몇 번째로 빌렸나)
--   함수 hsummon_helper_pool (빌릴 후보) · hsummon_commit_soc (20261228225834 의 것 + 대표 캐릭터 옮겨 적기 · 빌리기)
-- 이 저장소에는 친구 관계가 없다: 최근 아레나에서 만난 사람과 비슷한 진행도의 사람이 후보다. 차단한 (당한) 사람은 후보에도 없고, 빌릴 때 한 번 더 본다.
-- 대표 캐릭터의 능력치는 서버가 저장한 상태 (규칙이 만든 hp.snap) 에서만 온다. 기기는 후보의 번호 (ref) 만 고른다. 계정 번호는 나가지 않는다.
-- 빌리는 쪽 하루 3번 (규칙의 HP.tries), 빌려준 쪽은 골드 2,000 우편 하루 3통까지 (HP.reward · HP.pay) — scripts/pg-hsummon.ts 가 견준다.

create table if not exists public.hsummon_lend (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  -- 화면에 나가는 번호 (계정 번호 대신)
  ref bigint generated always as identity unique,
  -- 대표 캐릭터 (null = 내놓지 않음)
  spec jsonb,
  -- 진행도: 깬 스테이지 수 (보통 + 어려움 + 지옥)
  prog int not null default 0,
  updated_at timestamptz not null default now()
);
create index if not exists hsummon_lend_prog_idx on public.hsummon_lend (prog) where spec is not null;
alter table public.hsummon_lend enable row level security;
revoke all on public.hsummon_lend from public, anon, authenticated;

create table if not exists public.hsummon_lend_uses (
  borrower uuid not null references public.profiles(id) on delete cascade,
  day int not null,
  n int not null check (n between 1 and 3),
  lender uuid references public.profiles(id) on delete set null,
  at timestamptz not null default now(),
  primary key (borrower, day, n)
);
create index if not exists hsummon_lend_uses_lender_idx on public.hsummon_lend_uses (lender) where lender is not null;
alter table public.hsummon_lend_uses enable row level security;
revoke all on public.hsummon_lend_uses from public, anon, authenticated;

create or replace function public._hsummon_blocked(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_blocks b where (b.user_id = p_a and b.blocked = p_b) or (b.user_id = p_b and b.blocked = p_a))
$$;
revoke all on function public._hsummon_blocked(uuid, uuid) from public, anon, authenticated;

-- 빌릴 후보 12명까지: 14일 안에 접속한 사람 가운데 최근 아레나에서 만난 사람을 먼저, 그다음 진행도가 ±15 스테이지인 사람을 무작위로.
-- 나가는 것은 번호 · 닉네임 · 캐릭터뿐. 관리자는 다른 사람의 후보로 나오지 않는다 (관리자끼리는 보인다 — 열기 전 시험용, 아레나와 같다)
create or replace function public.hsummon_helper_pool(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare adm boolean; st jsonb; mine int;
begin
  perform public._require_open('hsummon', p_user);
  select coalesce(is_admin, false) into adm from public.profiles where id = p_user;
  if not found then raise exception 'need login'; end if;
  select state into st from public.hsummon_profiles where user_id = p_user;
  select count(*)::int into mine from (values ('stars'), ('hstars'), ('xstars')) k(name)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(st -> k.name) = 'array' then st -> k.name else '[]'::jsonb end) e
    where jsonb_typeof(e) = 'number' and e <> '0'::jsonb;
  return coalesce((select jsonb_agg(jsonb_build_object('i', t.ref, 'n', t.nickname, 's', t.spec) order by t.met desc, t.r)
    from (select l.ref, p.nickname, l.spec, m.met, random() as r
          from public.hsummon_lend l join public.profiles p on p.id = l.user_id
          cross join lateral (select exists (select 1 from public.hsummon_arena_log g
            where (g.def_user = p_user and g.atk_user = l.user_id) or (g.atk_user = p_user and g.def_user = l.user_id)) as met) m
          where l.user_id <> p_user and l.spec is not null and l.updated_at > now() - interval '14 days'
            and (m.met or l.prog between mine - 15 and mine + 15)
            and (adm or not coalesce(p.is_admin, false))
            and not public._hsummon_blocked(p_user, l.user_id)
          order by m.met desc, r limit 12) t), '[]'::jsonb);
end $$;
revoke all on function public.hsummon_helper_pool(uuid) from public, anon, authenticated;
grant execute on function public.hsummon_helper_pool(uuid) to service_role;

-- 내 대표 캐릭터를 옮겨 적는다 (도우미 창을 연 적이 있는 사람만 — 상태에 hp 가 있다). 바뀌었거나 하루가 지났을 때만 쓴다
create or replace function public._hsummon_lend_put(p_user uuid, p_state jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare snap jsonb; pg int;
begin
  if jsonb_typeof(p_state -> 'hp') is distinct from 'object' then return; end if;
  snap := p_state #> '{hp,snap}';
  if jsonb_typeof(snap) is distinct from 'object' or pg_column_size(snap) > 2000 then snap := null; end if;
  pg := case when jsonb_typeof(p_state #> '{hp,prog}') = 'number' then least(greatest(floor((p_state #>> '{hp,prog}')::numeric), 0), 100000)::int else 0 end;
  insert into public.hsummon_lend as t (user_id, spec, prog) values (p_user, snap, pg)
    on conflict (user_id) do update set spec = excluded.spec, prog = excluded.prog, updated_at = now()
    where t.spec is distinct from excluded.spec or t.prog <> excluded.prog or t.updated_at < now() - interval '1 day';
end $$;
revoke all on function public._hsummon_lend_put(uuid, jsonb) from public, anon, authenticated;

-- 한 번 빌린다: 후보가 그사이 거뒀거나 차단 관계가 되었으면 'no helper', 오늘 3번을 넘으면 'no entry' (둘 다 저장까지 모두 되돌아간다).
-- 같은 사람의 저장은 hsummon_commit 이 프로필 줄을 잠가 차례로 하나씩만 들어온다 → 동시에 눌러도 3번을 넘지 않는다 (기본키가 한 번 더 막는다)
create or replace function public._hsummon_lend_use(p_user uuid, p_ref bigint) returns void
language plpgsql security definer set search_path = public as $$
declare today int := public._hsummon_day(now()); who uuid; k int; paid int; again boolean;
begin
  -- 내 줄과 빌려주는 사람의 줄을 계정 번호 순서로 잠근다 (서로를 동시에 빌려도 엇갈려 멈추지 않게)
  perform 1 from public.hsummon_lend where user_id = p_user or ref = p_ref order by user_id for update;
  select l.user_id into who from public.hsummon_lend l where l.ref = p_ref and l.spec is not null;
  if who is null or who = p_user or public._hsummon_blocked(p_user, who) then raise exception 'no helper'; end if;
  select coalesce(max(u.n), 0) + 1, coalesce(bool_or(u.lender = who), false) into k, again from public.hsummon_lend_uses u where u.borrower = p_user and u.day = today;
  if k > 3 then raise exception 'no entry'; end if;
  insert into public.hsummon_lend_uses (borrower, day, n, lender) values (p_user, today, k, who);
  delete from public.hsummon_lend_uses where borrower = p_user and day < today - 7;
  -- 빌려준 쪽: 하루 3통까지, 같은 사람이 하루에 여러 번 빌려도 한 통
  if not again then
    select count(*)::int into paid from public.hsummon_grants g where g.user_id = who and g.kind = 'lend' and g.ref like today || ':%';
    if paid < 3 then
      insert into public.hsummon_grants (user_id, kind, ref, title, reward)
        values (who, 'lend', today || ':' || (paid + 1), '내 캐릭터를 빌려줬어요', jsonb_build_object('gold', 2000))
        on conflict (user_id, kind, ref) where ref is not null do nothing;
    end if;
  end if;
end $$;
revoke all on function public._hsummon_lend_use(uuid, bigint) from public, anon, authenticated;

-- 20261228225834 의 것 + 도우미. p_soc = { "lend": <빌리는 후보의 번호> }
create or replace function public.hsummon_commit_soc(p_user uuid, p_version bigint, p_state jsonb, p_spend int, p_took bigint[], p_ar jsonb, p_soc jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare res jsonb;
begin
  res := public.hsummon_commit_ar(p_user, p_version, p_state, p_spend, p_took, p_ar);
  perform public._hsummon_wboss_put(p_user, p_state);
  if jsonb_typeof(p_soc -> 'lend') = 'number' then perform public._hsummon_lend_use(p_user, (p_soc ->> 'lend')::bigint); end if;
  perform public._hsummon_lend_put(p_user, p_state);
  return res;
end $$;
revoke all on function public.hsummon_commit_soc(uuid, bigint, jsonb, int, bigint[], jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.hsummon_commit_soc(uuid, bigint, jsonb, int, bigint[], jsonb, jsonb) to service_role;
