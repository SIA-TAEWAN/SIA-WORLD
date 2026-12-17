-- 가입 제한 (2026-12-17 사용자): 스크립트·AI 로 계정을 마구 만드는 것을 막는다.
--  · 같은 IP 에서 24시간에 3계정 (signup_ip_day)
--  · 전체 1시간에 5계정 (signup_hour) · 24시간에 20계정 (signup_day)
--  · <아이디>@sia-world.local 이 아닌 이메일로는 가입할 수 없다 (화면의 가입은 늘 이 꼴)
-- Supabase Auth 의 'Before User Created' 훅이 가입 직전에 hook_before_user_created(event) 를 부른다.
-- event.metadata.ip_address = 가입 요청의 IP. 훅은 대시보드 Authentication → Hooks 에서 한 번 켜야 한다
-- (켜기 전에는 이 파일이 아무것도 막지 않는다).
--
-- 세는 것은 '실제로 만들어진 계정'이다: 훅이 지나간 요청을 signup_log 에 적고, 그 아이디의 profiles 가
-- 그 뒤에 생겼으면 가입 1건. 닉네임 겹침처럼 가입이 실패한 요청은 60초 동안만(같은 IP 의 동시 요청 막기) 센다.
-- IP 는 그대로 두지 않고 해시만 적으며 3일 뒤 지운다. IPv6 은 /64 로 묶는다.

create table if not exists public.signup_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  login_id text not null,
  ip_hash text
);
create index if not exists signup_log_at on public.signup_log (at);
create index if not exists signup_log_ip on public.signup_log (ip_hash, at);
alter table public.signup_log enable row level security;
revoke all on public.signup_log from public, anon, authenticated;

insert into public.app_settings (key, value) values
  ('signup_ip_day', '3'::jsonb),
  ('signup_hour', '5'::jsonb),
  ('signup_day', '20'::jsonb)
on conflict (key) do nothing;

-- IP 글자 → 해시 (못 읽는 값 · 빈 값은 null = IP 제한 없이 전체 제한만)
create or replace function public._signup_ip_hash(p_ip text) returns text
language plpgsql immutable set search_path = public as $$
declare a inet; t text := regexp_replace(trim(coalesce(p_ip, '')), '^::ffff:(\d+\.\d+\.\d+\.\d+)$', '\1', 'i');
begin
  if t = '' then return null; end if;
  begin
    a := t::inet;
  exception when others then
    return null;
  end;
  if family(a) = 6 then a := network(set_masklen(a, 64)); end if;
  return encode(sha256(convert_to('sia-signup:' || host(a), 'utf8')), 'hex');
end $$;
revoke all on function public._signup_ip_hash(text) from public, anon, authenticated;

