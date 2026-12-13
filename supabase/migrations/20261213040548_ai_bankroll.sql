-- 카지노 · 맞고 AI 자리의 돈을 방을 나갈 때까지 이어 간다 + 오링나면 랭킹 사람으로 바꾼다 (2026-12-13 주인 요청)
--
-- · AI 자리 = 그 게임 랭킹(카지노 칩 · 맞고 냥, 관리자 빼고 = rank_profiles)에서 가장 높은 사람 중 이 방에 없는 사람 ('AI <닉네임>').
--   방에 앉은 사람 · 이 방에서 이미 AI 로 쓴 사람 · 이 방을 떠난 사람(game_rooms.ai_used — 오링난 사람이 바로 다시 오지 않게)은 빼고,
--   돈이 기본 단위 × 50 (사람이 레디하는 조건)보다 적은 사람도 뺀다. 늘 랭킹 맨 위부터 고른다.
--   시작 돈 = 그 사람이 그때 가진 실제 칩 · 냥. 그 사람의 지갑은 절대 바뀌지 않는다 (AI 돈은 room_seats.ai_stack 에만 있다).
--   아무도 없으면 예전처럼 띠 동물 AI (돈 = 기본 단위 × 200 과 방 사람 중 가장 많은 돈 중 큰 쪽).
-- · 판이 끝나면 AI 자리의 돈에 그 판 결과를 더한다 (apply_round_result). 한 판에 필요한 돈(_ai_min)보다 적어지면(오링)
--   다음 판을 시작할 때(begin_round) 그 자리를 다음 사람으로 바꾼다 (아직 정하지 않은 자리 · 방에 들어온 사람 이름의 AI 도).
--   사람이 들어오면(앉기 · 예약) 그 사람 이름의 AI 자리는 바로 다시 정한다.
-- · 사람이 앉거나 떠나면(user_id 가 바뀌면) 그 자리의 AI 돈은 지운다 → AI 자리가 되면 새로 정한다 (트리거).
-- · 주간리그 방 · 룰렛은 그대로 (ai_stack 이 늘 null = 엔진이 예전처럼 정한다).
-- · 엔진: Runner 가 AI 자리의 stack 으로 ai_stack 을 넘긴다 (null 이면 예전과 같다).
--
-- begin_round · apply_round_result 는 20261207050049_casino_weekly_league.sql 그대로 + (ai_bankroll) 줄들.

alter table public.room_seats add column if not exists ai_stack bigint;
alter table public.room_seats add column if not exists ai_user uuid;
alter table public.game_rooms add column if not exists ai_used uuid[] not null default '{}';

-- AI 자리가 한 판을 하는 데 필요한 돈 (엔진이 판에서 빼는 기준: 포커 앤티 · 블랙잭 최소 베팅 · 맞고 = 기본 단위, 홀덤 빅블라인드 = 2배)
create or replace function public._ai_min(p_game text, p_base int) returns bigint
language sql immutable set search_path = public as $$
  select (case when p_game = 'holdem' then 2 else 1 end)::bigint * greatest(p_base, 1);
$$;
revoke all on function public._ai_min(text, int) from public, anon, authenticated;

