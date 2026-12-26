-- 방 · 로그인 · 다시 보기 정리 2 (2026-12-27 점검, 20261227090200_tank_room_league.sql 에 이어서)
--  1. 탱크 방: 신호(tank_room_seen)는 방에 들어올 때부터 센다. 신호가 없던 사람을 남이 빼려고 하면 그때부터 45초를 센다. 나간 사람의 신호는 지운다
--  2. 탱크 방 만들기: 한 사람은 대기방 하나 (다른 대기방의 자리는 비운다. 빠른 대전 방은 그대로)
--  3. 비밀번호를 바꾸면 다른 기기의 로그인이, 관리자가 초기화하면 그 계정의 로그인이 모두 끝난다
--  4. 시아공성전 다시 보기: 목록에 나올 수 있는 판만

-- ---------- 1 · 2. 탱크 방 ----------
create or replace function public._tank_seen(p_id uuid, p_user uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.tank_room_seen (room_id, user_id, seen_at) values (p_id, p_user, now())
  on conflict (room_id, user_id) do update set seen_at = excluded.seen_at
$$;
revoke all on function public._tank_seen(uuid, uuid) from public, anon, authenticated;

create or replace function public.touch_room(p_id uuid, p_player text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._tank_me(p_player);
  perform public._touch_room_unchecked(p_id, p_player);
  if public._tank_in_room(p_id) then perform public._tank_seen(p_id, auth.uid()); end if;
end $$;

create or replace function public.leave_room(p_id uuid, p_player_id text) returns void
language plpgsql security definer set search_path = public as $$
declare seen timestamptz;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if p_player_id is null then raise exception 'bad player'; end if;
  if auth.uid()::text <> p_player_id then
    if not public._tank_in_room(p_id) then raise exception 'not in room'; end if;
    -- 방에 없는 사람이면 할 일이 없다
    if not exists (select 1 from public.rooms r, jsonb_array_elements(r.players) e where r.id = p_id and e->>'id' = p_player_id) then return; end if;
    -- 아직 신호가 오는 사람은 빼지 않는다 (방장이 내보내는 것은 kick_player). 화면은 조금 뒤 다시 부른다
    select s.seen_at into seen from public.tank_room_seen s where s.room_id = p_id and s.user_id::text = p_player_id;
    if seen is null then
      perform public._tank_seen(p_id, u.id) from auth.users u where u.id::text = p_player_id;
      if found then return; end if;
    elsif seen > now() - interval '45 seconds' then
      return;
    end if;
  end if;
  perform public._leave_room_unchecked(p_id, p_player_id);
  delete from public.tank_room_seen s where s.room_id = p_id and s.user_id::text = p_player_id and not exists (
    select 1 from public.rooms r, jsonb_array_elements(r.players) e where r.id = p_id and e->>'id' = p_player_id);
end $$;

create or replace function public.join_room(p_id uuid, p_player jsonb) returns public.rooms
language plpgsql security definer set search_path = public as $$
declare r public.rooms; was boolean := public._tank_in_room(p_id);
begin
  if not was then
    perform public._require_open('tank');
    if exists (select 1 from public.rooms where id = p_id and quick_code is not null) then raise exception 'room not found'; end if;
  end if;
  perform public._tank_me(p_player->>'id');
  r := public._join_room_unchecked(p_id, p_player);
  if not was then perform public._tank_seen(p_id, auth.uid()); end if;  -- 바뀐 곳
  return r;
end $$;

create or replace function public.create_room(p_lobby text, p_name text, p_player jsonb) returns public.rooms
language plpgsql security definer set search_path = public as $$
declare r public.rooms; x uuid;
begin
  perform public._require_open('tank');
  perform public._tank_me(p_player->>'id');
  -- 바뀐 곳: 내가 앉아 있던 대기방에서는 나온다 (빈 방은 지워진다)
  for x in select o.id from public.rooms o where o.status = 'waiting' and o.quick_code is null
      and o.players @> jsonb_build_array(jsonb_build_object('id', auth.uid()::text)) order by o.id loop
    perform public.leave_room(x, auth.uid()::text);
  end loop;
  r := public._create_room_unchecked(p_lobby, p_name, p_player);
  perform public._tank_seen(r.id, auth.uid());  -- 바뀐 곳
  return r;
end $$;

-- ---------- 3. 비밀번호를 바꾸면 ----------
-- auth.sessions 를 지우면 그 로그인의 새로 고침 토큰도 같이 지워진다. 로그인 표를 다루지 못해도 비밀번호 바꾸기는 된다 (로그에 남는다)
create or replace function public._end_sessions(p_user uuid, p_keep text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if to_regclass('auth.sessions') is null then return; end if;
  execute 'delete from auth.sessions where user_id = $1 and ($2 is null or id::text <> $2)' using p_user, p_keep;
exception when others then
  raise warning '_end_sessions: %', sqlerrm;
end $$;
revoke all on function public._end_sessions(uuid, text) from public, anon, authenticated;

create or replace function public.change_password(p_old text, p_new text)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  uid uuid := auth.uid();
  cur text;
begin
  if uid is null then raise exception 'not logged in'; end if;
  select u.encrypted_password into cur from auth.users u where u.id = uid for update;
  if not found then raise exception 'not logged in'; end if;
  if coalesce(p_old, '') = '' or cur is null or cur <> crypt(p_old, cur) then raise exception 'wrong password'; end if;
  if char_length(coalesce(p_new, '')) not between 6 and 72 then raise exception 'bad password'; end if;
  -- 아이디(소문자)와 같은 비밀번호는 받지 않는다
  if exists (select 1 from public.profiles p where p.id = uid and lower(p_new) = lower(p.login_id)) then raise exception 'password is id'; end if;
  update auth.users set encrypted_password = crypt(p_new, gen_salt('bf', 10)), updated_at = now() where id = uid;
  -- 바뀐 곳: 이 기기 말고 다른 곳의 로그인을 끝낸다
  perform public._end_sessions(uid, nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id');
end $$;

create or replace function public.admin_reset_password(p_user uuid)
returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  lid text; pw text; b bytea;
  alpha constant text := 'abcdefghijkmnpqrstuvwxyz23456789';
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin) then raise exception 'not admin'; end if;
  select p.login_id into lid from public.profiles p where p.id = p_user;
  if lid is null then raise exception 'user not found'; end if;
  -- 아이디가 아니라 무작위 임시 비밀번호
  b := gen_random_bytes(10);
  select string_agg(substr(alpha, 1 + (get_byte(b, i) % 32), 1), '' order by i) into pw from generate_series(0, 9) i;
  update auth.users set encrypted_password = crypt(pw, gen_salt('bf', 10)), updated_at = now() where id = p_user;
  if not found then raise exception 'user not found'; end if;
  perform public._end_sessions(p_user, null);  -- 바뀐 곳: 예전 로그인을 끝낸다
  return pw;
end $$;

-- ---------- 4. 시아공성전 다시 보기 ----------
create or replace function public.siege_replay_get(p_match bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := public._siege_me(); r public.siege_replays;
begin
  select * into r from public.siege_replays where match_id = p_match;
  if r.match_id is null then raise exception 'no match'; end if;
  -- 바뀐 곳: 목록(siege_replay_list)에 나올 수 있는 판만 — 내 판이거나 대전 랭킹 10위 안 사람의 판
  if me not in (r.host, r.guest) and not exists (select 1 from public.siege_pvp_ranking k where k.place <= 10 and k.user_id in (r.host, r.guest)) then
    raise exception 'no match';
  end if;
  return jsonb_build_object('match', r.match_id, 'seed', r.seed, 'rules', r.rules, 'decks', r.decks, 'skills', r.skills, 'bans', r.bans,
    'names', jsonb_build_array((select nickname from public.profiles where id = r.host), (select nickname from public.profiles where id = r.guest)),
    'inputs', r.inputs, 'winner', r.winner, 'ticks', r.ticks, 'me', case when r.host = me then 0 when r.guest = me then 1 else -1 end);
end $$;
