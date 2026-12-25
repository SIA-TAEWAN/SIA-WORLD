-- 문의 · 신고 · 차단 (2026-12-25)
--
-- 문의 · 신고 (support_tickets): 플레이어가 로비에서 운영자에게 보내는 글. 운영자(관리자 계정)가 로비 '🔧 관리자 설정'에서 읽고 답하면
--   플레이어가 로비에서 그 답을 본다. 신고는 같은 창구에 쌓이는 '운영자가 참고하는 정보'일 뿐이다 —
--   서버는 채팅을 저장하지 않고, 이 파일의 어떤 함수도 누구를 저절로 제재하지 않는다 (정지 · 채팅 금지 도구는 없다).
-- 차단 (user_blocks): 내가 차단한 사람을 '내 화면에서' 가린다. 서버는 목록을 보관하고 가리는 일은 화면(shared/blocks.js)이 한다 —
--   접속 · 친구 소식 · 랭킹 함수는 하나도 바꾸지 않았다. 서버가 직접 막는 것은 도전장 하나뿐이다 (아래 '차단 ↔ 도전장').
--
-- 차단 ↔ 도전장: 차단한 사람이 보낸 도전장은 내 화면에서 가려진다. 서버가 그대로 받으면 나는 보지도 못한 판으로 3일 뒤 기권패가 쌓인다. 그래서
--   · duel_create: 둘 중 한쪽이라도 상대를 차단했으면 'duel blocked' (누가 차단했는지는 알려 주지 않는다)
--   · block_user: 그 사람이 보냈고 내가 아직 시작하지 않은 진행 중 도전장을 무효로 한다 (duels.void_at → _duel_outcome 이 'void').
--       내가 이미 시작한 판 · 내가 보낸 도전장은 그대로 둔다 (차단으로 질 판을 피하지 못하게). 양쪽 모두 결과 알림은 띄우지 않는다.
--       차단을 풀어도 무효가 된 도전장은 되살아나지 않는다.
--   다시 정의하는 함수 (이전 최신 정의는 둘 다 20261210091849_duel.sql — 본문은 그대로 두고 아래에 적은 줄만 더했다):
--     _duel_outcome(duels)      맨 앞에 'void_at 이 있으면 void' 한 줄
--     duel_create(text, uuid)   두 사람 잠금 바로 뒤에 차단 확인 한 갈래
--
--   · support_send(kind, body, game?, target?, reason?)  → { id }
--       kind: 'ask' 문의 · 'bug' 오류 제보 · 'idea' 건의 · 'report' 신고.  body: 앞뒤 공백을 뺀 뒤 5 ~ 500자.
--       game: 관련 게임 id (shared/games.js) — 형식만 본다.  신고만: target(프로필 id) · reason('chat' 욕설 · 불쾌한 말 / 'cheat' 부정 행위 /
--       'name' 닉네임 · 방 이름 / 'etc') 이 꼭 있어야 하고, 그 밖의 종류에서는 둘 다 버린다.
--       제한: 하루(KST) 5건 · 직전 글과 30초 간격 · 같은 대상 신고는 하루 1건.
--       오류: 'need login' · 'bad kind' · 'bad body' · 'bad game' · 'need target' · 'report self' · 'no user' · 'bad reason'
--             · 'support wait' · 'already reported' · 'support limit'
--   · support_mine()   → { list: [{ id, kind, game, target_name, reason, body, at, status, reply, replied_at, unseen }], unseen, until }
--       내 글 30건 (답이 달렸거나 새로 쓴 것부터) + 아직 안 본 답 수 + 그 답들 가운데 가장 늦은 답의 시각(없으면 null). 읽기만 한다
--   · support_seen(until) → { seen, unseen }   until 까지 달린 답만 본 것으로 적는다 (적은 줄 수 · 아직 남은 안 본 답 수).
--       until 은 화면에 그린 support_mine 의 until 을 그대로 돌려준다: 읽은 뒤에 달린 답은 화면에 없으므로 본 것으로 적지 않는다
--   · block_user(user) → { id, name, at }   자기 자신 'block self' · 없는 사람 'no user' · 100명까지 'block limit'. 이미 차단했으면 그 줄 그대로
--       그 사람이 보낸, 내가 아직 시작하지 않은 진행 중 도전장은 이때 무효가 된다
--   · unblock_user(user) → 풀었으면 true (차단하지 않은 사람이면 false — 오류 아님)
--   · my_blocks()      → [{ id, name(지금 닉네임), at }] 최근에 차단한 사람부터
--   · admin_support_list(status = 'open', limit = 50) → { list: [...], open }   관리자만 ('not admin'). status: 'open' | 'done' ('bad status')
--       줄: { id, kind, game, reason, body, at, status, reply, replied_at, seen(플레이어가 답을 봤는지), user, name(쓴 사람 지금 닉네임),
--             target, target_name(지금 닉네임), target_was(신고 당시 닉네임), reports · reporters(그 대상이 최근 30일에 받은 신고 수 · 신고한 사람 수) }
--       열린 글은 오래 기다린 것부터, 닫힌 글은 최근에 답한 것부터. open = 열린 글 전체 수
--   · admin_support_reply(id, reply, done = true) → { id, status, reply, replied_at }   관리자만. reply 1 ~ 500자 ('bad reply'),
--       비우면 답 없이 닫기만 한다. done = false 면 열어 둔다 (닫힌 글을 다시 열 때도). 없는 글 'no ticket'
--       답을 새로 쓰면 플레이어의 '안 본 답' 으로 다시 뜬다.
--
-- 보관: 자동 삭제는 없다. 쓴 사람이 캐릭터를 지우면 그 사람의 글 · 차단 목록이 함께 지워지고 (on delete cascade — _delete_character 9 번),
--   신고 '대상'이 캐릭터를 지우면 글은 남되 대상 칸(target)과 신고 당시 닉네임(target_name)이 비워진다
--   (캐릭터 삭제는 닉네임까지 지운다는 원칙 — scripts/pg-character-delete.ts 의 '옛 닉네임도 남지 않음').
-- 확인: node --experimental-strip-types scripts/pg-support.ts <pglite 폴더>   (도전장 쪽이 그대로인지: scripts/pg-duel.ts)

