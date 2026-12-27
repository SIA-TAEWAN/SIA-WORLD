-- 엘리멘탈 던전 '같이 하기': 남의 판에 들어갈 때 그 판의 층을 서버가 읽는다 (Edge Function edungeon-action 의 'join').
-- 전투는 기기끼리 맞춘다 (games/edungeon/src/net/coop.ts). 여기서는 들어가도 되는 판인지와 어느 층인지만 본다:
--   · 스토리 판이고, 세 시간 안에 시작했고, 아직 끝나지 않았다
--   · 둘 중 한쪽이라도 상대를 차단했으면 없는 판으로 답한다 (누가 차단했는지는 알려 주지 않는다)
-- 떨어질 장비는 알려 주지 않는다: 들어온 사람 것은 규칙이 따로 정한다.
create or replace function public.edungeon_party(p_user uuid, p_run uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('region', s.r->'region', 'floor', s.r->'floor', 'diff', s.r->'diff', 'seed', s.r->'seed')
  from public.edungeon_runs q
  join public.edungeon_profiles p on p.user_id = q.user_id
  cross join lateral (select p.state->'run' as r) s
  where q.id = p_run and q.user_id <> p_user
    and q.finished_at is null and q.started_at > now() - interval '3 hours'
    and s.r->>'mode' = 'story' and split_part(s.r->>'id', ':', 1) = p_run::text
    and not exists (select 1 from public.user_blocks b
      where (b.user_id = p_user and b.blocked = q.user_id) or (b.user_id = q.user_id and b.blocked = p_user))
$$;
revoke all on function public.edungeon_party(uuid, uuid) from public, anon, authenticated;
grant execute on function public.edungeon_party(uuid, uuid) to service_role;
