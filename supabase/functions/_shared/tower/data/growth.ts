// 시아의탑 데이터 (예전 src/data/growth.json — 서버 tower-finish 도 같은 값을 읽도록 TS 로)
export default {
  "maxLevel": 99,
  "base": {
    "hp": 100,
    "atk": 10,
    "def": 5,
    "mp": 50
  },
  "perLevel": {
    "hp": 25,
    "atk": 3,
    "def": 2,
    "mp": 2
  },
  "expCurve": {
    "a": 40,
    "p": 1.3
  },
  "clearBonus": 0.22,
  "replayRate": 0.5,
  "mpPerHit": 3,
  "levelUpHeal": 0.3,
  "enemyRef": {
    "atk": 12,
    "atkPerLevel": 4
  },
  "restRegen": {
    "hp": 0.025,
    "mp": 0.02,
    "_note": "잠긴 방(싸움) 밖에서 1초마다 최대 체력·혼력의 이만큼 회복"
  },
  "hurtMul": [0.68, 0.7, 0.71, 0.72, 0.73, 0.74, 0.75, 0.75, 0.75, 0.75],
  "_hurtMul": "12-10 난이도 완화: 캐릭터가 받는 피해(방어를 뺀 뒤) 배수, 구역(10층)마다 — 모든 적 · 보스 · 떨어지는 공격이 hurtPlayer 에서 이 배수를 받는다 (−32% → 위 구역일수록 덜 줄여 −25%)",
  "bossHurtMul": [0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.6, 0.5],
  "_bossHurtMul": "보스층(x0)에서는 받는 피해에 구역마다 한 번 더 곱한다 (12-10 — 피하지 않고 공격만 하는 사람도 상자에서 나온 회복약으로 보스를 버티게. 흑룡 · 어둑시니는 더)",
  "statusMul": 0.6,
  "_statusMul": "독 · 화상이 1초마다 깎는 체력 배수 (12-10)",
  "clearBonusAt": { "1": 1.05, "2": 0.5 },
  "_clearBonusAt": "그 층만 층 깬 보너스를 따로 (12-10: 1층을 깨면 Lv2, 2층도 거의 한 레벨) — 나머지는 clearBonus",
  "runSpeed": 1.6,
  "_runSpeed": "잠긴 방(싸움) 밖에서 이동 속도 배수 — 의미 없이 걷는 시간 줄이기. 발판 퍼즐 방에서는 1 (sim.ts running)"
};
