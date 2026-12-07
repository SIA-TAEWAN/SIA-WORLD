-- 시아과일 하루 미션 '하루 합계 8,000점'(보통) → '하루 합계 4,000점' (2026-12-07, 주인 요청)
--
-- 미션 표 _fruit_mission_const() 만 다시 정의한다 (20261207055342_fruit_melon_missions.sql 정의에서 total8k 의 목표만 8000 → 4000).
-- id 'total8k' 는 그대로 둔다: fruit_missions.done 이 깬 미션 id 를 키로 막으므로, id 를 바꾸면 오늘 이미 8,000점으로 깨고
--   받은 사람이 같은 미션을 다시 받게 된다. 진행도는 stats.total 로 세고 화면 글은 stat · need 로 만들어서 '하루 합계 4,000점' 이 된다.
-- 표 순서 · 개수는 그대로라 날마다 고르는 미션(_fruit_missions_of)도 그대로.
-- supabase/functions/_shared/fruit/missions.ts MISSION_POOL 과 같게 (games/fruit/tests/missions.test.ts 가 확인).

create or replace function public._fruit_mission_const() returns jsonb language sql immutable as $$
  select '{"reward":10,"bonus":20,"melonCoin":10,"melonMax":3,"stats":["runs","total","merges","melons","score","runMerges","maxChain","top"],"max":["score","runMerges","maxChain","top"],"pool":[["runs2",0,"runs",2],["score2k",0,"score",2000],["merges150",0,"merges",150],["melon",0,"top",9],["chain5",0,"maxChain",5],["score3500",1,"score",3500],["total8k",1,"total",4000],["pineapple",1,"top",10],["chain8",1,"maxChain",8],["runMerges250",1,"runMerges",250],["watermelon",2,"top",11],["score4500",2,"score",4500],["total15k",2,"total",15000],["chain10",2,"maxChain",10],["pop1",2,"melons",1]]}'::jsonb
$$;
revoke all on function public._fruit_mission_const() from public, anon, authenticated;
