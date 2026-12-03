/**
 * 시아대전 규칙 숫자 · 공용 타입 (화면 · 서버 공용, 순수 TS).
 *
 * 모든 시뮬레이션(전투 · 요새 공격 · 열차 습격)은 1초 60틱 정수 계산이다: 위치는 1/16 px (FP), + − × ÷(Math.floor/trunc)만 쓰고
 * Math.random · Date · 실수 삼각함수를 쓰지 않는다 (각도는 정수 사인표 SIN1024). 그래서 같은 씨앗 + 같은 입력이면
 * 브라우저(iPhone JSC)와 서버(Deno V8)가 비트 단위로 같은 결과를 낸다.
 *
 * 같은 입력이 다른 결과를 내게 규칙을 바꾸면 WAR_RULES 를 올리고 SQL(_war_const 의 rules)도 새 마이그레이션으로 같이 올린다.
 */
/**
 * 1 = 첫 공개 · 2 = 실시간 전투에도 요새 · 수도 방어 (battle.ts BTL.fortBlock, 162_war_rules2.sql) ·
 * 3 = 포 장전 6초 (166) · 4 = 전투 천천히 + 열차 습격 올라타기 구간 (167_war_rules4.sql)
 */
export const WAR_RULES = 4;

/** 진영: 0 = 청군(동쪽, 쥐·소·호랑이·토끼·용·뱀) · 1 = 홍군(서쪽, 말·양·원숭이·닭·개·돼지) */
export type Side = 0 | 1;
export const SIDE_NAME = ['청군', '홍군'] as const;
export const SIDE_ZODIAC = [
  ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake'],
  ['horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'],
] as const;

export type Difficulty = 'easy' | 'normal' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];

/** 병종: 0 보병 · 1 기병 · 2 포병 */
export const INF = 0;
export const CAV = 1;
export const ART = 2;
export type UnitType = 0 | 1 | 2;

/** 부대(또는 전투 병력)의 병종별 수 */
export interface Force {
  inf: number;
  cav: number;
  art: number;
}

export type Terrain = 'field' | 'forest' | 'mountain' | 'river';

/** 1초 틱 수 */
export const TPS = 60;
/** 위치 단위: 1 px = 16 */
export const FP = 16;

/** 지도 규칙 */
export const MAP = {
  turns: 12,
  /** 기본 부대 (새 부대 · 처음 부대) */
  baseForce: { inf: 6, cav: 3, art: 1 } as Force,
  /** 한 부대 병종별 최대 (합치기 · 배 지원군 · 새 부대가 지킨다. 전투에서 여러 부대가 함께 지킨 뒤에는 넘을 수 있다) */
  cap: { inf: 12, cav: 6, art: 3 } as Force,
  /** 한 진영 부대 수 최대 */
  maxArmies: 6,
  /** 보급 열차: 이 턴마다 (짝수 턴) 진영 차례 처음에 */
  supplyEvery: 2,
  /** 철도역 하나당 열차가 싣고 오는 돈 */
  moneyPerStation: 5,
  /** 새 부대 값 */
  unitCost: 10,
  /** 첫 턴에 나중에 하는 진영이 들고 시작하는 돈 */
  secondMoney: 5,
  /** 그 진영 철도역 쪽 요새 부대에 더 받는 병력 */
  secondForce: { inf: 6, cav: 2, art: 0 } as Force,
  /** 배 지원군: 진영 차례 처음에 이 확률(%)로, 그 진영 바닷가 지역에 보병 */
  shipPct: 25,
  shipInf: 3,
  /** 요새 공격 실패 때 잃는 보병 */
  fortFailInf: 2,
  /** AI 가 요새 공격 · 열차 습격을 할 때 성공 확률(%) — 혼자 하기에서 AI 쪽 액션은 화면 없이 확률로 정한다 (수도 요새는 절반) */
  aiFortPct: { easy: 30, normal: 45, hard: 60 } as Record<Difficulty, number>,
  aiRaidPct: { easy: 30, normal: 45, hard: 60 } as Record<Difficulty, number>,
};

/** 기록 상한 */
export const LOG_CAP = {
  /** 입력 기록 글자 수 (전투 하나 · 액션 하나) */
  chars: 60000,
  segments: 12000,
  /** 한 판 지도 행동 수 */
  acts: 3000,
  /** 한 판 기록 JSON 글자 수 (war_save · war-finish 도 같은 상한) */
  json: 400000,
};

/** 정수 사인표: SIN1024[d] = round(sin(d°) × 1024), d = 0~90 */
export const SIN1024 = [
  0, 18, 36, 54, 71, 89, 107, 125, 143, 160, 178, 195, 213, 230, 248, 265, 282, 299, 316, 333, 350, 367, 384, 400, 416, 433, 449, 465, 481,
  496, 512, 527, 543, 558, 573, 587, 602, 616, 630, 644, 658, 672, 685, 698, 711, 724, 737, 749, 761, 773, 784, 796, 807, 818, 828, 839,
  849, 859, 868, 878, 887, 896, 904, 912, 920, 928, 935, 943, 949, 956, 962, 968, 974, 979, 984, 989, 994, 998, 1002, 1005, 1008, 1011,
  1014, 1016, 1018, 1020, 1022, 1023, 1023, 1024, 1024,
];
export const sin1024 = (deg: number): number => SIN1024[deg];
export const cos1024 = (deg: number): number => SIN1024[90 - deg];

export const total = (f: Force): number => f.inf + f.cav + f.art;
export const cloneForce = (f: Force): Force => ({ inf: f.inf, cav: f.cav, art: f.art });

/**
 * 진영별 실시간 전투 특성 (battle.ts, BattleConfig.sides 가 있을 때만): 청군(0) = 산업 — 포 장전 85% 시간 · 기병 돌진 90% 빠르기,
 * 홍군(1) = 기마 — 기병 돌진 110% 빠르기. 지도 경제 쪽 특성은 map.ts 가 따로 정한다.
 */
export const FACTION_BATTLE: readonly { cavChargePct: number; artReloadPct: number }[] = [
  { cavChargePct: 90, artReloadPct: 85 },
  { cavChargePct: 110, artReloadPct: 100 },
];
