/**
 * 시아보글 상태 · 라운드 모양. 모든 칸은 JSON 으로 저장할 수 있는 정수 · 글자 · 배열뿐이다
 * (서버가 중간 상태를 jsonb 로 저장했다가 이어서 돌린다).
 *
 * 좌표: x, y = 몸의 왼쪽 위 (단위: TILE = 256 이 한 칸). y 는 아래로 커진다. 몸 크기는 w × h.
 */

/** 요괴 8종 + 저승사자 */
export type EnemyType = 'wisp' | 'rock' | 'ghost' | 'spring' | 'wing' | 'fire' | 'bottle' | 'laser' | 'reaper';
/** 라운드에서 흘러나오는 특수 거품 */
export type SpecialKind = 'none' | 'water' | 'thunder' | 'fire' | 'letter';
export type BubbleKind = 'empty' | 'trap' | 'water' | 'thunder' | 'fire' | 'letter';
export type CrossKind = 'fireCross' | 'waterCross' | 'thunderCross';
/** 'diamond' = 십자가로 없앤 요괴가 떨어뜨리는 간식 (value 10,000) */
export type ItemKind = 'food' | 'diamond' | 'shoes' | 'candyRange' | 'candySpeed' | 'candyRate' | 'umbrella' | 'clock' | CrossKind;
export type ShotKind = 'rock' | 'fire' | 'bottle' | 'laser' | 'orb';

export interface EnemySpawn {
  type: Exclude<EnemyType, 'reaper'>;
  /** 칸 좌표 (몸 왼쪽 위) */
  x: number;
  y: number;
  dir: 1 | -1;
}

export interface RoundDef {
  /** 1 ~ 96 */
  n: number;
  /** 1 ~ 12 */
  region: number;
  /** 지역의 8번째 = 대장전 */
  boss: boolean;
  /** 26줄 × 32칸, '#' = 발판(위에서만 밟힘, 양옆 벽은 막힘), '.' = 빈칸 */
  rows: string[];
  enemies: EnemySpawn[];
  /** 거품이 모이는 곳 (칸 좌표). 거품은 이 높이까지 오르거나 내려간 뒤 이 x 쪽으로 흐른다 */
  flow: { x: number; y: number };
  special: SpecialKind;
  /** 요괴 걷기 속도 (단위/틱) */
  speed: number;
}

export interface Player {
  idx: number;
  character: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: 1 | -1;
  grounded: boolean;
  /** 'play' 움직임 · 'dead' 쓰러짐 연출(timer) · 'out' 목숨 없음 (둘이 하기면 지켜봄) */
  mode: 'play' | 'dead' | 'out';
  timer: number;
  invuln: number;
  lives: number;
  score: number;
  /** 다음 목숨 +1 점수 칸 (SCORE.extend 의 몇 번째) */
  extendIdx: number;
  /** 모은 글자 (비트 0~4 = H A P P Y) */
  letters: number;
  fireCd: number;
  /** 지난 틱 입력 (누름 순간 찾기) */
  prev: number;
  shoes: boolean;
  candyRange: boolean;
  candySpeed: boolean;
  candyRate: boolean;
  /** 아이템 조건 세기 */
  walkT: number;
  fired: number;
  jumps: number;
  pops: number;
  waterPops: number;
  specialPops: number;
  /** 십자가 조건: 터뜨린 [불, 물, 번개] 거품 수 (CROSSES 순서) */
  crossPops: number[];
  /** 불십자가를 먹었다: 이 라운드가 끝날 때까지 거품 대신 불꽃을 쏜다 (쓰러져도 그대로) */
  fireCross: boolean;
  /** 물에 휩쓸리는 중 (물 id, 0 = 아님) */
  carried: number;
}

export interface Enemy {
  id: number;
  type: EnemyType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: 1 | -1;
  grounded: boolean;
  angry: boolean;
  t: number;
  cd: number;
  /** 날개 요괴 물결 중심 · 저승사자 속도 */
  base: number;
}

export interface Bubble {
  id: number;
  kind: BubbleKind;
  x: number;
  y: number;
  /** 'shot' 날아가는 중 (요괴를 가둠) · 'float' 떠다님 */
  phase: 'shot' | 'float';
  vx: number;
  /** 날아갈 남은 틱 */
  shotT: number;
  /** 나이 (틱) */
  age: number;
  /** 쏜 사람 (-1 = 판에서 나옴) */
  owner: number;
  /** 갇힌 요괴 (kind 'trap') */
  enemy: EnemyType | null;
  /** 글자 거품의 글자 (0~4 = H A P P Y) */
  letter: number;
}

export interface Item {
  id: number;
  kind: ItemKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  grounded: boolean;
  value: number;
  ttl: number;
}

export interface Shot {
  id: number;
  kind: ShotKind;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  ax: number;
  t: number;
}

