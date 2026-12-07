-- 시아보글 둘이 하기 진단 기록 (2026-12-07).
-- 실기기(아이폰 방장 · 안드로이드 손님)에서만 끊기거나 버벅이는 까닭을 찾으려고, 방에 들어가 있는 동안 기기가 통신에 일어난 일
-- (채널 상태 · presence · WebRTC 상태와 후보 종류 · 경로 전환 · 메시지 수 · 왕복 시간 · 판 숫자 요약 · 끊김 판정 · 화면 숨김 · 오류)을
-- 묶어서 올린다 (games/bubble/src/net/diag.ts). 1인 플레이는 올리지 않는다.
-- 읽기는 운영자만 (Claude 가 games/bubble/scripts/diag/*.sql 을 읽기 전용으로 돌린다) — 앱 사용자에게는 읽기 권한이 없다.
--
--  bubble_diag_logs           한 줄 = 기기 하나의 묶음 하나 (body = { s, room, role, run, ver, dev, part, t0, ev: [[ms, 종류, 값]…], dropped, fin })
--  bubble_diag_put(...)       로그인 사용자만. 'ok' · 'off' (app_settings 'bubble_diag' = false) · 'login' · 'bad' · 'big' · 'limit' 을 돌려준다
--                             (예외를 던지지 않는다 — 기기는 'ok' 가 아니면 다음에 다시 보내거나 버린다)
--  한도                       묶음 64 KB · 사람마다 1분에 20번 · 하루 3000번 · 하루 40 MB
--  정리                       pg_cron 'sia-bubble-diag-cleanup' 매일 04:30 KST 에 10일 지난 것을 지운다
--  끄기                       update public.app_settings set value = 'false'::jsonb where key = 'bubble_diag';  (기기는 'off' 를 받으면 그 방에서는 멈춘다)

create table if not exists public.bubble_diag_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  session text not null,
  room text not null,
  role text not null,
  run uuid,
  version text not null,
  device text not null,
  part int not null,
  bytes int not null,
  body jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists bubble_diag_logs_user_at on public.bubble_diag_logs (user_id, created_at desc);
create index if not exists bubble_diag_logs_room_at on public.bubble_diag_logs (room, created_at);
create index if not exists bubble_diag_logs_at on public.bubble_diag_logs (created_at);

alter table public.bubble_diag_logs enable row level security;
-- 정책 없음 = 앱 사용자는 읽기 · 쓰기 모두 못 한다 (쓰기는 아래 security definer 함수만)
revoke all on public.bubble_diag_logs from anon, authenticated;

insert into public.app_settings (key, value) values ('bubble_diag', 'true'::jsonb) on conflict (key) do nothing;

create or replace function public.bubble_diag_put(
  p_session text, p_room text, p_role text, p_run text, p_version text, p_device text, p_part int, p_body jsonb
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_bytes int;
  v_min int;
  v_day int;
  v_day_bytes bigint;
begin
  if v_uid is null then return 'login'; end if;
  if coalesce((select value from public.app_settings where key = 'bubble_diag'), 'true'::jsonb) = 'false'::jsonb then return 'off'; end if;
  if p_session is null or p_session !~ '^[a-z0-9-]{1,40}$'
     or p_room is null or p_room !~ '^[a-z0-9]{1,24}$'
     or p_role is null or p_role !~ '^[a-z]{1,12}$'
     or p_part is null or p_part < 0 or p_part > 100000
     or p_body is null or jsonb_typeof(p_body) <> 'object' then
    return 'bad';
  end if;
  v_bytes := octet_length(p_body::text);
  if v_bytes > 65536 then return 'big'; end if;

  select count(*) filter (where created_at > now() - interval '1 minute'), count(*), coalesce(sum(bytes), 0)
    into v_min, v_day, v_day_bytes
    from public.bubble_diag_logs
   where user_id = v_uid and created_at > now() - interval '1 day';
  if v_min >= 20 or v_day >= 3000 or v_day_bytes + v_bytes > 40 * 1024 * 1024 then return 'limit'; end if;

  insert into public.bubble_diag_logs (user_id, session, room, role, run, version, device, part, bytes, body)
  values (
    v_uid, p_session, p_room, p_role,
    case when p_run ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_run::uuid end,
    left(coalesce(p_version, ''), 16), left(coalesce(p_device, ''), 40), p_part, v_bytes, p_body
  );
  return 'ok';
end $$;
revoke all on function public.bubble_diag_put(text, text, text, text, text, text, int, jsonb) from public, anon;
grant execute on function public.bubble_diag_put(text, text, text, text, text, text, int, jsonb) to authenticated;

-- 10일 지난 기록 정리 (같은 이름이면 새 일정으로 바뀐다)
select cron.schedule(
  'sia-bubble-diag-cleanup',
  '30 19 * * *',
  $$delete from public.bubble_diag_logs where created_at < now() - interval '10 days'$$
);
