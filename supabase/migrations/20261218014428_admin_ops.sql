-- 운영 설정을 엘리멘탈 나이츠 운영자 페이지로 옮기기 (2026-12-18 주인).
-- 운영자 페이지(다른 저장소의 정적 HTML)가 관리자 계정으로 로그인해 아래 함수를 직접 부른다. 로비의 관리자 설정은 없어진다.
--  1. admin_set_admin(user, admin)   관리자 권한 주기 · 빼기 (+ admin_role_log 기록) — 원래 관리자(주인)만
--     admin_me()                     → { is_admin, owner } (운영자 페이지가 주인 전용 단추를 숨긴다)
--     admin_reset_password           관리자 계정의 비밀번호 초기화는 주인만 (173 의 정의를 바꾼다)
--  2. admin_list_accounts()          is_admin 도 돌려준다 (173 의 정의를 바꾼다)
--  3. 게임 소식: Storage 공개 버킷 game-news 의 그림을 게임 · 로비 첫 화면에 팝업으로 (shared/news-popup.js)
--     game_news 표 + admin_game_news_create / _list / _end, game_news_list(game)
-- 관리자가 되면 기존 is_admin 효과(랭킹에서 빠짐 · 보상 잠금 없음 · 닫힌 게임 들어가기 …)를 그대로 따른다.

-- 지금 로그인한 사람이 관리자인가 (Storage 정책이 쓴다. profiles.is_admin 은 클라이언트가 못 읽는 열이라(098) 함수로)
create or replace function public._is_admin_me() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false)
$$;
revoke all on function public._is_admin_me() from public, anon;
grant execute on function public._is_admin_me() to authenticated;

-- ---------- 1. 관리자 권한 ----------
-- 누가 누구를 언제 바꿨나. 바뀐 사람의 캐릭터가 지워지면 그 줄도, 바꾼 사람이 지워지면 by 만 비운다
create table if not exists public.admin_role_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  is_admin boolean not null,
  changed_by uuid references public.profiles(id) on delete set null,
  changed_at timestamptz not null default now()
);
create index if not exists admin_role_log_user_idx on public.admin_role_log (user_id);
alter table public.admin_role_log enable row level security;
revoke all on table public.admin_role_log from public, anon, authenticated;

-- 원래 관리자(주인) = 관리자이면서 admin_role_log 에 권한을 받은 기록이 없는 사람 (SQL 로 직접 준 계정).
-- 운영자 페이지에서 권한을 받은 관리자는 주인의 권한을 빼거나 주인 비밀번호를 바꿔 계정을 가져갈 수 없다.
create or replace function public._is_root_admin(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = p_user), false)
    and not exists (select 1 from public.admin_role_log l where l.user_id = p_user and l.is_admin)
$$;
revoke all on function public._is_root_admin(uuid) from public, anon, authenticated;

-- 로그인한 사람: 내가 관리자인가 · 주인인가 { is_admin, owner } (관리자가 아니면 둘 다 false)
create or replace function public.admin_me() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); adm boolean;
begin
  if me is null then raise exception 'need login'; end if;
  adm := coalesce((select p.is_admin from public.profiles p where p.id = me), false);
  return jsonb_build_object('is_admin', adm, 'owner', adm and public._is_root_admin(me));
end $$;
revoke all on function public.admin_me() from public, anon;
grant execute on function public.admin_me() to authenticated;

-- 주인만: p_user 의 관리자 권한을 p_admin 으로. 관리자가 아니면 'not admin', 주인이 아니면 'not owner'.
-- 자기 자신은 못 바꾼다 ('self', 그래서 주인은 늘 남는다), 없는 사람 'no user'. 동시에 여러 번 오면 한 줄로 세운다.
create or replace function public.admin_set_admin(p_user uuid, p_admin boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  was boolean;
begin
  if me is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = me and is_admin) then raise exception 'not admin'; end if;
  -- 관리자 권한 바꾸기는 한 번에 하나씩 (잠근 뒤에 관리자인지 다시 본다 — 그 사이 빠졌을 수 있다)
  perform pg_advisory_xact_lock(hashtextextended('admin_set_admin', 0));
  if not exists (select 1 from public.profiles where id = me and is_admin) then raise exception 'not admin'; end if;
  if not public._is_root_admin(me) then raise exception 'not owner'; end if;
  if p_admin is null then raise exception 'bad value'; end if;
  if p_user is null then raise exception 'no user'; end if;
  if p_user = me then raise exception 'self'; end if;
  select is_admin into was from public.profiles where id = p_user for update;
  if not found then raise exception 'no user'; end if;
  if not p_admin and not exists (select 1 from public.profiles where is_admin and id <> p_user) then raise exception 'last admin'; end if;
  if was is distinct from p_admin then
    update public.profiles set is_admin = p_admin where id = p_user;
    insert into public.admin_role_log (user_id, is_admin, changed_by) values (p_user, p_admin, me);
  end if;
  return jsonb_build_object('ok', true, 'is_admin', p_admin);
