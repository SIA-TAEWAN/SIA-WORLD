-- 로비 '친구 소식' 반응 (shared/feed.js): 소식 한 줄마다 👏 🔥 😮 💖 중 하나를 누르고, 받은 사람은 로비에서 한 번 본다.
-- 해피코인 없음. 친목용이라 조작 방지는 가볍게 (열쇠는 형식 + 받는 사람만 확인).
--
--   소식 줄에는 표가 없다 (lobby_feed 가 그때그때 계산) → 줄마다 변하지 않는 열쇠 (u, k, g, r):
--     u = 소식의 주인, k · g = lobby_feed 의 종류 · 대상 그대로, r =
--       ach          ''                 (업적은 한 번만 받는다)
--       stage · best v (깬 판 수 · 기록)  (기록이 오르면 새 줄 = 새 열쇠)
--       prize · hot  그 일이 있은 한국 날짜 'YYYY-MM-DD'  (hot 은 판 수가 늘어도 그날 하나)
--
--   feed_reactions          누른 사람 · 받은 사람 · 열쇠 · 이모지 하나 (한 사람이 한 줄에 하나). 클라이언트는 직접 못 읽고 못 쓴다
--   feed_react_days         하루(한국 날짜) 누른 횟수 — 100번까지 ('react limit')
--   feed_react(u, k, g, r, e)  같은 이모지를 다시 누르면 취소, 다른 이모지면 바꿈 → { mine, x }
--   feed_reaction_notices()    아직 안 본 내 소식 반응을 사람 · 이모지로 묶어 돌려주고 본 것으로 적는다 → [{ n, e, c }]
--   lobby_feed(p_limit)        줄마다 u · r · x(이모지별 개수) · mine(내가 누른 것)을 더한다. 줄 내용 · 순서 · 제한은 그대로
--   pg_cron 'sia-feed-react-cleanup' 매일 05:10 KST → _feed_react_cleanup(): 14일 지난 반응 · 사흘 지난 횟수 줄을 지운다
--
-- 이모지는 글자 대신 이름으로 저장한다: clap 👏 · fire 🔥 · wow 😮 · heart 💖 (shared/feed.js REACTS).
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   lobby_feed(int)  ← 20261210020310_lobby_feed.sql

create table if not exists public.feed_reactions (
  user_id uuid not null references public.profiles(id) on delete cascade,  -- 누른 사람
  target uuid not null references public.profiles(id) on delete cascade,   -- 소식의 주인 (받은 사람)
  k text not null,
  g text not null,
  ref text not null,
  emoji text not null check (emoji in ('clap', 'fire', 'wow', 'heart')),
  created_at timestamptz not null default now(),
  seen_at timestamptz,
  primary key (user_id, target, k, g, ref),
  check (user_id <> target)
);
create index if not exists feed_reactions_line_idx on public.feed_reactions (target, k, g, ref);
create index if not exists feed_reactions_unseen_idx on public.feed_reactions (target) where seen_at is null;
create index if not exists feed_reactions_created_idx on public.feed_reactions (created_at);
alter table public.feed_reactions enable row level security;
revoke all on public.feed_reactions from anon, authenticated;

create table if not exists public.feed_react_days (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  n int not null default 0,
  primary key (user_id, day)
);
alter table public.feed_react_days enable row level security;
revoke all on public.feed_react_days from anon, authenticated;

-- 하루 누를 수 있는 횟수 (취소 · 바꾸기도 한 번으로 센다)
create or replace function public._feed_react_cap() returns int language sql immutable as $$ select 100 $$;

-- 한 줄의 반응 → { x: {이모지: 개수}, mine: 이모지 | null }
create or replace function public._feed_react_line(p_me uuid, p_target uuid, p_k text, p_g text, p_ref text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'x', coalesce((select jsonb_object_agg(s.emoji, s.c) from (
            select r.emoji, count(*)::int as c from public.feed_reactions r
            where r.target = p_target and r.k = p_k and r.g = p_g and r.ref = p_ref
            group by r.emoji) s), '{}'::jsonb),
    'mine', (select r.emoji from public.feed_reactions r
             where r.user_id = p_me and r.target = p_target and r.k = p_k and r.g = p_g and r.ref = p_ref));
$$;
revoke all on function public._feed_react_line(uuid, uuid, text, text, text) from public, anon, authenticated;

