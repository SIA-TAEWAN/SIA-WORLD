-- 로비 '친구 소식' (shared/feed.js): 다른 사람들이 요즘 한 일을 이미 있는 기록에서 모아 한 줄씩 보여 준다.
-- 새 표 · 새 기록 없음 — 읽기만 한다. 관리자와 나 자신은 뺀다 (랭킹과 같이 관리자는 겨루기에서 빠진다).
--
--   lobby_feed(p_limit)  → [ { k, g, n, v, at, b, more } … ]  새것부터, 최근 7일
--     k = 'ach'   업적 달성          g = 업적 id (이름은 shared/achievements.js), more = 같은 사람이 그 뒤로 더 받은 수
--         'stage' 판을 깸            g = pang · traffic · box · hive, v = 깬 판 수
--         'best'  최고 기록          g = block · swipe · fruit (점수) · tower (층) · walk (끝없는 산책 m), v = 기록
--         'prize' 주간리그 상금      g = 'league:<게임>' · 'pleague:<게임>', v = 등수
--         'hot'   오늘 많이 한 게임  g = sia_coin_logs 의 게임 id, v = 오늘(한국 시간) 끝낸 판 수 (10판부터)
--     n = 닉네임, at = 그 일이 있은 때, b = 내 기록보다 높으면 true (stage · best 만, 내 기록이 있을 때)
--   한 사람이 줄을 다 차지하지 않게 사람마다 새것 3줄까지.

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
  )
  select coalesce(jsonb_agg(jsonb_build_object('k', x.k, 'g', x.g, 'n', x.nickname, 'v', x.v, 'at', x.at, 'b', coalesce(x.b, false), 'more', x.more)
                            order by x.at desc, x.k, x.g), '[]'::jsonb)
  from (select * from mine where urn <= 3 order by at desc, k, g limit greatest(1, least(coalesce(p_limit, 20), 50))) x;
$$;
revoke all on function public.lobby_feed(int) from public, anon;
grant execute on function public.lobby_feed(int) to authenticated;
