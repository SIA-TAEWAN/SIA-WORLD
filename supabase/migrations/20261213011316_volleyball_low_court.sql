-- 시아배구 공 약 12% 느리게 · 경기장 높이 절반 (2026-12-13, 주인 요청 "배구 공속도를 살짝 느리게 / 맵의 높이를 지금의 절반으로").
-- supabase/functions/_shared/volleyball/constants.ts: 경기장 720×840 → 720×420 (바닥 776 → 356), 네트 200 → 120, 점프 약 130 → 59,
-- 공의 세로 움직임 BALL_VY_SCALE 0.45 · 빠르기 BALL_PACE 0.88 (중력 0.45 → 0.157, 최소 튕김 11 → 9.7, 상한 20 → 17.6), 서브 높이 바닥에서 254,
-- 캐릭터 이동 5 → 4.5 (경기 길이). ai.ts 도 새 경기장에 맞췄다 (점프 높이 범위 · leadOf × leadKeep 0.5). volleyball-finish 가 같은 기록을 다시 돌리면 다른 결과가 나오므로 규칙 판본을 올린다.
--   _volleyball_rules()   3 → 4  = supabase/functions/_shared/volleyball/verify.ts VOLLEY_RULES
-- 마지막 정의: 20261210103116_volleyball_first_point_mercy.sql (select 3). 예전 판본으로 연 판 · 예전 탭이 보낸 기록은 'old rules' 로 거절된다 (기기가 새로고침을 권한다).

create or replace function public._volleyball_rules() returns int
language sql immutable as $$ select 4 $$;
revoke all on function public._volleyball_rules() from public, anon, authenticated;
