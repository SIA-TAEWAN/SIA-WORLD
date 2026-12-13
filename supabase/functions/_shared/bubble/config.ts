/**
 * 시아보글 수치 (화면 games/bubble 과 서버 bubble-finish 가 같이 쓴다).
 *
 * 모든 위치 · 속도는 정수다 (고정 소수점: 한 칸 = TILE = 256 단위). 실수 계산 · Math.sin 은 쓰지 않는다
 * → 어느 JS 엔진에서 돌려도 같은 입력이면 같은 결과.
 *
 * BUBBLE_RULES: 같은 시드 + 같은 입력 기록의 결과가 달라지는 규칙 변경이면 올린다
 * (SQL _bubble_const 의 rules 와 같이 — games/bubble/tests/sql.test.ts). 판이 진행 중인 기기는 'old rules' 로 거절된다.
 */
export const BUBBLE_RULES = 8; // 8: 분홍 사탕 사거리 1.5배 (shotTicksCandy 18 → 27), 7: 1지역(라운드 1~8)은 쓰러져도 목숨 그대로 (FREE_LIFE_ROUNDS), 6: 중력 6 → 8 (점프 높이는 그대로), 5: 연사 절반 (4: 무적 1초, 3: 십자가, 2: 능력 아이템 라운드당 하나)

/** 1초 틱 수 (고정) */
export const TPS = 60;

/** 한 칸 = 256 단위 */
export const TILE = 256;
/** 판 크기 (칸) */
export const COLS = 32;
export const ROWS = 26;
export const W = COLS * TILE;
export const H = ROWS * TILE;
/** 양쪽 벽 두께 (칸): 0~1, 30~31 열은 벽 */
export const WALL = 2;
/** 캐릭터 · 요괴 · 거품 크기 (2×2 칸) */
export const BODY = 2 * TILE;
/** 대장 크기 (4×4 칸) */
export const BOSS_BODY = 4 * TILE;

/** 입력 (한 사람 한 틱 = 4비트) */
export const INPUT = { LEFT: 1, RIGHT: 2, JUMP: 4, FIRE: 8 } as const;
export const INPUT_BITS = 4;
export const INPUT_MASK = (1 << INPUT_BITS) - 1;

/** 지역 · 라운드 */
export const REGIONS = 12;
export const ROUNDS_PER_REGION = 8;
export const ROUND_COUNT = REGIONS * ROUNDS_PER_REGION;
/** 지역 n(1부터)의 띠 = 깨면 열리는 캐릭터. 시작 캐릭터는 쥐라 1지역(쥐)을 깨면 캐릭터 대신 칭호 (SQL bubble_profiles.titles) */
export const REGION_CHAR = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'] as const;
export const START_CHAR = 'rat';
/** 1지역 클리어 칭호 id */
export const REGION1_TITLE = 'rat_master';
/** 고를 수 있는 캐릭터 (십이지 + 고양이) */
export const CHARACTERS = [...REGION_CHAR, 'cat'] as const;
/** 고양이를 살 수 있는 조건: 지역 3개 클리어 (SQL _cat_progress_bubble) */
export const CAT_NEED = 3;

/** 물리 (단위/틱) */
export const PHYS = {
  gravity: 8, // 규칙 6: 6 → 8 (공중에 덜 머물게)
  maxFall: 48, // 규칙 6: 40 → 48
  jump: 151, // 처음 위로 속도 → 약 5.3칸 (규칙 6: 130 → 151, 오르는 높이 1344 → 1350 단위로 같게)
  walk: 32,
  walkShoes: 48,
  air: 24, // 공중에서 좌우로 움직이는 속도 (조금)
  airShoes: 32,
} as const;

/** 거품 */
export const BUBBLE = {
  shotSpeed: 112,
  shotSpeedCandy: 160,
  shotTicks: 12,
  shotTicksCandy: 27, // 분홍 사탕(먼거리) — 규칙 8: 18 → 27 (벽에 닿으면 멈추니 화면 밖으로는 안 나간다)
  fireCd: 28, // 쏜 뒤 다시 쏠 수 있을 때까지 틱 (규칙 5: 14 → 28, 연사 절반)
  fireCdCandy: 14, // 사탕 (규칙 5: 7 → 14)
  floatSpeed: 8,
  emptyLife: 900, // 빈 거품은 15초 뒤 저절로 터짐
  trapLife: 480, // 갇힌 요괴는 8초 뒤 화나서 나옴
  specialLife: 1500,
  max: 48,
  touch: 576, // 이 거리(중심 사이) 안의 거품은 같이 터짐
} as const;

/** 시간 */
export const TIMES = {
  intro: 90,
  clear: 180, // 요괴를 다 없앤 뒤 간식 줍는 시간
  hurry: 3600, // 60초 뒤 '서둘러!'
  reaperDelay: 180, // 경고 3초 뒤 저승사자
  dead: 120,
  invuln: 60, // 규칙 4: 라운드 시작 · 다시 나올 때 무적 1초 (전 3초)
  clockFreeze: 300,
  foodLife: 600,
  itemLife: 900,
  specialEvery: 360, // 특수 거품이 흘러나오는 간격
  bossSpecialEvery: 240,
  bonusFoodAt: 600,
  fireLife: 300,
  /** 물십자가: 물이 위에서 아래까지 차오르는 틱 (이 동안 물에 잠긴 요괴가 사라진다) · 물이 빠지는 연출까지 */
  flood: 75,
  floodEnd: 120,
  /** 천둥십자가: 번개가 떨어지는 시간 · 간격 · 경고 뒤 내리침 · 번개가 보이는 틱 */
  storm: 300,
  strikeEvery: 20,
  strikeWarn: 24,
  strikeShow: 14,
} as const;

