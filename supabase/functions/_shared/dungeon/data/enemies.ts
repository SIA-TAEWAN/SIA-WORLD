/**
 * 요괴 표 (M1: 도깨비 졸개 · 돌던지기 도깨비 · 큰 도깨비불(1장 보스) · 도깨비불(보스가 부름)).
 * 거리 px, 시간 틱. 체력 기준 (PRD 1장): 졸개 = 기사 콤보 1번 (10+10+14 = 34), 보스 = 기사 콤보 약 18번.
 */
export type EnemyKind = 'goblin' | 'thrower' | 'bigWisp' | 'wisp';

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  hp: number;
  /** 몸 칸 반 폭 (px): 가로 · 깊이 */
  bw: number;
  bd: number;
  /** 키 (px) — 점프로 넘기 · 맞는 높이 */
  h: number;
  /** 걷기 (px/틱 × 10) */
  walk10: number;
  walkY10: number;
  /** 알아보는 범위 (px, 가로) */
  aggro: number;
  /** 공격: 닿는 거리 · 준비 · 맞는 틱 · 거두기 · 피해 · 다음 공격까지 */
  atk: { reach: number; wind: number; recover: number; dmg: number; cd: number };
  /** 맞으면 굳는 틱 */
  stun: number;
  xp: number;
  score: number;
  /** 밀리지 않음 (사람이 밀려남) */
  heavy: boolean;
  /** 몸 칸이 없음 (떠다니는 것) */
  ghost: boolean;
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  goblin: {
    kind: 'goblin', name: '도깨비 졸개', hp: 34, bw: 18, bd: 9, h: 110, walk10: 17, walkY10: 12, aggro: 300,
    atk: { reach: 64, wind: 22, recover: 34, dmg: 6, cd: 56 }, stun: 18, xp: 9, score: 100, heavy: false, ghost: false,
  },
  thrower: {
    kind: 'thrower', name: '돌던지기 도깨비', hp: 30, bw: 18, bd: 9, h: 116, walk10: 15, walkY10: 12, aggro: 460,
    atk: { reach: 360, wind: 26, recover: 30, dmg: 8, cd: 130 }, stun: 18, xp: 13, score: 150, heavy: false, ghost: false,
  },
  bigWisp: {
    kind: 'bigWisp', name: '큰 도깨비불', hp: 650, bw: 58, bd: 18, h: 260, walk10: 16, walkY10: 12, aggro: 2000,
    atk: { reach: 120, wind: 60, recover: 60, dmg: 18, cd: 40 }, stun: 30, xp: 70, score: 3000, heavy: true, ghost: false,
  },
  wisp: {
    kind: 'wisp', name: '도깨비불', hp: 1, bw: 14, bd: 8, h: 60, walk10: 9, walkY10: 7, aggro: 2000,
    atk: { reach: 30, wind: 0, recover: 40, dmg: 6, cd: 40 }, stun: 0, xp: 0, score: 0, heavy: false, ghost: true,
  },
};

/** 돌(밤송이) — 낮게 날아온다: 점프로 넘는다 */
export const ROCK = { speed: 6, z: 34, h: 26, life: 200 } as const;

/** 1장 보스 큰 도깨비불 패턴 */
export const BOSS1 = {
  /** 배치기 돌진: 발 구르기 예고 → 한 줄을 가로질러 → 빈틈 */
  chargeWarn: 60,
  chargeSpeed: 11,
  chargeGap: 60,
  chargeDmg: 16,
  /** 쿵 내려찍기: 뛰어오름 → 그림자 1초 → 내려침 → 빈틈 1.5초 */
  slamUp: 20,
  slamWarn: 60,
  slamGap: 90,
  slamRadius: 120,
  slamDmg: 20,
  /** 체력 50% 아래: 도깨비불 3개 부르기 (두 번까지), 돌진 두 번 */
  summonN: 3,
  summonTimes: 2,
  wispLife: 480,
  /** 패턴 사이 걷기 */
  idle: 50,
  /** 피해가 최대 체력의 이 % 쌓일 때마다 한 번 굳음, 일어난 뒤 이 틱은 다시 굳지 않음 */
  staggerPct: 8,
  staggerLen: 40,
  staggerCd: 60,
} as const;
