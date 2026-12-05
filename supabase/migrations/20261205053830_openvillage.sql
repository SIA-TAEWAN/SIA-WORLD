-- 오픈빌리지 (games/openvillage, PRD.md): 모두가 같이 쓰는 넓은 땅 하나에 각자 건물을 짓는 게임.
-- 규칙은 한 벌만: supabase/functions/_shared/openvillage/ (Edge Function openvillage-action 이 서버 시각으로 돌린다 — CLAUDE.md '규칙은 한 번' 2번 방식).
-- SQL 은 저장 · 권한 · 돈만 한다:
--   ov_world     땅 한 줄 (state = 규칙의 World JSON, version = 낙관적 잠금)
--   ov_profiles  사람별 (state = 규칙의 Profile JSON, version, dev = 랭킹용 발전도)
--   ov_load      (service role) 내 상태 + 땅 + 닉네임 + 시아코인 + 다른 게임 판 수(몬스터 주민 조건)
--   ov_commit    (service role) version 두 개를 보고 저장 · 시아코인 쓰기(랜드마크 · 꾸미기) · 받기(알바)
--   ov_ranking   발전도 랭킹 (뷰)

create table if not exists public.ov_world (
  id smallint primary key default 1 check (id = 1),
  state jsonb not null default '{}'::jsonb,
  version bigint not null default 0,
  updated_at timestamptz not null default now()
);
insert into public.ov_world (id) values (1) on conflict (id) do nothing;
alter table public.ov_world enable row level security;
revoke all on public.ov_world from anon, authenticated;

create table if not exists public.ov_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  version bigint not null default 0,
  dev int not null default 0 check (dev >= 0),
  dev_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ov_profiles enable row level security;
revoke all on public.ov_profiles from anon, authenticated;
create index if not exists ov_profiles_dev_idx on public.ov_profiles (dev desc, dev_at asc);

-- 읽기: 없으면 만든다 (state 가 비어 있으면 규칙이 처음 상태를 만든다)
create or replace function public.ov_load(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr public.ov_profiles; w public.ov_world; names jsonb; plays jsonb; coins bigint; adm boolean; nick text;
begin
  perform public._require_open('openvillage', p_user);
  select p.nickname, coalesce(p.is_admin, false) into nick, adm from public.profiles p where p.id = p_user;
  if p_user is null or nick is null then raise exception 'need login'; end if;
  insert into public.ov_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into pr from public.ov_profiles where user_id = p_user;
  select * into w from public.ov_world where id = 1;
  if not found then
    insert into public.ov_world (id) values (1) on conflict (id) do nothing;
    select * into w from public.ov_world where id = 1;
  end if;
  -- 땅 위 주인들의 닉네임
  select coalesce(jsonb_object_agg(p.id::text, p.nickname), '{}'::jsonb) into names
  from public.profiles p
  where p.id::text in (select distinct e.value->>'o' from jsonb_each(coalesce(w.state->'items', '{}'::jsonb)) e);
  -- 몬스터 주민 조건: 다른 게임을 한 판 수 (시아코인 기록)
  select coalesce(jsonb_object_agg(l.game, l.n), '{}'::jsonb) into plays
  from (select game, count(*) as n from public.sia_coin_logs where user_id = p_user and game in ('defense', 'survival', 'card', 'dungeon') group by game) l;
  perform public._ensure_wallet(p_user);
  select sia_coins into coins from public.wallets where user_id = p_user;
  return jsonb_build_object(
    'now', floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'state', pr.state, 'version', pr.version,
    'world', w.state, 'worldVersion', w.version,
    'nickname', nick, 'admin', adm, 'names', names, 'plays', plays, 'coins', coalesce(coins, 0));
end $$;
revoke all on function public.ov_load(uuid) from public, anon, authenticated;
grant execute on function public.ov_load(uuid) to service_role;

-- 저장: 내 줄을 먼저, 땅을 다음에 잠근다 (모든 요청이 같은 순서라 서로 기다리다 멈추지 않는다)
create or replace function public.ov_commit(
  p_user uuid, p_version bigint, p_state jsonb, p_world_version bigint, p_world jsonb,
  p_spend int, p_spend_ref text, p_coin_ref text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr public.ov_profiles; wv bigint; v_dev int; got boolean := false; coins bigint;
begin
  if p_state is null or jsonb_typeof(p_state) <> 'object' then raise exception 'bad state'; end if;
  select * into pr from public.ov_profiles where user_id = p_user for update;
  if not found then raise exception 'need login'; end if;
  if pr.version <> p_version then raise exception 'conflict'; end if;
  if p_world is not null then
    if jsonb_typeof(p_world) <> 'object' then raise exception 'bad state'; end if;
    select version into wv from public.ov_world where id = 1 for update;
    if wv is null or wv <> p_world_version then raise exception 'conflict'; end if;
    update public.ov_world set state = p_world, version = version + 1, updated_at = now() where id = 1 returning version into wv;
  end if;
  if coalesce(p_spend, 0) > 0 then
    perform public._spend_sia_coin(p_user, p_spend, 'openvillage', p_spend_ref);
  end if;
  if p_coin_ref is not null then
    got := public._grant_sia_coin(p_user, 'openvillage', p_coin_ref);
  end if;
  v_dev := greatest(0, coalesce((p_state->>'dev')::int, 0));
  update public.ov_profiles set
    state = p_state, version = version + 1, dev = v_dev, updated_at = now(),
    dev_at = case when v_dev > pr.dev then now() else pr.dev_at end
  where user_id = p_user;
  select sia_coins into coins from public.wallets where user_id = p_user;
  return jsonb_build_object('version', pr.version + 1, 'worldVersion', coalesce(wv, p_world_version), 'coinGot', got, 'coins', coalesce(coins, 0));
end $$;
revoke all on function public.ov_commit(uuid, bigint, jsonb, bigint, jsonb, int, text, text) from public, anon, authenticated;
grant execute on function public.ov_commit(uuid, bigint, jsonb, bigint, jsonb, int, text, text) to service_role;

-- 발전도 랭킹 (같으면 먼저 달성한 사람)
create or replace view public.ov_ranking as
  select o.user_id, p.nickname, o.dev, o.dev_at as achieved_at,
    (row_number() over (order by o.dev desc, o.dev_at asc, o.user_id))::int as place,
    (count(*) over ())::int as total
  from public.ov_profiles o join public.profiles p on p.id = o.user_id
  where o.dev > 0;
grant select on public.ov_ranking to anon, authenticated;

-- 닫힌 채로 시작한다 (관리자가 로비에서 연다)
insert into public.app_settings (key, value) values ('game_open:openvillage', 'false'::jsonb) on conflict (key) do nothing;