-- 자리 줄이 AI 자리가 되거나 AI 돈을 지웠을 때 랭킹 사람을 앉힌다 (BEFORE INSERT · UPDATE)
create or replace function public._room_seats_ai() returns trigger
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; pick record; top bigint;
begin
  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id then
      -- 사람이 앉거나 떠났다: 그 자리의 AI 돈은 지운다
      new.ai_stack := null;
      new.ai_user := null;
      -- 방을 떠난 사람은 이 방의 AI 로 다시 오지 않게 (방금 나간 사람의 이름이 AI 로 앉지 않게)
      if old.user_id is not null then
        update public.game_rooms set ai_used = array_append(ai_used, old.user_id)
        where id = new.room_id and not (old.user_id = any(ai_used));
      end if;
    elsif new.user_id is null and old.ai_user is not null and new.ai_user is not distinct from old.ai_user
          and new.ai_stack is not null and new.nickname is distinct from old.nickname then
      -- 같은 AI 그대로인데 이름만 띠 이름으로 바뀌려 한다 (사람이 그 동물을 골라 자리 동물을 바꿀 때): 랭킹 이름을 지킨다
      new.nickname := old.nickname;
    end if;
  end if;
  -- 사람이 앉거나(예약 포함) 들어오면 (방이 기다리는 중일 때만), 그 사람 이름으로 앉아 있던 다른 AI 자리를 다시 정한다 ('AI <나>' 와 같이 앉지 않게).
  -- 그 사람은 이미 ai_used 에 있으므로 다시 뽑히지 않는다
  if tg_op = 'UPDATE' and new.user_id is not null and new.user_id is distinct from old.user_id then
    update public.room_seats set ai_stack = null
    where room_id = new.room_id and seat_no <> new.seat_no and user_id is null and ai_user = new.user_id
      -- 판 진행 중에는 그대로 둔다 (그 판 결과가 바뀐 다른 사람 돈에 더해지지 않게) — 다음 판 시작(begin_round)이 다시 정한다
      and exists (select 1 from public.game_rooms g where g.id = new.room_id and g.status = 'waiting');
  end if;
  if tg_op = 'UPDATE' and new.pending_user_id is not null and new.pending_user_id is distinct from old.pending_user_id then
    update public.room_seats set ai_stack = null
    where room_id = new.room_id and seat_no <> new.seat_no and user_id is null and ai_user = new.pending_user_id
      -- 판 진행 중에는 그대로 둔다 (그 판 결과가 바뀐 다른 사람 돈에 더해지지 않게) — 다음 판 시작(begin_round)이 다시 정한다
      and exists (select 1 from public.game_rooms g where g.id = new.room_id and g.status = 'waiting');
  end if;
  if new.user_id is not null or new.ai_stack is not null then return new; end if;
  select * into rm from public.game_rooms where id = new.room_id;
  if not found or rm.league_week is not null or rm.game = 'roulette' then return new; end if;

  select w.user_id, p.nickname, (case when rm.game = 'matgo' then w.nyang else w.chips end)::bigint as amount into pick
  from public.wallets w join public.rank_profiles p on p.id = w.user_id
  where (case when rm.game = 'matgo' then w.nyang else w.chips end) >= rm.base_unit::bigint * 50
    and not (w.user_id = any(rm.ai_used))
    and w.user_id is distinct from rm.host_id
    and not exists (select 1 from public.room_seats s where s.room_id = new.room_id and s.seat_no <> new.seat_no
                    and (s.user_id = w.user_id or s.pending_user_id = w.user_id or s.ai_user = w.user_id))
  order by 3 desc, w.user_id
  limit 1;
  if found then
    new.ai_user := pick.user_id;
    new.ai_stack := pick.amount;
    new.nickname := 'AI ' || pick.nickname;
    update public.game_rooms set ai_used = array_append(ai_used, pick.user_id) where id = new.room_id;
  else
    -- 쓸 수 있는 랭킹 사람이 없다: 띠 동물 AI (예전 홀덤 AI 돈 기준)
    select coalesce(max(case when rm.game = 'matgo' then w.nyang else w.chips end), 0) into top
    from public.room_seats s join public.wallets w on w.user_id = s.user_id
    where s.room_id = new.room_id and s.seat_no <> new.seat_no and not s.left_game;
    new.ai_user := null;
    new.ai_stack := greatest(rm.base_unit::bigint * 200, coalesce(top, 0));
    new.nickname := 'AI ' || public._zodiac_name(new.avatar);
  end if;
  return new;
end $$;
revoke all on function public._room_seats_ai() from public, anon, authenticated;

drop trigger if exists room_seats_ai on public.room_seats;
create trigger room_seats_ai before insert or update on public.room_seats
  for each row execute function public._room_seats_ai();

