-- 시아벽바둑 (games/wall, PRD.md): 7×7 판에서 말을 움직이고 벽을 세워 영역을 넓히는 1:1 · AI 대전.
-- 규칙은 한 벌만: supabase/functions/_shared/wall/ (Edge Function wall-action 이 서버에서 한 수씩 돌린다 — CLAUDE.md '규칙은 한 번' 2번 방식).
-- 판 한 줄(wall_games)을 Edge Function 이 service role 로 읽고 쓴다 (version = 낙관적 잠금). SQL 은 저장 · 권한 · 전적 · 시아코인만:
--   wall_games     대화방 겸 판 (pvp: 방장 · 상대, ai: 나 + AI 쉬움 · 보통 · 어려움). 기기는 직접 읽지 못한다
--   wall_rankings  승 · 패 (1:1 대전 + AI 보통 · 어려움 — 시아탱크와 같은 규칙)
--   wall_check     (service role) 열림 확인 + 닉네임
--   wall_record    (service role) 끝난 판 하나를 전적 · 시아코인에 한 번만 반영
--   wall_ranking   승수 순 랭킹 (뷰)

create table if not exists public.wall_games (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('pvp', 'ai')),
  level text check (level in ('easy', 'normal', 'hard')),
  host uuid not null references public.profiles(id) on delete cascade,
  guest uuid references public.profiles(id) on delete set null,
  opts jsonb not null default '{}'::jsonb,
  status text not null check (status in ('waiting', 'playing', 'done', 'cancelled')),
  state jsonb,
  version bigint not null default 0,
  deadline timestamptz,
  started_at timestamptz,
  done_at timestamptz,
  touched_at timestamptz not null default now(),
  -- 판이 끝난 뒤 다시 하기: 누른 사람 id, 나간 사람은 'x:<id>'
  rematch jsonb not null default '[]'::jsonb,
  next_id uuid,
  recorded boolean not null default false,
  counted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.wall_games enable row level security;
revoke all on public.wall_games from anon, authenticated;
create index if not exists wall_games_waiting_idx on public.wall_games (status, touched_at) where status = 'waiting';
create index if not exists wall_games_host_idx on public.wall_games (host, status);
create index if not exists wall_games_guest_idx on public.wall_games (guest, status);
create index if not exists wall_games_ai_day_idx on public.wall_games (host, done_at) where kind = 'ai' and counted;

create table if not exists public.wall_rankings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  wins int not null default 0 check (wins >= 0),
  losses int not null default 0 check (losses >= 0),
  reached_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.wall_rankings enable row level security;
revoke all on public.wall_rankings from anon, authenticated;

