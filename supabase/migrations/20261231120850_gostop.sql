-- 시아고스톱 (3명, 냥): 카드 게임 방 · 지갑 함수가 맞고('matgo') 말고 'gostop' 도 알게 한다.
-- 맞고와 같은 냥 지갑을 쓰고, 입장 기준(기본 단위 × 50) · 무료 충전 · 판당 해피코인(하루 100개 · 15초 간격, 모든 게임 합계)도 기존 규칙 그대로다.
-- 게임마다 갈리던 두 가지(여닫는 스위치 · 쓰는 돈)는 아래 두 함수 한 곳에만 둔다. 함수 본문은 적어 둔 최신 정의 그대로이고 그 갈래만 바꿨다.

alter table public.game_rooms drop constraint if exists game_rooms_game_check;
alter table public.game_rooms add constraint game_rooms_game_check check (game in ('matgo', 'gostop', 'poker', 'blackjack', 'holdem', 'roulette'));

create or replace function public._card_open_id(p_game text) returns text
language sql immutable set search_path = public as $$
  select case when p_game in ('matgo', 'gostop') then p_game else 'casino' end
$$;
revoke all on function public._card_open_id(text) from public, anon, authenticated;

create or replace function public._card_currency(p_game text) returns text
language sql immutable set search_path = public as $$
  select case when p_game in ('matgo', 'gostop') then 'nyang' else 'chips' end
$$;
revoke all on function public._card_currency(text) from public, anon, authenticated;

create or replace function public._seat_count(p_game text) returns int language sql immutable as $$
  select case p_game when 'matgo' then 2 when 'gostop' then 3 when 'roulette' then 8 else 4 end
$$;

-- 고스톱의 가장 작은 승리는 3점, 독박이면 한 사람이 두 사람 몫(6점)을 낸다
create or replace function public._ai_min(p_game text, p_base int) returns bigint
language sql immutable set search_path = public as $$
  select (case p_game when 'holdem' then 2 when 'matgo' then 7 when 'gostop' then 6 else 1 end)::bigint * greatest(p_base, 1);
$$;
revoke all on function public._ai_min(text, int) from public, anon, authenticated;

-- _balance: 018_rooms.sql 그대로 + 고스톱
create or replace function public._balance(p_user uuid, p_game text) returns bigint
language sql stable security definer set search_path = public as $$
  select case when public._card_currency(p_game) = 'nyang' then w.nyang else w.chips end from public.wallets w where w.user_id = p_user
$$;
revoke all on function public._balance(uuid, text) from public, anon, authenticated;

