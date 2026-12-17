-- 캐릭터 삭제 (2026-12-17 주인): 로그인(auth.users = 아이디 + 비밀번호)만 남기고 그 사람의 정보를 닉네임까지 모두 지운다.
-- 다음에 로그인하면 새 닉네임을 정하고 처음 온 사람처럼 시작한다. 계정(로그인) 삭제는 하지 않는다 (주인).
--
--  · delete_my_character(비밀번호)   본인. 비밀번호 확인(change_password 와 같은 방식), 관리자는 못 함, 24시간에 한 번
--  · admin_delete_character(user)    관리자: 다른 사람(관리자 빼고)의 캐릭터 삭제 (가짜 계정 정리). 하루 제한 없음
--  · create_my_character(닉네임)     프로필이 없는 로그인 사용자가 새 캐릭터(profiles 줄)를 만든다 (닉네임 규칙 = set_nickname)
--  · _delete_character(user, 관리자) 실제로 지우는 내부 함수:
--      1. profiles 줄을 먼저 잠근다 (for update)
--      2. 게임 중인 카드 방(맞고·카지노, 다른 사람이 같이 있는 판)이 있으면 'in game' (판 정산 중에 자리가 사라지지 않게)
--         기다리는 방 · 룰렛은 나가기(_leave)처럼 비우고, 사람이 아무도 안 남은 방은 지운다
--      3. 다른 방의 'AI <나>' 자리는 띠 이름 AI 로 (돈은 그대로 — 진행 중인 판의 돈이 바뀌지 않게), ai_used 에서 뺀다
--      4. 시아탱크 대기실(rooms: host_id text · players jsonb · gone, FK 없음) — 나만 빼고(방장이면 남은 첫 사람에게 넘김), 빈 방은 지운다
--         tank_matches(players · claims · paid, FK 없음)도 나만 빼고 줄은 남긴다 (같이 한 사람의 결과 · 코인이 사라지지 않게)
--      5. 시아배구 volleyball_matches.left_claim · right_claim(FK 없음) 이 나면 null (사람 열은 FK 가 set null 로 비운다)
--      6. 오픈빌리지 ov_world.state(모두가 같이 쓰는 땅 JSON): 내 건물 · seen · joined · mail · net 을 빼고,
--         남의 우편 · 소식(ov_profiles.state.news)의 by(나) 를 뺀다. world version 을 올려 오픈빌리지 함수가 다시 읽게
--      7. auth.users(id) 를 on delete cascade 로 가리키는 public 표의 모든 열 (auth 스키마의 로그인 표는 건드리지 않는다) (pg_constraint 에서 그때그때 찾는다 → 나중에 생긴 표도 지운다):
--         daily_scores · race_runs · race_weekly · race_ghosts · roulette_bets · bubble_diag_logs · village_fest_gifts …
--         (profiles 와 character_resets 는 빼고, race_rounds 는 아래 8)
--      8. race_rounds(created_by): 다른 사람이 달린 라운드는 남기고 created_by 를 그 사람으로, 나머지는 지운다.
--         app_settings.updated_by(관리자만 쓰는 열, auth.users set null) 도 비운다
--      9. delete from profiles → profiles 를 가리키는 FK 155개가 cascade(지움) · 6개가 set null (game_rooms.host_id 등)
--     10. character_resets 에 남긴다 (24시간 제한 · 기록)
-- 남기는 것: auth.users (로그인), signup_log (아이디 글자만, 3일 뒤 지워짐), 예전 이름 기반 표(accounts · player_points.legacy_id ·
-- target_scores.legacy_id — uuid 없이 옛 시아탱크 이름만, 015 이전 기록).
-- Storage nyang-photos/<user>/ 의 사진 파일은 SQL 이 지우지 않는다 (본인 삭제는 화면이 먼저 지운다: shared/auth.js deleteMyCharacter).
-- 확인: node --experimental-strip-types scripts/pg-character-delete.ts <pglite 폴더>

create table if not exists public.character_resets (
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now(),
  by_admin boolean not null default false,
  primary key (user_id, at)
);
alter table public.character_resets enable row level security;
revoke all on public.character_resets from public, anon, authenticated;

