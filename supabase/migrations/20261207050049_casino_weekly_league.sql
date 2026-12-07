-- 카지노 주간리그 (로비 배너 — shared/league.js, 판은 맞고·카지노 공용 방 · game-action Runner)
--
-- 규칙 (주인이 정함, 2026-12-07)
--   · 한 주 = 월요일 00:00 ~ 일요일 24:00 (한국 시간). 주마다 종목 하나: 포커 → 홀덤 → 블랙잭 차례로.
--     기준 주 2026-12-07(월) = 포커. (기준 주부터 센 주 번호) mod 3. 관리자가 끄거나 이번 주 종목을 바꿀 수 있다
--     (set_league_game: 'auto' | 'off' 는 app_settings 'league_game' 에 두고, 종목을 고르면 그 주(league_weeks)에만 — 판이 시작되기 전까지).
--   · 참가하면 리그 전용 칩 10,000 (지갑 칩과 별개 — 지갑 칩은 늘지도 줄지도 않는다). 최대 10판.
--     리그 칩이 한 판에 필요한 칩(_league_min_chips: 포커 · 블랙잭 100, 홀덤 빅 블라인드 200) 아래로 떨어지면 그 주 리그 끝 (충전 없음).
--   · 순위 = 남은 리그 칩 많은 순 → 판 수 적은 순 → 지금 칩에 먼저 도달한 순(reached_at) → user_id. 한 판 이상 한 사람만.
--   · 월요일 00:15 KST (pg_cron 'sia-league-weekly', 일요일 15:15 UTC — 'sia-daily-top' 00:10 과 겹치지 않게) 지난주 정산:
--     관리자를 뺀 순위를 league_entries.final_place 에 적고 1 · 2 · 3등에게 시아코인 200 · 100 · 50 (wallets.sia_coins 에 바로,
--     sia_coin_logs 에는 쓰지 않는다 — '게임 한 판' 으로 세지 않게). league_prizes (week, place) 기본 키 + league_weeks.settled_at 으로 한 번만.
--     받은 사람은 로비에서 league_notices() 로 한 번 본다.
--
-- 판 (리그 방)
--   · league_enter(game, avatar) 가 이번 주 종목의 '리그 방' 을 만든다: 나 + AI 3, 기본 단위 100, game_rooms.league_week = 그 주.
--     남이 들어오지 못하게 아무도 모르는 비밀번호를 걸고 (join_room 은 이미 앉은 사람만 그냥 들인다) 방 목록에서는 화면이 뺀다.
--   · 엔진에 넘기는 내 칩(stack)은 Runner 가 league_entries.chips 에서 읽는다 (_shared/store.ts leagueStacks).
--   · 정산(apply_round_result)은 리그 방이면 지갑 대신 리그 칩에 더하고 판 수 +1 (판 도중 나간 판 · 걸지 않고 쉰 판도 1판).
--     시아코인 판 보상(_grant_sia_coin)은 주지 않고 play_marks 에 '판을 끝냈다' 만 남긴다 (_mark_play) →
--     주말 이벤트(weekend_event)의 '카지노 한 판' 판정은 그대로 된다. my_play_counts · 업적 '끝낸 판 수' 에는 들어가지 않는다.
--   · 판 시작(begin_round)은 리그 방이면 지갑 대신 '이번 주 · 이번 종목 · 정산 전 · 10판 전 · 칩이 한 판에 필요한 만큼' 을 본다.
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   begin_round(uuid)                       ← 189_require_open.sql
--   apply_round_result(uuid, int, jsonb)    ← 125_review_1130.sql
--   _ach_defs()                             ← 20261207023636_achievements_profile_shop.sql
--   _ach_stats(uuid)                        ← 20261207045257_block_daily_missions.sql
--   _ach_active_since(uuid, timestamptz)    ← 20261207025351_weekend_ach_checks.sql

-- ---------- 1. 표 ----------

alter table public.game_rooms add column if not exists league_week date;
create index if not exists game_rooms_league_idx on public.game_rooms (league_week) where league_week is not null;