create or replace function public.feed_react(p_target uuid, p_k text, p_g text, p_ref text, p_emoji text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  today date := (now() at time zone 'Asia/Seoul')::date;
  cur text;
  used int;
begin
  if me is null then raise exception 'need login'; end if;
  if p_emoji is null or p_emoji not in ('clap', 'fire', 'wow', 'heart') then raise exception 'bad emoji'; end if;
  if p_target is null or p_target = me then raise exception 'own feed'; end if;
  -- 열쇠 형식 (lobby_feed 가 만드는 모양) — 실제 소식에 있는지까지는 보지 않는다
  if p_k is null or p_g is null or p_ref is null or length(p_g) > 40 or p_g !~ '^[a-z0-9_]+(:[a-z0-9_]+)?$'
     or not (case p_k
       when 'ach' then p_ref = '' and p_g !~ ':'
       when 'stage' then p_ref ~ '^[1-9][0-9]{0,11}$' and p_g !~ ':'
       when 'best' then p_ref ~ '^[1-9][0-9]{0,11}$' and p_g !~ ':'
       when 'prize' then p_ref ~ '^\d{4}-\d{2}-\d{2}$' and p_g ~ '^p?league:'
       when 'hot' then p_ref ~ '^\d{4}-\d{2}-\d{2}$' and p_g !~ ':'
       else false end)
  then raise exception 'bad key'; end if;
  if p_k in ('prize', 'hot') then
    begin
      if p_ref::date not between today - 8 and today then raise exception 'bad key'; end if;
    exception when datetime_field_overflow or invalid_datetime_format then
      raise exception 'bad key';   -- 2026-13-45 같은 없는 날짜
    end;
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_target and not p.is_admin) then raise exception 'bad key'; end if;

  -- 하루 상한 (행을 잠가 동시에 눌러도 넘지 않게)
  insert into public.feed_react_days (user_id, day, n) values (me, today, 0) on conflict (user_id, day) do nothing;
  select n into used from public.feed_react_days where user_id = me and day = today for update;
  if used >= public._feed_react_cap() then raise exception 'react limit'; end if;
  update public.feed_react_days set n = n + 1 where user_id = me and day = today;

  select r.emoji into cur from public.feed_reactions r
  where r.user_id = me and r.target = p_target and r.k = p_k and r.g = p_g and r.ref = p_ref for update;
  if cur = p_emoji then
    delete from public.feed_reactions
    where user_id = me and target = p_target and k = p_k and g = p_g and ref = p_ref;
  elsif cur is not null then
    update public.feed_reactions set emoji = p_emoji, created_at = now(), seen_at = null
    where user_id = me and target = p_target and k = p_k and g = p_g and ref = p_ref;
  else
    insert into public.feed_reactions (user_id, target, k, g, ref, emoji) values (me, p_target, p_k, p_g, p_ref, p_emoji)
    on conflict (user_id, target, k, g, ref) do update set emoji = excluded.emoji, created_at = now(), seen_at = null;
  end if;
  return public._feed_react_line(me, p_target, p_k, p_g, p_ref);
end $$;
revoke all on function public.feed_react(uuid, text, text, text, text) from public, anon;
grant execute on function public.feed_react(uuid, text, text, text, text) to authenticated;

-- 로비: 아직 안 본 내 소식 반응 → [{ n: 누른 사람 닉네임, e: 이모지, c: 줄 수 }] (최근 것부터 60묶음 — 화면이 '외 N명' 으로 줄인다, 안 본 줄은 모두 본 것으로 적는다)
create or replace function public.feed_reaction_notices() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); out jsonb;
begin
  if me is null then raise exception 'need login'; end if;
  with seen as (
    update public.feed_reactions set seen_at = now()
    where target = me and seen_at is null and created_at > now() - interval '14 days'
    returning user_id, emoji, created_at
  ),
  grp as (
    select s.user_id, s.emoji, count(*)::int as c, max(s.created_at) as at from seen s group by s.user_id, s.emoji
  )
  select coalesce(jsonb_agg(jsonb_build_object('n', p.nickname, 'e', g.emoji, 'c', g.c) order by g.at desc, p.nickname, g.emoji), '[]'::jsonb)
  into out
  from (select * from grp order by at desc limit 60) g join public.profiles p on p.id = g.user_id;
  return out;
end $$;
revoke all on function public.feed_reaction_notices() from public, anon;
grant execute on function public.feed_reaction_notices() to authenticated;

-- 정리: 14일 지난 반응 (소식은 7일만 보이니 그 두 배), 사흘 지난 하루 횟수
create or replace function public._feed_react_cleanup() returns void
language sql security definer set search_path = public as $$
  delete from public.feed_reactions where created_at < now() - interval '14 days';
  delete from public.feed_react_days where day < (now() at time zone 'Asia/Seoul')::date - 3;
$$;
revoke all on function public._feed_react_cleanup() from public, anon, authenticated;
select cron.schedule('sia-feed-react-cleanup', '10 20 * * *', 'select public._feed_react_cleanup()');

