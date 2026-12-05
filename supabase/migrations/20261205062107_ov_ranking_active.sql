-- 오픈빌리지 랭킹: 3일 넘게 들어오지 않은 사람(폐가 — 건물을 누구나 철거할 수 있다)은 뺀다.
-- 발전도는 그 사람이 들어올 때만 다시 세므로(settle), 떠난 사람은 건물이 다 헐려도 예전 발전도로 1위에 남아 있었다.
-- 다시 들어오면 그때 다시 센 발전도로 돌아온다. 마지막 접속 = ov_world.state.seen[사람] (ms, 규칙 CONST.ruin_ms = 3일).
create or replace view public.ov_ranking as
  select o.user_id, p.nickname, o.dev, o.dev_at as achieved_at,
    (row_number() over (order by o.dev desc, o.dev_at asc, o.user_id))::int as place,
    (count(*) over ())::int as total
  from public.ov_profiles o
  join public.profiles p on p.id = o.user_id
  cross join public.ov_world w
  where w.id = 1 and o.dev > 0
    and coalesce((w.state->'seen'->>o.user_id::text)::bigint, 0)
        >= floor(extract(epoch from now()) * 1000)::bigint - 3 * 86400000;
grant select on public.ov_ranking to anon, authenticated;
