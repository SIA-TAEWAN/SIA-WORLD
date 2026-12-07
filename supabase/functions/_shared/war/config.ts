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
 * 3 = 포 장전 6초 (166) · 4 = 전투 천천히 + 열차 습격 올라타기 구간 (167_war_rules4.sql) ·
 * 5 = 4줄 전투 · 대형 · 일제 사격 · 부관 벌칙 · 진영 특성, 계절 · 모병 · 배 · 보급선 · 매 차례 열차 · 매복, 요새 · 열차 지키기 (171_war_rules5.sql) ·
 * 6 = 지도 17지역: 맨 위 북쪽 줄 5지역 (설원 · 고원 · 북쪽 광산) (172_war_rules6.sql) ·
 * 7 = 사람 같은 AI (ai.ts AI 판본 2: 판마다 성향 · 불리하면 모으고 유리하면 몰아치기 · 약한 곳 노리기 · 반응 지연 · 판단 실수).
 *     규칙(지도 · 전투 · 액션)은 6 과 같고 혼자 하기의 적 AI(MapAi · BattleAi)만 바뀌었다 — 서버가 AI 를 다시 돌리니 올린다.
 */
export const WAR_RULES = 7;
/**
 * 아직 받아 주는 앞 판본: 6 으로 시작한 혼자 하기 판(저장해 둔 판 · 배포 때 두던 탭)은 예전 AI(판본 1)로 끝까지 다시 돌린다.
 * 1:1 은 AI 가 없어 6 과 7 이 똑같이 다시 돌아간다.
 */
export const WAR_RULES_OK: readonly number[] = [6, 7];
/** 이 규칙 판본의 적 AI 판본 (ai.ts): 6 = 1 (예전), 7 = 2 (사람처럼) */
export const aiGenOf = (rules: number): 1 | 2 => (rules >= 7 ? 2 : 1);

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
  /** 한 부대 병종별 최대 (합치기 · 모병 · 배 지원군 · 배 상륙이 지킨다. 전투에서 여러 부대가 함께 지킨 뒤에는 넘을 수 있다) */
  cap: { inf: 16, cav: 8, art: 4 } as Force,
  /** 한 진영 부대 수 최대 (바다 위 부대도 센다) */
  maxArmies: 6,
  /** 보급 열차: 진영 차례마다 처음에, 철도역 하나당 돈 (진영 특성 · 가을 수확은 그 위에) */
  moneyPerStation: 3,
  /** 북쪽 광산 (규칙 6): 광산 주인이 자기 보급 때 더 받는 돈 */
  mineMoney: 2,
  /** 가을 수확: 가을 보급에 더 오는 돈 */
  harvest: 5,
  /** 처음 돈 (두 진영, 첫 차례에 바로 새 부대 하나) */
  startMoney: 10,
  /**
   * 첫 턴에 나중에 하는 진영이 더 받는 돈 · 그 진영 철도역 쪽 요새 부대에 더 받는 병력.
   * 모병 · 매 차례 보급 · 수도를 지키는 AI 로 바뀐 뒤(2026-12-03) AI 끼리 400판에서 0 이 먼저 하는 쪽 승률 약 50% (sweep ⑧)
   */
  secondMoney: 0,
  secondForce: { inf: 0, cav: 0, art: 0 } as Force,
  /** 배 지원군: 진영 차례 처음에 이 확률(%)로, 그 진영 수도와 이어진 바닷가 지역에 보병 */
  shipPct: 25,
  shipInf: 3,
  /** 봄: 강 지역 전투의 다리 힘 (평소 BTL.bridge.hp 3) */
  springBridge: 2,
  /** 겨울: 보급이 끊긴 부대가 진영 차례 처음에 잃는 병사 */
  winterLoss: 1,
  /** 요새 공격 실패 때 잃는 보병 */
  fortFailInf: 2,
  /** AI 가 요새 공격 · 열차 습격을 할 때 성공 확률(%) — 혼자 하기에서 AI 쪽 액션은 화면 없이 확률로 정한다 (수도 요새는 절반) */
  aiFortPct: { easy: 30, normal: 45, hard: 60 } as Record<Difficulty, number>,
  aiRaidPct: { easy: 30, normal: 45, hard: 60 } as Record<Difficulty, number>,
};

/** 모병 (명령 'buy'): 종류 번호 = 기록의 숫자. 수도 또는 수도와 이어진 내 철도역에서 산다 */
export const BUY = [
  { name: '보병', emoji: '🔫', cost: 2, force: { inf: 2, cav: 0, art: 0 } as Force },
  { name: '기병', emoji: '🐎', cost: 2, force: { inf: 0, cav: 1, art: 0 } as Force },
  { name: '포병', emoji: '💣', cost: 3, force: { inf: 0, cav: 0, art: 1 } as Force },
  /** 새 부대: 늘 새 부대 하나 (부대 수가 꽉 찼으면 그곳 부대에 더한다) */
  { name: '새 부대', emoji: '🎖️', cost: 12, force: { inf: 6, cav: 3, art: 1 } as Force },
] as const;
export type BuyKind = 0 | 1 | 2 | 3;
export const BUY_ARMY: BuyKind = 3;

/** 계절: 한 턴 = 계절 하나, 1턴 = 봄 */
export const SEASON_NAME = ['봄', '여름', '가을', '겨울'] as const;
export const SEASON_EMOJI = ['🌸', '☀️', '🍂', '❄️'] as const;
export type Season = 0 | 1 | 2 | 3;
export const seasonOf = (turn: number): Season => (((Math.max(1, turn) - 1) % 4) as Season);

/**
 * 진영 지도 특성 (전투 특성은 battle.ts 쪽): [청군, 홍군]
 *   청군 산업: 보급 때 철도역마다 · 광산마다(규칙 6) 돈 stationBonus 더
 *   홍군 기마: 처음 부대마다 기병 startCav 더 · 보급 때 돈 supplyCut 덜 (0 아래로는 안 감)
 * AI 끼리 400판 (sweep ⑧)으로 맞춘 값: 청 +1/역 · 홍 기병 +2 · 덜 받기 0 에서 청군 승률 약 50% (처음 안 +2/역 · 기병 +1 · −1 은 청군 약 70%).
 * 규칙 6 (17지역 · 광산): 광산에도 청군 산업 +1, 홍군 처음 돈 +1 은 없앰 — AI 끼리 1200판에서 청군 어려움 49 % · 보통 50 %
 * (홍군 +1 을 두면 보통 47 %, 광산에 산업 +1 이 없으면 보통 43~44 %: 더 센 홍군 기마 부대가 가운데 역 옆 광산을 먼저 차지한다).
 */
export const FACTION_MAP = {
  stationBonus: [1, 0] as [number, number],
  supplyCut: [0, 0] as [number, number],
  startCav: [0, 2] as [number, number],
  /** 처음 돈 더 (진영별) — 규칙 5 는 홍군 +1, 규칙 6 부터 0 */
  startMoney: [0, 0] as [number, number],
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