-- ---------- 1. 표 ----------

create table if not exists public.support_tickets (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('ask', 'bug', 'idea', 'report')),
  game text check (game ~ '^[a-z][a-z0-9]{1,19}$'),
  -- 신고 대상: 그 사람이 캐릭터를 지워도 글은 남는다 (칸만 비운다). 신고 당시 닉네임은 아래 트리거가 같이 비운다
  target uuid references public.profiles(id) on delete set null,
  target_name text,
  reason text check (reason in ('chat', 'cheat', 'name', 'etc')),
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  status text not null default 'open' check (status in ('open', 'done')),
  reply text check (char_length(reply) <= 500),
  replied_at timestamptz,
  seen_at timestamptz   -- 플레이어가 답을 본 때
);
create index if not exists support_tickets_user_idx on public.support_tickets (user_id, created_at desc);
create index if not exists support_tickets_status_idx on public.support_tickets (status, created_at);
create index if not exists support_tickets_target_idx on public.support_tickets (target, created_at desc) where target is not null;
alter table public.support_tickets enable row level security;
revoke all on public.support_tickets from public, anon, authenticated;

create table if not exists public.user_blocks (
  user_id uuid not null references public.profiles(id) on delete cascade,
  blocked uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked),
  check (user_id <> blocked)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked);
alter table public.user_blocks enable row level security;
revoke all on public.user_blocks from public, anon, authenticated;

-- 도전장: 받은 사람이 판을 시작하기 전에 보낸 사람을 차단해 무효가 된 때 (block_user 가 적는다 → _duel_outcome 이 'void')
alter table public.duels add column if not exists void_at timestamptz;

