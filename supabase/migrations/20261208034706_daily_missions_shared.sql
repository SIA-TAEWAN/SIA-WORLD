-- 오늘의 도전 · 하루 미션을 시아에이스 · 시아산책 · 시아카드배틀로 넓힌다 — 세 게임이 같이 쓰는 정의만 (2026-12-08)
--
-- 게임별 부분은 각자 파일: 20261208033418_ace_daily_missions.sql (ace_daily_start · ace_finish_verified)
--   · 20261208032947_walk_daily_missions.sql (walk_daily_start · walk_finish_verified) · 20261208033041_card_missions.sql (card_finish_verified)
-- 그 세 함수는 _daily_record / _mission_add 에 'ace' · 'walk' · 'card' 를 넘기므로 이 파일과 같은 푸시로 나가야 한다.
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   _daily_games()        ← 20261207020549_daily_more_games.sql   ('ace' · 'walk' 추가, shared/daily.js DAILY_GAMES 와 같게)
--   _mission_const(text)  ← 20261207085547_puzzle_missions_cleanup.sql ('ace' · 'walk' · 'card' 줄 추가 —
--                            supabase/functions/_shared/<게임>/missions.ts 의 missionConst(MISSIONS) 와 같게, 게임마다 tests/missions.test.ts 가 확인)

create or replace function public._daily_games() returns text[]
language sql immutable set search_path = public as $$
  select array['running','survival','charge','finger','defense','card','block','swipe','fruit','ace','walk']::text[];
$$;
revoke all on function public._daily_games() from public, anon, authenticated;

-- 미션 표 (게임마다 _shared/<게임>/missions.ts missionConst(MISSIONS) 와 같게). 모르는 게임이면 null
create or replace function public._mission_const(p_game text) returns jsonb language sql immutable as $$
  select case p_game
    when 'pang' then '{"reward":10,"bonus":20,"stats":["runs","clears","stars","star3","fresh","specials","orbs","breaks","combo"],"max":["combo"],"pool":[["runs3",0,"runs",3],["clears3",0,"clears",3],["stars6",0,"stars",6],["specials10",0,"specials",10],["breaks30",0,"breaks",30],["clears6",1,"clears",6],["star3x3",1,"star3",3],["combo6",1,"combo",6],["orbs1",1,"orbs",1],["specials25",1,"specials",25],["clears12",2,"clears",12],["star3x7",2,"star3",7],["combo9",2,"combo",9],["fresh4",2,"fresh",4],["orbs4",2,"orbs",4]]}'::jsonb
    when 'swipe' then '{"reward":10,"bonus":20,"stats":["runs","total","merges","storms","score","tile"],"max":["score","tile"],"pool":[["runs2",0,"runs",2],["total1200",0,"total",1200],["merges100",0,"merges",100],["score500",0,"score",500],["runs3",1,"runs",3],["total2000",1,"total",2000],["merges180",1,"merges",180],["tile96",1,"tile",96],["score800",1,"score",800],["storm3",1,"storms",3],["total6000",2,"total",6000],["merges450",2,"merges",450],["tile192",2,"tile",192],["score2500",2,"score",2500],["storm10",2,"storms",10]]}'::jsonb
    when 'box' then '{"reward":10,"bonus":20,"stats":["clears","steps","pushes","boxes","bestPush","bestStep","lean"],"max":[],"pool":[["clears2",0,"clears",2],["steps120",0,"steps",120],["pushes30",0,"pushes",30],["boxes6",0,"boxes",6],["bestPush1",0,"bestPush",1],["clears5",1,"clears",5],["steps300",1,"steps",300],["boxes15",1,"boxes",15],["bestPush4",1,"bestPush",4],["lean2",1,"lean",2],["clears15",2,"clears",15],["steps800",2,"steps",800],["boxes40",2,"boxes",40],["bestStep3",2,"bestStep",3],["lean6",2,"lean",6]]}'::jsonb
    when 'traffic' then '{"reward":10,"bonus":20,"stats":["clears","exits","big","perfect"],"max":[],"pool":[["clears3",0,"clears",3],["exits30",0,"exits",30],["big10",0,"big",10],["perfect2",0,"perfect",2],["clears10",1,"clears",10],["exits120",1,"exits",120],["big40",1,"big",40],["perfect7",1,"perfect",7],["clears30",2,"clears",30],["exits400",2,"exits",400],["big120",2,"big",120],["perfect25",2,"perfect",25]]}'::jsonb
    when 'ace' then '{"reward":10,"bonus":20,"stats":["runs","kills","bosses","clears","total","score","time"],"max":["score"],"pool":[["runs2",0,"runs",2],["kills150",0,"kills",150],["total200k",0,"total",200000],["score100k",0,"score",100000],["time180",0,"time",180],["runs4",1,"runs",4],["kills500",1,"kills",500],["bosses2",1,"bosses",2],["clears3",1,"clears",3],["total800k",1,"total",800000],["kills1500",2,"kills",1500],["bosses6",2,"bosses",6],["clears8",2,"clears",8],["total3m",2,"total",3000000],["score1m",2,"score",1000000]]}'::jsonb
    when 'walk' then '{"reward":10,"bonus":20,"stats":["runs","clears","stars","star3","pouches","jumps","walked","far"],"max":["far"],"pool":[["runs2",0,"runs",2],["clears1",0,"clears",1],["jumps60",0,"jumps",60],["pouches6",0,"pouches",6],["walked300",0,"walked",300],["runs5",1,"runs",5],["stars6",1,"stars",6],["jumps200",1,"jumps",200],["pouches20",1,"pouches",20],["far120",1,"far",120],["clears6",2,"clears",6],["star3x3",2,"star3",3],["jumps500",2,"jumps",500],["walked1500",2,"walked",1500],["far250",2,"far",250]]}'::jsonb
    when 'card' then '{"reward":10,"bonus":20,"stats":["runs","floors","wins","elites","bosses","kills","cards","damage","turn"],"max":["turn"],"pool":[["runs1",0,"runs",1],["floors10",0,"floors",10],["wins5",0,"wins",5],["cards60",0,"cards",60],["damage400",0,"damage",400],["floors25",1,"floors",25],["elites2",1,"elites",2],["bosses1",1,"bosses",1],["kills20",1,"kills",20],["turn50",1,"turn",50],["floors60",2,"floors",60],["elites4",2,"elites",4],["bosses3",2,"bosses",3],["damage3000",2,"damage",3000],["turn100",2,"turn",100]]}'::jsonb
  end
$$;
revoke all on function public._mission_const(text) from public, anon, authenticated;
