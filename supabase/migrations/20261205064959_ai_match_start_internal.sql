-- AI 대전 판 열기(ai_match_start)를 안쪽 전용으로 (전체검사 12-05).
-- 187 · 188 부터 화면은 tank_ai_start · volleyball_ai_start 만 부르고(서버 씨앗 · 189 의 _require_open), 이 둘이 ai_match_start 를
-- 주인 권한으로 부른다. 그런데 ai_match_start 는 072 의 grant 가 남아 기기가 직접 불러 닫힌 게임에도 판을 열 수 있었다
-- (다음 시작이 그 판을 패배로 마감해 랭킹 줄이 생김). 직접 부르기를 막는다 — 래퍼는 security definer 라 그대로 된다.
revoke execute on function public.ai_match_start(text, text, text) from public, anon, authenticated;
