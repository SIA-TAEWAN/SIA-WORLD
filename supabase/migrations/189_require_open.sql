-- 189: 닫힌 게임은 서버에서도 막는다
--   지금까지 'game_open:<id>' (032, app_settings) 는 로비 · 게임 페이지(shared/auth.js requireLogin)만 읽어서,
--   닫힌 게임도 주소 · 콘솔로 시작 RPC 를 부르면 기록 · 시아코인이 남았다.
--   _require_open(게임 id) 를 각 게임의 시작 · 들어가기 · 이어하기 함수 맨 앞에 넣는다:
--     - 'game_open:<id>' 가 false 면 'game closed' (화면: '지금은 닫혀 있는 게임이에요')
--     - 줄이 없거나 true 면 연 것 (닫힌 게임은 모두 줄이 있다 — 로비는 줄이 없으면 shared/games.js 의 기본값)
--     - 관리자(profiles.is_admin)는 닫혀 있어도 된다 (로비 · requireLogin 과 같다)
--   닫으면 새 판 · 이어하기(던전 · 대전 저장 포함) · 카드 방의 다음 판(begin_round)도 막는다.
--   이미 시작한 판을 끝내는 함수(*_finish_verified · 조각 기록 · 정산)는 막지 않는다 — 진행 중인 그 판의 결과는 받는다.
--   카드 · 탱크 방에 이미 앉아 있는 사람은 다시 들어갈 수 있다 (그 판을 마저 끝내려고). 다음 판은 시작되지 않는다.
--   아래 함수는 모두 그 함수의 가장 늦은 정의를 그대로 옮기고 맨 앞에 한 줄만 더했다 (create or replace 라 권한은 그대로).
--   Edge Function 이 사람 대신 부르는 *_load (집사 · 마을 · 열두길) 는 p_user 로 관리자를 본다.