-- 오늘의 도전 1위 보상 기록: 받은 사람이 캐릭터를 지워도 (게임, 날) 줄은 남긴다 (user_id 만 비운다).
-- 줄이 사라지면 _daily_top_settle 이 '아직 안 준 날'로 보고 사흘 안에 다음 사람에게 또 준다 (같은 날 보상이 두 번).
alter table public.daily_top_rewards alter column user_id drop not null;
alter table public.daily_top_rewards drop constraint if exists daily_top_rewards_user_id_fkey;
alter table public.daily_top_rewards add constraint daily_top_rewards_user_id_fkey
  foreign key (user_id) references public.profiles(id) on delete set null;

create or replace function public._delete_character(p_user uuid, p_by_admin boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  me text := p_user::text;
  r record;
  w public.ov_world;
  st jsonb;
  others int;
begin
  -- 1. 프로필을 먼저 잠근다 (같은 사람을 두 번 지우거나, 지우는 사이 닉네임을 바꾸지 않게)
  perform 1 from public.profiles where id = p_user for update;
  if not found then raise exception 'no character'; end if;

  -- 2. 카드 방 (맞고 · 카지노 · 룰렛)
  for r in
    select distinct g.id, g.status, g.game from public.room_seats s join public.game_rooms g on g.id = s.room_id
    where s.user_id = p_user or s.pending_user_id = p_user
  loop
    select count(*) into others from public.room_seats s
    where s.room_id = r.id and s.user_id is not null and s.user_id <> p_user and not s.left_game;
    if r.status <> 'waiting' and r.game <> 'roulette'
       and exists (select 1 from public.room_seats s where s.room_id = r.id and s.user_id = p_user) then
      -- 판이 도는 중: 다른 사람이 있으면 그 판이 끝난 뒤에 (자리가 사라지면 정산이 꼬인다), 없으면 방째로 지운다
      if others > 0 then raise exception 'in game'; end if;
      delete from public.game_rooms where id = r.id;
    else
      perform public._leave(p_user, r.id);
      if others = 0 and not exists (select 1 from public.room_seats s where s.room_id = r.id and s.pending_user_id is not null and s.pending_user_id <> p_user) then
        delete from public.game_rooms where id = r.id;
      end if;
    end if;
  end loop;

  -- 3. 'AI <나>' 자리 (20261213040548_ai_bankroll.sql): 띠 이름 AI 로. ai_stack 은 그대로 두어 트리거가 다시 고르지 않는다
  update public.room_seats set ai_user = null, nickname = 'AI ' || public._zodiac_name(avatar)
  where ai_user = p_user and user_id is null;
  update public.game_rooms set ai_used = array_remove(ai_used, p_user) where p_user = any(ai_used);

  -- 4. 시아탱크 대기실 · 판 확인 기록: 같이 있던 사람의 방 · 판 결과가 사라지지 않게 나만 뺀다
  --    방: 내가 방장이면 남은 첫 사람에게 넘긴다 (035 의 나가기와 같다). 아무도 안 남은 방만 지운다
  update public.rooms tr set
    players = x.rest,
    host_id = case when tr.host_id = me then x.rest->0->>'id' else tr.host_id end,
    gone = array_remove(tr.gone, me),
    updated_at = now()
  from (select r2.id, coalesce((select jsonb_agg(e order by i) from jsonb_array_elements(r2.players) with ordinality t(e, i)
                                where e->>'id' is distinct from me), '[]'::jsonb) as rest
        from public.rooms r2
        where r2.host_id = me or me = any(r2.gone) or r2.players @> jsonb_build_array(jsonb_build_object('id', me))) x
  where tr.id = x.id;
  delete from public.rooms where jsonb_array_length(players) = 0;
  --    판 기록: 다른 사람이 아직 결과를 보내거나 받을 수 있으므로 (tank_match_report_verified · 매분 정산) 줄은 남기고
  --    players · claims · paid 에서 나만 뺀다. 나 혼자였던 판만 지운다 (남은 줄은 3일 뒤 정리된다)
  update public.tank_matches m set
    players = coalesce((select jsonb_agg(e order by i) from jsonb_array_elements(m.players) with ordinality t(e, i)
                        where e->>'id' is distinct from me), '[]'::jsonb),
    claims = m.claims - me,
    paid = array_remove(m.paid, p_user)
  where m.players @> jsonb_build_array(jsonb_build_object('id', me)) or m.claims ? me or p_user = any(m.paid);
  delete from public.tank_matches where jsonb_array_length(players) = 0;

  -- 5. 시아배구: 내가 지목된 상대 칸
  update public.volleyball_matches set left_claim = null where left_claim = p_user;
  update public.volleyball_matches set right_claim = null where right_claim = p_user;

  -- 6. 오픈빌리지 같이 쓰는 땅
  select * into w from public.ov_world where id = 1 for update;
  if found and jsonb_typeof(w.state) = 'object' then
    st := w.state;
    if jsonb_typeof(st->'items') = 'object' then
      st := jsonb_set(st, '{items}', coalesce((select jsonb_object_agg(k, v) from jsonb_each(st->'items') e(k, v) where v->>'o' is distinct from me), '{}'::jsonb));
    end if;
    for r in select unnest(array['seen', 'joined', 'mail', 'net']) as k loop
      if jsonb_typeof(st->r.k) = 'object' then st := jsonb_set(st, array[r.k], (st->r.k) - me); end if;
    end loop;
    if jsonb_typeof(st->'mail') = 'object' then
      st := jsonb_set(st, '{mail}', coalesce((
        select jsonb_object_agg(k, case when jsonb_typeof(v) = 'array'
          then coalesce((select jsonb_agg(case when m->>'by' = me then m - 'by' else m end order by i) from jsonb_array_elements(v) with ordinality x(m, i)), '[]'::jsonb)
          else v end)
        from jsonb_each(st->'mail') e(k, v)), '{}'::jsonb));
    end if;
    if st is distinct from w.state then
      update public.ov_world set state = st, version = version + 1, updated_at = now() where id = 1;
    end if;
  end if;
  update public.ov_profiles set state = jsonb_set(state, '{news}', coalesce((
      select jsonb_agg(case when m->>'by' = me then m - 'by' else m end order by i)
      from jsonb_array_elements(state->'news') with ordinality x(m, i)), '[]'::jsonb)),
    version = version + 1, updated_at = now()
  where user_id <> p_user and jsonb_typeof(state->'news') = 'array' and state->'news' @> jsonb_build_array(jsonb_build_object('by', me));
  -- 남이 오늘 나를 서리한 표시 (seoriDone = 건물 주인 id 들, 하루 뒤 비워진다)
  update public.ov_profiles set state = jsonb_set(state, '{seoriDone}', (state->'seoriDone') - me),
    version = version + 1, updated_at = now()
  where user_id <> p_user and jsonb_typeof(state->'seoriDone') = 'array' and state->'seoriDone' ? me;

  -- 7. auth.users 를 직접 가리키는 표 (on delete cascade 인 한 열짜리 FK 전부. 새 표도 저절로 들어온다)
  for r in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      join pg_class k on k.oid = c.conrelid
    -- public 표만: auth.identities · auth.sessions 같은 Supabase 로그인 표도 auth.users 를 cascade 로 가리키지만 로그인은 남긴다
    where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and c.confdeltype = 'c' and array_length(c.conkey, 1) = 1
      and k.relnamespace = 'public'::regnamespace
      and c.conrelid not in ('public.profiles'::regclass, 'public.character_resets'::regclass, 'public.race_rounds'::regclass)
  loop
    execute format('delete from %s where %I = $1', r.tbl, r.col) using p_user;
  end loop;

  -- 8. 시아레이스 라운드: 다른 사람이 달린 라운드는 남기고(그 사람의 기록이 같이 지워지지 않게) 만든 사람을 그 사람으로 바꾼다
  --    (created_by 는 not null 이고, 라운드를 너무 자주 만드는지 볼 때만 쓴다)
  update public.race_rounds rr set created_by = (
      select x.user_id from public.race_runs x where x.room_key = rr.room_key and x.round = rr.round and x.user_id <> p_user
      order by x.created_at, x.user_id limit 1)
  where rr.created_by = p_user
    and exists (select 1 from public.race_runs x where x.room_key = rr.room_key and x.round = rr.round and x.user_id <> p_user);
  delete from public.race_rounds where created_by = p_user;
  -- 관리자만 쓰는 열이라 보통은 없지만, 예전에 관리자였던 사람이면 비운다
  update public.app_settings set updated_by = null where updated_by = p_user;

  -- 9. 프로필 (profiles 를 가리키는 표는 모두 cascade · set null)
  delete from public.profiles where id = p_user;

  -- 10. 기록
  insert into public.character_resets (user_id, by_admin) values (p_user, p_by_admin);
end $$;
revoke all on function public._delete_character(uuid, boolean) from public, anon, authenticated;

-- 본인 캐릭터 삭제. 오류: 'not logged in' · 'no character' · 'wrong password' · 'admin cannot' · 'too soon' · 'in game'
create or replace function public.delete_my_character(p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  uid uuid := auth.uid();
  cur text;
  adm boolean;
begin
  if uid is null then raise exception 'not logged in'; end if;
  select is_admin into adm from public.profiles where id = uid;
  if not found then raise exception 'no character'; end if;
  select u.encrypted_password into cur from auth.users u where u.id = uid;
  if not found then raise exception 'not logged in'; end if;
  if coalesce(p_password, '') = '' or cur is null or cur <> crypt(p_password, cur) then raise exception 'wrong password'; end if;
  if adm then raise exception 'admin cannot'; end if;
  if exists (select 1 from public.character_resets c where c.user_id = uid and not c.by_admin and c.at > now() - interval '24 hours') then
    raise exception 'too soon';
  end if;
  perform public._delete_character(uid, false);
end $$;
revoke all on function public.delete_my_character(text) from public, anon;
grant execute on function public.delete_my_character(text) to authenticated;

-- 관리자: 다른 사람의 캐릭터 삭제. 오류: 'not logged in' · 'not admin' · 'user not found' · 'admin cannot' · 'in game'
create or replace function public.admin_delete_character(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare adm boolean;
begin
  if auth.uid() is null then raise exception 'not logged in'; end if;
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin) then raise exception 'not admin'; end if;
  select is_admin into adm from public.profiles where id = p_user;
  if not found then raise exception 'user not found'; end if;
  if adm then raise exception 'admin cannot'; end if;
  perform public._delete_character(p_user, true);
end $$;
revoke all on function public.admin_delete_character(uuid) from public, anon;
grant execute on function public.admin_delete_character(uuid) to authenticated;

-- 새 캐릭터: 프로필이 없는 로그인 사용자 (캐릭터를 지운 사람). 아이디 = 이메일 앞부분 (가입 트리거 handle_new_user 와 같다).
-- 오류: 'not logged in' · 'has character' · 'bad account' · 'bad nickname' · 'nickname taken'. 새 닉네임을 돌려준다.
-- 지갑 등은 처음 쓸 때 만들어진다 (_ensure_wallet …) — 가입 때와 같다.
create or replace function public.create_my_character(p_nickname text) returns text
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  nick text := trim(coalesce(p_nickname, ''));
  em text;
begin
  if uid is null then raise exception 'not logged in'; end if;
  if exists (select 1 from public.profiles where id = uid) then raise exception 'has character'; end if;
  select u.email into em from auth.users u where u.id = uid;
  if not found then raise exception 'not logged in'; end if;
  if coalesce(em, '') !~ '^[a-z0-9]{4,16}@sia-world\.local$' then raise exception 'bad account'; end if;
  if nick !~ '^[가-힣a-zA-Z0-9]{2,8}$' then raise exception 'bad nickname'; end if;
  if exists (select 1 from public.profiles where nickname = nick) then raise exception 'nickname taken'; end if;
  begin
    insert into public.profiles (id, login_id, nickname) values (uid, split_part(em, '@', 1), nick);
  exception when unique_violation then
    -- 같은 닉네임을 동시에 가져간 경우 · 같은 사람이 두 번 누른 경우
    if exists (select 1 from public.profiles where id = uid) then raise exception 'has character'; end if;
    raise exception 'nickname taken';
  end;
  return nick;
end $$;
revoke all on function public.create_my_character(text) from public, anon;
grant execute on function public.create_my_character(text) to authenticated;

-- 아이디 중복 확인: 캐릭터를 지운 사람은 profiles 줄이 없어도 로그인(auth.users)은 남아 있다 → 그 아이디로 새로 가입할 수 없다
create or replace function public.login_id_taken(p_login text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where login_id = lower(trim(coalesce(p_login, ''))))
      or exists (select 1 from auth.users where email = lower(trim(coalesce(p_login, ''))) || '@sia-world.local');
$$;
revoke all on function public.login_id_taken(text) from public, anon, authenticated;
grant execute on function public.login_id_taken(text) to anon, authenticated;