-- 신고 대상의 프로필이 지워지면 (FK 가 target 을 비운다) 신고 당시 닉네임도 같이 비운다
create or replace function public._support_target_gone() returns trigger
language plpgsql set search_path = public as $$
begin
  new.target_name := null;
  return new;
end $$;
revoke all on function public._support_target_gone() from public, anon, authenticated;
drop trigger if exists support_tickets_target_gone on public.support_tickets;
create trigger support_tickets_target_gone before update of target on public.support_tickets
  for each row when (old.target is not null and new.target is null)
  execute function public._support_target_gone();

-- ---------- 2. 플레이어: 문의 · 신고 ----------

create or replace function public.support_send(p_kind text, p_body text, p_game text default null, p_target uuid default null, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  v_body text := regexp_replace(coalesce(p_body, ''), '^\s+|\s+$', '', 'g');
  v_game text := nullif(btrim(coalesce(p_game, '')), '');
  v_target uuid; v_name text; v_reason text;
  today date := (now() at time zone 'Asia/Seoul')::date;
  v_last timestamptz; n int; v_id bigint;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_kind is null or p_kind not in ('ask', 'bug', 'idea', 'report') then raise exception 'bad kind'; end if;
  if char_length(v_body) < 5 or char_length(v_body) > 500 then raise exception 'bad body'; end if;
  if v_game is not null and v_game !~ '^[a-z][a-z0-9]{1,19}$' then raise exception 'bad game'; end if;
  if p_kind = 'report' then
    if p_target is null then raise exception 'need target'; end if;
    if p_target = me then raise exception 'report self'; end if;
    select nickname into v_name from public.profiles where id = p_target;
    if not found then raise exception 'no user'; end if;
    if p_reason is null or p_reason not in ('chat', 'cheat', 'name', 'etc') then raise exception 'bad reason'; end if;
    v_target := p_target;
    v_reason := p_reason;
  end if;
  -- 같은 사람의 요청을 한 줄로 세운다 (개수 · 간격 확인이 겹치지 않게)
  perform pg_advisory_xact_lock(hashtextextended('support:' || me::text, 0));
  select max(created_at), count(*) filter (where (created_at at time zone 'Asia/Seoul')::date = today)
    into v_last, n
  from public.support_tickets where user_id = me and created_at > now() - interval '2 days';
  if v_last is not null and v_last > now() - interval '30 seconds' then raise exception 'support wait'; end if;
  if v_target is not null and exists (
      select 1 from public.support_tickets
      where user_id = me and kind = 'report' and target = v_target
        and created_at > now() - interval '2 days' and (created_at at time zone 'Asia/Seoul')::date = today) then
    raise exception 'already reported';
  end if;
  if n >= 5 then raise exception 'support limit'; end if;
  insert into public.support_tickets (user_id, kind, game, target, target_name, reason, body)
  values (me, p_kind, v_game, v_target, v_name, v_reason, v_body) returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;
revoke all on function public.support_send(text, text, text, uuid, text) from public, anon;
grant execute on function public.support_send(text, text, text, uuid, text) to authenticated;

create or replace function public.support_mine() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); v_list jsonb; n int; v_until timestamptz;
begin
  if me is null then raise exception 'need login'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'kind', t.kind, 'game', t.game, 'target_name', t.target_name, 'reason', t.reason, 'body', t.body,
      'at', t.created_at, 'status', t.status, 'reply', t.reply, 'replied_at', t.replied_at,
      'unseen', t.reply is not null and t.seen_at is null) order by t.act desc, t.id desc), '[]'::jsonb)
  into v_list
  from (
    -- 답이 달린 글이 위로 오게: 마지막으로 무슨 일이 있었던 때 순
    select x.*, greatest(x.created_at, coalesce(x.replied_at, x.created_at)) as act
    from public.support_tickets x where x.user_id = me
    order by act desc, x.id desc limit 30
  ) t;
  -- until: 이 읽기에 보인 안 본 답 가운데 가장 늦은 것의 시각. 화면이 support_seen 에 그대로 돌려준다
  select count(*), max(coalesce(replied_at, created_at)) into n, v_until from public.support_tickets where user_id = me and reply is not null and seen_at is null;
  return jsonb_build_object('list', v_list, 'unseen', n, 'until', v_until);