create or replace function public._signup_limit(p_key text, p_default int) returns int
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  select value into v from public.app_settings where key = p_key;
  if v is null or jsonb_typeof(v) <> 'number' then return p_default; end if;
  return least(100000, greatest(0, (v #>> '{}')::numeric))::int;
end $$;
revoke all on function public._signup_limit(text, int) from public, anon, authenticated;

-- 가입해도 되면 null, 아니면 이유 ('signup_bad_email' | 'signup_ip_limit' | 'signup_hour_limit' | 'signup_day_limit').
-- 지나간 요청은 signup_log 에 적는다.
create or replace function public._signup_check(p_email text, p_ip text) returns text
language plpgsql security definer set search_path = public as $$
declare
  login text := lower(split_part(coalesce(p_email, ''), '@', 1));
  h text := public._signup_ip_hash(p_ip);
  n int;
  pend int;
begin
  if coalesce(p_email, '') !~* '^[a-z0-9]{4,16}@sia-world\.local$' then return 'signup_bad_email'; end if;
  perform pg_advisory_xact_lock(hashtext('sia-signup-guard'));
  delete from public.signup_log where at < now() - interval '3 days';

  if h is not null then
    select count(distinct l.login_id) into n from public.signup_log l
     where l.ip_hash = h and l.at > now() - interval '24 hours' and l.login_id <> login
       and (l.at > now() - interval '60 seconds'
         -- 그 아이디의 마지막 요청만 가입으로 센다 (먼저 실패한 다른 IP 의 요청에 남의 가입이 붙지 않게)
         or (exists (select 1 from public.profiles p where p.login_id = l.login_id and p.created_at >= l.at)
             and not exists (select 1 from public.signup_log l2 where l2.login_id = l.login_id and l2.id > l.id)));
    if n >= public._signup_limit('signup_ip_day', 3) then return 'signup_ip_limit'; end if;
  end if;

  -- 훅은 지나갔지만 아직 계정이 안 생긴 요청(60초)도 더한다: 훅과 계정 만들기 사이에 한꺼번에 온 요청이
  -- 서로를 못 보고 모두 지나가는 것을 막는다.
  select count(distinct l.login_id) into pend from public.signup_log l
   where l.at > now() - interval '60 seconds' and l.login_id <> login
     and not exists (select 1 from public.profiles p where p.login_id = l.login_id);
  select count(*) into n from public.profiles p where p.created_at > now() - interval '1 hour';
  if n + pend >= public._signup_limit('signup_hour', 5) then return 'signup_hour_limit'; end if;
  select count(*) into n from public.profiles p where p.created_at > now() - interval '24 hours';
  if n + pend >= public._signup_limit('signup_day', 20) then return 'signup_day_limit'; end if;

  insert into public.signup_log (login_id, ip_hash) values (login, h);
  return null;
end $$;
revoke all on function public._signup_check(text, text) from public, anon, authenticated;

-- Auth 훅. 검사 자체가 고장 나면(예외) 가입을 막지 않는다 — 훅 오류는 모든 가입을 500 으로 만들기 때문.
create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare why text;
begin
  begin
    why := public._signup_check(event->'user'->>'email', event->'metadata'->>'ip_address');
  exception when others then
    raise warning 'signup guard: %', sqlerrm;
    return '{}'::jsonb;
  end;
  if why is null then return '{}'::jsonb; end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', case when why = 'signup_bad_email' then 400 else 429 end,
    'message', why));
end $$;
revoke all on function public.hook_before_user_created(jsonb) from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then return; end if;
  grant usage on schema public to supabase_auth_admin;
  grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
  grant execute on function public._signup_check(text, text) to supabase_auth_admin;
end $$;

-- 관리자: 지금 제한과 최근 가입 수
create or replace function public.admin_signup_guard() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  return jsonb_build_object(
    'ipDay', public._signup_limit('signup_ip_day', 3),
    'hour', public._signup_limit('signup_hour', 5),
    'day', public._signup_limit('signup_day', 20),
    'lastHour', (select count(*) from public.profiles where created_at > now() - interval '1 hour'),
    'lastDay', (select count(*) from public.profiles where created_at > now() - interval '24 hours'),
    'requests', (select count(*) from public.signup_log where at > now() - interval '24 hours'));
end $$;
revoke all on function public.admin_signup_guard() from public, anon;
grant execute on function public.admin_signup_guard() to authenticated;

-- 관리자: 제한 바꾸기 (0 = 그 제한으로 가입 닫기)
create or replace function public.set_signup_limits(p_ip_day int, p_hour int, p_day int) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  if p_ip_day is null or p_hour is null or p_day is null
     or p_ip_day not between 0 and 1000 or p_hour not between 0 and 10000 or p_day not between 0 and 100000 then
    raise exception 'bad value';
  end if;
  insert into public.app_settings (key, value, updated_at, updated_by) values
    ('signup_ip_day', to_jsonb(p_ip_day), now(), auth.uid()),
    ('signup_hour', to_jsonb(p_hour), now(), auth.uid()),
    ('signup_day', to_jsonb(p_day), now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by;
  return public.admin_signup_guard();
end $$;
revoke all on function public.set_signup_limits(int, int, int) from public, anon;
grant execute on function public.set_signup_limits(int, int, int) to authenticated;
