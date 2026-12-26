-- 시아탱크 방 · 랭킹과 카지노 주간리그 정리 (2026-12-27 점검)
--  1. 랭킹 뷰 · 표: 예전 기록의 이름(legacy_id)은 아직 아무도 이어받지 않은 기록에서만 보인다. 이어받은 사람은 닉네임만
--  2. 대기방에서 남을 빼는 것(leave_room): 그 사람의 신호(touch_room, 30초마다)가 45초 넘게 끊겼을 때만. 빈 이름은 받지 않는다
--  3. 판이 끝난 방(end_game): 누가 남았는지(p_present)는 방장이 부른 것만 따른다. 다른 사람이 부르면 스스로 나간 사람만 빠지고,
--     연결이 끊긴 사람은 대기방에서 2번으로 빠진다
--  4. 카지노 주간리그의 종목에서 맞고를 뺀다 (포커 → 홀덤 → 블랙잭)

-- ---------- 1. 랭킹 ----------
create or replace view public.tank_points_ranking as
  select pp.user_id, case when pp.user_id is null then pp.legacy_id end as legacy_id, pp.points, pp.wins, pp.losses, p.nickname
  from public.player_points pp left join public.profiles p on p.id = pp.user_id
  where pp.user_id is null or (p.id is not null and not coalesce(p.is_admin, false));

create or replace view public.tank_target_ranking as
  select ts.user_id, case when ts.user_id is null then ts.legacy_id end as legacy_id, ts.best, p.nickname
  from public.target_scores ts left join public.profiles p on p.id = ts.user_id
  where ts.user_id is null or (p.id is not null and not coalesce(p.is_admin, false));

-- 표를 직접 읽는 화면은 내 점수(player_points.points, user_id 로 찾음)뿐이다
revoke all on public.player_points, public.target_scores from anon, authenticated;
grant select (user_id, points, wins, losses, updated_at) on public.player_points to anon, authenticated;
grant select (user_id, best, plays, updated_at) on public.target_scores to anon, authenticated;

