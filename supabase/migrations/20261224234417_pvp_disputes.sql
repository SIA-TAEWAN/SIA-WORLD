-- 보안 점검 12-25: 대전 결과가 어긋나 기록되지 않은 판(disputed · void)을 사람별로 센다.
--
-- 시아탱크 · 시아대전 · 시아배구의 대전은 두 기기가 각자 올린 기록을 서버가 다시 돌려 결과가 같을 때만 남긴다.
-- 어긋나면 아무것도 남기지 않는데(해피코인은 확인된 결과에만 준다), 그러면 진 사람이 일부러 다른 기록을 올려 패배를 지울 수 있다.
-- 두 기록만으로는 누가 고쳤는지 서버가 가릴 수 없다 (턴 · 조작이 서버를 거치지 않고 기기끼리 오가서, 한 사람의 수를
-- '그 사람이 그때 정말 그렇게 두었는지'와 '나중에 고쳐 올렸는지'를 구별할 근거가 없다 — 각 게임 CLAUDE.md).
-- 그래서 결과는 그대로 남기지 않고, 그런 판에 낀 사람마다 횟수를 적어 되풀이하는 사람이 관리자에게 보이게 한다:
--   select p.nickname, d.game, d.n, d.last_at, d.last_ref from public.pvp_disputes d join public.profiles p on p.id = d.user_id order by d.n desc;
-- 클라이언트는 읽지도 쓰지도 못한다 (service_role · SQL 편집기만). 캐릭터를 지우면 같이 지워진다 (profiles FK cascade).

create table if not exists public.pvp_disputes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  game text not null,
  -- 어긋나서 기록되지 않은 판 수
  n int not null default 0,
  last_at timestamptz not null default now(),
  -- 마지막 그런 판 (탱크 tank_matches.id · 대전 room_key · 배구 volleyball_matches.id)
  last_ref text,
  primary key (user_id, game)
);
alter table public.pvp_disputes enable row level security;
revoke all on public.pvp_disputes from public, anon, authenticated;

-- 어긋난 판 하나: p_users 의 사람마다 한 번씩 센다 (없는 사람 · null 은 건너뛴다)
create or replace function public._pvp_dispute_add(p_game text, p_users uuid[], p_ref text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.pvp_disputes as d (user_id, game, n, last_at, last_ref)
  select distinct u, p_game, 1, now(), p_ref
    from unnest(coalesce(p_users, '{}'::uuid[])) u
    where u is not null and exists (select 1 from public.profiles pr where pr.id = u)
  on conflict (user_id, game) do update set n = d.n + 1, last_at = excluded.last_at, last_ref = excluded.last_ref;
end $$;
revoke all on function public._pvp_dispute_add(text, uuid[], text) from public, anon, authenticated;
