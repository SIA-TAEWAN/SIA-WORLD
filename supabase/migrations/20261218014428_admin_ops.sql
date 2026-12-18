-- 운영 설정을 엘리멘탈 나이츠 운영자 페이지로 옮기기 (2026-12-18 주인).
-- 운영자 페이지(다른 저장소의 정적 HTML)가 관리자 계정으로 로그인해 아래 함수를 직접 부른다. 로비의 관리자 설정은 없어진다.
--  1. admin_list_accounts()          is_admin 도 돌려준다 (173 의 정의를 바꾼다)
--  2. 게임 소식: Storage 공개 버킷 game-news 의 그림을 게임 · 로비 첫 화면에 팝업으로 (shared/news-popup.js)
--     game_news 표 + admin_game_news_create / _list / _end, game_news_list(game)
-- 관리자 권한은 지금처럼 SQL 로만 준다 (주인 2026-12-18: 페이지에서 권한 주기는 넣지 않는다).

-- 지금 로그인한 사람이 관리자인가 (Storage 정책이 쓴다. profiles.is_admin 은 클라이언트가 못 읽는 열이라(098) 함수로)
create or replace function public._is_admin_me() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false)
$$;
revoke all on function public._is_admin_me() from public, anon;
grant execute on function public._is_admin_me() to authenticated;

-- ---------- 1. 계정 목록에 is_admin ----------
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

-- ---------- 2. 게임 소식 (그림 팝업) ----------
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
