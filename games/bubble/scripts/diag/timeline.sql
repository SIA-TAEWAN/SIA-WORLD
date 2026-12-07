-- 시아보글 둘이 하기 진단 기록: 방 하나의 방장 · 손님 사건을 시간순으로 합친 것.
-- room 을 비워 두면 최근 하루 안에서 두 기기 이상이 기록한 가장 최근 방. 특정 방은 아래 p 의 room 에 방 코드를 넣는다 (sessions.sql 의 room).
-- st = 2초마다 요약 (빼려면 with_st 를 false 로).
--   npx supabase db query --remote=ssbopykmgqrjrrtfespm --read-only -o csv -f games/bubble/scripts/diag/timeline.sql
-- 칸: at_kst (그 기기 시계, ms까지) · sec (방에서 처음 사건 뒤 초) · who (역할 · 기기 · 닉네임) · kind · data
--   시계: 두 기기 시계는 조금 다를 수 있다 — rtt 사건의 off (상대 - 나, ms) 로 어림. sessions.sql 의 clock_off.
-- 사건 종류는 games/bubble/CLAUDE.md '진단 기록' 표.
with p as (
  select ''::text as room, true as with_st
), pick as (
  select coalesce(nullif((select room from p), ''), (
    select room from public.bubble_diag_logs where created_at > now() - interval '1 day'
    group by room order by (count(distinct session) >= 2) desc, max(created_at) desc limit 1
  )) as room
), l as (
  select b.* from public.bubble_diag_logs b, pick where b.room = pick.room and b.created_at > now() - interval '10 days'
), e as (
  select l.session, l.role, l.device, l.user_id, x.i, x.e ->> 1 as kind, x.e -> 2 as d,
         (l.body ->> 't0')::bigint + (x.e ->> 0)::bigint as ms
  from l cross join lateral jsonb_array_elements(l.body -> 'ev') with ordinality as x(e, i)
), who as (
  select session, (array_agg(role order by part desc, id desc))[1] as role from l group by session
), u as (
  select distinct on (e.session, e.ms, e.kind, e.d::text) e.* from e order by e.session, e.ms, e.kind, e.d::text
)
select to_char(to_timestamp(u.ms / 1000.0) at time zone 'Asia/Seoul', 'HH24:MI:SS.MS') as at_kst,
       round((u.ms - min(u.ms) over ()) / 1000.0, 2) as sec,
       concat(w.role, ' ', u.device, ' ', pr.nickname, ' ', right(u.session, 6)) as who,
       u.kind, u.d::text as data
from u join who w using (session) left join public.profiles pr on pr.id = u.user_id
where (select with_st from p) or u.kind <> 'st'
order by u.ms, u.session, u.i
limit 5000;