/** 물 줄기 (머리 + 지나온 자리) */
export interface Water {
  id: number;
  x: number;
  y: number;
  dir: 1 | -1;
  vy: number;
  trail: number[]; // [x0, y0, x1, y1, …] 최근 자리
  owner: number;
  kills: number;
  t: number;
}

/** 번개 (가로로 날아감) */
export interface Bolt {
  id: number;
  x: number;
  y: number;
  vx: number;
  owner: number;
  kills: number;
  hitBoss: boolean;
}

/** 불: 떨어지는 불덩이(falling) → 발판 위 불길 */
export interface Flame {
  id: number;
  x: number;
  y: number;
  w: number;
  falling: boolean;
  ttl: number;
  owner: number;
  kills: number;
}

/** 불십자가 불꽃: 곧게 날아가 닿는 요괴를 모두 없애고 (뚫고 지나감) 옆 벽에서 사라진다 */
export interface Fireball {
  id: number;
  x: number;
  y: number;
  vx: number;
  owner: number;
}

/** 물십자가 대홍수: t 틱 동안 물이 위에서부터 차오른다 (TIMES.flood 에 판 전체) */
export interface Flood {
  t: number;
  owner: number;
}

/** 천둥십자가 번개 폭풍: t 틱째, n 번째 번개까지 정함 */
export interface Storm {
  t: number;
  n: number;
  owner: number;
}

/** 번개 한 줄기: x 부터 CROSS.strikeW 폭의 세로 기둥. t < TIMES.strikeWarn 동안 경고, 그 틱에 내리친다 */
export interface Strike {
  id: number;
  x: number;
  t: number;
  owner: number;
}

export interface Boss {
  region: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  t: number;
  cd: number;
  /** 맞은 뒤 반짝임 틱 */
  flash: number;
  /** 쓰러짐 연출 중 (틱, 0 = 살아 있음) */
  dying: number;
  lastHit: number;
}

export type GameEvent =
  | { t: 'fire'; p: number }
  | { t: 'jump'; p: number }
  | { t: 'trap'; p: number; enemy: EnemyType }
  | { t: 'pop'; p: number; bubbles: number; enemies: number; score: number }
  | { t: 'escape'; enemy: EnemyType }
  | { t: 'eat'; p: number; kind: ItemKind; value: number }
  | { t: 'item'; kind: ItemKind }
  | { t: 'letter'; p: number; letter: number }
  | { t: 'extend'; p: number }
  | { t: 'hurry' }
  | { t: 'reaper' }
  | { t: 'die'; p: number }
  | { t: 'out'; p: number }
  | { t: 'special'; kind: BubbleKind; p: number }
  | { t: 'crossKill'; p: number; x: number; y: number }
  | { t: 'strike'; x: number }
  | { t: 'bossHit'; hp: number }
  | { t: 'bossDown'; p: number }
  | { t: 'clear'; round: number }
  | { t: 'skip'; from: number; to: number }
  | { t: 'round'; round: number }
  | { t: 'regionClear'; region: number }
  | { t: 'over' }
  | { t: 'ending'; ending: 'normal' | 'true' };

export interface GameState {
  rules: number;
  seed: number;
  rng: number;
  /** 지금까지 돈 틱 */
  tick: number;
  startRegion: number;
  /** 지금 라운드 (1 ~ 96) */
  round: number;
  /** 'intro' 라운드 시작 연출 · 'play' · 'clear' 다 잡고 간식 줍기 · 'over' 게임오버 · 'ending' 96라운드 클리어 */
  phase: 'intro' | 'play' | 'clear' | 'over' | 'ending';
  /** 이 phase 에서 지난 틱 */
  phaseT: number;
  /** 이번 라운드 시간 (서둘러 계산, 쓰러지면 처음부터) */
  hurryT: number;
  hurry: boolean;
  /** clear 뒤 갈 라운드 */
  next: number;
  /** 시계: 요괴가 멈춘 남은 틱 */
  freeze: number;
  nextId: number;
  players: Player[];
  enemies: Enemy[];
  bubbles: Bubble[];
  items: Item[];
  shots: Shot[];
  waters: Water[];
  bolts: Bolt[];
  flames: Flame[];
  /** 십자가 효과 (라운드가 바뀌면 사라진다) */
  fireballs: Fireball[];
  flood: Flood | null;
  storm: Storm | null;
  strikes: Strike[];
  boss: Boss | null;
  /** 이 판에서 깬 지역 */
  regionsCleared: number[];
  ending: 'none' | 'normal' | 'true';
  /** 이번 라운드에 나온 아이템 (같은 것 두 번 안 나오게) */
  roundItems: string[];
  /** 특수 거품 세기 */
  specialT: number;
  /** 이번 틱에 생긴 일 (화면이 소리 · 연출에 쓴다. 틱마다 새로) */
  events: GameEvent[];
}