-- _card_create_room_unchecked: 026_roulette.sql 그대로 + 고스톱
create or replace function public._card_create_room_unchecked(p_game text, p_name text, p_password text, p_base_unit int, p_avatar text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := auth.uid(); nick text; rid uuid; i int; av text;
begin
  if uid is null then raise exception 'need login'; end if;
  perform pg_advisory_xact_lock(hashtext('sia-user:' || uid::text));
  select nickname into nick from public.profiles where id = uid;
  if nick is null then raise exception 'need login'; end if;
  if p_game not in ('matgo', 'gostop', 'poker', 'blackjack', 'holdem', 'roulette') then raise exception 'bad game'; end if;
  if p_base_unit not in (100, 500, 1000) then raise exception 'bad unit'; end if;
  if not (p_avatar = any(public._zodiac())) then raise exception 'bad avatar'; end if;
  if char_length(coalesce(p_password, '')) > 20 then raise exception 'bad password'; end if;
  p_name := trim(coalesce(p_name, ''));
  if p_name = '' then p_name := nick || '의 방'; end if;
  p_name := left(p_name, 20);
  perform public._ensure_wallet(uid);
  if coalesce(public._balance(uid, p_game), 0) < p_base_unit * 50 then raise exception 'not enough money'; end if;
  perform public._leave_all(uid);

  insert into public.game_rooms (game, name, has_password, base_unit, host_id)
  values (p_game, p_name, coalesce(p_password, '') <> '', p_base_unit, uid) returning id into rid;
  if coalesce(p_password, '') <> '' then
    insert into public.room_secrets (room_id, password_hash) values (rid, crypt(p_password, gen_salt('bf', 8)));
  end if;
  insert into public.room_seats (room_id, seat_no, user_id, nickname, avatar, ready)
  values (rid, 0, uid, nick, p_avatar, false);
  for i in 1 .. public._seat_count(p_game) - 1 loop
    av := public._free_animal(rid);
    -- 룰렛은 AI가 없다: 빈자리 (화면에서 숨긴다)
    insert into public.room_seats (room_id, seat_no, user_id, nickname, avatar, ready)
    values (rid, i, null, case when p_game = 'roulette' then '빈자리' else 'AI ' || public._zodiac_name(av) end, av, true);
  end loop;
  insert into public.game_states (room_id) values (rid);
  insert into public.game_decks (room_id) values (rid);
  return rid;
end $$;
revoke all on function public._card_create_room_unchecked(text, text, text, int, text) from public, anon, authenticated;

-- create_room: 189_require_open.sql 그대로 + 고스톱
create or replace function public.create_room(p_game text, p_name text, p_password text, p_base_unit int, p_avatar text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); st text;
begin
  perform public._require_open(public._card_open_id(p_game));
  if uid is null then raise exception 'need login'; end if;
  -- 안쪽 함수와 같은 잠금 (같은 사람의 입장·만들기가 겹치지 않게; 같은 트랜잭션에서 다시 잡아도 된다)
  perform pg_advisory_xact_lock(hashtext('sia-user:' || uid::text));
  -- (068) 검사 전에 내 자리가 있는 방을 잠근다: 검사와 _leave_all 사이에 판이 시작되지 않게
  perform public._card_lock_rooms(uid, null);
  st := public._card_busy_state(uid, null);
  if st = 'seated' then raise exception '다른 방에서 판이 진행 중이에요. 그 방으로 돌아가거나 판이 끝난 뒤 다시 해 주세요'; end if;
  if st = 'left' then raise exception '이전 판이 아직 끝나지 않았어요. 잠시 뒤 다시 해 주세요'; end if;
  return public._card_create_room_unchecked(p_game, p_name, p_password, p_base_unit, p_avatar);
end $$;
revoke all on function public.create_room(text, text, text, int, text) from public, anon, authenticated;
grant execute on function public.create_room(text, text, text, int, text) to authenticated;

-- join_room: 189_require_open.sql 그대로 + 고스톱
create or replace function public.join_room(p_room uuid, p_password text, p_avatar text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := auth.uid(); st text; sec text;
begin
  -- (189) 이미 이 방에 앉아 있거나 기다리는 자리면 묻지 않는다 (닫기 전에 시작한 판으로 돌아가기)
  if not exists (select 1 from public.room_seats where room_id = p_room
                 and ((user_id = auth.uid() and not left_game) or pending_user_id = auth.uid())) then
    perform public._require_open((select public._card_open_id(g.game) from public.game_rooms g where g.id = p_room));
  end if;
  if uid is null then raise exception 'need login'; end if;
  perform pg_advisory_xact_lock(hashtext('sia-user:' || uid::text));
  -- (069) 비밀번호 확인은 방을 잠그기 전에 (틀린 비밀번호 연타로 방이 막히지 않게). 이미 이 방에 있으면 묻지 않는다
  if not exists (select 1 from public.room_seats where room_id = p_room
                 and ((user_id = uid and not left_game) or pending_user_id = uid)) then
    select password_hash into sec from public.room_secrets where room_id = p_room;
    if sec is not null and (coalesce(p_password, '') = '' or sec <> crypt(p_password, sec)) then
      perform pg_sleep(0.3);
      raise exception 'wrong password';
    end if;
  end if;
  -- (068) 검사 전에 내 자리가 있는 방과 들어갈 방을 잠근다 (안쪽 함수가 다시 잡아도 된다)
  perform public._card_lock_rooms(uid, p_room);
  st := public._card_busy_state(uid, p_room);
  if st = 'seated' then raise exception '다른 방에서 판이 진행 중이에요. 그 방으로 돌아가거나 판이 끝난 뒤 들어와 주세요'; end if;
  if st = 'left' then raise exception '이전 판이 아직 끝나지 않았어요. 잠시 뒤 다시 들어와 주세요'; end if;
  return public._card_join_room_unchecked(p_room, p_password, p_avatar);
end $$;
revoke all on function public.join_room(uuid, text, text) from public, anon, authenticated;
grant execute on function public.join_room(uuid, text, text) to authenticated;

-- _room_seats_ai: 20261213040548_ai_bankroll.sql 그대로 + 고스톱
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

  select w.user_id, p.nickname, (case when public._card_currency(rm.game) = 'nyang' then w.nyang else w.chips end)::bigint as amount into pick
  from public.wallets w join public.rank_profiles p on p.id = w.user_id
  where (case when public._card_currency(rm.game) = 'nyang' then w.nyang else w.chips end) >= rm.base_unit::bigint * 50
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
    select coalesce(max(case when public._card_currency(rm.game) = 'nyang' then w.nyang else w.chips end), 0) into top
    from public.room_seats s join public.wallets w on w.user_id = s.user_id
    where s.room_id = new.room_id and s.seat_no <> new.seat_no and not s.left_game;
    new.ai_user := null;
    new.ai_stack := greatest(rm.base_unit::bigint * 200, coalesce(top, 0));
    new.nickname := 'AI ' || public._zodiac_name(new.avatar);
  end if;
  return new;
end $$;
revoke all on function public._room_seats_ai() from public, anon, authenticated;

-- begin_round: 20261213040548_ai_bankroll.sql 그대로 + 고스톱
create or replace function public.begin_round(p_room uuid) returns int
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; humans int; not_ready int;
begin
  select * into rm from public.game_rooms where id = p_room for update;
  if not found or rm.status <> 'waiting' then return null; end if;
  -- (189) 닫힌 게임
  if public._game_closed(public._card_open_id(rm.game))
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

-- apply_round_result: 20261213040548_ai_bankroll.sql 그대로 + 고스톱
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
  cur := public._card_currency(rm.game);
  pool := rm.game in ('poker', 'holdem');
  -- 취소된 판(아무 돈도 오가지 않음)은 코인을 주지 않는다
  select exists (select 1 from jsonb_each_text(coalesce(p_deltas, '{}'::jsonb)) x where x.value::numeric <> 0) into played;
  -- (118) 블랙잭은 건 자리만 deltas 에 있다: 모두 무승부여도 한 판
  -- 125: 맞고는 판이 끝나야만 정산되므로 deltas 가 모두 0인 나가리도 한 판
  if rm.game in ('matgo', 'gostop') and not played then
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

-- refill: 20261223080043_refill_5_per_day.sql 그대로 + 고스톱
create or replace function public.refill(p_currency text, p_min_required bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w public.wallets; today date := public._kst_today(); bal bigint; used int; added bigint := 30000; need bigint;
  admin boolean;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if p_currency not in ('chips', 'nyang') then raise exception 'bad currency'; end if;
  admin := exists (select 1 from public.profiles where id = auth.uid() and is_admin);
  select r.base_unit * 50 into need from public.room_seats s join public.game_rooms r on r.id = s.room_id
  where s.user_id = auth.uid() and not s.left_game
    and (public._card_currency(r.game)) = p_currency
  limit 1;
  need := coalesce(need, 5000);
  perform public._ensure_wallet(auth.uid());
  select * into w from public.wallets where user_id = auth.uid() for update;
  if w.refill_date is distinct from today then
    update public.wallets set chips_refills_today = 0, nyang_refills_today = 0, refill_date = today
    where user_id = auth.uid() returning * into w;
  end if;
  bal := case when p_currency = 'chips' then w.chips else w.nyang end;
  used := case when p_currency = 'chips' then w.chips_refills_today else w.nyang_refills_today end;
  if bal >= need or bal >= 10000 then
    return public._wallet_json(w) || jsonb_build_object('ok', false, 'reason', 'enough');
  end if;
  if used >= 5 and not admin then
    return public._wallet_json(w) || jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  if p_currency = 'chips' then
    update public.wallets set chips = chips + added, chips_refills_today = chips_refills_today + 1 where user_id = auth.uid() returning * into w;
  else
    update public.wallets set nyang = nyang + added, nyang_refills_today = nyang_refills_today + 1 where user_id = auth.uid() returning * into w;
  end if;
  insert into public.wallet_logs (user_id, currency, amount, reason) values (auth.uid(), p_currency, added, 'refill');
  return public._wallet_json(w) || jsonb_build_object('ok', true, 'added', added);
end $$;
revoke all on function public.refill(text, bigint) from public, anon, authenticated;
grant execute on function public.refill(text, bigint) to authenticated;

-- 카드 페이지(cards/)에 바로 보이게 연다 (맞고 · 카지노와 같다. 관리자가 로비에서 닫을 수 있다)
insert into public.app_settings (key, value) values ('game_open:gostop', 'true'::jsonb)
on conflict (key) do nothing;