end $$;
revoke all on function public.admin_set_admin(uuid, boolean) from public, anon;
grant execute on function public.admin_set_admin(uuid, boolean) to authenticated;

-- 관리자만: 그 계정의 비밀번호를 아이디로 초기화 (173 그대로) + 대상이 관리자면 주인만 ('not owner')
create or replace function public.admin_reset_password(p_user uuid)
returns text
language plpgsql security definer set search_path = public, extensions as $$
declare lid text;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin) then raise exception 'not admin'; end if;
  if exists (select 1 from public.profiles p where p.id = p_user and p.is_admin) and not public._is_root_admin(auth.uid()) then
    raise exception 'not owner';
  end if;
  select p.login_id into lid from public.profiles p where p.id = p_user;
  if lid is null then raise exception 'user not found'; end if;
  update auth.users set encrypted_password = crypt(lid, gen_salt('bf', 10)), updated_at = now() where id = p_user;
  if not found then raise exception 'user not found'; end if;
  return lid;
end $$;
revoke all on function public.admin_reset_password(uuid) from public, anon;
grant execute on function public.admin_reset_password(uuid) to authenticated;

-- ---------- 2. 계정 목록에 is_admin ----------
-- 돌려주는 열이 바뀌어 create or replace 로는 안 된다 (173 의 정의를 지우고 다시 만든다)
drop function if exists public.admin_list_accounts();
create function public.admin_list_accounts()
returns table (id uuid, login_id text, nickname text, is_admin boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin) then raise exception 'not admin'; end if;
  return query select p.id, p.login_id, p.nickname, p.is_admin from public.profiles p order by p.login_id;
end $$;
revoke all on function public.admin_list_accounts() from public, anon;
grant execute on function public.admin_list_accounts() to authenticated;

-- ---------- 3. 게임 소식 (그림 팝업) ----------
-- 그림 파일: 공개 버킷 game-news (누구나 공개 주소로 읽고, 올리기 · 바꾸기 · 지우기는 관리자만).
-- storage 스키마가 없는 곳(PGlite 검사)에서는 건너뛰고, 권한이 모자라면 배포를 멈추지 않고 경고만 (소식이 안 보일 뿐).
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then return; end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('game-news', 'game-news', true, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do update set public = true, file_size_limit = 1048576, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

  drop policy if exists game_news_select on storage.objects;
  drop policy if exists game_news_insert on storage.objects;
  drop policy if exists game_news_update on storage.objects;
  drop policy if exists game_news_delete on storage.objects;
  -- 공개 버킷은 공개 주소로 정책 없이 읽힌다. 목록 · 덮어쓰기(upsert)에 필요한 select 는 관리자만
  create policy game_news_select on storage.objects for select to authenticated
    using (bucket_id = 'game-news' and public._is_admin_me());
  create policy game_news_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'game-news' and public._is_admin_me());
  create policy game_news_update on storage.objects for update to authenticated
    using (bucket_id = 'game-news' and public._is_admin_me())
    with check (bucket_id = 'game-news' and public._is_admin_me());
  create policy game_news_delete on storage.objects for delete to authenticated
    using (bucket_id = 'game-news' and public._is_admin_me());
exception when insufficient_privilege then
  raise warning 'game-news: storage 권한 없음 (%) — 게임 소식 그림을 올릴 수 없다', sqlerrm;
end $$;