-- 열림 확인 (관리자는 닫혀 있어도) + 닉네임
create or replace function public.wall_check(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare nick text; adm boolean;
begin
  select p.nickname, coalesce(p.is_admin, false) into nick, adm from public.profiles p where p.id = p_user;
  if p_user is null or nick is null then raise exception 'need login'; end if;
  perform public._require_open('wall', p_user);
  return jsonb_build_object('nickname', nick, 'admin', adm, 'now', floor(extract(epoch from clock_timestamp()) * 1000)::bigint);
end $$;
revoke all on function public.wall_check(uuid) from public, anon, authenticated;
grant execute on function public.wall_check(uuid) to service_role;

-- 승 · 패 하나 더하기
create or replace function public._wall_add(p_user uuid, p_won boolean, t timestamptz) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then return; end if;
  insert into public.wall_rankings as r (user_id, wins, losses, reached_at, updated_at)
  values (p_user, case when p_won then 1 else 0 end, case when p_won then 0 else 1 end, t, t)
  on conflict (user_id) do update set
    wins = r.wins + case when p_won then 1 else 0 end,
    losses = r.losses + case when p_won then 0 else 1 end,
    reached_at = case when p_won then t else r.reached_at end,
    updated_at = t;
end $$;
revoke all on function public._wall_add(uuid, boolean, timestamptz) from public, anon, authenticated;

-- 끝난 판 하나를 전적에 (한 번만). 판의 결과는 Edge Function 이 규칙으로 정해 state.result 에 넣어 둔 것.
-- 시아탱크와 같게: 20초 안에 끝난 판 · 무승부는 기록하지 않는다 / AI 는 보통 · 어려움만 (쉬움은 기록 없음), 하루 30판까지 /
-- 시아코인 + 판 수(고양이 조건)는 끝까지 남은 사람에게 (나간 사람은 패만)
create or replace function public.wall_record(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  g public.wall_games; t timestamptz := clock_timestamp(); res jsonb; win int; reason text;
  players uuid[]; seat int; uid uuid; n int; ok boolean := true; coins jsonb := '{}'::jsonb; got boolean;
begin
  select * into g from public.wall_games where id = p_id for update;
  if not found or g.status <> 'done' or g.recorded then return jsonb_build_object('status', 'none'); end if;
  update public.wall_games set recorded = true, updated_at = t where id = p_id;
  res := g.state->'result';
  if res is null or g.started_at is null then return jsonb_build_object('status', 'none'); end if;
  if coalesce(g.done_at, t) - g.started_at < interval '20 seconds' then return jsonb_build_object('status', 'short'); end if;
  win := case when jsonb_typeof(res->'winner') = 'number' then (res->>'winner')::int else null end;
  if win is null then return jsonb_build_object('status', 'draw'); end if;
  if g.kind = 'ai' and g.level not in ('normal', 'hard') then return jsonb_build_object('status', 'easy'); end if;
  reason := res->>'reason';
  players := array[g.host, g.guest];

  if g.kind = 'ai' then
    -- 하루(한국 시간) 30판까지 (시아탱크 AI 대전과 같다)
    perform pg_advisory_xact_lock(hashtext('wall-ai:' || g.host::text));
    select count(*) into n from public.wall_games
    where host = g.host and kind = 'ai' and counted and done_at >= (public._kst_today()::timestamp at time zone 'Asia/Seoul');
    ok := n < 30;
    if not ok then return jsonb_build_object('status', 'limit'); end if;
    update public.wall_games set counted = true where id = p_id;
    perform public._wall_add(g.host, win = 0, t);
    if reason <> 'leave' then
      got := public._grant_sia_coin(g.host, 'wall', 'ai:' || g.id::text);
      coins := jsonb_build_object(g.host::text, got);
      perform public._count_play(g.host, 'wall');
    end if;
    return jsonb_build_object('status', 'done', 'coins', coins);
  end if;

  update public.wall_games set counted = true where id = p_id;
  for seat in 0..1 loop
    uid := players[seat + 1];
    continue when uid is null;
    perform public._wall_add(uid, win = seat, t);
    -- 나가서 진 사람은 시아코인 · 판 수 없이 패만
    continue when reason = 'leave' and win <> seat;
    got := public._grant_sia_coin(uid, 'wall', 'pvp:' || g.id::text);
    coins := coins || jsonb_build_object(uid::text, got);
    perform public._count_play(uid, 'wall');
  end loop;
  return jsonb_build_object('status', 'done', 'coins', coins);
end $$;
revoke all on function public.wall_record(uuid) from public, anon, authenticated;
grant execute on function public.wall_record(uuid) to service_role;

-- 오늘 기록된 AI 판 수 (화면에 '오늘 n/30')
create or replace function public.wall_ai_today(p_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.wall_games
  where host = p_user and kind = 'ai' and counted and done_at >= (public._kst_today()::timestamp at time zone 'Asia/Seoul')
$$;
revoke all on function public.wall_ai_today(uuid) from public, anon, authenticated;
grant execute on function public.wall_ai_today(uuid) to service_role;

-- 랭킹: 승수 많은 순 → 승률 → 그 승수에 먼저 도달한 순 (시아배구와 같은 모양)
create or replace view public.wall_ranking as
  select r.user_id, p.nickname, r.wins, r.losses, r.reached_at,
    (row_number() over (
      order by r.wins desc,
        (case when r.wins + r.losses > 0 then r.wins::numeric / (r.wins + r.losses) else 0 end) desc,
        r.reached_at asc, r.user_id))::int as place,
    (count(*) over ())::int as total
  from public.wall_rankings r join public.profiles p on p.id = r.user_id;
revoke all on public.wall_ranking from anon, authenticated;
grant select on public.wall_ranking to anon, authenticated;

-- 닫힌 채로 시작한다 (관리자는 닫혀 있어도 들어가 볼 수 있고, 로비에서 연다)
insert into public.app_settings (key, value) values ('game_open:wall', 'false'::jsonb) on conflict (key) do nothing;
