-- 주간리그에 맞고를 더한다 (주인 2026-12-07: "카지노 주간리그에 맞고도 넣어")
--
--   · 자동 차례: 포커 → 홀덤 → 블랙잭 → 맞고 (기준 주 2026-12-07 = 포커, (주 번호) mod 4).
--     앞의 세 주(12-07 포커 · 12-14 홀덤 · 12-21 블랙잭)는 예전 차례와 같고, 맞고는 12-28 주가 처음. 관리자는 아무 주나 맞고로 고를 수 있다.
--   · 맞고 리그 방 = 나 + AI 1 (맞고는 두 자리), 점당 100. 리그 '칩' 은 맞고 화면에서 '냥' 으로 보인다 (같은 league_entries.chips).
--   · 판 진행 · 정산은 카지노와 같은 길: Runner 가 엔진 stack 을 league_entries 에서 읽고 (맞고 엔진은 내는 사람의 stack 까지만 낸다 — 리그 칩까지만 잃음),
--     혼자 하는 맞고(기기에서 진행 → replay → 서버가 다시 두고 → apply_round_result)도 apply_round_result 의 리그 갈래(_league_apply)로 간다.
--     나가리(모두 0)도 1판. 리그 방은 비밀번호가 걸려 사람 둘이 하는 리그 판은 없다.
--   · 한 판에 필요한 리그 칩(_league_min_chips): 맞고 700 = 이겨서 받는 가장 작은 금액 (7점 × 점당 100).
--     이보다 적으면 그 주 리그 끝 (적은 칩으로 잃을 것 없이 큰 판을 노리지 않게).
--   · 맞고 리그 판은 play_marks 에 game 'matgo' 로 남는다 → 주말 이벤트 '맞고 한 판' 판정. my_play_counts · 업적 판 수에는 안 들어간다 (카지노와 같다).
--   · 참가 · 상태의 '열림' 은 맞고 주에는 game_open:matgo 를 본다.
--
-- 다시 정의하는 함수와 이전 최신 정의 (모두 20261207050049_casino_weekly_league.sql):
--   _league_min_chips(text) · _league_auto_game(date) · league_enter(text, text) · league_status() · set_league_game(text)

alter table public.league_weeks drop constraint if exists league_weeks_game_check;
alter table public.league_weeks add constraint league_weeks_game_check check (game in ('poker', 'holdem', 'blackjack', 'matgo'));

-- 한 판에 필요한 최소 리그 칩: 포커 앤티 · 블랙잭 최소 베팅 = 기본 단위, 홀덤 빅 블라인드 = 기본 단위 × 2, 맞고 = 7점 × 점당(기본 단위)
create or replace function public._league_min_chips(p_game text) returns int
language sql immutable as $$ select case p_game when 'holdem' then 200 when 'matgo' then 700 else 100 end $$;
revoke all on function public._league_min_chips(text) from public, anon, authenticated;

-- 자동 차례 종목: 기준 주 2026-12-07 = 포커, 홀덤, 블랙잭, 맞고, 다시 포커
create or replace function public._league_auto_game(p_week date) returns text
language sql immutable as $$
  select (array['poker', 'holdem', 'blackjack', 'matgo'])[((((p_week - date '2026-12-07') / 7) % 4 + 4) % 4) + 1]
$$;
revoke all on function public._league_auto_game(date) from public, anon, authenticated;

-- 20261207050049 그대로 + 맞고 주에는 맞고가 열려 있어야 한다 (_require_open('matgo'))
create or replace function public.league_enter(p_game text, p_avatar text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := auth.uid(); nick text; cur record; e public.league_entries; rid uuid; st text; i int; av text;
begin
  perform public._require_open(case when p_game = 'matgo' then 'matgo' else 'casino' end);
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

-- 20261207050049 그대로 + 'open' 은 그 주 종목의 게임 (맞고 주 = game_open:matgo)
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
    'participants', n, 'settled', settled, 'open', public._weekend_open(case when cur.game = 'matgo' then 'matgo' else 'casino' end),
    'me', case when e.user_id is null then null else jsonb_build_object(
      'joined', true, 'chips', e.chips, 'plays', e.plays, 'place', place,
      'over', e.plays >= public._league_const('max_plays') or e.chips < public._league_min_chips(cur.game) or settled) end);
end $$;
revoke all on function public.league_status() from public, anon;
grant execute on function public.league_status() to authenticated;

-- 20261207050049 그대로 + 'matgo'
create or replace function public.set_league_game(p_value text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); wk date := public._league_week(public._kst_today()); g text; cur_game text; how text;
begin
  if me is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = me and is_admin) then raise exception 'not admin'; end if;
  if p_value is null or p_value not in ('auto', 'off', 'poker', 'holdem', 'blackjack', 'matgo') then raise exception 'bad value'; end if;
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
