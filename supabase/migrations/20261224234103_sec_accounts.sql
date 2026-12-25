-- 보안 점검 (2026-12-25): 계정
--
-- 1. 관리자 비밀번호 초기화 (← 173_admin_reset_password.sql)
--    전에는 초기화한 비밀번호가 그 계정의 아이디였다 — 아이디를 아는 사람은 초기화된 계정에 들어갈 수 있었다.
--    이제 무작위 임시 비밀번호(10자)를 만들어 넣고, 그 값을 관리자에게 한 번만 돌려준다 (어디에도 적어 두지 않는다).
--    돌려주는 모양은 그대로 text — 전에는 '새 비밀번호 = 아이디'였고 이제는 '새 비밀번호 = 임시 비밀번호'.
--    관리자는 그 값을 본인에게 전하고, 본인은 로그인한 뒤 비밀번호를 바꾼다.
-- 2. 예전 시아탱크 비밀번호 확인 (← 015_unified_login.sql 의 check_legacy · claim_legacy_records)
--    로그인 전(anon)에도 부를 수 있고 횟수 제한이 없어 예전 비밀번호를 끝없이 대입해 볼 수 있었다.
--    가입 화면이 아직 쓰는 함수라 권한은 그대로 두고 틀린 횟수를 센다 (1시간 단위, 맞은 확인은 세지 않는다):
--      · 부르는 곳(주소의 해시)마다 10번 — 한 곳에서 대입해 보는 것을 막는다. 남이 틀려도 진짜 주인은 막히지 않는다.
--      · 예전 아이디마다 100번 — 주소를 바꿔 가며 대입해 보는 것의 위쪽 한도.
--    넘으면 비밀번호를 보지 않고 check_legacy 는 'limit', claim_legacy_records 는 0 을 돌려준다.
--    (이어받을 기록이 있는 아이디만 센다 — 아무 이름으로 줄을 쌓지 못한다.)
-- 3. change_password (← 174_change_password.sql): 새 비밀번호가 내 아이디와 같으면 'password is id' 로 거절한다
--    (화면 shared/auth.js 도 같은 확인을 먼저 한다).
--
-- 확인: node --experimental-strip-types scripts/pg-sec-accounts.ts <pglite 폴더>

-- ---------- 1. 관리자 비밀번호 초기화: 무작위 임시 비밀번호 ----------

-- 헷갈리는 글자(l · o · 0 · 1)를 뺀 32자에서 10자 (50비트). 로그인은 Supabase Auth 가 bcrypt 로 확인한다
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
  -- 바뀐 곳: 아이디가 아니라 무작위 임시 비밀번호
  b := gen_random_bytes(10);
  select string_agg(substr(alpha, 1 + (get_byte(b, i) % 32), 1), '' order by i) into pw from generate_series(0, 9) i;
  update auth.users set encrypted_password = crypt(pw, gen_salt('bf', 10)), updated_at = now() where id = p_user;
  if not found then raise exception 'user not found'; end if;
  return pw;
end $$;
revoke all on function public.admin_reset_password(uuid) from public, anon;
grant execute on function public.admin_reset_password(uuid) to authenticated;

-- ---------- 2. 예전 비밀번호 확인: 틀린 횟수 제한 ----------

-- 틀린 횟수 (1시간 단위). key = 'name:<예전 아이디 소문자>' 또는 'ip:<주소 해시>'.
-- 계정 줄이 아니라 옛 시아탱크 이름 · 주소 해시라 profiles 를 가리키지 않는다
create table if not exists public.legacy_pw_attempts (
  key text primary key,
  fails int not null default 0,
  first_at timestamptz not null default now()
);
alter table public.legacy_pw_attempts enable row level security;
revoke all on public.legacy_pw_attempts from anon, authenticated;

-- 한도: 부르는 곳마다 · 예전 아이디마다
create or replace function public._legacy_pw_max_client() returns int
language sql immutable as $$ select 10 $$;
revoke all on function public._legacy_pw_max_client() from public, anon, authenticated;
create or replace function public._legacy_pw_max_name() returns int
language sql immutable as $$ select 100 $$;
revoke all on function public._legacy_pw_max_name() from public, anon, authenticated;

-- 부르는 곳의 열쇠: 요청 머리말의 주소(cf-connecting-ip, 없으면 x-forwarded-for 의 첫 주소)를 가입 제한과 같은 해시로
-- (_signup_ip_hash: IPv6 는 /64). 주소를 못 읽으면 모두 한 열쇠 'ip:none' 을 같이 쓴다
create or replace function public._legacy_pw_client() returns text
language plpgsql stable security definer set search_path = public as $$
declare h json; ip text;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
    ip := coalesce(nullif(trim(h->>'cf-connecting-ip'), ''), nullif(trim(split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1)), ''));
  exception when others then
    ip := null;
  end;
  return 'ip:' || coalesce(public._signup_ip_hash(ip), 'none');
end $$;
revoke all on function public._legacy_pw_client() from public, anon, authenticated;

