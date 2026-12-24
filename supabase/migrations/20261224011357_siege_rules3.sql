-- 시아공성전 판본 3: 9~12지역 판 세기(data.ts STAGE_POW)를 올렸다 (2026-12-24 밸런스).
--   'npm run balance' 의 '지역을 깨는 가장 낮은 레벨'이 9~12지역에서 7 · 7 · 10 · 7 (목표 = 지역 번호, 12지역이 11지역보다 쉬웠다)
--   → 9 · 10 · 11 · 11. 판 세기는 기기 · siege-finish 가 같이 쓰는 _shared/siege/data.ts 에만 있고 SQL 에는 판본 번호만 있다.
--   같은 입력이 다른 결과를 낼 수 있으므로 SIEGE_RULES 2 → 3 (SIEGE_RULES_COMPAT 는 비웠다: 배포 순간 진행 중이던 판본 2 판은 'old rules').
--   바탕: 20261223112024_siege_fun.sql 의 _siege_const() — "rules" 만 3 으로, 나머지 숫자는 그대로 (games/siege/tests/sql.test.ts 가 대조).

create or replace function public._siege_const() returns jsonb language sql immutable as $$
  select '{
    "rules": 3,
    "tps": 20,
    "econ": {
      "winBase": 20, "winPerRegion": 6, "lose": 5, "firstBase": 40, "firstPerRegion": 10, "newStar": 15, "coinUpgradePct": 5,
      "pvpWin": 30, "pvpLose": 10, "pvpDraw": 15, "pvpDailyCap": 10,
      "levelA": 20, "levelB": 5, "upgradeStep": 100, "eloStart": 1000, "eloK": 32,
      "endlessTicksPerCoin": 200, "endlessDailyCap": 150, "endlessRegion": 3, "dailyCoins": 50, "dailyRegion": 1
    },
    "maxLevel": 12,
    "maxUpgrade": 5,
    "upgradeKeys": ["castle", "energy", "regen", "drum", "coin"],
    "heroes": ["rat", "ox", "tiger", "rabbit", "dragon", "snake", "horse", "sheep", "monkey", "rooster", "dog", "pig", "cat"],
    "start": ["rat", "ox", "tiger", "rabbit", "dragon", "snake"],
    "regionUnlock": {"1": "horse", "2": "sheep", "3": "monkey", "4": "rooster", "5": "dog", "6": "pig"},
    "bosses": ["bigDokkaebi", "dueoksini", "bulgasal", "jangsanbeom", "centipede", "gumiho", "guardCaptain", "yagwanggwi", "imugi", "reaper", "gangcheori", "yeomra"],
    "foes": ["imp", "wisp", "club", "water", "fox", "bamboo", "guard", "skeleton", "spirit"],
    "regions": 12,
    "regionStars": 5,
    "catNeed": 3,
    "tiers": [
      {"id": "wood", "name": "나무", "min": null}, {"id": "stone", "name": "돌", "min": 900}, {"id": "bronze", "name": "청동", "min": 1000},
      {"id": "silver", "name": "은", "min": 1100}, {"id": "gold", "name": "금", "min": 1200}, {"id": "jade", "name": "옥", "min": 1300},
      {"id": "dragon", "name": "용", "min": 1450}
    ],
    "joinMin": 5,
    "openMax": 10,
    "runHours": 24,
    "skills": ["drum", "bell", "horn"],
    "replayKeep": 300,
    "replayMaxBytes": 200000
  }'::jsonb
$$;