end $$;
revoke all on function public.support_mine() from public, anon;
grant execute on function public.support_mine() to authenticated;

-- p_until 까지 달린 답만 본 것으로 적는다. 화면이 목록을 읽은 뒤 · 이 함수를 부르기 전에 달린 답은 화면에 없으므로 남겨 둔다
-- (전부 적으면 플레이어가 보지 못한 답의 '새 답' 표시가 사라진다). p_until 이 없으면 아무것도 적지 않는다
create or replace function public.support_seen(p_until timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n int := 0; v_left int;
begin
  if me is null then raise exception 'need login'; end if;
  if p_until is not null then
    update public.support_tickets set seen_at = now()
     where user_id = me and reply is not null and seen_at is null and coalesce(replied_at, created_at) <= p_until;
    get diagnostics n = row_count;
  end if;
  select count(*) into v_left from public.support_tickets where user_id = me and reply is not null and seen_at is null;
  return jsonb_build_object('seen', n, 'unseen', v_left);
end $$;
revoke all on function public.support_seen(timestamptz) from public, anon;
grant execute on function public.support_seen(timestamptz) to authenticated;

-- ---------- 3. 플레이어: 차단 ----------

create or replace function public.block_user(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_name text; v_at timestamptz; n int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_user is null then raise exception 'no user'; end if;
  if p_user = me then raise exception 'block self'; end if;
  select nickname into v_name from public.profiles where id = p_user;
  if not found then raise exception 'no user'; end if;
  -- 같은 사람의 요청을 한 줄로 세운다 (100명 확인이 겹치지 않게)
  perform pg_advisory_xact_lock(hashtextextended('block:' || me::text, 0));
  select created_at into v_at from public.user_blocks where user_id = me and blocked = p_user;
  if not found then
    select count(*) into n from public.user_blocks where user_id = me;
    if n >= 100 then raise exception 'block limit'; end if;
    insert into public.user_blocks (user_id, blocked) values (me, p_user) returning created_at into v_at;
  end if;
  -- 차단 ↔ 도전장. duel_create 와 같은 '두 사람' 잠금을 잡는다: 차단과 같은 순간에 보낸 도전장도 여기서 무효가 되거나, 저쪽에서 거절된다
  perform pg_advisory_xact_lock(hashtext('duel-pair:' || least(me, p_user)::text || greatest(me, p_user)::text));
  -- 그 사람이 보냈고 내가 아직 시작하지 않은 진행 중 도전장 → 무효 (내 화면에서 가려지므로, 보지 못한 판으로 기권패가 쌓이지 않게).
  -- 결과 알림은 양쪽 모두 본 것으로 적는다: 상대에게 차단을 알리지 않고, 나중에 차단을 풀어도 지난 알림이 튀어나오지 않는다
  update public.duels x
     set void_at = now(), from_seen_at = coalesce(x.from_seen_at, now()), to_seen_at = coalesce(x.to_seen_at, now())
   where x.from_user = p_user and x.to_user = me and x.to_started_at is null and x.void_at is null and x.expires_at > now();
  return jsonb_build_object('id', p_user, 'name', v_name, 'at', v_at);
end $$;
revoke all on function public.block_user(uuid) from public, anon;
grant execute on function public.block_user(uuid) to authenticated;

create or replace function public.unblock_user(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null then raise exception 'need login'; end if;
  delete from public.user_blocks where user_id = me and blocked = p_user;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function public.unblock_user(uuid) from public, anon;
grant execute on function public.unblock_user(uuid) to authenticated;

create or replace function public.my_blocks() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'need login'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', b.blocked, 'name', p.nickname, 'at', b.created_at)
        order by b.created_at desc, p.nickname), '[]'::jsonb)
    from public.user_blocks b join public.profiles p on p.id = b.blocked
    where b.user_id = me);
