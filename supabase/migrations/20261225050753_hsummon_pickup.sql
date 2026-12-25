-- 엘리멘탈 소환사: 기간 한정 픽업 — 운영자가 고른 전설 보스를 정한 기간 동안 픽업으로 올린다 (games/hsummon/CLAUDE.md 'Pickup').
--
-- 규칙은 supabase/functions/_shared/hsummon/events.ts (EV.pick · featured) 와 rules.ts (rollChar) 한 벌이고, SQL 에는 확률을 두지 않는다:
--   등급 확률 · 천장 · 선택권은 그대로이고, 전설이 나왔을 때 픽업 보스일 몫만 그 기간 동안 주간 로테이션(1/2) 대신 3/4 이 된다.
--
-- 저장하는 곳: 이벤트 기간과 같은 설정 app_settings 'hsummon_events' 에 칸 하나를 더한다.
--   { "open": …, "pulls": […], "pick": { "c": "<캐릭터 글자>", "from": <시작 ms>, "to": <끝 ms> } }    꺼짐 = { "c": "", "from": 0, "to": 0 } (칸이 없어도 꺼짐)
-- 그래서 읽는 쪽은 다시 만들지 않는다:
--   hsummon_load 는 이 설정을 통째로 'ev' 로 내보내고 (20261225035017_hsummon_arena.sql), admin_hsummon_events() 도 통째로 돌려준다 (20261224165927_hsummon_events.sql).
--   admin_hsummon_set_event 는 jsonb_set 으로 자기 칸(open · pulls)만 바꾸므로 pick 을 건드리지 않고, 아래 함수도 pick 만 바꾼다.
--
-- SQL 이 확인하는 것: 관리자인지 · 글자 꼴 · 기간 (끝 > 시작 · 끝 > 지금 · 최대 60일 = 규칙의 EV.pick.maxDays — scripts/pg-hsummon.ts 가 견준다).
-- SQL 이 모르는 것: 그 글자가 픽업으로 올릴 수 있는 캐릭터(전설 보스)인지. 명단은 규칙에 있다 — 규칙의 cleanCfg 가 명단에 없는 글자 · 이상한 기간을
--   버리고 (= 꺼짐, 주간 로테이션 그대로), 운영자 화면(shared/hsummon-admin.js)은 명단에서만 고르게 하며 서버에 읽지 못할 값이 적혀 있으면 그렇다고 보여 준다.

-- 켜기 · 바꾸기: p_char · p_from · p_to 를 모두 준다 (이미 지난 p_from = 바로 시작).  끄기: p_char 가 null 이거나 기간(p_from · p_to)이 둘 다 null.
-- 픽업에는 오픈 출석 · 누적 뽑기와 달리 사람마다의 진행이 없으므로, 예약되었거나 진행 중인 픽업을 바로 바꿔도 된다 ('turn off first' 가 없다).
create or replace function public.admin_hsummon_set_pickup(p_char text, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
  a bigint := case when p_from is null then 0 else floor(extract(epoch from p_from) * 1000)::bigint end;
  b bigint := case when p_to is null then 0 else floor(extract(epoch from p_to) * 1000)::bigint end;
begin
  if auth.uid() is null then raise exception 'need login'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'not admin'; end if;
  insert into public.app_settings (key, value) values ('hsummon_events', '{"open": 0, "pulls": [0, 0]}'::jsonb) on conflict (key) do nothing;
  select value into v from public.app_settings where key = 'hsummon_events' for update;
  if jsonb_typeof(v) <> 'object' then v := '{"open": 0, "pulls": [0, 0]}'::jsonb; end if;
  if p_char is null or (p_from is null and p_to is null) then
    v := jsonb_set(v, '{pick}', '{"c": "", "from": 0, "to": 0}'::jsonb);
  else
    if p_char !~ '^[a-z0-9_]{1,40}$' then raise exception 'bad char'; end if;
    -- 한쪽만 빈 기간 · 끝이 시작보다 앞이거나 같음 · 이미 끝난 기간 · 60일을 넘는 기간
    if p_from is null or p_to is null or a <= 0 or b <= a or p_to <= now() or b - a > 60::bigint * 86400000 then raise exception 'bad period'; end if;
    v := jsonb_set(v, '{pick}', jsonb_build_object('c', p_char, 'from', a, 'to', b));
  end if;
  update public.app_settings set value = v, updated_at = now(), updated_by = auth.uid() where key = 'hsummon_events';
  return v;
end $$;
revoke all on function public.admin_hsummon_set_pickup(text, timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_hsummon_set_pickup(text, timestamptz, timestamptz) to authenticated;
