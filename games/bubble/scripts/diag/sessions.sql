-- 시아보글 둘이 하기 진단 기록: 최근 3일 세션 목록 (새것부터). 세션 = 기기 하나가 방 하나에 들어가 있던 동안.
-- 같은 room 의 두 줄(방장 · 손님)이 한 번의 2인 플레이. 다음으로 timeline.sql · before-drop.sql 에 room 을 넣어 본다.
--   npx supabase db query --remote=ssbopykmgqrjrrtfespm --read-only -o csv -f games/bubble/scripts/diag/sessions.sql
-- 칸: start_kst · last_kst · room · role(마지막 역할: host · guest · leader · member · join) · who(닉네임) · device · ver(커밋 7자) · run ·
--     parts(묶음 수) · events · dropped(메모리 한도로 버린 사건) · fin(방을 정상으로 나가며 마지막 묶음을 올렸나) ·
--     ch_bad(채널 CHANNEL_ERROR · TIMED_OUT · CLOSED · JOIN_TIMEOUT 횟수) · sys_err(서버가 보낸 오류) · rtc_fail(직접 연결 실패) · path_sw(⚡↔🌐 바뀜) ·
--     rtt_d_med / rtt_c_med (직접 · 방 채널 왕복 ms 가운데값) · hb_max (Supabase heartbeat 왕복 최대) · clock_off (상대 시계 - 내 시계 ms 가운데값) · why(끊김 · 나감 이유)
with l as (
  select * from public.bubble_diag_logs where created_at > now() - interval '3 days'
), e as (
  -- 같은 사건이 두 번 올라왔으면 (답이 늦어 다시 보냄) 한 번만 센다
  select distinct on (l.session, x.e::text) l.session, x.e ->> 1 as kind, x.e -> 2 as d
  from l cross join lateral jsonb_array_elements(l.body -> 'ev') as x(e)
), s as (
  select session, min(room) as room, (array_agg(role order by part desc, id desc))[1] as role, max(run::text) as run, min(version) as ver, min(device) as device,
         (array_agg(user_id))[1] as uid, min(created_at) as first_at, max(created_at) as last_at, count(*) as parts,
         sum(jsonb_array_length(body -> 'ev')) as events, max((body ->> 'dropped')::int) as dropped, bool_or(coalesce((body ->> 'fin')::boolean, false)) as fin
  from l group by session
), k as (
  select session,
    count(*) filter (where kind = 'ch' and d ->> 'c' = 'R' and d ->> 's' in ('CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED', 'JOIN_TIMEOUT')) as ch_bad,
    count(*) filter (where kind = 'sys' and d ->> 's' = 'error') as sys_err,
    count(*) filter (where kind = 'rtc' and d ->> 'k' = 'fail') as rtc_fail,
    count(*) filter (where kind = 'path') as path_sw,
    percentile_cont(0.5) within group (order by (d ->> 'ms')::numeric) filter (where kind = 'rtt' and d ->> 'p' = 'd') as rtt_d_med,
    percentile_cont(0.5) within group (order by (d ->> 'ms')::numeric) filter (where kind = 'rtt' and d ->> 'p' = 'c') as rtt_c_med,
    max((d ->> 'ms')::numeric) filter (where kind = 'hb' and d ? 'ms') as hb_max,
    percentile_cont(0.5) within group (order by (d ->> 'off')::numeric) filter (where kind = 'rtt') as clock_off,
    string_agg(distinct coalesce(d ->> 'why', ''), ' | ') filter (where kind in ('lost', 'end')) as why
  from e group by session
)
select to_char(s.first_at at time zone 'Asia/Seoul', 'MM-DD HH24:MI:SS') as start_kst, to_char(s.last_at at time zone 'Asia/Seoul', 'HH24:MI:SS') as last_kst,
       s.room, s.role, p.nickname as who, s.device, s.ver, s.run, s.parts, s.events, s.dropped, s.fin,
       k.ch_bad, k.sys_err, k.rtc_fail, k.path_sw, round(k.rtt_d_med) as rtt_d_med, round(k.rtt_c_med) as rtt_c_med, k.hb_max, round(k.clock_off) as clock_off, k.why, s.session
from s left join k using (session) left join public.profiles p on p.id = s.uid
order by s.last_at desc
limit 60;
