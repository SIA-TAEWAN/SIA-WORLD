-- 오픈빌리지 이번 주 판: 서리왕 · 잡기왕 (games/openvillage/NEXT.md 1단계).
-- 규칙(supabase/functions/_shared/openvillage/rules.ts)이 땅 JSON 에 적는 이번 주 기록을 읽기만 한다 — 표는 바꾸지 않는다:
--   ov_world.state->'week' = { key: KST 주 번호(월요일 시작), seori: { 사람: 서리 성공 수 }, caught: { 사람: 현장에서 잡은 수 }, robbed: { … } }
-- 주가 바뀐 뒤 아직 아무도 들어오지 않아 지난 주 기록이 남아 있으면 빈 판이다 (key 가 이번 주일 때만).
-- 관리자는 뺀다 (rank_profiles), 3일 넘게 들어오지 않은 사람(폐가)도 ov_ranking 처럼 뺀다. 같은 수면 사용자 id 순.

-- 이번 주 번호 (data.ts 의 kstWeek 와 같은 계산: KST 날짜 번호 + 3 을 7 로 나눈 몫)
create or replace function public._ov_week_now() returns int language sql stable as $$
  select floor((floor((extract(epoch from now()) + 9 * 3600) / 86400) + 3) / 7)::int
$$;
revoke all on function public._ov_week_now() from public;
grant execute on function public._ov_week_now() to anon, authenticated, service_role;

create or replace view public.ov_week_seori as
  select p.id as user_id, p.nickname, (e.value)::int as n,
    (row_number() over (order by (e.value)::int desc, p.id))::int as place,
    (count(*) over ())::int as total
  from public.ov_world w
  cross join lateral jsonb_each_text(case when jsonb_typeof(w.state->'week'->'seori') = 'object' then w.state->'week'->'seori' else '{}'::jsonb end) e
  join public.rank_profiles p on p.id::text = e.key
  where w.id = 1
    and (w.state->'week'->>'key') = public._ov_week_now()::text
    and e.value ~ '^[0-9]{1,9}$' and (e.value)::int > 0
    and coalesce((w.state->'seen'->>e.key)::bigint, 0) >= floor(extract(epoch from now()) * 1000)::bigint - 3 * 86400000;
revoke all on public.ov_week_seori from public, anon, authenticated;
grant select on public.ov_week_seori to anon, authenticated;

create or replace view public.ov_week_caught as
  select p.id as user_id, p.nickname, (e.value)::int as n,
    (row_number() over (order by (e.value)::int desc, p.id))::int as place,
    (count(*) over ())::int as total
  from public.ov_world w
  cross join lateral jsonb_each_text(case when jsonb_typeof(w.state->'week'->'caught') = 'object' then w.state->'week'->'caught' else '{}'::jsonb end) e
  join public.rank_profiles p on p.id::text = e.key
  where w.id = 1
    and (w.state->'week'->>'key') = public._ov_week_now()::text
    and e.value ~ '^[0-9]{1,9}$' and (e.value)::int > 0
    and coalesce((w.state->'seen'->>e.key)::bigint, 0) >= floor(extract(epoch from now()) * 1000)::bigint - 3 * 86400000;
revoke all on public.ov_week_caught from public, anon, authenticated;
grant select on public.ov_week_caught to anon, authenticated;