-- lobby_feed: 20261210020310 정의 그대로 + 줄마다 u · r · x · mine
create or replace function public.lobby_feed(p_limit int default 20) returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid() as id),
  who as (
    select p.id, p.nickname from public.profiles p, me
    where me.id is not null and p.id <> me.id and not p.is_admin
  ),
  ach as (
    select a.user_id, a.ach_id, a.achieved_at,
           row_number() over (partition by a.user_id order by a.achieved_at desc, a.ach_id) as rn,
           count(*) over (partition by a.user_id) as cnt
    from public.user_achievements a
    where a.achieved_at > now() - interval '7 days'
  ),
  ev as (
    select 'ach'::text as k, ach_id as g, user_id, null::bigint as v, achieved_at as at, null::boolean as b, (cnt - 1)::int as more
      from ach where rn = 1
    union all
    select 'stage', 'pang', t.user_id, t.cleared::bigint, t.stars_at,
           t.cleared > (select m.cleared from public.pang_profiles m, me where m.user_id = me.id and m.cleared > 0), 0
      from public.pang_profiles t where t.cleared > 0
    union all
    select 'stage', 'traffic', t.user_id, (t.stage - 1)::bigint, t.cleared_at,
           t.stage > (select m.stage from public.traffic_profiles m, me where m.user_id = me.id and m.stage > 1), 0
      from public.traffic_profiles t where t.stage > 1
    union all
    select 'stage', 'box', t.user_id, (t.stage - 1)::bigint, t.cleared_at,
           t.stage > (select m.stage from public.box_profiles m, me where m.user_id = me.id and m.stage > 1), 0
      from public.box_profiles t where t.stage > 1
    union all
    select 'stage', 'hive', t.user_id, (t.stage - 1)::bigint, t.cleared_at,
           t.stage > (select m.stage from public.hive_profiles m, me where m.user_id = me.id and m.stage > 1), 0
      from public.hive_profiles t where t.stage > 1
    union all
    select 'best', 'block', t.user_id, t.best::bigint, t.best_at,
           t.best > (select m.best from public.block_bests m, me where m.user_id = me.id and m.best > 0), 0
      from public.block_bests t where t.best > 0
    union all
    select 'best', 'swipe', t.user_id, t.best::bigint, t.best_at,
           t.best > (select m.best from public.swipe_bests m, me where m.user_id = me.id and m.best > 0), 0
      from public.swipe_bests t where t.best > 0
    union all
    select 'best', 'fruit', t.user_id, t.best::bigint, t.best_at,
           t.best > (select m.best from public.fruit_bests m, me where m.user_id = me.id and m.best > 0), 0
      from public.fruit_bests t where t.best > 0
    union all
    select 'best', 'tower', t.user_id, t.best_floor::bigint, t.best_at,
           t.best_floor > (select m.best_floor from public.tower_profiles m, me where m.user_id = me.id and m.best_floor > 0), 0
      from public.tower_profiles t where t.best_floor > 0
    union all
    select 'best', 'walk', t.user_id, t.endless_best::bigint, t.endless_at,
           t.endless_best > (select m.endless_best from public.walk_profiles m, me where m.user_id = me.id and m.endless_best > 0), 0
      from public.walk_profiles t where t.endless_best > 0
    union all
    select 'prize', 'league:' || t.game, t.user_id, t.place::bigint, t.created_at, null, 0
      from public.league_prizes t
    union all
    select 'prize', 'pleague:' || t.game, t.user_id, t.place::bigint, t.created_at, null, 0
      from public.pleague_prizes t
    union all
    select 'hot', l.game, l.user_id, count(*)::bigint, max(l.created_at), null, 0
      from public.sia_coin_logs l
      where l.created_at >= (date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')
      group by l.game, l.user_id having count(*) >= 10
  ),
  mine as (
    select e.*, w.nickname, row_number() over (partition by e.user_id order by e.at desc, e.k, e.g) as urn
    from ev e join who w on w.id = e.user_id
    where e.at is not null and e.at > now() - interval '7 days'
  ),
  top as (
    select m.*,
           case m.k when 'ach' then ''
                    when 'stage' then m.v::text
                    when 'best' then m.v::text
                    else to_char((m.at at time zone 'Asia/Seoul')::date, 'YYYY-MM-DD') end as ref
    from mine m where m.urn <= 3 order by m.at desc, m.k, m.g limit greatest(1, least(coalesce(p_limit, 20), 50))
  )
  select coalesce(jsonb_agg(jsonb_build_object('k', x.k, 'g', x.g, 'n', x.nickname, 'v', x.v, 'at', x.at, 'b', coalesce(x.b, false), 'more', x.more,
                                               'u', x.user_id, 'r', x.ref)
                            || public._feed_react_line((select id from me), x.user_id, x.k, x.g, x.ref)
                            order by x.at desc, x.k, x.g), '[]'::jsonb)
  from top x;
$$;
revoke all on function public.lobby_feed(int) from public, anon;
grant execute on function public.lobby_feed(int) to authenticated;
