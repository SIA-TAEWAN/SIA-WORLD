-- 해피듀얼 규칙 2: 밸런스 조정 (탱커 체력 900 → 870, 지원 560 / 48, 빛의 가호 보호막 35% + 공격 300%).
-- 같은 입력이 다른 결과를 내므로 번호를 올린다 (화면 HDUEL_RULES 와 함께). 예전 번호로 시작한 판은 hduel_start 가 받지 않는다.
create or replace function public._hduel_rules() returns int language sql immutable as $$ select 2 $$;
revoke all on function public._hduel_rules() from public, anon, authenticated;