end $$;
revoke all on function public.my_blocks() from public, anon;
grant execute on function public.my_blocks() to authenticated;

-- ---------- 4. 관리자 ----------

create or replace function public.admin_support_list(p_status text default 'open', p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_status text := coalesce(p_status, 'open');
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_list jsonb; n_open int;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  if v_status not in ('open', 'done') then raise exception 'bad status'; end if;
  with pick as (
    -- 열린 글: 오래 기다린 것부터 · 닫힌 글: 최근에 답한(없으면 쓴) 것부터
    select t.*, row_number() over (order by
        case when v_status = 'open' then extract(epoch from t.created_at)
             else -extract(epoch from coalesce(t.replied_at, t.created_at)) end, t.id) as rn
    from public.support_tickets t where t.status = v_status
    order by rn limit v_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'kind', p.kind, 'game', p.game, 'reason', p.reason, 'body', p.body, 'at', p.created_at,
      'status', p.status, 'reply', p.reply, 'replied_at', p.replied_at, 'seen', p.seen_at is not null,
      'user', p.user_id, 'name', u.nickname,
      'target', p.target, 'target_name', g.nickname, 'target_was', p.target_name,
      'reports', case when p.target is not null then c.reports end,
      'reporters', case when p.target is not null then c.reporters end) order by p.rn), '[]'::jsonb)
  into v_list
  from pick p
  left join public.profiles u on u.id = p.user_id
  left join public.profiles g on g.id = p.target
  left join lateral (
    select count(*) as reports, count(distinct r.user_id) as reporters
    from public.support_tickets r
    where r.kind = 'report' and r.target = p.target and r.created_at > now() - interval '30 days'
  ) c on true;
  select count(*) into n_open from public.support_tickets where status = 'open';
  return jsonb_build_object('list', v_list, 'open', n_open);
end $$;
revoke all on function public.admin_support_list(text, int) from public, anon;
grant execute on function public.admin_support_list(text, int) to authenticated;

