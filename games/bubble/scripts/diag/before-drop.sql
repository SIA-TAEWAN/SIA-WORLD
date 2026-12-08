-- 시아보글 둘이 하기 진단 기록: 끊김 직전 30초 (+ 뒤 5초) 두 기기 사건.
-- 끊김 시각 = 그 방에서 처음 나온 것: 끊김 판정(judge) · 판에서 빠짐(lost) → 없으면 방 채널 오류(ch CHANNEL_ERROR · TIMED_OUT · CLOSED) ·
-- 서버 오류(sys error) → 없으면 직접 연결 실패(rtc fail) → 그것도 없으면 마지막 사건.
-- room 을 비워 두면 timeline.sql 과 같이 가장 최근 2인 방. 다른 때를 보려면 p 의 at_kst 에 'HH24:MI:SS' (그날 KST) 를 넣는다.
--   npx supabase db query --remote=yusssvwpkbnqgdrgnvpc --read-only -o csv -f games/bubble/scripts/diag/before-drop.sql
-- 칸: mark ('>>>' = 끊김으로 본 사건) · rel (끊김 기준 초, 음수 = 전) · who · kind · data
with p as (
  select ''::text as room, ''::text as at_kst, 30 as before_s, 5 as after_s
), pick as (
  select coalesce(nullif((select room from p), ''), (
    select room from public.bubble_diag_logs where created_at > now() - interval '1 day'
    group by room order by (count(distinct session) >= 2) desc, max(created_at) desc limit 1
  )) as room
), l as (
  select b.* from public.bubble_diag_logs b, pick where b.room = pick.room and b.created_at > now() - interval '10 days'
), e as (
  select l.session, l.device, l.user_id, x.i, x.e ->> 1 as kind, x.e -> 2 as d,
         (l.body ->> 't0')::bigint + (x.e ->> 0)::bigint as ms
  from l cross join lateral jsonb_array_elements(l.body -> 'ev') with ordinality as x(e, i)
), u as (
  select distinct on (e.session, e.ms, e.kind, e.d::text) e.* from e order by e.session, e.ms, e.kind, e.d::text
), who as (
  select session, (array_agg(role order by part desc, id desc))[1] as role from l group by session
), t as (
  select coalesce(
    (select (extract(epoch from ((select (min(created_at) at time zone 'Asia/Seoul')::date from l) + nullif((select at_kst from p), '')::time) at time zone 'Asia/Seoul') * 1000)::bigint),
    (select min(ms) from u where kind in ('judge', 'lost')),
    (select min(ms) from u where (kind = 'ch' and d ->> 'c' = 'R' and d ->> 's' in ('CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED')) or (kind = 'sys' and d ->> 's' = 'error')),
    (select min(ms) from u where kind = 'rtc' and d ->> 'k' = 'fail'),
    (select max(ms) from u)
  ) as ms
)
select case when u.ms = t.ms then '>>>' else '' end as mark,
       round((u.ms - t.ms) / 1000.0, 2) as rel,
       to_char(to_timestamp(u.ms / 1000.0) at time zone 'Asia/Seoul', 'HH24:MI:SS.MS') as at_kst,
       concat(w.role, ' ', u.device, ' ', pr.nickname, ' ', right(u.session, 6)) as who,
       u.kind, u.d::text as data
from u join who w using (session) cross join t left join public.profiles pr on pr.id = u.user_id
where u.ms between t.ms - (select before_s from p) * 1000 and t.ms + (select after_s from p) * 1000
order by u.ms, u.session, u.i;