-- ---------- 2. 대기방에서 빼기 ----------
-- 자리마다 마지막 신호. rooms 에 두지 않는 까닭: 방 목록을 보는 모두에게 신호마다 줄이 다시 간다
create table if not exists public.tank_room_seen (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index if not exists tank_room_seen_user on public.tank_room_seen (user_id);
alter table public.tank_room_seen enable row level security;
revoke all on public.tank_room_seen from public, anon, authenticated;

create or replace function public.touch_room(p_id uuid, p_player text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._tank_me(p_player);
  perform public._touch_room_unchecked(p_id, p_player);
  if public._tank_in_room(p_id) then
    insert into public.tank_room_seen (room_id, user_id, seen_at) values (p_id, auth.uid(), now())
    on conflict (room_id, user_id) do update set seen_at = excluded.seen_at;
  end if;
end $$;

create or replace function public.leave_room(p_id uuid, p_player_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if p_player_id is null then raise exception 'bad player'; end if;
  if auth.uid()::text <> p_player_id then
    if not public._tank_in_room(p_id) then raise exception 'not in room'; end if;
    -- 아직 신호가 오는 사람은 빼지 않는다 (방장이 내보내는 것은 kick_player). 화면은 조금 뒤 다시 부른다
    if exists (select 1 from public.tank_room_seen s
        where s.room_id = p_id and s.user_id::text = p_player_id and s.seen_at > now() - interval '45 seconds') then
      return;
    end if;
  end if;
  perform public._leave_room_unchecked(p_id, p_player_id);
end $$;

-- ---------- 3. 판이 끝난 방 ----------
-- 20261226093819 의 정의 그대로 + '바뀐 곳' 두 줄
create or replace function public.end_game(p_id uuid, p_game_no int, p_present text[], p_winner int default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.rooms; rest jsonb; by_host boolean;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  perform public._tank_match_settle(auth.uid());
  select * into r from public.rooms where id = p_id for update;
  if not found or r.status <> 'playing' or r.game_no <> p_game_no then return; end if;
  if not exists (select 1 from jsonb_array_elements(r.players) x where x->>'id' = auth.uid()::text) then raise exception 'not in room'; end if;
  -- 빠른 대전 방: 부른 사람만 나간 것으로 적는다. 상대에게는 판이 있다고 계속 알린다 (20261226093819 맨 위 2)
  if r.quick_code is not null then
    perform public._quit_game_unchecked(p_id, auth.uid()::text);
    return;
  end if;
  by_host := public._host_of(r) = auth.uid()::text;  -- 바뀐 곳
  -- p_winner 는 받기만 한다 (예전 탭 호환). 승패는 tank_match_report_verified 가 기록한다
  select coalesce(jsonb_agg(x || '{"items":[],"ready":false}'::jsonb), '[]'::jsonb) into rest
  from jsonb_array_elements(r.players) x where (not by_host or x->>'id' = any(p_present)) and not (x->>'id' = any(r.gone));  -- 바뀐 곳
  if jsonb_array_length(rest) = 0 then
    delete from public.rooms where id = p_id;
  else
    update public.rooms set status = 'waiting', players = rest, gone = '{}',
      host_id = case when exists (select 1 from jsonb_array_elements(rest) x where x->>'id' = r.host_id) then r.host_id else rest->0->>'id' end,
      updated_at = now()
    where id = p_id;
  end if;
end $$;

-- ---------- 4. 주간리그 종목 ----------
-- 지난 주(12-07 포커 · 12-14 홀덤 · 12-21 블랙잭)의 차례는 그대로다
create or replace function public._league_auto_game(p_week date) returns text language sql immutable as $$
  select (array['poker', 'holdem', 'blackjack'])[((((p_week - date '2026-12-07') / 7) % 3 + 3) % 3) + 1]
$$;

-- 20261207074431 의 정의 그대로 + 고를 수 있는 종목에서 맞고만 뺌
create or replace function public.set_league_game(p_value text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); wk date := public._league_week(public._kst_today()); g text; cur_game text; how text;
begin
  if me is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = me and is_admin) then raise exception 'not admin'; end if;
  if p_value is null or p_value not in ('auto', 'off', 'poker', 'holdem', 'blackjack') then raise exception 'bad value'; end if;
  perform pg_advisory_xact_lock(hashtext('league:' || wk::text));
  perform public._league_now();  -- 이번 주 줄을 만들어 둔다
  if p_value <> 'off' then
    g := case when p_value = 'auto' then public._league_auto_game(wk) else p_value end;
    how := case when p_value = 'auto' then 'auto' else 'admin' end;
    select w.game into cur_game from public.league_weeks w where w.week = wk and w.settled_at is null for update;
    if cur_game is not null and cur_game is distinct from g then
      if exists (select 1 from public.league_entries where week = wk and plays > 0) then raise exception 'league started'; end if;
      update public.league_entries set game = g, updated_at = now() where week = wk;
    end if;
    update public.league_weeks set game = g, picked_by = how where week = wk and settled_at is null;
  end if;
  insert into public.app_settings (key, value, updated_at, updated_by)
  values ('league_game', to_jsonb(case when p_value = 'off' then 'off' else 'auto' end), now(), me)
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = me;
  return p_value;
end $$;

-- 이번 주가 이미 맞고로 열려 있고 아무도 판을 하지 않았으면 새 차례의 종목으로 (판이 시작됐으면 그대로 끝낸다)
do $$
declare wk date := public._league_week(public._kst_today()); g text := public._league_auto_game(public._league_week(public._kst_today()));
begin
  perform pg_advisory_xact_lock(hashtext('league:' || wk::text));
  if exists (select 1 from public.league_weeks where week = wk and game = 'matgo' and settled_at is null)
     and not exists (select 1 from public.league_entries where week = wk and plays > 0) then
    update public.league_entries set game = g, updated_at = now() where week = wk;
    update public.league_weeks set game = g, picked_by = 'auto' where week = wk;
  end if;
end $$;