-- game: 'lobby' (로비) · 'all' (모든 게임과 로비) · 게임 id. path: 버킷 안 파일 이름
create table if not exists public.game_news (
  id uuid primary key default gen_random_uuid(),
  game text not null check (game ~ '^[a-z0-9-]{1,24}$'),
  path text not null check (path ~ '^[a-z0-9-]{1,80}\.(jpg|png|webp)$'),
  memo text not null default '' check (char_length(memo) <= 60),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists game_news_live_idx on public.game_news (game, ends_at);
alter table public.game_news enable row level security;
revoke all on table public.game_news from public, anon, authenticated;

-- 관리자만: 소식 하나 만들기 → { id }. 기간은 최대 60일, 끝은 지금보다 뒤 (아니면 'bad time'). p_starts 가 null 이면 지금부터.
-- 메모는 공백을 정리해 60자까지 ('bad memo'). 오류 낱말은 운영자 페이지와 맞춘 것이다
create or replace function public.admin_game_news_create(p_game text, p_path text, p_starts timestamptz, p_ends timestamptz, p_memo text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  st timestamptz := coalesce(p_starts, now());
  memo text := btrim(regexp_replace(coalesce(p_memo, ''), '\s+', ' ', 'g'));
  nid uuid;
begin
  if me is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = me and is_admin) then raise exception 'not admin'; end if;
  if p_game is null or p_game !~ '^[a-z0-9-]{1,24}$' then raise exception 'bad game'; end if;
  if p_path is null or p_path !~ '^[a-z0-9-]{1,80}\.(jpg|png|webp)$' then raise exception 'bad path'; end if;
  if p_ends is null or p_ends <= st or p_ends <= now() or p_ends - st > interval '60 days' then raise exception 'bad time'; end if;
  if char_length(memo) > 60 then raise exception 'bad memo'; end if;
  insert into public.game_news (game, path, memo, starts_at, ends_at, created_by)
  values (p_game, p_path, memo, st, p_ends, me)
  returning id into nid;
  return jsonb_build_object('id', nid);
end $$;
revoke all on function public.admin_game_news_create(text, text, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.admin_game_news_create(text, text, timestamptz, timestamptz, text) to authenticated;

-- 관리자만: 아직 끝나지 않은 소식 (곧 시작할 것 포함) 최신순
create or replace function public.admin_game_news_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'game', n.game, 'path', n.path, 'memo', n.memo,
    'starts_at', n.starts_at, 'ends_at', n.ends_at, 'created_at', n.created_at) order by n.created_at desc, n.id), '[]'::jsonb)
  into out
  from public.game_news n where n.ends_at > now();
  return out;
end $$;
revoke all on function public.admin_game_news_list() from public, anon;
grant execute on function public.admin_game_news_list() to authenticated;

-- 관리자만: 소식을 지금 끝낸다 (그림 파일은 운영자 페이지가 Storage 에서 따로 지운다) → { ok }
create or replace function public.admin_game_news_end(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  -- 아직 시작 전인 것은 시작도 지금으로 당긴다 (끝 > 시작 을 지키게)
  update public.game_news
  set starts_at = least(starts_at, now() - interval '1 second'), ends_at = now()
  where id = p_id and ends_at > now();
  if not found then
    if not exists (select 1 from public.game_news where id = p_id) then raise exception 'no news'; end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.admin_game_news_end(uuid) from public, anon;
grant execute on function public.admin_game_news_end(uuid) to authenticated;

-- 로그인한 사람: 지금 기간 안인 p_game · 'all' 소식 [{ id, path }] (형식이 틀린 이름이면 빈 목록).
-- 그 게임 전용 소식이 'all' 보다 먼저, 그 안에서 최신순, 최대 20개 — 화면이 숨김 · 닫음을 거른 뒤 3장으로 자른다
create or replace function public.game_news_list(p_game text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if p_game is null or p_game !~ '^[a-z0-9-]{1,24}$' then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'path', t.path) order by t.k, t.created_at desc, t.id), '[]'::jsonb)
  into out
  from (
    select n.id, n.path, n.created_at, (n.game = 'all' and p_game <> 'all') k from public.game_news n
    where n.game in (p_game, 'all') and n.starts_at <= now() and n.ends_at > now()
    order by k, n.created_at desc, n.id
    limit 20
  ) t;
  return out;
end $$;
revoke all on function public.game_news_list(text) from public, anon;
grant execute on function public.game_news_list(text) to authenticated;