-- begin_round: 189_require_open.sql 그대로 + 리그 방은 지갑 대신 리그 칩 · 판 수를 본다
create or replace function public.begin_round(p_room uuid) returns int
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; humans int; not_ready int;
begin
  select * into rm from public.game_rooms where id = p_room for update;
  if not found or rm.status <> 'waiting' then return null; end if;
  -- (189) 닫힌 게임
  if public._game_closed(case when rm.game = 'matgo' then 'matgo' else 'casino' end)
     and not exists (select 1 from public.room_seats s join public.profiles p on p.id = s.user_id
                     where s.room_id = p_room and not s.left_game and p.is_admin) then
    return null;
  end if;
  if rm.league_week is not null then
    -- 리그 방: 이번 주 · 이번 종목 · 10판 전 · 리그 칩이 한 판에 필요한 만큼 있는 사람만 (아니면 레디를 풀고 시작하지 않는다)
    update public.room_seats set ready = false
    where room_id = p_room and user_id is not null and not left_game and ready
      and not public._league_can_play(user_id, rm.league_week, rm.game);
  else
    update public.room_seats set ready = false
    where room_id = p_room and user_id is not null and not left_game and ready
      and coalesce(public._balance(user_id, rm.game), 0) < rm.base_unit * 50;
  end if;
  if found then
    update public.game_rooms set updated_at = now() where id = p_room;
    return null;
  end if;
  select count(*), count(*) filter (where not ready) into humans, not_ready
  from public.room_seats where room_id = p_room and user_id is not null and not left_game;
  if humans = 0 or not_ready > 0 then return null; end if;
  -- (ai_bankroll) AI 자리: 돈이 한 판에 모자라거나 아직 정하지 않았으면 랭킹 사람으로 새로 앉힌다 (리그 · 룰렛 방은 그대로)
  if rm.league_week is null and rm.game <> 'roulette' then
    update public.room_seats set ai_stack = null
    where room_id = p_room and user_id is null and (ai_stack is null or ai_stack < public._ai_min(rm.game, rm.base_unit)
      or ai_user in (select coalesce(x.user_id, x.pending_user_id) from public.room_seats x
                     where x.room_id = p_room and coalesce(x.user_id, x.pending_user_id) is not null));
  end if;
  -- (046) round_started_at: cron_tick 이 막 시작한 판을 멈춘 방으로 보지 않게
  update public.game_rooms set status = 'playing', round_no = round_no + 1, updated_at = now(), round_started_at = now()
  where id = p_room returning round_no into rm.round_no;
  return rm.round_no;
end $$;
revoke all on function public.begin_round(uuid) from public, anon, authenticated;
grant execute on function public.begin_round(uuid) to service_role;