create table if not exists public.league_weeks (
  week date primary key check (extract(isodow from week) = 1),
  game text not null check (game in ('poker', 'holdem', 'blackjack')),
  picked_by text not null default 'auto' check (picked_by in ('auto', 'admin')),
  settled_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.league_weeks enable row level security;
revoke all on public.league_weeks from anon, authenticated;

create table if not exists public.league_entries (
  week date not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  game text not null,
  chips bigint not null,
  plays int not null default 0,
  joined_at timestamptz not null default now(),
  -- 지금 칩 수에 도달한 때 (칩이 바뀐 판이 끝난 때. 같은 칩·같은 판 수면 먼저 도달한 사람이 위)
  reached_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  final_place int,
  primary key (week, user_id)
);
create index if not exists league_entries_rank_idx on public.league_entries (week, chips desc, plays, reached_at);
alter table public.league_entries enable row level security;
revoke all on public.league_entries from anon, authenticated;

create table if not exists public.league_prizes (
  week date not null,
  place int not null check (place between 1 and 3),
  user_id uuid not null references public.profiles(id) on delete cascade,
  game text not null,
  chips bigint not null,
  plays int not null,
  coins int not null,
  created_at timestamptz not null default now(),
  seen_at timestamptz,
  primary key (week, place),
  unique (week, user_id)
);
create index if not exists league_prizes_user_idx on public.league_prizes (user_id, created_at desc);
alter table public.league_prizes enable row level security;
revoke all on public.league_prizes from anon, authenticated;

insert into public.app_settings (key, value) values ('league_game', '"auto"'::jsonb) on conflict (key) do nothing;

-- ---------- 2. 도우미 ----------

-- 정해진 값 (shared/league.js 와 같다)
create or replace function public._league_const(p_key text) returns int
language sql immutable as $$
  select case p_key when 'start_chips' then 10000 when 'max_plays' then 10 when 'base_unit' then 100 end
$$;
revoke all on function public._league_const(text) from public, anon, authenticated;

-- 한 판에 필요한 최소 리그 칩 (이보다 적으면 그 주 리그 끝): 포커 앤티 · 블랙잭 최소 베팅 = 기본 단위, 홀덤 빅 블라인드 = 기본 단위 × 2
-- (엔진이 이보다 적은 사람 자리를 판에서 빼므로 판 수만 줄어드는 판이 생기지 않게)
create or replace function public._league_min_chips(p_game text) returns int
language sql immutable as $$ select case when p_game = 'holdem' then 200 else 100 end $$;
revoke all on function public._league_min_chips(text) from public, anon, authenticated;

-- 등수별 상금 (1 · 2 · 3등)
create or replace function public._league_prize(p_place int) returns int
language sql immutable as $$ select case p_place when 1 then 200 when 2 then 100 when 3 then 50 else 0 end $$;
revoke all on function public._league_prize(int) from public, anon, authenticated;

-- 그날이 속한 주의 월요일
create or replace function public._league_week(p_day date) returns date
language sql immutable as $$ select p_day - (extract(isodow from p_day)::int - 1) $$;
revoke all on function public._league_week(date) from public, anon, authenticated;

-- 자동 차례 종목: 기준 주 2026-12-07 = 포커, 다음 주 홀덤, 그다음 블랙잭, 다시 포커
create or replace function public._league_auto_game(p_week date) returns text
language sql immutable as $$
  select (array['poker', 'holdem', 'blackjack'])[((((p_week - date '2026-12-07') / 7) % 3 + 3) % 3) + 1]
$$;
revoke all on function public._league_auto_game(date) from public, anon, authenticated;

-- 이번 주 (week) 와 종목 (game — 꺼져 있으면 null). 이번 주 줄(league_weeks)이 없으면 처음 부를 때 자동 차례로 적는다.
-- 관리자가 고른 종목은 set_league_game 이 그 주 줄에만 적는다 (다음 주는 다시 자동 차례)
create or replace function public._league_now(out week date, out game text)
language plpgsql security definer set search_path = public as $$
begin
  week := public._league_week(public._kst_today());
  if not exists (select 1 from public.league_weeks w where w.week = _league_now.week) then
    insert into public.league_weeks (week, game, picked_by) values (week, public._league_auto_game(week), 'auto')
    on conflict on constraint league_weeks_pkey do nothing;
  end if;
  if coalesce((select value #>> '{}' from public.app_settings where key = 'league_game'), 'auto') = 'off' then
    game := null;
    return;
  end if;
  select w.game into game from public.league_weeks w where w.week = _league_now.week;
end $$;
revoke all on function public._league_now() from public, anon, authenticated;

-- 이 사람이 지금 이 리그 방에서 한 판을 시작할 수 있나 (이번 주 · 이번 종목 · 정산 전 · 10판 전 · 칩이 _league_min_chips 이상)
create or replace function public._league_can_play(p_user uuid, p_week date, p_game text) returns boolean
language plpgsql security definer set search_path = public as $$
declare cur record;
begin
  select * into cur from public._league_now();
  if cur.game is null or cur.week is distinct from p_week or cur.game is distinct from p_game then return false; end if;
  if exists (select 1 from public.league_weeks w where w.week = p_week and w.settled_at is not null) then return false; end if;
  return exists (select 1 from public.league_entries e where e.week = p_week and e.user_id = p_user
    and e.plays < public._league_const('max_plays') and e.chips >= public._league_min_chips(p_game));
end $$;
revoke all on function public._league_can_play(uuid, date, text) from public, anon, authenticated;

-- 판 정산: 리그 방 (apply_round_result 가 game_results 에 판을 적은 뒤 부른다 — 같은 판은 한 번만)
create or replace function public._league_apply(p_room uuid, p_round int, p_deltas jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare rm public.game_rooms; s public.room_seats; e public.league_entries; d bigint; applied bigint;
begin
  select * into rm from public.game_rooms where id = p_room;
  if not found or rm.league_week is null then return false; end if;
  -- 정산(_league_settle)과 겹치지 않게 그 주마다 한 줄로 세운다 (잠금 순서: 이 잠금 → 지갑 → 리그 줄, 정산도 이 잠금 → 지갑)
  perform pg_advisory_xact_lock(hashtext('league:' || rm.league_week::text));
  -- 정산이 끝난 주의 판은 반영하지 않는다 (일요일 밤에 시작해 정산 뒤에 끝난 판)
  if exists (select 1 from public.league_weeks where week = rm.league_week and settled_at is not null) then return true; end if;
  for s in select * from public.room_seats where room_id = p_room and user_id is not null order by user_id loop
    perform public._ensure_wallet(s.user_id);
    perform 1 from public.wallets where user_id = s.user_id for update;
    select * into e from public.league_entries where week = rm.league_week and user_id = s.user_id for update;
    if not found then continue; end if;
    d := coalesce((p_deltas ->> s.seat_no::text)::bigint, 0);
    applied := greatest(d, -e.chips);
    update public.league_entries set
      chips = chips + applied,
      plays = plays + 1,
      reached_at = case when applied <> 0 then now() else reached_at end,
      updated_at = now()
    where week = e.week and user_id = e.user_id;
    -- 시아코인 판 보상 대신 '판을 끝냈다' 만 (주말 이벤트 판정)
    perform public._mark_play(s.user_id, rm.game, 'league:' || p_room || ':' || p_round);
  end loop;
  return true;
end $$;
revoke all on function public._league_apply(uuid, int, jsonb) from public, anon, authenticated;

-- ---------- 3. 판 시작 · 정산 (공용 함수에 리그 방 갈래만 더했다) ----------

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
    -- (119) 덜 대상은 사람 자리의 이긴 몫만 (AI 몫은 지갑에 들어가지 않는다)
    select coalesce(sum(greatest(coalesce((p_deltas ->> rs.seat_no::text)::numeric, 0), 0)), 0) into won
      from public.room_seats rs where rs.room_id = p_room and rs.user_id is not null;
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
  return true;
end $$;
revoke all on function public.apply_round_result(uuid, int, jsonb) from public, anon, authenticated;
grant execute on function public.apply_round_result(uuid, int, jsonb) to service_role;

-- ---------- 4. 참가 (리그 방 만들기) ----------

-- 이번 주 리그 방에 들어간다 → 방 id. p_game: 화면의 종목 (이번 주 종목과 다르면 'league game')
-- 이미 앉아 있는 이번 주 리그 방이 있으면 그 방. 처음이면 리그 칩 10,000 으로 참가한다.
-- 오류: 'league closed'(꺼짐) · 'league game'(이번 주 종목이 아님) · 'league over'(10판 · 칩 부족 · 정산 끝) · 카드 방 바쁨 문구
create or replace function public.league_enter(p_game text, p_avatar text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := auth.uid(); nick text; cur record; e public.league_entries; rid uuid; st text; i int; av text;
begin
  perform public._require_open('casino');
  if uid is null then raise exception 'need login'; end if;
  select nickname into nick from public.profiles where id = uid;
  if nick is null then raise exception 'need login'; end if;
  if not (p_avatar = any(public._zodiac())) then raise exception 'bad avatar'; end if;
  -- create_room 과 같은 잠금 (같은 사람의 입장 · 만들기가 겹치지 않게)
  perform pg_advisory_xact_lock(hashtext('sia-user:' || uid::text));
  select * into cur from public._league_now();
  if cur.game is null then raise exception 'league closed'; end if;
  if p_game is distinct from cur.game then raise exception 'league game'; end if;
  if exists (select 1 from public.league_weeks where week = cur.week and settled_at is not null) then raise exception 'league over'; end if;
  -- 이미 앉아 있는 이번 주 리그 방 (판 도중 다른 화면으로 나왔다가 돌아오기)
  select s.room_id into rid from public.room_seats s join public.game_rooms r on r.id = s.room_id
    where s.user_id = uid and not s.left_game and r.league_week = cur.week and r.game = cur.game
    order by r.created_at desc limit 1;
  if rid is not null then return rid; end if;
  insert into public.league_entries (week, user_id, game, chips) values (cur.week, uid, cur.game, public._league_const('start_chips'))
  on conflict (week, user_id) do nothing;
  select * into e from public.league_entries where week = cur.week and user_id = uid;
  if e.plays >= public._league_const('max_plays') or e.chips < public._league_min_chips(cur.game) then raise exception 'league over'; end if;
  -- create_room(068 · 189) 과 같은 바쁨 검사
  perform public._card_lock_rooms(uid, null);
  st := public._card_busy_state(uid, null);
  if st = 'seated' then raise exception '다른 방에서 판이 진행 중이에요. 그 방으로 돌아가거나 판이 끝난 뒤 다시 해 주세요'; end if;
  if st = 'left' then raise exception '이전 판이 아직 끝나지 않았어요. 잠시 뒤 다시 해 주세요'; end if;
  perform public._ensure_wallet(uid);
  perform public._leave_all(uid);

  insert into public.game_rooms (game, name, has_password, base_unit, host_id, league_week)
  values (cur.game, left('🏆 ' || nick || ' 리그', 20), true, public._league_const('base_unit'), uid, cur.week) returning id into rid;
  -- 아무도 모르는 비밀번호: 다른 사람은 들어올 수 없다 (나는 이미 앉아 있어 묻지 않는다)
  insert into public.room_secrets (room_id, password_hash) values (rid, crypt(gen_random_uuid()::text, gen_salt('bf', 8)));
  insert into public.room_seats (room_id, seat_no, user_id, nickname, avatar, ready)
  values (rid, 0, uid, nick, p_avatar, false);
  for i in 1 .. public._seat_count(cur.game) - 1 loop
    av := public._free_animal(rid);
    insert into public.room_seats (room_id, seat_no, user_id, nickname, avatar, ready)
    values (rid, i, null, 'AI ' || public._zodiac_name(av), av, true);
  end loop;
  insert into public.game_states (room_id) values (rid);
  insert into public.game_decks (room_id) values (rid);
  return rid;
end $$;
revoke all on function public.league_enter(text, text) from public, anon;
grant execute on function public.league_enter(text, text) to authenticated;

-- ---------- 5. 화면용 ----------

-- 이번 주 리그 (로비 배너 · 리그 방) → { active, off, week, game, endsAt, startChips, maxPlays, baseUnit, prizes, participants, settled,
--   me: { joined, chips, plays, over, place } | null }
create or replace function public.league_status() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); cur record; e public.league_entries; n int; place int; settled boolean;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into cur from public._league_now();
  if cur.game is null then
    return jsonb_build_object('active', false, 'off', true, 'week', to_char(cur.week, 'YYYY-MM-DD'));
  end if;
  settled := exists (select 1 from public.league_weeks where week = cur.week and settled_at is not null);
  -- 순위 · 참가자 수는 정산과 같이 관리자를 뺀다 (관리자 자신은 순위 없음)
  select count(*) into n from public.league_entries x join public.profiles p on p.id = x.user_id
    where x.week = cur.week and x.plays > 0 and not p.is_admin;
  select * into e from public.league_entries where week = cur.week and user_id = me;
  if found and e.plays > 0 and not exists (select 1 from public.profiles where id = me and is_admin) then
    select count(*) + 1 into place from public.league_entries x join public.profiles p on p.id = x.user_id
      where x.week = cur.week and x.plays > 0 and not p.is_admin
      and (x.chips > e.chips or (x.chips = e.chips and (x.plays < e.plays or (x.plays = e.plays
        and (x.reached_at < e.reached_at or (x.reached_at = e.reached_at and x.user_id < e.user_id))))));
  end if;
  return jsonb_build_object('active', true, 'week', to_char(cur.week, 'YYYY-MM-DD'), 'game', cur.game,
    'endsAt', (cur.week + 7)::timestamp at time zone 'Asia/Seoul',
    'startChips', public._league_const('start_chips'), 'maxPlays', public._league_const('max_plays'),
    'baseUnit', public._league_const('base_unit'),
    'prizes', jsonb_build_array(public._league_prize(1), public._league_prize(2), public._league_prize(3)),
    'participants', n, 'settled', settled, 'open', public._weekend_open('casino'),
    'me', case when e.user_id is null then null else jsonb_build_object(
      'joined', true, 'chips', e.chips, 'plays', e.plays, 'place', place,
      'over', e.plays >= public._league_const('max_plays') or e.chips < public._league_min_chips(cur.game) or settled) end);
end $$;
revoke all on function public.league_status() from public, anon;
grant execute on function public.league_status() to authenticated;

-- 랭킹 '주간리그' 보드: 이번 주 순위 (한 판 이상, 관리자 빼고, 상위 100) + 내 줄 + 지난 주(정산한 가장 최근 주) 1~3등
-- → { week, game, endsAt, total, rows: [{ place, user_id, nickname, chips, plays }], mine, last: { week, game, top: [...] } | null }
create or replace function public.league_board() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); wk date := public._league_week(public._kst_today()); g text; v_rows jsonb; v_mine jsonb; v_total int; lw date; v_last jsonb;
begin
  if me is null then raise exception 'need login'; end if;
  select w.game into g from public.league_weeks w where w.week = wk;
  with r as (
    select e.user_id, p.nickname, e.chips, e.plays,
      row_number() over (order by e.chips desc, e.plays, e.reached_at, e.user_id) as place
    from public.league_entries e join public.profiles p on p.id = e.user_id
    where e.week = wk and e.plays > 0 and not p.is_admin  -- 정산(_league_settle)과 같이 관리자는 순위에서 뺀다
  )
  select coalesce(jsonb_agg(jsonb_build_object('place', place, 'user_id', user_id, 'nickname', nickname, 'chips', chips, 'plays', plays)
      order by place) filter (where place <= 100), '[]'::jsonb),
    (jsonb_agg(jsonb_build_object('place', place, 'user_id', user_id, 'nickname', nickname, 'chips', chips, 'plays', plays))
      filter (where user_id = me)) -> 0,
    count(*)
  into v_rows, v_mine, v_total from r;
  select max(week) into lw from public.league_prizes where week < wk;
  if lw is not null then
    select jsonb_build_object('week', to_char(lw, 'YYYY-MM-DD'), 'game', min(x.game),
      'top', jsonb_agg(jsonb_build_object('place', x.place, 'nickname', p.nickname, 'chips', x.chips, 'plays', x.plays, 'coins', x.coins) order by x.place))
    into v_last from public.league_prizes x join public.profiles p on p.id = x.user_id where x.week = lw;
  end if;
  return jsonb_build_object('week', to_char(wk, 'YYYY-MM-DD'), 'game', g, 'endsAt', (wk + 7)::timestamp at time zone 'Asia/Seoul',
    'total', v_total, 'rows', v_rows, 'mine', v_mine, 'last', v_last);
end $$;
revoke all on function public.league_board() from public, anon;
grant execute on function public.league_board() to authenticated;

-- 로비: 아직 안 본 리그 상금 → [{ week, place, game, coins, chips }] (돌려준 줄은 본 것으로 적는다)
create or replace function public.league_notices() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); out jsonb;
begin
  if me is null then raise exception 'need login'; end if;
  with seen as (
    update public.league_prizes set seen_at = now()
    where user_id = me and seen_at is null and week >= public._league_week(public._kst_today()) - 35
    returning week, place, game, coins, chips
  )
  select coalesce(jsonb_agg(jsonb_build_object('week', to_char(week, 'YYYY-MM-DD'), 'place', place, 'game', game, 'coins', coins, 'chips', chips)
    order by week desc), '[]'::jsonb) into out from seen;
  return out;
end $$;
revoke all on function public.league_notices() from public, anon;
grant execute on function public.league_notices() to authenticated;

-- ---------- 6. 주 정산 ----------

-- 지난 주 하나 정산 (이번 주 이전만) → 상금을 준 수. 같은 주는 한 번만 (league_weeks.settled_at · league_prizes 기본 키)
create or replace function public._league_settle(p_week date) returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int; given int := 0; coins int;
begin
  if p_week is null or extract(isodow from p_week) <> 1 or p_week >= public._league_week(public._kst_today()) then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('league:' || p_week::text));
  if exists (select 1 from public.league_weeks where week = p_week and settled_at is not null) then return 0; end if;
  -- 참가자 현황 정리: 관리자를 뺀 최종 순위 (한 판 이상)
  update public.league_entries e set final_place = r2.place
  from (
    select x.user_id, row_number() over (order by x.chips desc, x.plays, x.reached_at, x.user_id) as place
    from public.league_entries x join public.profiles p on p.id = x.user_id
    where x.week = p_week and x.plays > 0 and not coalesce(p.is_admin, false)
  ) r2
  where e.week = p_week and e.user_id = r2.user_id;
  for r in select e.user_id, e.game, e.chips, e.plays, e.final_place from public.league_entries e
    where e.week = p_week and e.final_place between 1 and 3 order by e.final_place loop
    coins := public._league_prize(r.final_place);
    insert into public.league_prizes (week, place, user_id, game, chips, plays, coins)
    values (p_week, r.final_place, r.user_id, r.game, r.chips, r.plays, coins)
    on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then
      perform public._ensure_wallet(r.user_id);
      update public.wallets set sia_coins = sia_coins + coins where user_id = r.user_id;
      given := given + 1;
    end if;
  end loop;
  insert into public.league_weeks (week, game, picked_by, settled_at) values (p_week, public._league_auto_game(p_week), 'auto', now())
  on conflict on constraint league_weeks_pkey do update set settled_at = now();
  -- 다 끝난 주의 대기 중인 리그 방은 치운다 (판 중인 방은 판이 끝나면 정산 없이 대기로 → 다음 정리 때)
  delete from public.game_rooms where league_week is not null and league_week <= p_week and status = 'waiting';
  return given;
end $$;
revoke all on function public._league_settle(date) from public, anon, authenticated;

-- cron: 지난 3주 (한 번 빠져도 다음 주에 채운다)
create or replace function public._league_settle_due() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; i int; wk date := public._league_week(public._kst_today());
begin
  for i in reverse 3..1 loop
    n := n + public._league_settle(wk - 7 * i);
  end loop;
  return n;
end $$;
revoke all on function public._league_settle_due() from public, anon, authenticated;

-- 월요일 00:15 KST = 일요일 15:15 UTC ('sia-daily-top' 은 매일 15:10 UTC). 같은 이름이면 새 일정으로 바뀐다
select cron.schedule('sia-league-weekly', '15 15 * * 0', 'select public._league_settle_due()');

-- ---------- 7. 관리자 ----------

-- 'auto' | 'off' | 'poker' | 'holdem' | 'blackjack' → 저장한 값
--   app_settings 'league_game' 에는 'auto' | 'off' 만 둔다 (끄기는 끌 때까지 계속).
--   종목을 고르면 이번 주 줄(league_weeks)에만 적는다 — 다음 주는 다시 자동 차례. 'auto' 는 이번 주를 차례 종목으로 되돌린다.
--   누군가 이번 주 리그 판을 이미 했으면 종목은 바꿀 수 없다 ('league started': 칩 · 판 수가 다른 종목에 섞이지 않게).
--   참가만 하고 판을 안 한 사람은 새 종목으로 옮긴다.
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
revoke all on function public.set_league_game(text) from public, anon;
grant execute on function public.set_league_game(text) to authenticated;

-- 관리자 화면: 지금 값 ('off' | 이번 주에 고른 종목 | 'auto') · 이번 주 종목 · 자동 차례 (이번 주 · 다음 주) · 참가자 수 · 판을 시작했는지
create or replace function public.league_admin_info() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); wk date := public._league_week(public._kst_today());
begin
  if me is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = me and is_admin) then raise exception 'not admin'; end if;
  return jsonb_build_object(
    'setting', case when coalesce((select value #>> '{}' from public.app_settings where key = 'league_game'), 'auto') = 'off' then 'off'
      else coalesce((select game from public.league_weeks where week = wk and picked_by = 'admin'), 'auto') end,
    'started', exists (select 1 from public.league_entries where week = wk and plays > 0),
    'week', to_char(wk, 'YYYY-MM-DD'),
    'current', (select game from public.league_weeks where week = wk),
    'auto', public._league_auto_game(wk), 'next', public._league_auto_game(wk + 7),
    'participants', (select count(*) from public.league_entries where week = wk and plays > 0));
end $$;
revoke all on function public.league_admin_info() from public, anon;
grant execute on function public.league_admin_info() to authenticated;

-- ---------- 8. 업적 · 칭호 ----------

-- 20261207023636 의 목록에 주간리그 둘을 더했다 (카지노 게임 줄)
create or replace function public._ach_defs()
returns table (id text, game text, stat text, need int, ord int)
language sql immutable as $$
  values
    -- 사이트 공통
    ('days1', null, 'days', 1, 1), ('days7', null, 'days', 7, 2), ('days30', null, 'days', 30, 3), ('days100', null, 'days', 100, 4),
    ('streak7', null, 'streak', 7, 5),
    ('coins100', null, 'coins', 100, 6), ('coins1000', null, 'coins', 1000, 7),
    ('tried5', null, 'tried', 5, 8), ('tried10', null, 'tried', 10, 9), ('tried20', null, 'tried', 20, 10),
    ('plays100', null, 'plays', 100, 11), ('plays1000', null, 'plays', 1000, 12),
    ('first1', null, 'firsts', 1, 13), ('first3', null, 'firsts', 3, 14), ('first5', null, 'firsts', 5, 15),
    ('shop1', null, 'shop', 1, 16), ('shop5', null, 'shop', 5, 17),
    -- 게임
    ('tank_win1', 'tank', 'tank_wins', 1, 101), ('tank_win50', 'tank', 'tank_wins', 50, 102), ('target1000', 'tank', 'target_best', 1000, 103),
    ('matgo10', 'matgo', 'plays_matgo', 10, 111), ('matgo100', 'matgo', 'plays_matgo', 100, 112),
    ('casino10', 'casino', 'plays_casino', 10, 121), ('casino100', 'casino', 'plays_casino', 100, 122),
    ('league_win1', 'casino', 'league_wins', 1, 123), ('league_top3', 'casino', 'league_top3', 1, 124),
    ('race10', 'race', 'race_plays', 10, 131), ('race50', 'race', 'race_plays', 50, 132),
    ('volley1', 'volleyball', 'volley_wins', 1, 141), ('volley10', 'volleyball', 'volley_wins', 10, 142),
    ('surv1', 'survival', 'survival_maps', 1, 151), ('surv4', 'survival', 'survival_maps', 4, 152),
    ('defense1', 'defense', 'defense_cleared', 1, 161), ('defense20', 'defense', 'defense_cleared', 20, 162),
    ('charge1', 'charge', 'charge_cleared', 1, 171), ('charge10', 'charge', 'charge_cleared', 10, 172),
    ('finger1', 'finger', 'finger_cleared', 1, 181), ('finger12', 'finger', 'finger_cleared', 12, 182),
    ('twelve10', 'twelve', 'twelve_level', 10, 191), ('twelve30', 'twelve', 'twelve_level', 30, 192),
    ('tower10', 'tower', 'tower_floor', 10, 201), ('tower50', 'tower', 'tower_floor', 50, 202), ('tower100', 'tower', 'tower_floor', 100, 203),
    ('card1', 'card', 'card_clears', 1, 211), ('card5', 'card', 'card_mastery', 5, 212),
    ('pang10', 'pang', 'pang_cleared', 10, 221), ('pang100', 'pang', 'pang_cleared', 100, 222), ('pang200', 'pang', 'pang_cleared', 200, 223),
    ('ace10', 'ace', 'plays_ace', 10, 231), ('ace_rush', 'ace', 'ace_rush', 1, 232),
    ('block1000', 'block', 'block_best', 1000, 241), ('block10000', 'block', 'block_best', 10000, 242),
    ('swipe96', 'swipe', 'swipe_tile', 96, 251), ('swipe384', 'swipe', 'swipe_tile', 384, 252),
    ('fruit8', 'fruit', 'fruit_top', 8, 261), ('fruit11', 'fruit', 'fruit_top', 11, 262),
    ('box10', 'box', 'box_cleared', 10, 271), ('box100', 'box', 'box_cleared', 100, 272),
    ('traffic10', 'traffic', 'traffic_cleared', 10, 281), ('traffic100', 'traffic', 'traffic_cleared', 100, 282),
    ('wall1', 'wall', 'wall_wins', 1, 291), ('wall10', 'wall', 'wall_wins', 10, 292),
    ('walk10', 'walk', 'plays_walk', 10, 301), ('walk50', 'walk', 'plays_walk', 50, 302),
    ('bubble8', 'bubble', 'bubble_round', 8, 311), ('bubble48', 'bubble', 'bubble_round', 48, 312),
    ('war1', 'war', 'war_pvp', 1, 321), ('war_hard', 'war', 'war_hard', 1, 322),
    ('dungeon3', 'dungeon', 'dungeon_chapter', 3, 331), ('dungeon8', 'dungeon', 'dungeon_chapter', 8, 332),
    ('village10', 'village', 'village_level', 10, 341), ('village20', 'village', 'village_level', 20, 342),
    ('nyang7', 'nyang', 'nyang_days', 7, 351), ('nyang30', 'nyang', 'nyang_days', 30, 352),
    ('ov10', 'openvillage', 'plays_openvillage', 10, 361)
$$;
revoke all on function public._ach_defs() from public, anon, authenticated;

-- 20261207045257 (블록 하루 미션) 그대로 + 주간리그 (우승 · 입상 횟수, 받은 시아코인에 상금)
create or replace function public._ach_stats(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb := '{}'::jsonb;
  q record;
  v bigint;
begin
  -- 판 수: 시아코인을 받은 판 (sia_coin_logs, 115 my_play_counts 와 같은 표). 카지노는 네 게임을 합친다
  begin
    select s || coalesce(jsonb_object_agg('plays_' || g, n), '{}'::jsonb) into s
    from (select case when game in ('poker', 'holdem', 'blackjack', 'roulette') then 'casino' else game end as g, count(*)::bigint as n
          from public.sia_coin_logs where user_id = p_user group by 1) t;
  exception when others then raise warning '_ach_stats plays: %', sqlerrm;
  end;
  for q in
    select * from (values
      ('days', 'select count(*) from public.attendance_logs where user_id = $1'),
      ('streak', 'select max(streak) from public.attendance_logs where user_id = $1'),
      -- 받은 시아코인 = 판마다 받은 것 + 지갑에 바로 더한 보상 (출석 · 연속 보너스 attendance_logs.sia_bonus, 주말 이벤트, 오늘의 도전 1위, 블록 하루 미션, 주간리그 상금)
      ('coins', 'select coalesce((select sum(amount) from public.sia_coin_logs where user_id = $1), 0)
                + coalesce((select sum(sia_bonus) from public.attendance_logs where user_id = $1), 0)
                + coalesce((select sum(coins) from public.weekend_claims where user_id = $1), 0)
                + coalesce((select sum(coins) from public.daily_top_rewards where user_id = $1), 0)
                + coalesce((select sum(coins) from public.block_missions where user_id = $1), 0)
                + coalesce((select sum(coins) from public.league_prizes where user_id = $1), 0)'),
      ('plays', 'select count(*) from public.sia_coin_logs where user_id = $1'),
      ('tried', 'select count(*) from public.game_visits where user_id = $1 and visits > 0'),
      ('shop', 'select count(*) from public.user_cosmetics where user_id = $1'),
      ('tank_wins', 'select wins from public.player_points where user_id = $1'),
      ('target_best', 'select best from public.target_scores where user_id = $1'),
      ('race_plays', 'select plays from public.race_records where user_id = $1'),
      ('race_best_ms', 'select best_ms from public.race_records where user_id = $1'),
      ('volley_wins', 'select wins from public.volleyball_rankings where user_id = $1'),
      ('survival_maps', 'select count(distinct map_id) from public.survival_records where user_id = $1 and cleared'),
      ('defense_cleared', 'select cleared_stages from public.defense_profiles where user_id = $1'),
      ('defense_stars', 'select total_stars from public.defense_profiles where user_id = $1'),
      ('charge_cleared', 'select cleared_stages from public.charge_profiles where user_id = $1'),
      ('charge_stars', 'select total_stars from public.charge_profiles where user_id = $1'),
      ('finger_cleared', 'select cleared_stages from public.finger_profiles where user_id = $1'),
      ('finger_stars', 'select total_stars from public.finger_profiles where user_id = $1'),
      ('twelve_level', 'select max(level) from public.twelve_profiles where user_id = $1'),
      ('tower_floor', 'select best_floor from public.tower_profiles where user_id = $1'),
      ('card_clears', 'select sum(clears) from public.card_heroes where user_id = $1'),
      ('card_mastery', 'select max(best) from public.card_heroes where user_id = $1 and best >= 0'),
      ('pang_cleared', 'select cleared from public.pang_profiles where user_id = $1'),
      ('pang_stars', 'select total_stars from public.pang_profiles where user_id = $1'),
      ('ace_rush', 'select count(*) from public.ace_records where user_id = $1 and mode = ''rush'' and value > 0'),
      ('ace_best', 'select max(value) from public.ace_records where user_id = $1 and mode = ''arcade_normal'''),
      ('block_best', 'select best from public.block_bests where user_id = $1'),
      ('swipe_best', 'select best from public.swipe_bests where user_id = $1'),
      ('swipe_tile', 'select best_tile from public.swipe_bests where user_id = $1'),
      ('fruit_best', 'select best from public.fruit_bests where user_id = $1'),
      ('fruit_top', 'select top_fruit from public.fruit_bests where user_id = $1'),
      ('box_cleared', 'select greatest(stage - 1, 0) from public.box_profiles where user_id = $1'),
      ('traffic_cleared', 'select greatest(stage - 1, 0) from public.traffic_profiles where user_id = $1'),
      ('wall_wins', 'select wins from public.wall_rankings where user_id = $1'),
      ('walk_total', 'select total from public.walk_profiles where user_id = $1'),
      ('bubble_round', 'select best_solo_round from public.bubble_profiles where user_id = $1'),
      ('bubble_best', 'select best_solo from public.bubble_profiles where user_id = $1'),
      ('war_pvp', 'select pvp_wins from public.war_profiles where user_id = $1'),
      ('war_hard', 'select count(*) from public.war_profiles where user_id = $1 and hard_best is not null'),
      ('dungeon_chapter', 'select best_solo_chapter from public.dungeon_profiles where user_id = $1'),
      ('dungeon_best', 'select best_solo from public.dungeon_profiles where user_id = $1'),
      ('village_level', 'select level from public.village_profiles where user_id = $1'),
      ('village_prosperity', 'select prosperity from public.village_profiles where user_id = $1'),
      ('nyang_days', 'select care_days from public.nyang_profiles where user_id = $1'),
      ('ov_dev', 'select dev from public.ov_profiles where user_id = $1'),
      ('league_wins', 'select count(*) from public.league_prizes where user_id = $1 and place = 1'),
      ('league_top3', 'select count(*) from public.league_prizes where user_id = $1')
    ) t(k, sql)
  loop
    begin
      execute q.sql into v using p_user;
      if v is not null then s := s || jsonb_build_object(q.k, v); end if;
    exception when others then
      raise warning '_ach_stats %: %', q.k, sqlerrm; -- 그 게임 표를 못 읽으면 그 값만 뺀다 (표 · 열 이름이 바뀌었으면 로그에 남는다)
    end;
  end loop;
  return s || jsonb_build_object('firsts', public._ach_firsts(p_user));
end $$;
revoke all on function public._ach_stats(uuid) from public, anon, authenticated;

-- 20261207025351 그대로 + 주간리그 상금 (월요일 정산 뒤 로비에 들어오면 바로 센다)
create or replace function public._ach_active_since(p_user uuid, p_since timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.sia_coin_logs where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.play_marks where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.game_visits where user_id = p_user and last_at >= p_since)
    or exists (select 1 from public.attendance_logs where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.user_cosmetics where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.weekend_claims where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.daily_top_rewards where user_id = p_user and created_at >= p_since)
    or exists (select 1 from public.league_prizes where user_id = p_user and created_at >= p_since)
$$;
revoke all on function public._ach_active_since(uuid, timestamptz) from public, anon, authenticated;