-- 'game_open:<id>' 가 false 인가 (관리자는 보지 않는다)
create or replace function public._game_closed(p_game text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_game is not null and coalesce((select s.value from public.app_settings s where s.key = 'game_open:' || p_game) = 'false'::jsonb, false);
$$;
revoke all on function public._game_closed(text) from public, anon, authenticated;

create or replace function public._require_open(p_game text, p_user uuid default null) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public._game_closed(p_game) then return; end if;
  if exists (select 1 from public.profiles where id = coalesce(p_user, auth.uid()) and is_admin) then return; end if;
  raise exception 'game closed';
end $$;
revoke all on function public._require_open(text, uuid) from public, anon, authenticated;

-- ================= 시아탱크 (tank) =================

-- create_room(p_lobby: 065_tank_room_auth.sql 그대로 + 맨 앞 _require_open
create or replace function public.create_room(p_lobby text, p_name text, p_player jsonb) returns public.rooms
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_open('tank');
  perform public._tank_me(p_player->>'id');
  return public._create_room_unchecked(p_lobby, p_name, p_player);
end $$;

-- join_room(p_id: 065_tank_room_auth.sql 그대로 + 맨 앞 _require_open (이미 이 방에 있는 사람은 묻지 않는다)
create or replace function public.join_room(p_id uuid, p_player jsonb) returns public.rooms
language plpgsql security definer set search_path = public as $$
begin
  if not public._tank_in_room(p_id) then
    perform public._require_open('tank');
  end if;
  perform public._tank_me(p_player->>'id');
  return public._join_room_unchecked(p_id, p_player);
end $$;

-- start_game: 185_tank_verify.sql 그대로 + 맨 앞 _require_open
create or replace function public.start_game(p_id uuid, p_host text, p_seed bigint) returns public.rooms
language plpgsql security definer set search_path = public as $$
declare r public.rooms; sd bigint; e jsonb; seats jsonb := '[]'::jsonb;
begin
  perform public._require_open('tank');
  perform public._tank_me(p_host);
  perform public._tank_match_settle(auth.uid());
  -- 씨앗은 서버가 정한다 (기기가 보낸 p_seed 는 쓰지 않는다: 미리 고른 판을 다시 열지 못하게)
  sd := 1 + floor(random() * 2147483646)::bigint;
  r := public._start_game_unchecked(p_id, p_host, sd);
  -- 방에 앉은 뒤에 바뀐 것(185 전에 들어온 자리 · 그 사이 잠긴 캐릭터 · 넘친 아이템)은 막지 않고 고쳐서 시작한다 (_tank_clean_seat).
  -- 고친 자리를 방에도 써서 모든 기기와 tank_matches(다시 돌리기)가 같은 자리로 판을 만든다
  for e in select * from jsonb_array_elements(r.players) loop
    if (e->>'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'bad player'; end if;
    seats := seats || jsonb_build_array(public._tank_clean_seat(e));
  end loop;
  update public.rooms set started_at = now(), players = seats where id = p_id returning * into r;
  -- 치우기: 사흘 지난 판 (승패는 player_points 에 남는다)
  delete from public.tank_matches where created_at < now() - interval '3 days';
  insert into public.tank_matches (room_id, game_no, seed, rules, map, mode, wind, players, practice)
  values (r.id, r.game_no, sd, public._tank_const('rules'), r.map, coalesce(r.mode, 'normal'), coalesce(r.wind, 'normal'), r.players, r.map = 'target')
  on conflict (room_id, game_no) do update set
    seed = excluded.seed, rules = excluded.rules, map = excluded.map, mode = excluded.mode, wind = excluded.wind,
    players = excluded.players, practice = excluded.practice, created_at = now(), claims = '{}'::jsonb, paid = '{}',
    claim_at = null, turns = null, winner = null, state = 'open';
  return r;
end $$;

-- tank_ai_start: 187_tank_ai_verify.sql 그대로 + 맨 앞 _require_open
create or replace function public.tank_ai_start(
  p_difficulty text, p_tank text, p_items jsonb, p_opp_tank text, p_map text, p_wind text, p_sudden boolean
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r jsonb; s bigint; adm boolean;
begin
  perform public._require_open('tank');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- 이긴 쪽만 보내고 기다리던 온라인 판도 기록 (185)
  perform public._tank_match_settle(me);
  perform public._tank_check_player(me, p_tank, p_items);
  if p_opp_tank is null or p_opp_tank not in ('random','rat','ox','tiger','rabbit','dragon','snake','horse','sheep','monkey','rooster','dog','pig') then
    raise exception 'bad tank';
  end if;
  if p_map is null or p_map not in ('random', 'valley', 'sky', 'sphinx', 'ledge') then raise exception 'bad map'; end if;
  if p_wind is null or p_wind not in ('slow', 'normal', 'fast') then raise exception 'bad wind'; end if;
  -- 판 열기 · 예전 판 마감 · 난이도 확인은 ai_match_start 그대로 (같은 사람 · 같은 게임 잠금도 거기서)
  r := public.ai_match_start('tank', p_difficulty, null);
  s := floor(random() * 4294967296)::bigint;
  select coalesce(p.is_admin, false) into adm from public.profiles p where p.id = me;
  update public.ai_matches
  set seed = s,
      setup = jsonb_build_object(
        'rules', public._tank_const('rules'), 'difficulty', p_difficulty, 'tank', p_tank, 'items', coalesce(p_items, '[]'::jsonb),
        'opp_tank', p_opp_tank, 'map', p_map, 'wind', p_wind, 'sudden', coalesce(p_sudden, false), 'admin', adm),
      progress = null
  where id = (r->>'id')::uuid;
  return r || jsonb_build_object('seed', s, 'rules', public._tank_const('rules'));
end $$;

-- tank_target_start: 185_tank_verify.sql 그대로 + 맨 앞 _require_open
create or replace function public.tank_target_start(p_players int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); sd bigint; new_id uuid;
begin
  perform public._require_open('tank');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_players is null or p_players not in (1, 2) then raise exception 'bad players'; end if;
  perform public._tank_match_settle(me);
  -- 치우기: 하루 지난 판 (끝낸 판의 점수는 target_scores 에 남는다)
  delete from public.tank_target_runs where user_id = me and started_at < now() - interval '1 day';
  -- 안 끝낸 판은 몇 개까지만 (가장 오래된 것부터 버린다)
  delete from public.tank_target_runs where id in (
    select id from public.tank_target_runs where user_id = me and finished_at is null order by started_at desc offset 4);
  sd := 1 + floor(random() * 2147483646)::bigint;
  insert into public.tank_target_runs (user_id, seed, players, rules) values (me, sd, p_players, public._tank_const('rules')) returning id into new_id;
  return jsonb_build_object('id', new_id, 'seed', sd, 'rules', public._tank_const('rules'));
end $$;

-- ================= 시아맞고 · 시아카지노 (matgo · casino) — 방 만들기 · 들어가기 =================

-- create_room(p_game: 068_card_busy_fix.sql 그대로 + 맨 앞 _require_open
create or replace function public.create_room(p_game text, p_name text, p_password text, p_base_unit int, p_avatar text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); st text;
begin
  perform public._require_open(case when p_game = 'matgo' then 'matgo' else 'casino' end);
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

-- join_room(p_room: 069_card_busy_fix2.sql 그대로 + 맨 앞 _require_open
create or replace function public.join_room(p_room uuid, p_password text, p_avatar text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := auth.uid(); st text; sec text;
begin
  -- (189) 이미 이 방에 앉아 있거나 기다리는 자리면 묻지 않는다 (닫기 전에 시작한 판으로 돌아가기)
  if not exists (select 1 from public.room_seats where room_id = p_room
                 and ((user_id = auth.uid() and not left_game) or pending_user_id = auth.uid())) then
    perform public._require_open((select case when g.game = 'matgo' then 'matgo' else 'casino' end from public.game_rooms g where g.id = p_room));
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

-- begin_round: 046_round_start_guard.sql 그대로 + (189) 닫힌 게임이면 다음 판을 시작하지 않는다
--   (앉아 있는 사람 중 관리자가 있으면 시작한다. 방은 대기로 남는다)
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
  update public.room_seats set ready = false
  where room_id = p_room and user_id is not null and not left_game and ready
    and coalesce(public._balance(user_id, rm.game), 0) < rm.base_unit * 50;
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

-- ================= 시아레이스 (race) =================

-- race_go: 030_race_go_limit.sql 그대로 + 맨 앞 _require_open
create or replace function public.race_go(p_room_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int; last_at timestamptz; t timestamptz := clock_timestamp(); r_at timestamptz; g_at timestamptz;
begin
  perform public._require_open('race');
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid()) then raise exception 'need login'; end if;
  if p_room_key is null or p_room_key !~ '^[a-z0-9]{4,24}$' then raise exception 'bad room'; end if;
  -- 같은 방의 요청은 한 번에 하나씩
  perform pg_advisory_xact_lock(hashtext('race:' || p_room_key));
  -- 오래된 판 정리 (기록 올릴 시간이 지난 것)
  delete from public.race_rounds where created_at < t - interval '1 hour';
  -- 너무 자주 부르지 못하게: 같은 사람 기준 (방 기준이면 남이 다른 방의 GO를 계속 막을 수 있다)
  select max(created_at) into last_at from public.race_rounds where created_by = auth.uid();
  if last_at is not null and last_at > t - make_interval(secs => public._race_const('gap_ms') / 1000.0) then raise exception 'too soon'; end if;
  select max(round) into n from public.race_rounds where room_key = p_room_key;
  n := coalesce(n, 0) + 1;
  r_at := t + make_interval(secs => public._race_const('lead_ms') / 1000.0);
  g_at := r_at + make_interval(secs => 1 + random() * 2);
  insert into public.race_rounds (room_key, round, ready_at, go_at, created_by, created_at) values (p_room_key, n, r_at, g_at, auth.uid(), t);
  return jsonb_build_object(
    'round', n,
    'ready_at', round(extract(epoch from r_at) * 1000),
    'go_at', round(extract(epoch from g_at) * 1000),
    'now', round(extract(epoch from clock_timestamp()) * 1000));
end $$;

-- ================= 시아배구 (volleyball) =================

-- volleyball_open: 186_volleyball_verify.sql 그대로 + 맨 앞 _require_open
create or replace function public.volleyball_open(p_room_key text, p_opponent uuid, p_character text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t timestamptz := clock_timestamp(); n int; sd int; no bigint; new_id uuid;
begin
  perform public._require_open('volleyball');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_room_key is null or p_room_key !~ '^[a-z0-9]{4,24}$' then raise exception 'bad room'; end if;
  if p_opponent is null or p_opponent = me or not exists (select 1 from public.profiles where id = p_opponent) then raise exception 'bad opponent'; end if;
  -- 두 사람의 판 열기는 한 번에 하나씩: 둘 다 자기가 방장이라고 보고 동시에 열어도 먼저 연 사람만 방장이 된다
  perform pg_advisory_xact_lock(hashtext('volley-pair:' || least(me::text, p_opponent::text) || ':' || greatest(me::text, p_opponent::text)));
  perform public._check_character(me, p_character, 'volleyball');
  -- 때가 지난 '사라진 사람 패' (나 · 상대 · 그 밖의 오래된 것) 를 먼저 기록한다
  perform public._volleyball_pvp_settle(me);
  perform public._volleyball_pvp_settle(p_opponent);
  perform public._volleyball_pvp_settle(null);
  -- 정리: 시작하지 못했거나 무효가 된 줄(1시간), 끝내 기록되지 않은 줄(3시간)
  delete from public.volleyball_matches where status in ('pending', 'void') and created_at < t - interval '1 hour';
  delete from public.volleyball_matches where status = 'live' and created_at < t - make_interval(hours => public._volleyball_pvp_const('part_hours'));
  -- 상대가 방금 이 방에서 나를 상대로 판을 열었다 → 그 사람이 방장 (그 사람의 시작 알림을 기다린다)
  if exists (
    select 1 from public.volleyball_matches
    where room_key = p_room_key and status = 'pending' and left_user_id = p_opponent and left_claim = me
      and created_at > t - make_interval(secs => public._volleyball_pvp_const('host_first_sec'))
  ) then raise exception 'opponent hosts'; end if;
  if exists (
    select 1 from public.volleyball_matches
    where left_user_id = me and created_at > t - make_interval(secs => public._volleyball_pvp_const('open_gap_ms') / 1000.0)
  ) then raise exception 'too soon'; end if;
  -- 같은 두 사람은 하루(한국 시간) 30판까지 기록한다 (107 과 같은 셈)
  select count(*) into n from public.volleyball_matches
  where status = 'done' and done_at >= (public._kst_today()::timestamp at time zone 'Asia/Seoul')
    and ((left_user_id = me and right_user_id = p_opponent) or (left_user_id = p_opponent and right_user_id = me));
  if n >= public._volleyball_const('pair_per_day') then raise exception 'daily limit'; end if;
  -- 내가 열어 두고 아무도 들어오지 않은 다른 판은 무효
  update public.volleyball_matches set status = 'void', done_at = t where status = 'pending' and left_user_id = me;
  sd := floor(random() * 2147483647)::int;
  no := floor(extract(epoch from t) * 1000)::bigint;
  for i in 1..20 loop
    begin
      insert into public.volleyball_matches (room_key, match_no, created_at, left_user_id, left_character, left_joined_at, left_claim, seed, rules)
        values (p_room_key, no, t, me, p_character, t, p_opponent, sd, public._volleyball_rules())
        returning id into new_id;
      return jsonb_build_object('match', new_id, 'no', no, 'seed', sd, 'rules', public._volleyball_rules());
    exception when unique_violation then
      no := no + 1;
    end;
  end loop;
  raise exception 'busy';
end $$;

-- volleyball_join: 186_volleyball_verify.sql 그대로 + 맨 앞 _require_open
create or replace function public.volleyball_join(p_match uuid, p_character text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t timestamptz := clock_timestamp(); m public.volleyball_matches;
begin
  perform public._require_open('volleyball');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._volleyball_pvp_settle(me);
  select * into m from public.volleyball_matches where id = p_match for update;
  if not found or m.left_claim is distinct from me or m.left_user_id = me then raise exception 'no match'; end if;
  -- 다시 불러도 같은 답
  if m.status <> 'pending' then
    if m.right_user_id = me then return jsonb_build_object('seed', m.seed, 'no', m.match_no, 'rules', m.rules); end if;
    raise exception 'closed';
  end if;
  if m.created_at < t - make_interval(secs => public._volleyball_pvp_const('join_sec')) then raise exception 'too late'; end if;
  perform public._check_character(me, p_character, 'volleyball');
  -- 내가 열어 둔 다른 판은 무효 (한 사람은 한 번에 한 판)
  update public.volleyball_matches set status = 'void', done_at = t where status = 'pending' and left_user_id = me;
  update public.volleyball_matches
    set right_user_id = me, right_character = p_character, right_joined_at = t, right_claim = m.left_user_id, status = 'live', live_at = t
    where id = m.id;
  return jsonb_build_object('seed', m.seed, 'no', m.match_no, 'rules', m.rules);
end $$;

-- volleyball_ai_start: 188_volleyball_ai_verify.sql 그대로 + 맨 앞 _require_open
create or replace function public.volleyball_ai_start(p_character text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r jsonb; sd int := floor(random() * 2147483647)::int;
begin
  perform public._require_open('volleyball');
  r := public.ai_match_start('volleyball', 'normal', p_character);
  update public.ai_matches set volley_seed = sd where id = (r->>'id')::uuid and user_id = me;
  if not found then raise exception 'no match'; end if;
  return r || jsonb_build_object('seed', sd, 'rules', public._volleyball_rules());
end $$;

-- ================= 시아서바이벌 (survival) =================

-- survival_start: 084_survival_daily.sql 그대로 + 맨 앞 _require_open
create or replace function public.survival_start(p_map text, p_character text, p_mode text default 'normal') returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr public.survival_profiles; rid uuid;
begin
  perform public._require_open('survival');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_map is null or not exists (select 1 from public._survival_maps() m where m.map_id = p_map) then raise exception 'bad map'; end if;
  -- 071: 고를 수 있는 캐릭터인지는 공용 함수가 본다 (모르는 id 면 'bad character'. 시아코인으로 여는 캐릭터를 이 게임에서 안 열었으면 'locked character')
  perform public._check_character(me, p_character, 'survival');
  if p_mode is null or p_mode not in ('normal', 'endless', 'hell', 'daily') then raise exception 'bad mode'; end if;
  pr := public._survival_profile_row(me);
  -- 084: 오늘의 도전(daily)은 맵 잠금을 보지 않는다 (누구나 그날의 맵으로 한다). 캐릭터는 처음부터 열린 것 가운데서 정해지므로 아래 검사를 그대로 지난다
  if p_mode <> 'daily' and not (p_map = any(pr.unlocked_maps)) then raise exception 'map locked'; end if;
  -- 084: 오늘의 도전에는 시아코인으로 여는 캐릭터(고양이)를 쓰지 않는다
  if p_mode = 'daily' and public._character_price(p_character) is not null then raise exception 'bad character'; end if;
  -- 십이지는 시아서바이벌의 해금 목록으로 본다. 시아코인으로 여는 캐릭터(고양이)는 이 목록에 들어가지 않는다 (위의 _check_character 가 본다)
  if public._character_price(p_character) is null and not (p_character = any(pr.unlocked_characters)) then raise exception 'character locked'; end if;
  -- 무한 모드는 그 맵을 4분 모드로 클리어했어야 열린다 (클리어 기록이 있거나 다음 맵이 열려 있다)
  if p_mode = 'endless' and not public._survival_map_cleared(me, p_map, pr.unlocked_maps) then
    raise exception 'endless locked';
  end if;
  -- 헬 모드도 같은 조건: **그 맵을** 4분 모드로 클리어했어야 열린다 (다른 맵을 깬 것으로는 열리지 않는다)
  if p_mode = 'hell' and not public._survival_map_cleared(me, p_map, pr.unlocked_maps) then
    raise exception 'hell locked';
  end if;
  -- 끝나지 않은 이전 판은 지우지 않는다: 통신이 끊겨 결과를 못 보낸 판을 나중에 다시 보낼 수 있다.
  -- (여러 판을 겹쳐 여는 것은 survival_finish 가 막는다.) 너무 오래됐거나 많이 쌓인 것만 치운다.
  delete from public.survival_runs
    where user_id = me and created_at is null and started_at < clock_timestamp() - make_interval(secs => public._survival_const('max_age')::int);
  delete from public.survival_runs where id in (
    select id from public.survival_runs where user_id = me and created_at is null
    order by started_at desc offset (public._survival_const('open_runs')::int - 1));
  -- 끝난 판은 30일 뒤에 지운다
  delete from public.survival_runs where user_id = me and created_at < clock_timestamp() - interval '30 days';
  insert into public.survival_runs (user_id, map_id, character, mode, started_at) values (me, p_map, p_character, p_mode, clock_timestamp()) returning id into rid;
  return rid;
end $$;

-- ================= 시아디펜스 (defense) =================

-- defense_start: 074_cat_defense.sql 그대로 + 맨 앞 _require_open
create or replace function public.defense_start(p_stage text, p_squad text[], p_mode text default 'normal') returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr public.defense_profiles; rid uuid; n int; lives int; c text;
begin
  perform public._require_open('defense');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_mode is null or p_mode not in ('normal', 'endless') then raise exception 'bad mode'; end if;
  if p_mode = 'endless' then
    if p_stage is distinct from 'endless' then raise exception 'bad stage'; end if;
  elsif p_stage is null or not exists (select 1 from public._defense_stages() s where s.stage_id = p_stage) then raise exception 'bad stage';
  end if;
  n := coalesce(array_length(p_squad, 1), 0);
  if n < 1 or n > public._defense_const('squad_max') or array_position(p_squad, null) is not null
     or (select count(distinct x) from unnest(p_squad) x) <> n then raise exception 'bad squad'; end if;
  -- 캐릭터마다: 아는 id 인가, 시아코인으로 여는 캐릭터면 시아디펜스에서 열었나
  foreach c in array p_squad loop
    perform public._check_character(me, c, 'defense');
  end loop;
  pr := public._defense_profile_row(me);
  if p_mode = 'endless' then
    if not exists (select 1 from public.defense_stages d where d.user_id = me and d.stage_id = '1-5') then raise exception 'endless locked'; end if;
  elsif not public._defense_stage_open(me, p_stage) then raise exception 'stage locked';
  end if;
  -- 스테이지로 여는 캐릭터는 해금했어야 한다 (고양이는 _check_character 가 본다)
  if exists (select 1 from unnest(p_squad) x where not (x = any(pr.unlocked_characters)) and not (x = any(public._defense_extra_ids()))) then
    raise exception 'character locked';
  end if;
  -- 끝나지 않은 이전 판은 지우지 않는다: 통신이 끊겨 결과를 못 보낸 판을 나중에 다시 보낼 수 있다.
  -- (여러 판을 겹쳐 여는 것은 defense_finish 가 막는다.) 7일이 지났거나(어차피 받지 않는다) 20개를 넘게 쌓인 것만 치운다.
  delete from public.defense_runs
    where user_id = me and created_at is null and started_at < clock_timestamp() - make_interval(secs => public._defense_const('max_age')::int);
  delete from public.defense_runs where id in (
    select id from public.defense_runs where user_id = me and created_at is null
    order by started_at desc offset (public._defense_const('open_runs')::int - 1));
  -- 끝난 판은 30일 뒤에 지운다
  delete from public.defense_runs where user_id = me and created_at < clock_timestamp() - interval '30 days';
  lives := public._defense_const('start_lives')::int + least(5, greatest(0, coalesce((pr.upgrades->>'lives')::int, 0)));
  insert into public.defense_runs (user_id, stage_id, squad, mode, start_lives, started_at)
  values (me, p_stage, p_squad, p_mode, lives, clock_timestamp())
  returning id into rid;
  return jsonb_build_object('run', rid, 'startLives', lives, 'upgrades', pr.upgrades, 'levels', pr.character_levels);
end $$;

-- defense_daily_start: 087_defense_daily.sql 그대로 + 맨 앞 _require_open
create or replace function public.defense_daily_start(p_stage text, p_squad text[], p_day text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr public.defense_profiles; rid uuid; n int; lives int; c text; d date := public._daily_day();
begin
  perform public._require_open('defense');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_day is null or p_day <> to_char(d, 'YYYY-MM-DD') then raise exception 'bad day'; end if;
  if p_stage is null or not exists (select 1 from public._defense_stages() s where s.stage_id = p_stage) then raise exception 'bad stage'; end if;
  n := coalesce(array_length(p_squad, 1), 0);
  if n < 1 or n > public._defense_const('squad_max') or array_position(p_squad, null) is not null
     or (select count(distinct x) from unnest(p_squad) x) <> n then raise exception 'bad squad'; end if;
  foreach c in array p_squad loop
    perform public._check_character(me, c, 'defense');
  end loop;
  pr := public._defense_profile_row(me);
  -- 스테이지로 여는 캐릭터는 해금했어야 한다 (고양이는 _check_character 가 본다). 스테이지 잠금은 보지 않는다
  if exists (select 1 from unnest(p_squad) x where not (x = any(pr.unlocked_characters)) and not (x = any(public._defense_extra_ids()))) then
    raise exception 'character locked';
  end if;
  -- 끝나지 않은 판·오래된 판 정리는 defense_start 와 같다
  delete from public.defense_runs
    where user_id = me and created_at is null and started_at < clock_timestamp() - make_interval(secs => public._defense_const('max_age')::int);
  delete from public.defense_runs where id in (
    select id from public.defense_runs where user_id = me and created_at is null
    order by started_at desc offset (public._defense_const('open_runs')::int - 1));
  delete from public.defense_runs where user_id = me and created_at < clock_timestamp() - interval '30 days';
  lives := public._defense_const('start_lives')::int + least(5, greatest(0, coalesce((pr.upgrades->>'lives')::int, 0)));
  insert into public.defense_runs (user_id, stage_id, squad, mode, start_lives, started_at, daily)
  values (me, p_stage, p_squad, 'normal', lives, clock_timestamp(), d)
  returning id into rid;
  return jsonb_build_object('run', rid, 'startLives', lives, 'upgrades', pr.upgrades, 'levels', pr.character_levels, 'day', to_char(d, 'YYYY-MM-DD'));
end $$;

-- ================= 시아돌격대 (charge) =================

-- charge_start: 183_charge_verify.sql 그대로 + 맨 앞 _require_open
create or replace function public.charge_start(p_stage text, p_leader text, p_mode text default 'normal', p_day text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; extra boolean; d_day date; pr public.charge_profiles;
begin
  perform public._require_open('charge');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_mode is null or p_mode not in ('normal', 'endless', 'daily') then raise exception 'bad mode'; end if;
  if p_leader is null or not exists (select 1 from public._charge_leaders() l where l.id = p_leader) then raise exception 'bad leader'; end if;
  perform public._check_character(me, p_leader, 'charge');
  select l.unlock_region < 0 into extra from public._charge_leaders() l where l.id = p_leader;
  if not extra and not (p_leader = any(public._charge_unlocked(me))) then raise exception 'leader locked'; end if;
  if p_mode = 'daily' then
    if p_stage is distinct from 'daily' then raise exception 'bad stage'; end if;
    if p_day is null then
      d_day := public._daily_day();
    else
      if p_day !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'bad day'; end if;
      begin
        d_day := p_day::date;
      exception when others then raise exception 'bad day';
      end;
      if not public._charge_daily_day_ok(d_day, now()) then raise exception 'bad day'; end if;
    end if;
  elsif p_mode = 'endless' then
    if p_stage is distinct from 'endless' then raise exception 'bad stage'; end if;
    if not public._charge_cleared(me, '1-5') then raise exception 'endless locked'; end if;
  else
    if p_stage is null or not exists (select 1 from public._charge_stages() t where t.stage_id = p_stage) then raise exception 'bad stage'; end if;
    if not public._charge_stage_open(me, p_stage) then raise exception 'stage locked'; end if;
  end if;
  pr := public._charge_profile_row(me);
  -- 183: 이 판을 돌리는 강화와 규칙 판본을 판에 적어 둔다 (charge-finish 가 같은 값으로 다시 돌린다)
  insert into public.charge_runs (user_id, stage_id, leader, mode, daily_day, upgrades, rules)
    values (me, p_stage, p_leader, p_mode, d_day, coalesce(pr.upgrades, '{}'::jsonb), public._charge_const('rules')::int) returning id into rid;
  return jsonb_build_object('run', rid, 'upgrades', coalesce(pr.upgrades, '{}'::jsonb), 'rules', public._charge_const('rules')::int);
end $$;

-- ================= 시아핑거 (finger) =================

-- finger_start: 076_cat_finger.sql 그대로 + 맨 앞 _require_open
create or replace function public.finger_start(p_stage text, p_party text[], p_mode text default 'normal') returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; n int; pr public.finger_profiles; lv jsonb; x text;
begin
  perform public._require_open('finger');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- 'normal' 스테이지 · 'tower' 끝없는 탑 (스테이지 id 는 'tower' 로 남긴다. 1-5 를 깨야 열린다)
  if p_mode is null or p_mode not in ('normal', 'tower') then raise exception 'bad mode'; end if;
  if p_mode = 'tower' then
    p_stage := 'tower';
  elsif p_stage is null or not exists (select 1 from public._finger_stages() t where t.stage_id = p_stage) then raise exception 'bad stage'; end if;
  n := coalesce(array_length(p_party, 1), 0);
  if n < 1 or n > 4 or array_position(p_party, null) is not null
    or (select count(distinct y) from unnest(p_party) y) <> n
    or exists (select 1 from unnest(p_party) y where not public._finger_is_hero(y))
  then raise exception 'bad party'; end if;
  -- 공용 캐릭터 검사 (071: 모르는 id 'bad character', 안 연 고양이 'locked character')
  foreach x in array p_party loop
    perform public._check_character(me, x, 'finger');
  end loop;
  if p_mode = 'tower' then
    if not public._finger_cleared(me, '1-5') then raise exception 'tower locked'; end if;
  elsif not public._finger_stage_open(me, p_stage) then raise exception 'stage locked'; end if;
  if not (p_party <@ public._finger_unlocked(me)) then raise exception 'hero locked'; end if;
  pr := public._finger_profile_row(me);
  select jsonb_object_agg(y, coalesce(h.level, 1)) into lv
  from unnest(p_party) y left join public.finger_heroes h on h.user_id = me and h.hero = y;
  insert into public.finger_runs (user_id, stage_id, mode, party, levels, upgrades)
  values (me, p_stage, p_mode, p_party, coalesce(lv, '{}'::jsonb), coalesce(pr.upgrades, '{}'::jsonb))
  returning id into rid;
  return rid;
end $$;

-- finger_daily_start: 086_finger_daily.sql 그대로 + 맨 앞 _require_open
create or replace function public.finger_daily_start(p_stage text, p_party text[], p_day text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; n int; d date; reg int; lv int; lvs jsonb;
begin
  perform public._require_open('finger');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  begin
    d := p_day::date;
  exception when others then raise exception 'bad day';
  end;
  if d is null or d <> public._daily_day() then raise exception 'bad day'; end if;
  select t.region into reg from public._finger_stages() t where t.stage_id = p_stage;
  if reg is null or reg < 2 then raise exception 'bad stage'; end if;
  -- 파티: 십이지 4명 (추가 대원 고양이는 빼고), 같은 대원 없이
  n := coalesce(array_length(p_party, 1), 0);
  if n <> 4 or array_position(p_party, null) is not null
    or (select count(distinct y) from unnest(p_party) y) <> n
    or exists (select 1 from unnest(p_party) y where not exists (select 1 from public._finger_heroes() h where h.id = y))
  then raise exception 'bad party'; end if;
  perform public._finger_profile_row(me);
  lv := public._finger_daily_level(reg);
  select jsonb_object_agg(y, lv) into lvs from unnest(p_party) y;
  insert into public.finger_runs (user_id, stage_id, mode, party, levels, upgrades, daily)
  values (me, p_stage, 'normal', p_party, lvs, '{}'::jsonb, d)
  returning id into rid;
  return rid;
end $$;

-- ================= 시아의탑 (tower) =================

-- tower_begin: 181_tower_verify.sql 그대로 + 맨 앞 _require_open
create or replace function public.tower_begin(p_floor int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.tower_profiles; d jsonb; fresh boolean; cur int; cp int; f int; seed bigint;
begin
  perform public._require_open('tower');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  perform public._tower_row(me);
  perform public._ensure_wallet(me);
  select * into r from public.tower_profiles where user_id = me for update;
  if r.look is null then raise exception 'no look'; end if;
  d := case when jsonb_typeof(r.data) = 'object' then r.data else '{}'::jsonb end;
  -- 층 배치 씨앗 (계정마다 하나): 처음이면 서버가 정한다 (기기 · tower-finish 가 같은 처음 진행을 만들게)
  if not public._tower_int_ok(d, 'seed', 0, 2147483647) then
    d := d || jsonb_build_object('seed', floor(random() * 2147483647)::bigint);
  end if;
  fresh := not public._tower_int_ok(d, 'level', 1, 99);
  cur := case when public._tower_int_ok(d, 'floor', 1, 100) then (d->>'floor')::int else 1 end;
  cp := case when public._tower_int_ok(d, 'checkpoint', 1, 91) then (d->>'checkpoint')::int else 1 end;
  f := coalesce(p_floor, cur);
  if fresh then
    if f <> 1 then raise exception 'bad floor'; end if;
  elsif f = cur then
    null;
  elsif r.best_floor >= 100 and f between 1 and 91 and (f - 1) % 10 = 0 then
    -- 다 오른 뒤: 고른 체크포인트부터 (progress.ts climbAgain)
    d := jsonb_set(jsonb_set(d, '{floor}', to_jsonb(f)), '{checkpoint}', to_jsonb(f));
  elsif r.best_floor >= 100 and f = 100 then
    d := jsonb_set(jsonb_set(d, '{floor}', '100'::jsonb), '{checkpoint}', '91'::jsonb);
  elsif f = 1 or f = cp then
    -- 1층부터 다시 · 체크포인트로 돌아가기
    d := jsonb_set(d, '{floor}', to_jsonb(f));
  else
    raise exception 'bad floor';
  end if;
  seed := floor(random() * 2147483647)::bigint;
  update public.tower_profiles set data = d, run_no = run_no + 1, run_seed = seed, run_data = d, run_at = now(), run_open = true
  where user_id = me returning * into r;
  return jsonb_build_object('runNo', r.run_no, 'seed', seed, 'rules', public._tower_rules(), 'data', d,
    'bestFloor', r.best_floor, 'siaCoins', public._tower_sia(me));
end $$;

-- ================= 시아카드배틀 (card) =================

-- card_start: 119_review_fixes.sql 그대로 + 맨 앞 _require_open
create or replace function public.card_start(p_mode text, p_hero text, p_mastery int default 0, p_day text default null, p_seed bigint default null, p_retry boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  d date;
  lv int := coalesce(p_mastery, 0);
  open_lv int;
  s bigint;
  first boolean := false;
  g int;
  r public.card_runs;
begin
  perform public._require_open('card');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_mode is null or p_mode not in ('normal', 'endless', 'daily') then raise exception 'bad mode'; end if;
  -- 잠금 순서는 언제나 지갑 → 판 (card_finish_verified 와 같게 — 시아코인 지급이 지갑을 잠근다)
  perform public._ensure_wallet(me);
  perform 1 from public.wallets where user_id = me for update;
  -- 같은 사람의 시작은 한 번에 하나씩 (진행 중인 판 1개)
  perform pg_advisory_xact_lock(hashtext('card-start:' || me::text));
  if p_mode = 'daily' then
    -- 오늘의 도전: 십이지 12명 중 그날 영웅 (고양이 없음) · 씨앗은 날짜로 만든 값 (card-finish 가 맞는지 본다)
    if p_hero is null or p_hero = 'cat' or not (p_hero = any(public._character_ids())) then raise exception 'bad character'; end if;
    begin
      d := p_day::date;
    exception when others then raise exception 'bad day';
    end;
    if d is null or d <> public._daily_day() then raise exception 'bad day'; end if;
    if p_seed is null or p_seed < 0 or p_seed > 4294967295 then raise exception 'bad seed'; end if;
    if lv <> 0 then raise exception 'bad mastery'; end if;
    s := p_seed;
    -- 시간초과로 받지 못한 시작을 다시 누른 것(p_retry): 방금 만든, 아직 기록 없는 같은 판을 그대로 돌려준다 (그날 첫 판을 잃지 않게)
    -- (119) 일부러 새로 시작한 것(p_retry = false)은 재사용하지 않는다
    if coalesce(p_retry, false) then
      select * into r from public.card_runs
        where user_id = me and mode = 'daily' and status = 'active' and day = d and hero = p_hero and seed = s
          and log_len = 0 and started_at > now() - interval '2 minutes';
      if found then
        return public._card_run_json(r) || jsonb_build_object('paidCoins', public._card_pay_owed(me, null));
      end if;
    end if;
    first := not exists (select 1 from public.card_runs where user_id = me and mode = 'daily' and day = d);
  else
    perform public._check_character(me, p_hero, 'card');
    if p_mode = 'endless' then
      if lv <> 0 then raise exception 'bad mastery'; end if;
    else
      open_lv := least(public._card_const('mastery_open'),
        coalesce((select h.mastery from public.card_heroes h where h.user_id = me and h.hero = p_hero), 0));
      if lv < 0 or lv > open_lv then raise exception 'bad mastery'; end if;
    end if;
    s := floor(random() * 4294967296)::bigint;
    -- 관리자 계정(시험용): 보통 · 끝없는 판은 엽전 1만으로 시작 (오늘의 도전은 모두 같은 조건이라 기본)
    if exists (select 1 from public.profiles where id = me and is_admin) then g := public._card_const('admin_gold'); end if;
  end if;
  update public.card_runs set status = 'abandoned', finished_at = now(), updated_at = now()
    where user_id = me and mode = p_mode and status = 'active';
  -- 버린 판 정리: 기록 없는 판은 지우고 나머지는 입력 기록만 비운다 ('그날 첫 판' 판정은 위에서 이미 했다)
  perform public._card_prune(me);
  insert into public.card_runs (user_id, mode, hero, mastery, seed, rules, day, first_of_day, start_gold)
    values (me, p_mode, p_hero, lv, s, public._card_const('rules'), d, first, g)
    returning * into r;
  -- 앞 판들에서 15초 규칙으로 못 받은 막 코인이 있으면 하나 (끝난 판이어도)
  return public._card_run_json(r) || jsonb_build_object('paidCoins', public._card_pay_owed(me, null));
end $$;

-- ================= 시아팡팡 (pang) =================

-- pang_start: 179_pang_verify.sql 그대로 + 맨 앞 _require_open
create or replace function public.pang_start(p_stage int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.pang_profiles; rid uuid; sd bigint; lv record; adm boolean; left_ int; at timestamptz; nxt int;
begin
  perform public._require_open('pang');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_stage is null or p_stage < 1 or p_stage > public._pang_last() or not exists (select 1 from public._pang_stages where stage = p_stage) then raise exception 'bad stage'; end if;
  r := public._pang_row(me);
  adm := public._pang_is_admin(me);
  if not adm and p_stage > public._pang_open(r.stars) then raise exception 'locked stage'; end if;
  -- _pang_refill 이 pang_profiles 줄을 잠근다 → 같은 사람의 시작은 한 번에 하나씩 (아래 재시도 확인도 그 뒤)
  select * into lv from public._pang_refill(me);
  left_ := lv.o_lives; nxt := lv.o_next;
  -- (119) 시간초과로 받지 못한 시작을 다시 누른 것: 2분 안에 시작한, 끝나지 않은 같은 스테이지 판을 돌려준다 (목숨은 그대로).
  -- 시드는 새로 고른다: 같은 시드를 주면 판을 보고 나갔다 2분 안에 다시 시작해 같은 판을 공짜로 거듭 볼 수 있다.
  -- (옛 시드로 아직 두고 있던 기기는 끝낼 때 다시 돌리기가 맞지 않아 거절된다. 2분 창은 처음 시작한 때부터라 늘어나지 않는다)
  select pr.id into rid from public.pang_runs pr
    where pr.user_id = me and pr.stage = p_stage and pr.finished_at is null and pr.seed is not null and pr.started_at > now() - interval '2 minutes'
    order by pr.started_at desc limit 1;
  if rid is not null then
    sd := floor(random() * 4294967296)::bigint;
    update public.pang_runs set seed = sd where id = rid;
    return jsonb_build_object('run', rid, 'seed', sd, 'lives', left_, 'nextLife', nxt);
  end if;
  if not adm then
    if left_ < 1 then raise exception 'no lives'; end if;
    select lives_at into at from public.pang_profiles where user_id = me;
    left_ := left_ - 1;
    update public.pang_profiles set lives = left_, lives_at = coalesce(at, now()) where user_id = me;
    if at is null then nxt := (public._pang_lives_const()->>'regenSec')::int; end if;
  end if;
  delete from public.pang_runs where user_id = me and started_at < now() - interval '1 day';
  sd := floor(random() * 4294967296)::bigint;
  insert into public.pang_runs (user_id, stage, seed) values (me, p_stage, sd) returning pang_runs.id into rid;
  return jsonb_build_object('run', rid, 'seed', sd, 'lives', left_, 'nextLife', nxt);
end $$;

-- ================= 시아에이스 (ace) =================

-- ace_start: 180_ace_verify.sql 그대로 + 맨 앞 _require_open
create or replace function public.ace_start(p_mode text, p_difficulty text, p_ship text, p_stage int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.ace_profiles; adm boolean; u int; rid uuid; v_seed bigint;
begin
  perform public._require_open('ace');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_mode is null or p_mode not in ('arcade', 'rush', 'endless') or p_difficulty is null or p_difficulty not in ('normal', 'hard') then raise exception 'bad mode'; end if;
  r := public._ace_row(me);
  adm := public._ace_is_admin(me);
  -- 모드 열림: 보스 러시 = 아케이드 전체 클리어, 끝없는 모드 = 스테이지 6 클리어
  if not adm and ((p_mode = 'rush' and not r.all_clear) or (p_mode = 'endless' and r.cleared < 6)) then raise exception 'locked mode'; end if;
  -- 기체
  u := public._ace_ship_unlock(p_ship);
  if u is null then raise exception 'bad ship'; end if;
  if u < 0 then perform public._check_character(me, p_ship, 'ace');
  elsif not adm and r.cleared < u then raise exception 'locked ship'; end if;
  -- 아케이드는 1스테이지부터 (관리자는 시험용으로 어디서든)
  if p_mode = 'arcade' and (p_stage is null or p_stage < 1 or p_stage > 12 or (p_stage <> 1 and not adm)) then raise exception 'bad stage'; end if;
  -- 오래된 판 정리 (끝을 보내지 않은 판은 하루, 끝난 판은 입력 기록과 함께 14일 뒤 지운다)
  delete from public.ace_runs where user_id = me
    and ((finished_at is null and started_at < now() - interval '1 day') or started_at < now() - interval '14 days');
  v_seed := floor(random() * 2147483647)::bigint;
  insert into public.ace_runs (user_id, mode, difficulty, ship, first_stage, stage_at, seed, rules)
    values (me, p_mode, p_difficulty, p_ship, coalesce(p_stage, 1), coalesce(p_stage, 1), v_seed, public._ace_rules())
    returning ace_runs.id into rid;
  return jsonb_build_object('run', rid, 'seed', v_seed, 'rules', public._ace_rules());
end $$;

-- ================= 시아블록 (block) =================

-- block_start: 122_block.sql 그대로 + 맨 앞 _require_open
create or replace function public.block_start() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; sd bigint := floor(random() * 2147483647)::bigint;
begin
  perform public._require_open('block');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- 끝을 보내지 않은 오래된 판 정리
  delete from public.block_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  insert into public.block_runs (user_id, seed) values (me, sd) returning block_runs.id into rid;
  return jsonb_build_object('run', rid, 'seed', sd);
end $$;

-- ================= 시아스와이프 (swipe) =================

-- swipe_start: 142_swipe.sql 그대로 + 맨 앞 _require_open
create or replace function public.swipe_start() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; sd bigint := floor(random() * 2147483647)::bigint;
begin
  perform public._require_open('swipe');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- 끝을 보내지 않은 오래된 판 정리
  delete from public.swipe_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  insert into public.swipe_runs (user_id, seed) values (me, sd) returning swipe_runs.id into rid;
  return jsonb_build_object('run', rid, 'seed', sd);
end $$;

-- ================= 시아상자 (box) =================

-- box_start: 145_box.sql 그대로 + 맨 앞 _require_open
create or replace function public.box_start(p_stage int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; st int; t boolean := p_stage is not null;
begin
  perform public._require_open('box');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- 끝을 보내지 않은 오래된 판 정리
  delete from public.box_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  if t then
    if not coalesce((select is_admin from public.profiles where id = me), false) then raise exception 'not admin'; end if;
    if p_stage < 1 or p_stage > public._box_level_count() then raise exception 'no level'; end if;
    st := p_stage;
  else
    select stage into st from public.box_profiles where user_id = me;
    st := coalesce(st, 1);
    if st > public._box_level_count() then raise exception 'all cleared'; end if;
    perform public._box_pay_owed(me);
    -- 하던 판 이어하기: 같은 판의 안 끝난 판(12시간 안)이 있으면 그 판을 그대로 (처음 시작한 때를 지켜 '너무 빠름'에 걸리지 않게.
    -- 12시간 안이라 24시간 '너무 늦음'까지 12시간 넘게 남는다)
    select id into rid from public.box_runs
      where user_id = me and stage = st and not test and finished_at is null and started_at > now() - interval '12 hours'
      order by started_at desc limit 1;
    if rid is not null then return jsonb_build_object('run', rid, 'stage', st, 'test', false); end if;
  end if;
  insert into public.box_runs (user_id, stage, test) values (me, st, t) returning box_runs.id into rid;
  return jsonb_build_object('run', rid, 'stage', st, 'test', t);
end $$;

-- ================= 시아트래픽 (traffic) =================

-- traffic_start: 146_traffic.sql 그대로 + 맨 앞 _require_open
create or replace function public.traffic_start(p_stage int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; st int; t boolean := p_stage is not null;
begin
  perform public._require_open('traffic');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  -- 끝을 보내지 않은 오래된 판 정리
  delete from public.traffic_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  if t then
    if not coalesce((select is_admin from public.profiles where id = me), false) then raise exception 'not admin'; end if;
    if p_stage < 1 or p_stage > public._traffic_level_count() then raise exception 'no level'; end if;
    st := p_stage;
  else
    select stage into st from public.traffic_profiles where user_id = me;
    st := coalesce(st, 1);
    if st > public._traffic_level_count() then raise exception 'all cleared'; end if;
    perform public._traffic_pay_owed(me);
    -- 하던 판 이어하기: 같은 판의 안 끝난 판(12시간 안)이 있으면 그 판을 그대로 (처음 시작한 때를 지켜 '너무 빠름'에 걸리지 않게.
    -- 12시간 안이라 24시간 '너무 늦음'까지 12시간 넘게 남는다)
    select id into rid from public.traffic_runs
      where user_id = me and stage = st and not test and finished_at is null and started_at > now() - interval '12 hours'
      order by started_at desc limit 1;
    if rid is not null then return jsonb_build_object('run', rid, 'stage', st, 'test', false); end if;
  end if;
  insert into public.traffic_runs (user_id, stage, test) values (me, st, t) returning traffic_runs.id into rid;
  return jsonb_build_object('run', rid, 'stage', st, 'test', t);
end $$;

-- ================= 시아산책 (walk) =================

-- walk_start: 152_walk.sql 그대로 + 맨 앞 _require_open
create or replace function public.walk_start(p_stage int default null, p_character text default 'rat') returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.walk_profiles; adm boolean; lv record; left_ int; nxt int; at timestamptz; rid uuid; sd bigint;
  k jsonb := public._walk_const(); n int := (k->>'stages')::int;
begin
  perform public._require_open('walk');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_stage is not null and (p_stage < 1 or p_stage > n) then raise exception 'bad stage'; end if;
  perform public._check_character(me, p_character, 'walk');
  r := public._walk_row(me);
  adm := public._walk_is_admin(me);
  if not adm then
    if p_stage is null and r.cleared < n then raise exception 'locked endless'; end if;
    if p_stage is not null and p_stage > r.cleared + 1 then raise exception 'locked stage'; end if;
    if p_character = any(public._walk_zodiac()) and not (p_character = any(public._walk_unlocked(r.cleared, false))) then
      raise exception 'locked character';
    end if;
  end if;
  select * into lv from public._walk_refill(me);
  left_ := lv.o_lives; nxt := lv.o_next;
  if not adm then
    if left_ < 1 then raise exception 'no lives'; end if;
    select lives_at into at from public.walk_profiles where user_id = me;
    left_ := left_ - 1;
    update public.walk_profiles set lives = left_, lives_at = coalesce(at, now()) where user_id = me;
    if at is null then nxt := (k->>'regenSec')::int; end if;
  end if;
  perform public._walk_pay_owed(me);
  -- 끝을 보내지 않은 오래된 판 정리
  delete from public.walk_runs where user_id = me and finished_at is null and started_at < now() - interval '2 days';
  sd := floor(random() * 2147483647)::bigint;
  insert into public.walk_runs (user_id, stage, seed, character) values (me, p_stage, sd, p_character) returning walk_runs.id into rid;
  update public.walk_profiles set character = p_character, updated_at = now() where user_id = me;
  return jsonb_build_object('run', rid, 'stage', p_stage, 'seed', sd, 'lives', left_, 'nextLife', nxt);
end $$;

-- ================= 시아보글 (bubble) =================

-- bubble_start: 153_bubble.sql 그대로 + 맨 앞 _require_open
create or replace function public.bubble_start(p_character text, p_start_region int, p_mode text default 'solo') returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr public.bubble_profiles; r public.bubble_runs;
begin
  perform public._require_open('bubble');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_mode is null or p_mode not in ('solo', 'duo') then raise exception 'bad mode'; end if;
  if p_start_region is null or p_start_region < 1 or p_start_region > 12 then raise exception 'bad region'; end if;
  pr := public._bubble_profile(me);
  if p_start_region > pr.unlocked_region then raise exception 'locked region'; end if;
  perform public._bubble_check_char(me, p_character);
  -- 오래된 기록 조각 · 끝내지 않은 판 정리
  delete from public.bubble_run_logs l using public.bubble_runs r2 where l.run_id = r2.id and r2.host = me and l.created_at < now() - interval '14 days';
  delete from public.bubble_runs where host = me and finished_at is null and started_at < now() - interval '2 days';
  perform public._bubble_pay_owed(me);
  insert into public.bubble_runs (host, mode, seed, start_region, host_char, rules)
    values (me, p_mode, floor(random() * 2147483647)::int, p_start_region, p_character, (public._bubble_const()->>'rules')::int)
    returning * into r;
  return public._bubble_run_json(r);
end $$;

-- bubble_join: 153_bubble.sql 그대로 + 맨 앞 _require_open
create or replace function public.bubble_join(p_run uuid, p_character text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr public.bubble_profiles; r public.bubble_runs;
begin
  perform public._require_open('bubble');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into r from public.bubble_runs where id = p_run for update;
  if r.id is null then raise exception 'no run'; end if;
  if r.mode <> 'duo' then raise exception 'not duo'; end if;
  if r.host = me then raise exception 'own run'; end if;
  if r.finished_at is not null or r.seq > 0 then raise exception 'started'; end if;
  if r.guest is not null and r.guest <> me then raise exception 'full'; end if;
  if r.started_at < now() - interval '2 hours' then raise exception 'started'; end if;
  if p_character = r.host_char then raise exception 'same character'; end if;
  pr := public._bubble_profile(me);
  if r.start_region > pr.unlocked_region then raise exception 'locked region'; end if;
  perform public._bubble_check_char(me, p_character);
  perform public._bubble_pay_owed(me);
  update public.bubble_runs set guest = me, guest_char = p_character, joined_at = now() where id = r.id returning * into r;
  return public._bubble_run_json(r);
end $$;

-- ================= 시아대전 (war) =================

-- war_start: 156_war.sql 그대로 + 맨 앞 _require_open
create or replace function public.war_start(p_difficulty text, p_side int, p_general text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rid uuid; sd bigint;
begin
  perform public._require_open('war');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_difficulty is null or p_difficulty not in ('easy', 'normal', 'hard') then raise exception 'bad difficulty'; end if;
  if p_side is null or p_side not in (0, 1) then raise exception 'bad side'; end if;
  perform public._check_character(me, p_general, 'war');
  if p_general <> 'cat' and not (p_general = any(public._war_zodiac(p_side))) then raise exception 'wrong side'; end if;
  perform public._war_row(me);
  perform public._war_pay_owed(me);
  -- 혼자 하기 저장은 하나만: 안 끝난 판은 버린다
  delete from public.war_runs where user_id = me and finished_at is null;
  sd := floor(random() * 2147483647)::bigint;
  insert into public.war_runs (user_id, difficulty, side, general, seed) values (me, p_difficulty, p_side, p_general, sd)
    returning war_runs.id into rid;
  update public.war_profiles set general = p_general, updated_at = now() where user_id = me;
  return jsonb_build_object('run', rid, 'seed', sd, 'difficulty', p_difficulty, 'side', p_side, 'general', p_general);
end $$;

-- war_load: 156_war.sql 그대로 + 맨 앞 _require_open
create or replace function public.war_load() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  perform public._require_open('war');
  if me is null then raise exception 'need login'; end if;
  return public._war_saved(me);
end $$;

-- war_pvp_open: 178_war_pvp_match.sql 그대로 + 맨 앞 _require_open
create or replace function public.war_pvp_open(p_code text, p_opp uuid, p_side int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n int; no bigint; sd int; k text; ok int;
begin
  perform public._require_open('war');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_code is null or p_code !~ '^[a-z0-9]{4,24}$' or p_side is null or p_side not in (0, 1)
     or p_opp is null or p_opp = me or not exists (select 1 from public.profiles where id = p_opp) then
    raise exception 'bad game';
  end if;
  perform public._war_pvp_settle(me);
  -- 치우기: 손님이 끝내 안 들어온 판 · 사흘 지난 판 (기록은 war_pvp_results 에 남는다)
  delete from public.war_pvp_matches
    where (joined_at is null and created_at < now() - make_interval(mins => public._war_pvp_const('join_min')))
       or created_at < now() - interval '3 days';
  -- 같은 두 사람은 하루 PAIR_PER_DAY 판 (손님이 들어온 판만 센다)
  select count(*) into n from public.war_pvp_matches
    where joined_at is not null and created_at > now() - interval '24 hours' and ((blue = me and red = p_opp) or (blue = p_opp and red = me));
  if n >= public._war_pvp_const('pair_per_day') then raise exception 'daily limit'; end if;
  -- 손님이 아직 안 들어온 판은 몇 개까지만 (아무 사람에게나 판을 마구 열어 표를 키우지 못하게)
  select count(*) into n from public.war_pvp_matches where host = me and joined_at is null;
  if n >= public._war_pvp_const('open_max') then raise exception 'busy'; end if;
  sd := floor(random() * 2147483647)::int;
  no := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  for i in 1..20 loop
    k := p_code || ':' || no::text;
    insert into public.war_pvp_matches (room_key, blue, red, host, seed, rules)
      values (k, case p_side when 0 then me else p_opp end, case p_side when 0 then p_opp else me end, me, sd, (public._war_const()->>'rules')::int)
      on conflict (room_key) do nothing;
    get diagnostics ok = row_count;
    if ok = 1 then return jsonb_build_object('no', no, 'seed', sd); end if;
    no := no + 1;
  end loop;
  raise exception 'busy';
end $$;

-- war_pvp_join: 178_war_pvp_match.sql 그대로 + 맨 앞 _require_open
create or replace function public.war_pvp_join(p_room text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m public.war_pvp_matches;
begin
  perform public._require_open('war');
  if me is null then raise exception 'need login'; end if;
  select * into m from public.war_pvp_matches where room_key = p_room for update;
  if m.room_key is null or me not in (m.blue, m.red) or me = m.host then raise exception 'no game'; end if;
  if m.joined_at is null then
    if m.created_at < now() - make_interval(mins => public._war_pvp_const('join_min')) then raise exception 'too late'; end if;
    update public.war_pvp_matches set joined_at = now() where room_key = p_room;
  end if;
  return jsonb_build_object('seed', m.seed, 'players', jsonb_build_array(m.blue, m.red), 'rules', m.rules);
end $$;

-- ================= 시아던전 (dungeon) =================

-- dungeon_start: 176_dungeon.sql 그대로 + 맨 앞 _require_open
create or replace function public.dungeon_start(p_class text, p_mode text default 'solo') returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.dungeon_runs;
begin
  perform public._require_open('dungeon');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_mode is null or p_mode not in ('solo', 'duo') then raise exception 'bad mode'; end if;
  if not public._dungeon_class_ok(p_class) then raise exception 'bad class'; end if;
  perform public._dungeon_profile(me);
  -- 오래된 기록 조각 · 시작만 하고 손님이 안 온 둘이 판 정리, 저장은 한 사람에 하나 (새 혼자 판이면 예전 혼자 판을 닫는다)
  delete from public.dungeon_run_logs l using public.dungeon_runs r2 where l.run_id = r2.id and r2.host = me and l.created_at < now() - interval '14 days';
  delete from public.dungeon_runs where host = me and finished_at is null and seq = 0 and started_at < now() - interval '2 days';
  if p_mode = 'solo' then
    update public.dungeon_runs set finished_at = now(), state = null, save_state = null,
      result = coalesce(result, '{}'::jsonb) || '{"closed": "new run"}'::jsonb
    where host = me and mode = 'solo' and finished_at is null;
  end if;
  perform public._dungeon_pay_owed(me);
  insert into public.dungeon_runs (host, mode, seed, host_class, rules)
    values (me, p_mode, floor(random() * 2147483647)::int, p_class, (public._dungeon_const()->>'rules')::int)
    returning * into r;
  return public._dungeon_run_json(r, null);
end $$;

-- dungeon_join: 176_dungeon.sql 그대로 + 맨 앞 _require_open
create or replace function public.dungeon_join(p_run uuid, p_class text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.dungeon_runs; k int := (public._dungeon_const()->>'rules')::int;
begin
  perform public._require_open('dungeon');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into r from public.dungeon_runs where id = p_run for update;
  if r.id is null then raise exception 'no run'; end if;
  if r.mode <> 'duo' then raise exception 'not duo'; end if;
  if r.host = me then raise exception 'own run'; end if;
  if r.finished_at is not null then raise exception 'started'; end if;
  if r.rules <> k then raise exception 'old rules'; end if;
  if not public._dungeon_class_ok(p_class) then raise exception 'bad class'; end if;
  perform public._dungeon_profile(me);
  if r.seq > 0 then
    -- 이어하는 둘이 판: 그 판의 손님만, 그때 직업 그대로
    if r.guest is distinct from me then raise exception 'full'; end if;
    if p_class <> r.guest_class then raise exception 'same class'; end if;
    -- 저장 지점에서 손님이 이미 나간 판 (방장이 혼자 계속): 손님은 들어와도 놀 수 없다
    if public._dungeon_save_alone(r.save_state) then raise exception 'started'; end if;
    perform public._dungeon_pay_owed(me);
    update public.dungeon_runs set joined_at = now() where id = r.id returning * into r;
    return public._dungeon_run_json(r, r.state);
  end if;
  if r.guest is not null and r.guest <> me then raise exception 'full'; end if;
  if r.started_at < now() - interval '2 hours' then raise exception 'started'; end if;
  if p_class = r.host_class then raise exception 'same class'; end if;
  -- 같은 두 사람의 다른 안 끝난 둘이 판(저장)은 닫는다 (짝마다 하나)
  update public.dungeon_runs set finished_at = now(), state = null, save_state = null,
    result = coalesce(result, '{}'::jsonb) || '{"closed": "new run"}'::jsonb
  where id <> r.id and mode = 'duo' and finished_at is null
    and ((host = r.host and guest = me) or (host = me and guest = r.host));
  perform public._dungeon_pay_owed(me);
  update public.dungeon_runs set guest = me, guest_class = p_class, joined_at = now() where id = r.id returning * into r;
  return public._dungeon_run_json(r, null);
end $$;

-- dungeon_load: 176_dungeon.sql 그대로 + 맨 앞 _require_open
create or replace function public.dungeon_load(p_run uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.dungeon_runs; k jsonb := public._dungeon_const();
begin
  perform public._require_open('dungeon');
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  select * into r from public.dungeon_runs where id = p_run for update;
  if r.id is null then raise exception 'no run'; end if;
  if r.host <> me then raise exception 'not host'; end if;
  if r.finished_at is not null then raise exception 'already finished'; end if;
  -- 규칙이 바뀐 판: 거절만 (닫기는 dungeon_state 의 _dungeon_drop_stale 이 — raise 는 이 함수의 변경을 되돌리므로)
  if r.rules <> (k->>'rules')::int then raise exception 'old rules'; end if;
  if r.started_at < now() - make_interval(days => (k->>'maxDays')::int) then raise exception 'too late'; end if;
  perform public._dungeon_pay_owed(me);
  -- 저장 지점으로 되돌리고 seq 를 둘 올린다 (다른 탭 · 예전 기기가 보내던 조각은 이제 'stale seq').
  -- + 1 이 아니라 + 2: 예전 탭이 'stale seq, 서버 seq = 내 seq + 1' 을 '답만 잃은 내 묶음' 으로 잘못 알지 않게 (ChunkSender)
  update public.dungeon_runs set state = save_state, seq = seq + 2, chapter = coalesce(save_chapter, 1), updated_at = now()
    where id = r.id returning * into r;
  return public._dungeon_run_json(r, r.save_state);
end $$;

-- ================= 시아집사 · 시아마을 (nyang-action · village-action 이 동작마다 부른다 — service_role, 사람은 p_user) =================

-- nyang_load: 137_nyang_action.sql 그대로 + 맨 앞 _require_open
create or replace function public.nyang_load(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t bigint := public._nyang_now(); v bigint;
begin
  perform public._require_open('nyang', p_user);
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'need login'; end if;
  perform public._ensure_wallet(p_user);
  insert into public.nyang_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  select version into v from public.nyang_profiles where user_id = p_user;
  return jsonb_build_object('state', public._nyang_json(p_user, t), 'version', v);
end $$;

-- village_load: 138_village_action.sql 그대로 + 맨 앞 _require_open
create or replace function public.village_load(p_user uuid, p_stats text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t timestamptz := public._village_now(); n int; v bigint;
begin
  perform public._require_open('village', p_user);
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'need login'; end if;
  insert into public.village_profiles (user_id, prosperity_at, last_seen_at, created_at, updated_at) values (p_user, t, t, t, t)
  on conflict (user_id) do nothing;
  get diagnostics n = row_count;
  if n = 1 then
    insert into public.village_buildings (user_id, type, x, y, state, last_collected_at, created_at) values (p_user, 'hall', 9, 9, 'done', t, t);
  end if;
  select version into v from public.village_profiles where user_id = p_user;
  return jsonb_build_object('state', public._village_json(p_user, t), 'version', v,
    'stats', case when p_stats = 'always' or (p_stats = 'locked' and exists (select 1 from public._village_monument_defs() x
                 where not exists (select 1 from public.village_monuments m where m.user_id = p_user and m.monument = x.monument)))
      then public._village_game_stats(p_user) end);
end $$;

-- ================= 시아열두길 (twelve-action) — 판 끝내기 · 탑 층 결과(p_run · p_tower 가 있는 동작)는 막지 않는다 =================

-- twelve_load: 184_twelve_verify.sql 그대로 + 맨 앞 _require_open
create or replace function public.twelve_load(p_user uuid, p_run uuid default null, p_tower uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v bigint;
  rn public.twelve_runs;
  tr public.twelve_tower_runs;
  j_run jsonb := null;
  j_near jsonb := '[]'::jsonb;
  j_tower jsonb := null;
  win int := 3600 + 60;
  pr public.twelve_runs;
  fails int := 0;
  chain timestamptz;
begin
  if p_run is null and p_tower is null then perform public._require_open('twelve', p_user); end if;
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'need login'; end if;
  perform public._twelve_profile_init(p_user);
  select p.version into v from public.twelve_profiles p where p.user_id = p_user;
  if p_run is not null then
    select * into rn from public.twelve_runs r where r.id = p_run and r.user_id = p_user;
    if found then
      j_run := jsonb_build_object('id', rn.id, 'map', rn.map_id, 'mode', rn.mode, 'hero', rn.hero, 'seed', rn.seed, 'level', rn.level, 'coinPct', rn.coin_pct,
        'startedAt', floor(extract(epoch from rn.started_at) * 1000)::bigint, 'done', rn.finished_at is not null, 'sim', rn.sim);
      -- 이 판 앞에 이어서 깨지 못한 같은 맵 판 수 ('안 쓰러지고' 별 — action.ts 가 sim 이 있는 판에만 쓴다)
      chain := rn.started_at;
      for pr in select * from public.twelve_runs r where r.user_id = p_user and r.id <> rn.id and r.started_at < rn.started_at
        order by r.started_at desc limit 50 loop
        exit when pr.map_id <> rn.map_id or pr.mode <> rn.mode or coalesce(pr.cleared, false)
          or (pr.finished_at is not null and pr.finished_at < chain - interval '10 minutes')
          or (pr.finished_at is null and pr.started_at < chain - make_interval(secs => 3600 + 600));
        fails := fails + 1;
        chain := pr.started_at;
      end loop;
      j_run := j_run || jsonb_build_object('fails', fails);
      -- 겹침 검사(101)에 쓰는, 이 판 앞뒤에 끝난 판 (판 시간은 max_time 을 넘지 않으니 그 범위 밖은 볼 필요가 없다)
      select coalesce(jsonb_agg(jsonb_build_object('startedAt', floor(extract(epoch from o.started_at) * 1000)::bigint, 'time', coalesce(o.time, 0)) order by o.started_at), '[]'::jsonb)
      into j_near from public.twelve_runs o
      where o.user_id = p_user and o.id <> rn.id and o.finished_at is not null
        and o.started_at between rn.started_at - make_interval(secs => win) and rn.started_at + make_interval(secs => win);
    end if;
  end if;
  if p_tower is not null then
    select * into tr from public.twelve_tower_runs r where r.id = p_tower and r.user_id = p_user;
    if found then
      j_tower := jsonb_build_object('id', tr.id, 'hero', tr.hero, 'seed', tr.seed, 'coinPct', tr.coin_pct, 'floor', tr.floor, 'base', tr.base_time,
        'played', tr.played, 'at', floor(extract(epoch from tr.floor_at) * 1000)::bigint, 'done', tr.finished_at is not null,
        'startedAt', floor(extract(epoch from tr.started_at) * 1000)::bigint, 'sim', tr.sim);
    end if;
  end if;
  return jsonb_build_object('version', v, 'state', jsonb_build_object(
    'profile', public._twelve_state_json(p_user),
    'now', floor(extract(epoch from now()) * 1000)::bigint,
    'cat', exists (select 1 from public.owned_characters c where c.user_id = p_user and c.game = 'twelve' and c.character_id = 'cat'),
    -- 새 판의 드랍 씨앗 (예전 twelve_start · twelve_tower_start 와 같은 식)
    'rand', floor(random() * 2147483647)::int,
    'run', j_run, 'near', j_near, 'tower', j_tower, 'newRun', null, 'newTower', null));
end $$;