-- 이 아이디의 비밀번호를 지금 더 대 볼 수 없나. 같은 아이디 · 같은 곳의 확인은 한 번에 하나씩 (늘 아이디 → 주소 순서로 잠근다)
create or replace function public._legacy_pw_limited(p_name text) returns boolean
language plpgsql security definer set search_path = public as $$
declare ck text := public._legacy_pw_client(); nk text := 'name:' || p_name;
begin
  perform pg_advisory_xact_lock(hashtext('legacy-pw:' || nk));
  perform pg_advisory_xact_lock(hashtext('legacy-pw:' || ck));
  delete from public.legacy_pw_attempts where key in (nk, ck) and first_at < now() - interval '1 hour';
  return coalesce((select fails from public.legacy_pw_attempts where key = ck), 0) >= public._legacy_pw_max_client()
      or coalesce((select fails from public.legacy_pw_attempts where key = nk), 0) >= public._legacy_pw_max_name();
end $$;
revoke all on function public._legacy_pw_limited(text) from public, anon, authenticated;

-- 틀린 확인 한 번을 적는다 (아이디 · 부르는 곳 둘 다). 맞은 확인은 부르지 않는다
create or replace function public._legacy_pw_fail(p_name text) returns void
language sql security definer set search_path = public as $$
  insert into public.legacy_pw_attempts (key, fails) values ('name:' || p_name, 1), (public._legacy_pw_client(), 1)
  on conflict (key) do update set fails = public.legacy_pw_attempts.fails + 1;
$$;
revoke all on function public._legacy_pw_fail(text) from public, anon, authenticated;

-- 015 의 정의 + 횟수 제한. 돌려주는 값에 'limit' 이 늘었다 (너무 많이 틀림 — 1시간 뒤에 다시)
create or replace function public.check_legacy(p_login text, p_pw text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare
  a public.accounts; any_found boolean := false;
  key text := lower(trim(coalesce(p_login, ''))); try boolean := coalesce(p_pw, '') <> ''; limited boolean := false;
begin
  if try then limited := public._legacy_pw_limited(key); end if;   -- 바뀐 곳
  for a in
    select * from public.accounts ac where lower(ac.name) = key
      and (exists (select 1 from public.player_points pp where pp.legacy_id = ac.name and pp.user_id is null)
        or exists (select 1 from public.target_scores ts where ts.legacy_id = ac.name and ts.user_id is null))
  loop
    any_found := true;
    if try and not limited and a.pw_hash = crypt(p_pw, a.pw_hash) then return 'ok'; end if;   -- 맞은 확인은 세지 않는다
  end loop;
  if not any_found then return 'none'; end if;
  if not try then return 'wrong'; end if;
  if limited then return 'limit'; end if;   -- 바뀐 곳: 비밀번호를 보지 않는다
  perform public._legacy_pw_fail(key);      -- 바뀐 곳
  perform pg_sleep(0.3); -- 무작정 대입하기 어렵게
  return 'wrong';
end $$;
revoke all on function public.check_legacy(text, text) from public;
grant execute on function public.check_legacy(text, text) to anon, authenticated;

-- 015 의 정의 + 같은 횟수 제한 (가입한 뒤 이 함수로 대입해 보는 길도 같이 막는다)
create or replace function public.claim_legacy_records(p_old_pw text)
returns int language plpgsql security definer set search_path = public, extensions as $$
declare my_login text; a public.accounts; n int := 0; c int; matched boolean := false; any_found boolean := false;
begin
  select login_id into my_login from public.profiles where id = auth.uid();
  if my_login is null then return 0; end if;
  if coalesce(p_old_pw, '') = '' then return 0; end if;
  if public._legacy_pw_limited(my_login) then return 0; end if;   -- 바뀐 곳
  for a in select * from public.accounts ac where lower(ac.name) = my_login loop
    any_found := true;
    continue when a.pw_hash <> crypt(p_old_pw, a.pw_hash);
    matched := true;
    update public.player_points set user_id = auth.uid()
     where legacy_id = a.name and user_id is null
       and not exists (select 1 from public.player_points x where x.user_id = auth.uid());
    get diagnostics c = row_count; n := n + c;
    update public.target_scores set user_id = auth.uid()
     where legacy_id = a.name and user_id is null
       and not exists (select 1 from public.target_scores x where x.user_id = auth.uid());
    get diagnostics c = row_count; n := n + c;
  end loop;
  if not matched then
    if any_found then perform public._legacy_pw_fail(my_login); end if;   -- 바뀐 곳
    perform pg_sleep(0.3);
  end if;
  return n;
end $$;
revoke all on function public.claim_legacy_records(text) from public, anon;
grant execute on function public.claim_legacy_records(text) to authenticated;

-- ---------- 3. 내 비밀번호 바꾸기: 아이디와 같은 비밀번호는 안 된다 ----------

-- ← 174_change_password.sql, 한 줄을 더했다. 오류: 'not logged in' · 'wrong password' · 'bad password' · 'password is id'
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
  -- 바뀐 곳: 아이디(소문자)와 같은 비밀번호는 받지 않는다
  if exists (select 1 from public.profiles p where p.id = uid and lower(p_new) = lower(p.login_id)) then raise exception 'password is id'; end if;
  update auth.users set encrypted_password = crypt(p_new, gen_salt('bf', 10)), updated_at = now() where id = uid;
end $$;
revoke all on function public.change_password(text, text) from public, anon;
grant execute on function public.change_password(text, text) to authenticated;
