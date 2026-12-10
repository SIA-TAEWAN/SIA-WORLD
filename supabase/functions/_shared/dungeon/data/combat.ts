/**
 * 싸움 · 움직임 숫자 (PRD 「깊이 판정」「맞는 규칙」「몸 겹침 없음」). 거리 px, 시간 틱 — M1에서 손맛을 보며 맞춘다.
 */
export const COMBAT = {
  /** 깊이 허용 폭 (px): 공격은 깊이 차이가 이 안인 상대에게만 */
  tol: 18,
  /** 던지는 것 · 구슬은 허용 폭 × 1.5 */
  tolShotPct: 150,
  /** 끌림: 공격 시작 때 앞쪽 (닿는 거리 + 이만큼) 안, 깊이 차이 허용 폭 × 2 안의 가장 가까운 요괴 쪽으로 최대 이만큼 */
  pullReachExtra: 30,
  pullMax: 14,
  /** 사람: 맞으면 굳는 틱 · 연속 몇 대에 넘어짐 · '연속'으로 치는 간격 */
  heroStun: 16,
  heroHitsToDown: 3,
  heroHitChain: 70,
  /** 넘어져 있는 틱 · 일어나는 틱 · 일어난 뒤 무적 (약 1초) */
  downLen: 56,
  getupLen: 22,
  wakeInv: 60,
  /** 요괴 넘어짐 · 일어남 */
  enemyDown: 70,
  enemyGetup: 24,
  /** 공중에 뜬 요괴는 최대 이만큼 더 맞는다 */
  juggleMax: 2,
  /** 넘어뜨릴 때 밀리는 거리 (px) · 올려치기로 뜨는 속도 (px/틱 × 10) */
  knockback: 70,
  launch10: 106,
  /** 올려치기 뒤 이 틱이 지나면 꼭대기가 아니어도 내려찍는다 (낮은 중력 구간에서 오래 떠 있지 않게) */
  upperRise: 16,
  /** 요괴가 돌아서는 데 걸리는 틱 (약 0.3초) */
  turn: 18,
  /** 구간에서 이 틱 동안 아무 요괴도 안 맞으면 남은 요괴가 모두 알아봄 (20초) */
  wakeAll: 1200,
  /** 맞은 요괴 체력 막대 보이는 틱 (화면용) */
  hpBarShow: 180,
} as const;

/**
 * 점프 (px/틱 × 10): 처음 속도 · 중력 → 꼭대기 약 81px, 약 30틱.
 * 규칙 5: 묵직하게 — 높이는 그대로 두고 중력을 올려(5 → 7) 뜨고 떨어지는 것이 빨라졌다 (직업 jump10 · 띄우기 속도도 같은 비율로).
 */
export const JUMP = { v10: 106, g10: 7, downV10: -140 } as const;

/** 걷는 빠르기 % (사람 · 요괴 · 보스 모두, 규칙 5: 조금 느리게 — 대시 · 돌진 · 던지는 것은 그대로) */
export const PACE = { walkPct: 92 } as const;

/** 사람 몸 칸 반 폭 (px) · 키 */
export const HERO_BODY = { bw: 20, bd: 9, h: 140 } as const;

/** 장치 (PRD 「석상 기믹」「위아래로 가는 구간」 · 외양간 황소 · 건초 · 덫) */
export const GIMMICK = {
  /** 석상 칸 (px) — 석상 기믹만 정수 칸을 쓴다. 깊이 칸 = 줄 하나 */
  cell: 56,
  /** 석상 몸 칸 반 폭 (px) · 키 */
  statueBw: 22,
  statueBd: 10,
  statueH: 120,
  /** 깨어나는 석상: 이 거리 안에 오면 깨어남 (px) */
  wakeDist: 90,
  /** 황소 돌진: 경고 틱 · 속도 (px/틱) · 피해 (사람 · 요괴 모두, 넘어짐) */
  bullWarn: 60,
  bullSpeed: 11,
  bullDmg: 24,
  bullFoeDmg: 40,
  /** 불 뿜는 석상: 뿜는 틱 · 피해 */
  breathLen: 40,
  breathDmg: 12,
  /** 불붙은 건초: 남는 틱 · 피해 · 간격 · 반지름 (사람은 안 데임) */
  burnLife: 180,
  burnDmg: 8,
  burnEvery: 30,
  burnRadius: 70,
  /** 덫 상자: 독 가스 · 폭발 피해 (체력 1 아래로는 안 깎임) · 반지름 */
  trapDmg: { gas: 18, boom: 26 } as Record<string, number>,
  trapRadius: 110,
  /** 승강 구간: 다음 무리까지 (무리를 다 물리친 뒤) · 절벽 턱이 지나가는 틱 · 턱으로 뛰는 자리 (오른쪽 끝에서 px) */
  liftNext: 60,
  ledgeLen: 240,
  ledgeEdge: 40,
  /** 층 넘어가기: 화면이 세로로 미끄러지는 틱 (사람은 안 맞음) */
  stairsLen: 60,
  /** 둘이 하기 GO: 뒤 사람이 오른쪽 절반에 안 오면 이 틱 뒤 앞사람 옆으로 */
  straggle: 600,
  /** 장 결과 화면 틱 (건너뛰기로 빨리) · 갈림길 기다리는 틱 (둘이 하기) */
  resultLen: 480,
  routeTicks: 600,
  /** 다락 상자: 수레 가까이서 뛰면 점프 ×% (수레를 밟고) · 수레까지 거리 px */
  cartJumpPct: 135,
  cartJumpDist: 60,
} as const;

/**
 * 규칙 18 (2026-12-10, 주인: 초보가 1장도 못 깬다): 장 안 회복과 보스 체력.
 * 무리를 다 물리쳐 GO 가 뜰 때 (승강 구간은 도착할 때) 살아 있는 사람 체력 waveHealPct % · 보스방에 들어갈 때 bossHealPct % 회복,
 * 보스 체력 bossHpPct % (모든 보스, 둘이 하기 ×1.5 는 그대로). 장마다 받는 피해 % 는 각 장 파일의 foeDmgPct.
 */
export const EASE = { waveHealPct: 25, bossHealPct: 50, bossHpPct: 75 } as const;

/** 목숨 · 이어하기 (혼자 2번, 둘이 함께 4번) */
export const LIVES = {
  continuesSolo: 2,
  continuesDuo: 4,
  /** 쓰러지는 연출 뒤 멈춤 */
  deathFall: 70,
  /** 이어하기 뒤 무적 */
  reviveInv: 120,
} as const;

/** 줍기 · 떨어뜨리기 */
export const DROPS = {
  pickX: 34,
  pickY: 22,
  /** 떨어진 것이 사라지는 틱 (금화 · 음식) — 아이템은 안 사라짐 */
  life: 60 * 25,
  goblinGoldPct: 60,
  goblinFoodPct: 12,
  gold: 10,
  bigGold: 50,
  gem: 40,
  foodSmall: 20,
  foodBig: 50,
} as const;