-- apply_round_result: 125_review_1130.sql 그대로 + 리그 방은 _league_apply (지갑 · 시아코인은 건드리지 않는다)
create or replace function public.apply_round_result(p_room uuid, p_round int, p_deltas jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; s public.room_seats; d bigint; cur text; bal bigint; applied bigint; n int; played boolean;
  pool boolean; short numeric := 0; won numeric := 0;
begin
  select * into rm from public.game_rooms where id = p_room for update;
  if not found then return false; end if;
  insert into public.game_results (room_id, round_no, game, deltas) values (p_room, p_round, rm.game, p_deltas)
  on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then return false; end if;
  -- 주간리그 방: 리그 칩 · 판 수만
  if rm.league_week is not null then
    return public._league_apply(p_room, p_round, p_deltas);
  end if;
  cur := case when rm.game = 'matgo' then 'nyang' else 'chips' end;
  pool := rm.game in ('poker', 'holdem');
  -- 취소된 판(아무 돈도 오가지 않음)은 코인을 주지 않는다
  select exists (select 1 from jsonb_each_text(coalesce(p_deltas, '{}'::jsonb)) x where x.value::numeric <> 0) into played;
  -- (118) 블랙잭은 건 자리만 deltas 에 있다: 모두 무승부여도 한 판
  -- 125: 맞고는 판이 끝나야만 정산되므로 deltas 가 모두 0인 나가리도 한 판
  if rm.game = 'matgo' and not played then
    played := exists (select 1 from jsonb_object_keys(coalesce(p_deltas, '{}'::jsonb)));
  end if;
  if rm.game = 'blackjack' and not played then
    played := exists (select 1 from jsonb_object_keys(coalesce(p_deltas, '{}'::jsonb)));
  end if;
  -- (119) 포커·홀덤: 팟을 똑같이 나눈 판도 한 판. 취소된 판은 참가자 2명 미만이라 deltas 키가 1개 이하
  if pool and not played then
    played := (select count(*) from jsonb_object_keys(coalesce(p_deltas, '{}'::jsonb))) >= 2;
  end if;

  -- (118) 포커·홀덤: 진 사람 잔액이 모자란 만큼 이긴 몫을 덜 준다 (칩이 생기지 않게)
  if pool then
    for s in select * from public.room_seats where room_id = p_room and user_id is not null order by user_id loop
      d := coalesce((p_deltas ->> s.seat_no::text)::bigint, 0);
      if d >= 0 then continue; end if;
      perform public._ensure_wallet(s.user_id);
      select chips into bal from public.wallets where user_id = s.user_id for update;
      if -d > greatest(bal, 0) then short := short + (-d - greatest(bal, 0)); end if;
    end loop;
    -- (119) 덜 대상은 사람 자리의 이긴 몫 (+ ai_bankroll: 방에 이어 가는 AI 자리의 이긴 몫)
    select coalesce(sum(greatest(coalesce((p_deltas ->> rs.seat_no::text)::numeric, 0), 0)), 0) into won
      from public.room_seats rs where rs.room_id = p_room and (rs.user_id is not null or rs.ai_stack is not null);  -- (ai_bankroll) 방에 이어 가는 AI 돈도 같은 비율로 덜기
  end if;

  for s in select * from public.room_seats where room_id = p_room and user_id is not null loop
    if played and rm.game <> 'roulette' and not s.left_game and p_deltas ? s.seat_no::text then
      perform public._grant_sia_coin(s.user_id, rm.game, p_room || ':' || p_round);
    end if;
    d := coalesce((p_deltas ->> s.seat_no::text)::bigint, 0);
    if pool and short > 0 and won > 0 and d > 0 then
      d := d - least(d, ceil(short * d / won)::bigint);
    end if;
    if d = 0 then continue; end if;
    perform public._ensure_wallet(s.user_id);
    select case when cur = 'nyang' then nyang else chips end into bal from public.wallets where user_id = s.user_id for update;
    applied := greatest(d, -bal);
    if cur = 'nyang' then update public.wallets set nyang = nyang + applied where user_id = s.user_id;
    else update public.wallets set chips = chips + applied where user_id = s.user_id; end if;
    insert into public.wallet_logs (user_id, currency, amount, reason, game_id)
    values (s.user_id, cur, applied, 'game', rm.game || ':' || p_room || ':' || p_round);
  end loop;
  -- (ai_bankroll) AI 자리의 돈: 판 결과만큼 바꿔 방을 나갈 때까지 이어 간다 (누구의 지갑도 아니다). 포커 · 홀덤에서 진 사람
  -- 지갑이 모자랐으면 이긴 AI 몫도 사람과 같은 비율로 던다. 오링난 자리(_ai_min 미만)는 다음 판 시작(begin_round) 때 바꾼다
  -- (결과를 보여 주는 동안 이름 · 돈이 바뀌지 않게)
  if rm.game <> 'roulette' then
    update public.room_seats rs set ai_stack = greatest(0, rs.ai_stack + x.gain)
    from (select y.sn, y.dv - case when pool and short > 0 and won > 0 and y.dv > 0 then least(y.dv, ceil(short * y.dv / won)::bigint) else 0 end as gain
          from (select a.seat_no as sn, coalesce((p_deltas ->> a.seat_no::text)::bigint, 0) as dv
                from public.room_seats a where a.room_id = p_room and a.user_id is null and a.ai_stack is not null and p_deltas ? a.seat_no::text) y) x
    where rs.room_id = p_room and rs.seat_no = x.sn;
  end if;
  return true;
end $$;
revoke all on function public.apply_round_result(uuid, int, jsonb) from public, anon, authenticated;
grant execute on function public.apply_round_result(uuid, int, jsonb) to service_role;
