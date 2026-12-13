-- 시아던전 규칙 19 (2026-12-13, 주인 요청): 몹 · 보스 패턴을 다양하게, 성검은 저주를 풀어야만.
--   변종 요괴 넷 (돌진 도깨비 · 불씨 도깨비 · 푸른 망령 · 큰 방망이 도깨비) + 장마다 시드 난수로 섞는 변종 (mix),
--   보스 새 기술 (떨어지는 것 rain · 한 줄만 비운 탄 벽 wall) · 단계 첫 기술 (opener) · 이어 내려찍기 (slamTimes),
--   산속 사원 봉인 상자의 성검 → 부활 깃털 · 큰 보석 · 큰 포션 ('holy' 물건 글자는 아무것도 떨어뜨리지 않음).
-- 같은 입력이 다른 결과를 내므로 규칙 번호만 올린다. 규칙 18 로 저장된 판은 dungeon_state 가 닫고 한 번 알린다.
create or replace function public._dungeon_const() returns jsonb language sql immutable as $$
  select '{"rules": 19, "chapters": 8, "chunkTicks": 36000, "maxDays": 14}'::jsonb
$$;
revoke all on function public._dungeon_const() from public, anon, authenticated;