create or replace function public.admin_support_reply(p_id bigint, p_reply text, p_done boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_reply text := nullif(regexp_replace(coalesce(p_reply, ''), '^\s+|\s+$', '', 'g'), '');
  t public.support_tickets;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  if char_length(v_reply) > 500 then raise exception 'bad reply'; end if;
  select * into t from public.support_tickets where id = p_id for update;
  if not found then raise exception 'no ticket'; end if;
  update public.support_tickets set
    reply = coalesce(v_reply, reply),
    replied_at = case when v_reply is not null then now() else replied_at end,
    -- 답을 새로 쓰면 플레이어에게 '안 본 답' 으로 다시 뜬다
    seen_at = case when v_reply is not null then null else seen_at end,
    status = case when coalesce(p_done, true) then 'done' else 'open' end
  where id = t.id returning * into t;
  return jsonb_build_object('id', t.id, 'status', t.status, 'reply', t.reply, 'replied_at', t.replied_at);
end $$;
revoke all on function public.admin_support_reply(bigint, text, boolean) from public, anon;
grant execute on function public.admin_support_reply(bigint, text, boolean) to authenticated;

-- ---------- 5. 차단 ↔ 도전장 ----------
-- 두 함수 모두 20261210091849_duel.sql 의 정의를 그대로 옮기고, '차단' 이라고 적은 줄만 더했다.

-- 결과: 'pending' · 'from'(보낸 사람 승) · 'to'(받은 사람 승) · 'draw' · 'void'(둘 다 안 하고 기한 지남, 또는 차단으로 무효)
create or replace function public._duel_outcome(d public.duels) returns text
language plpgsql stable as $$
declare fs text := public._duel_side(d.from_started_at, d.from_finished_at, d.expires_at);
  ts text := public._duel_side(d.to_started_at, d.to_finished_at, d.expires_at);
  a int := coalesce(d.from_score, 0); b int := coalesce(d.to_score, 0);
begin
  -- 차단: 받은 사람이 시작하기 전에 보낸 사람을 차단했다 (block_user) → 무효. 그 뒤로는 어느 쪽도 시작할 수 없다 (duel_start 의 'duel over')
  if d.void_at is not null then return 'void'; end if;
  if fs = 'done' and ts = 'done' then
    return case when a > b then 'from' when b > a then 'to' else 'draw' end;
  end if;
  if now() < d.expires_at then return 'pending'; end if;
  -- 기한이 지나면 하는 중인 판도 'done' 이라 여기에는 none 이 남은 경우만
  if fs = 'none' and ts = 'none' then return 'void'; end if;
  return case when fs = 'none' then 'to' else 'from' end;
end $$;
revoke all on function public._duel_outcome(public.duels) from public, anon, authenticated;

-- 도전장 보내기 → _duel_view (보낸 사람 쪽)
-- 오류: 'need login' · 'bad game' · 'game closed' · 'no user' · 'duel self' · 'duel blocked' · 'duel exists' · 'duel limit'
create or replace function public.duel_create(p_game text, p_to uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); d public.duels; n int; sd bigint := floor(random() * 2147483647)::bigint; stg int; hi int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_game is null or not (p_game = any (public._duel_games())) then raise exception 'bad game'; end if;
  perform public._require_open(p_game);
  if p_to is null or not exists (select 1 from public.profiles where id = p_to) then raise exception 'no user'; end if;
  if p_to = me then raise exception 'duel self'; end if;
  -- 닫힌 게임(관리자만 들어감)의 도전장은 받는 사람도 들어갈 수 있을 때만 — 못 하는 판으로 기권패가 되지 않게
  perform public._require_open(p_game, p_to);
  -- 같은 두 사람 사이 · 보낸 사람마다 한 줄로 세운다 (개수 확인이 겹치지 않게)
  perform pg_advisory_xact_lock(hashtext('duel-pair:' || least(me, p_to)::text || greatest(me, p_to)::text));
  perform pg_advisory_xact_lock(hashtext('duel-user:' || me::text));
  -- 차단: 받는 사람이 나를 차단했거나 내가 그 사람을 차단했으면 보낼 수 없다 (받는 쪽 화면에서는 가려져, 보지 못한 판으로 기권패가 된다).
  -- 두 사람 잠금 뒤에 본다 — block_user 가 같은 잠금을 잡고 무효로 하므로, 같은 순간의 차단과 보내기가 엇갈리지 않는다
  if exists (select 1 from public.user_blocks b
      where (b.user_id = p_to and b.blocked = me) or (b.user_id = me and b.blocked = p_to)) then
    raise exception 'duel blocked';
  end if;
  if exists (select 1 from public.duels x where x.game = p_game and x.expires_at > now()
      and ((x.from_user = me and x.to_user = p_to) or (x.from_user = p_to and x.to_user = me))
      and public._duel_outcome(x) = 'pending') then
    raise exception 'duel exists';
  end if;
  select count(*) into n from public.duels x where x.from_user = me and x.expires_at > now() and public._duel_outcome(x) = 'pending';
  if n >= 5 then raise exception 'duel limit'; end if;
  if p_game = 'pang' then
    hi := least(120, public._pang_last());
    stg := 11 + floor(random() * (hi - 11 + 1))::int;
  end if;
  insert into public.duels (game, from_user, to_user, stage, seed, expires_at)
  values (p_game, me, p_to, stg, sd, now() + interval '3 days') returning * into d;
  return public._duel_view(d, me);
end $$;
revoke all on function public.duel_create(text, uuid) from public, anon;
grant execute on function public.duel_create(text, uuid) to authenticated;
