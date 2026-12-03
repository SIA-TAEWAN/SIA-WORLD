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
  launch10: 90,
  /** 요괴가 돌아서는 데 걸리는 틱 (약 0.3초) */
  turn: 18,
  /** 구간에서 이 틱 동안 아무 요괴도 안 맞으면 남은 요괴가 모두 알아봄 (20초) */
  wakeAll: 1200,
  /** 맞은 요괴 체력 막대 보이는 틱 (화면용) */
  hpBarShow: 180,
} as const;

/** 점프 (px/틱 × 10): 처음 속도 · 중력 → 꼭대기 약 82px, 약 36틱 */
export const JUMP = { v10: 90, g10: 5, downV10: -140 } as const;

/** 사람 몸 칸 반 폭 (px) · 키 */
export const HERO_BODY = { bw: 20, bd: 9, h: 140 } as const;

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