/** 점수 (PRD 표) */
export const SCORE = {
  emptyPop: 10,
  /** 한 번에 터뜨린 요괴 수 n → 점수 (1 = 1,000 · 2 = 2,000 · … · 7 이상 = 64,000) */
  chain: [0, 1000, 2000, 4000, 8000, 16000, 32000, 64000],
  /** 한 번에 터뜨린 요괴 수 n → 요괴마다 떨어지는 간식 값 (연쇄가 클수록 큰 간식) */
  food: [0, 500, 1000, 2000, 3000, 5000, 7000, 10000],
  bonusFood: 500,
  boss: 50000,
  bossFood: 10000,
  letter: 500,
  item: 100,
  /** 십자가(불 · 물 · 천둥)로 없앤 요괴 한 마리 (연쇄 점수 없이 마리마다) */
  crossKill: 1000,
  /** 십자가로 없앤 요괴가 떨어뜨리는 다이아몬드 간식 */
  diamond: 10000,
  /** 이 점수를 넘으면 목숨 +1 */
  extend: [300000, 600000],
} as const;

export const chainScore = (n: number) => SCORE.chain[Math.min(n, 7)];
export const foodValue = (n: number) => SCORE.food[Math.min(Math.max(n, 1), 7)];

/** 목숨 (한 사람당 시작 2개. 둘이 하기에서도 나눠 주지 않는다) */
export const LIVES = 2;
export const MAX_LIVES = 9;
/**
 * 연습 라운드 (규칙 7, 2026-12-10 첫 3분 검토): 이 라운드까지(1지역 = 라운드 1~8, 전체의 앞 8 %)는 쓰러져도 목숨이 줄지 않는다.
 * 목숨 두 개로는 처음 하는 사람이 30초 안에 끝났다 (games/bubble/scripts/novice-run.ts: 초보 봇 40판 중 1지역 클리어 0, 5라운드 1).
 */
export const FREE_LIFE_ROUNDS = 8;
export const freeLife = (round: number) => round <= FREE_LIFE_ROUNDS;
/**
 * 쓰러지면 목숨을 잃는가: 연습 라운드라도 저승사자(서둘러)에게 잡히면 잃는다 — 1지역에 요괴 하나를 남겨 두고
 * 거품을 주워 점수를 끝없이 쌓지 못하게 (2026-12-10 전체검사, 같은 규칙 7)
 */
export const losesLife = (round: number, byReaper: boolean) => byReaper || !freeLife(round);

/** 아이템이 나오는 조건 (사람마다 센 수) */
export const ITEM_AT = {
  shoes: 1800, // 걸은 틱
  candyRange: 35, // 쏜 거품 수
  candySpeed: 35, // 점프 수
  candyRate: 35, // 터뜨린 거품 수
  umbrella: 3, // 터뜨린 물 거품 수
  clock: 6, // 터뜨린 특수 거품 수
  cross: 5, // 같은 종류 특수 거품 (불 → 불십자가 · 물 → 물십자가 · 번개 → 천둥십자가). 대장전 라운드에는 안 나온다
} as const;

/** 십자가 세 가지 (Player.crossPops 의 칸 순서) */
export const CROSSES = ['fireCross', 'waterCross', 'thunderCross'] as const;
/** 십자가 수치 (단위/틱 · 단위) */
export const CROSS = {
  /** 불십자가 불꽃 속도 (거품 112 보다 빠르게, 벽까지 뚫고 날아간다) */
  fireSpeed: 160,
  /** 천둥십자가 번개 기둥 폭 (3칸) */
  strikeW: 3 * TILE,
} as const;

/** 글자 거품: H · A · P · P · Y (두 P 는 따로 모아야 하는 다른 칸, 2026-12-02 시·아·보·글 → HAPPY) */
export const LETTERS = ['H', 'A', 'P', 'P', 'Y'] as const;
export const ALL_LETTERS = (1 << LETTERS.length) - 1;

/** 입력 기록 한계 (서버도 같은 값 — SQL _bubble_const) */
export const LIMITS = {
  /** 한 번 보내는 기록의 최대 틱 (30분). 지역을 깰 때마다 보내면 이보다 훨씬 짧다 */
  chunkTicks: 30 * 60 * TPS,
  /** 한 번 보내는 기록 글자 수 */
  chunkChars: 200000,
  /** 한 판 전체 최대 틱 (6시간) */
  runTicks: 6 * 3600 * TPS,
  /** 판을 시작하고 이 시간이 지나면 더 못 보낸다 */
  maxHours: 8,
} as const;

/** 정수 사인표 (64칸, ±256) — 날개 요괴 물결 */
export const SIN64 = [0, 25, 50, 74, 98, 121, 142, 162, 181, 198, 213, 226, 237, 245, 251, 255, 256, 255, 251, 245, 237, 226, 213, 198, 181, 162, 142, 121, 98, 74, 50, 25, 0, -25, -50, -74, -98, -121, -142, -162, -181, -198, -213, -226, -237, -245, -251, -255, -256, -255, -251, -245, -237, -226, -213, -198, -181, -162, -142, -121, -98, -74, -50, -25];

/** 정수 나눗셈 (0 쪽으로) */
export const idiv = (a: number, b: number) => Math.trunc(a / b);
