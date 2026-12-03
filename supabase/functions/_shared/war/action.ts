/**
 * 시아대전 짧은 액션 두 가지 — 병사 한 명을 직접 조종하는 횡스크롤 (1초 60틱 정수 시뮬레이션, 위치 FP = 1/16 px).
 *
 *   fort  요새 공격: 요새 안을 오른쪽 끝 깃발까지 (쉬움 29 · 보통 26 · 어려움 26.5초, 장애물 12 / 16 / 19). 방해 = 창문 사수의 총알(엎드려 피함) · 굴러오는 통(점프) ·
 *         뛰어드는 개(주먹 또는 점프) · 불붙은 폭탄(터지기 전에 지나가거나 물러남).
 *   train 열차 습격 (50초): ① 올라타기 — 병사는 선로 옆 땅에서 달리고, 더 빠른 열차가 뒤에서 와서 지나간다 (열차 기준
 *         좌표에서 병사가 뒤로 밀린다: → 빨리 달리면 천천히, ← 느리게 달리면 빨리). 객차 뒤끝 사다리(잡는 곳)에 맞춰 점프해
 *         점프 높이 grabY 이상에서 잡으면 그 객차 지붕으로 기어오른다. 놓치면 다음 객차, 맨 뒤 객차까지 놓치면 실패.
 *         앞쪽 객차일수록 사다리가 좁다 (지붕을 덜 넘는 대신 어렵다). 기관차에는 사다리가 없다.
 *         ② 지붕 달리기 — 객차 지붕을 넘어 맨 앞 기관차까지. 객차 사이는 점프 (빠지면 앞 객차 끝으로 돌아옴) ·
 *         지붕 위 적은 주먹으로 떨어뜨림 · 머리 위로 지나가는 신호 다리는 엎드려 피함 (나타나는 때는 지붕에 오른 뒤부터 잰다).
 * 맞으면 뒤로 밀리고 잠깐 멈춘다 (죽지 않는다). 시간 안에 끝에 닿으면 성공, 못 닿으면 실패.
 *   수도 요새 (cfg.capital): 더 길고 (3700 px) 장애물 16개 더 (사수 · 통이 더 자주), 시간 42초.
 *
 * 막기 두 가지 (혼자 하기에서 AI 가 내 요새를 치거나 내 열차를 습격할 때, 30초 버티면 성공):
 *   fortdef  요새 지키기: 성벽 위 길(한 화면)을 좌우로 달린다. 적이 사다리 여러 곳으로 기어오른다 — 꼭대기 가까이 온 적은 주먹으로 떨어뜨리고,
 *            사다리 옆에서 JUMP(화면 '통' 버튼) = 통을 굴려 그 사다리의 적을 모두 떨어뜨린다 (통 수 제한). 아래 사수가 겨누면 (빨간 표시)
 *            비키거나 엎드린다 (맞으면 밀리고 잠깐 멈춤). 적이 need 명 넘어오면 실패. 수도는 사다리 하나 더 · 더 빠르고 자주.
 *   traindef 열차 지키기: 내 열차 지붕 위. 적이 객차 뒤끝 사다리로 기어올라(climb 틱) 기관차 쪽(오른쪽)으로 달린다.
 *            주먹으로 떨어뜨리고 (보는 쪽으로만), 객차 사이는 점프, 신호 다리는 엎드린다. 적 하나라도 기관차에 닿으면 실패.
 *            적을 모두 떨어뜨려도 성공.
 *   막기에서는 ← 도 → 와 같은 빠르기, 주먹은 마지막으로 움직인 쪽(face)으로.
 *
 * 입력 비트: RIGHT 1 · LEFT 2 · JUMP 4 (누른 순간만) · DUCK 8 · PUNCH 16 (누른 순간만)
 * createAction({ kind, seed, difficulty, capital? }) → stepAction(a, bits) 를 틱마다. 끝나면 a.result = 'win' | 'fail'
 * (막기에서 'win' = 지켜 냄). 배치(장애물 · 객차 · 사다리 · 나타나는 때)는 씨앗과 난이도로만 정해진다.
 */
import { FP, TPS, type Difficulty } from './config.ts';
import { Rng, mixSeed } from './rng.ts';

export const A_RIGHT = 1;
export const A_LEFT = 2;
export const A_JUMP = 4;
export const A_DUCK = 8;
export const A_PUNCH = 16;

export type ActionKind = 'fort' | 'train' | 'fortdef' | 'traindef';
/** 막기(내가 지키는) 액션인가 */
export const isDefense = (k: ActionKind): boolean => k === 'fortdef' || k === 'traindef';

export const ACT = {
  run: 40,
  back: 24,
  jumpV: 132,
  g: 8,
  standH: 40,
  duckH: 20,
  stun: 36,
  invuln: 30,
  knock: 48,
  punch: { total: 18, from: 3, reach: 38 },
  fort: {
    length: 2400,
    /** 시간 (틱): 장애물이 빽빽해서 거의 완벽한 봇도 보통 ≈ 85 % (규칙 5 전에는 45초 · 봇 100 % 18초) */
    limit: { easy: 29 * TPS, normal: 26 * TPS, hard: 1590 } as Record<Difficulty, number>,
    count: { easy: 12, normal: 16, hard: 19 } as Record<Difficulty, number>,
    /** 수도 요새: 길이 · 시간 · 더 놓는 장애물 (사수 · 통이 더 자주) */
    capLength: 3700,
    capLimit: 42 * TPS,
    capExtra: 16,
    bulletH: 28, bulletV: 80, shooterEvery: 70, shooterSee: 520,
    barrelH: 18, barrelV: 48, barrelSee: 600,
    dogH: 20, dogV: 64, dogSee: 480,
    bombFuse: 80, bombSee: 220, bombR: 60,
  },
  train: {
    limit: 50 * TPS,
    cars: { easy: 6, normal: 7, hard: 8 } as Record<Difficulty, number>,
    enemies: { easy: 3, normal: 5, hard: 7 } as Record<Difficulty, number>,
    beams: { easy: 2, normal: 3, hard: 4 } as Record<Difficulty, number>,
    car: 260, gap: 56, start: 40,
    enemyV: 24, enemySee: 500,
    beamLow: 30, beamV: 96, beamFrom: 760,
    /** 지붕 위 적도 신호 다리를 만난다: 다리가 이만큼(px) 앞에 오면 엎드릴지 정해지고 (씨앗 · 다리 · 적 번호로 정한 확률 %),
     *  못 엎드린 적은 다리에 맞아 떨어진다 (주먹과 같은 kill, 막기에서는 물리친 적). 엎드린 적은 duckT 틱 엎드려 있다. */
    enemyDuck: { easy: 50, normal: 70, hard: 85 } as Record<Difficulty, number>,
    duckSee: 40,
    duckT: 14,
    fall: 60,
    /** 올라타기 (규칙 4) */
    board: {
      /** 시작: 병사는 기관차 앞끝보다 lead px 앞 땅에 있다 */
      lead: 120,
      /** 틱마다 열차가 병사를 앞지르는 거리 (FP): 그냥 · → 빨리 달림 · ← 느리게 */
      drift: 64, driftFast: 40, driftSlow: 96,
      /** 이 높이(px) 이상 뛰어오른 동안 사다리 칸 안이면 잡는다 (점프 꼭대기 ≈ 72) */
      grabY: 68,
      /** 사다리 폭 (px, 객차 뒤끝부터): 맨 앞 객차 = zone[난이도], 한 칸 뒤로 갈 때마다 + zoneStep */
      zone: { easy: 6, normal: 4, hard: 2 } as Record<Difficulty, number>,
      zoneStep: 10,
      /** 기어오르는 틱 */
      climb: 30,
      /** 맨 뒤 객차 뒤끝보다 이만큼(px) 뒤로 밀리면 놓친 것 = 실패 */
      miss: 40,
    },
  },
};

/** 막기 숫자 */
export const DEF = {
  fortdef: {
    limit: 30 * TPS,
    /** 성벽 위 길 [left, right] (px) — 한 화면 */
    left: 40,
    right: 920,
    ladders: { easy: 3, normal: 3, hard: 4 } as Record<Difficulty, number>,
    /** 사다리 높이 (px) = 기어오르는 거리 */
    climb: 240,
    /** 기어오르는 빠르기 (FP/틱) */
    climbV: { easy: 9, normal: 10, hard: 11 } as Record<Difficulty, number>,
    /** 새 적이 붙는 간격 (틱, ±1/3 흔들림) */
    every: { easy: 130, normal: 110, hard: 105 } as Record<Difficulty, number>,
    first: 60,
    /** 마지막 이 틱 동안은 새 적이 없다 */
    quiet: 4 * TPS,
    /** 이만큼 넘어오면 실패 */
    need: { easy: 4, normal: 3, hard: 3 } as Record<Difficulty, number>,
    /** 주먹이 닿는 높이 (꼭대기에서 아래로 px) · 옆 거리 (px) */
    punchTop: 60,
    reach: 40,
    /** 통 수 · 다시 굴릴 때까지 · 굴러 내려가는 빠르기 (FP/틱) · 사다리에서 이만큼(px) 안이면 굴릴 수 있다 */
    barrels: { easy: 4, normal: 3, hard: 3 } as Record<Difficulty, number>,
    barrelCd: 45,
    barrelV: 80,
    barrelNear: 28,
    /** 아래 사수: 간격 (틱) · 겨누는 시간 (틱, 이 동안 빨간 표시) · 맞는 반경 (px) */
    shotEvery: { easy: 210, normal: 160, hard: 130 } as Record<Difficulty, number>,
    shotFirst: 150,
    aim: 48,
    shotR: 26,
    /** 수도: 사다리 + 1 · 빠르기 + · 간격 − */
    capital: { ladders: 1, climbV: 1, every: 5, shotEvery: 30 },
  },
  traindef: {
    limit: 30 * TPS,
    cars: { easy: 4, normal: 5, hard: 6 } as Record<Difficulty, number>,
    raiders: { easy: 6, normal: 8, hard: 9 } as Record<Difficulty, number>,
    /** 적이 지붕에서 달리는 빠르기 (FP/틱) · 기어오르는 틱 */
    raiderV: { easy: 10, normal: 12, hard: 14 } as Record<Difficulty, number>,
    climb: 70,
    first: 90,
    /** 마지막 적이 붙는 때 = 끝나기 이만큼 전까지 */
    quiet: 7 * TPS,
    beams: { easy: 2, normal: 3, hard: 4 } as Record<Difficulty, number>,
    reach: 40,
  },
};

/** 액션의 시간 상한 (틱) */
export function actionLimit(cfg: ActionConfig): number {
  switch (cfg.kind) {
    case 'fort': return cfg.capital ? ACT.fort.capLimit : ACT.fort.limit[cfg.difficulty];
    case 'train': return ACT.train.limit;
    case 'fortdef': return DEF.fortdef.limit;
    case 'traindef': return DEF.traindef.limit;
  }
}

/** 열차 객차 i (0 = 맨 뒤) 의 사다리 [시작, 끝] (FP). 기관차(맨 앞)는 없음 → null */
export function grabZone(a: ActionSim, i: number): [number, number] | null {
  const n = a.cars.length;
  if (a.cfg.kind !== 'train' || i < 0 || i >= n - 1) return null;
  const B = ACT.train.board;
  const w = B.zone[a.cfg.difficulty] + B.zoneStep * (n - 2 - i);
  const s = a.cars[i][0];
  return [s, s + w * FP];
}

/** climber 사다리 타는 적 (요새 지키기) · drop 굴러 내려가는 통 · aim 아래 사수가 겨눈 곳 · raider 열차에 올라타는 적 (열차 지키기) */
export type ObKind = 'shooter' | 'bullet' | 'barrel' | 'dog' | 'bomb' | 'enemy' | 'beam' | 'climber' | 'drop' | 'aim' | 'raider';

export interface Obstacle {
  id: number;
  k: ObKind;
  /** 위치 (FP) */
  x: number;
  /** 움직이는 중인가 (통 · 개 · 적: 보이면 움직인다, 폭탄: 불붙음) */
  on: boolean;
  /** 사수: 다음 사격까지 · 폭탄: 터질 때까지 · 신호 다리: 나타날 틱 · 겨눔: 쏠 때까지 · 올라타는 적: 기어오르기 남은 틱 */
  t: number;
  alive: boolean;
  /** 요새 지키기: 사다리 위 높이 (FP, 바닥 0 ~ 꼭대기 DEF.fortdef.climb) · 사다리 번호 */
  h?: number;
  lad?: number;
  /** 지붕 위 적: 신호 다리 밑에서 엎드린 남은 틱 (그리기용, 0 = 서 있음) */
  dk?: number;
}

export type ActionEvent =
  | { k: 'jump' }
  | { k: 'punch'; hit: boolean }
  | { k: 'hit'; by: ObKind }
  | { k: 'kill'; id: number; by: ObKind }
  | { k: 'shot'; x: number }
  | { k: 'boom'; x: number }
  | { k: 'fall' }
  | { k: 'grab'; car: number }
  | { k: 'climbed' }
  /** 막기: 새 적 (사다리 · 객차 뒤끝 x px) · 적이 넘어옴 · 통을 굴림 · 사수가 겨눔 */
  | { k: 'come'; x: number }
  | { k: 'breach'; x: number }
  | { k: 'drop'; x: number }
  | { k: 'aim'; x: number }
  | { k: 'end'; result: 'win' | 'fail' };

export interface ActionConfig {
  kind: ActionKind;
  seed: number;
  difficulty: Difficulty;
  /** 수도 요새 (요새 공격 · 요새 지키기를 더 어렵게) */
  capital?: boolean;
}

export interface ActionSim {
  cfg: ActionConfig;
  t: number;
  limit: number;
  /** 병사 발 위치 (FP) · 발 높이 (FP, 바닥 0) · 위로 속도 */
  x: number;
  y: number;
  vy: number;
  duck: boolean;
  punchT: number;
  stunT: number;
  invT: number;
  /** 지난 틱 입력 (누른 순간 찾기) */
  prev: number;
  /** 목표 x (FP): 깃발 / 기관차 */
  goal: number;
  /** 열차: 객차 [시작, 끝] (FP). 요새는 [] */
  cars: [number, number][];
  obs: Obstacle[];
  nextId: number;
  result: 'win' | 'fail' | null;
  ev: ActionEvent[];
  /** 열차: 'board' 땅에서 올라타기 · 'climb' 기어오르는 중 · 'run' 지붕(요새는 늘 'run') */
  phase: 'board' | 'climb' | 'run';
  /** 올라탄 객차 번호 (아직이면 -1) */
  boardCar: number;
  /** 기어오르기 남은 틱 */
  climbT: number;
  /** 지붕에 오른 틱 (신호 다리 시간의 기준, 요새 0) */
  runT: number;
  /** 지난 틱에 열차가 병사를 앞지른 거리 (FP, 올라타기 때만 — 그리기용) */
  drift: number;
  /** 보는 쪽 (1 오른쪽 · −1 왼쪽, 막기에서 주먹 방향) */
  face: 1 | -1;
  /** 요새 지키기: 사다리 x (FP) · 넘어온 적 · 실패하는 수 · 남은 통 · 다시 굴릴 때까지 */
  ladders: number[];
  breach: number;
  need: number;
  barrels: number;
  barrelCd: number;
  /** 막기: 적이 나타날 [틱, 0 = 적 / 1 = 사수 겨눔, 사다리 · 객차 번호] (틱 순서) · 다음 번호 */
  spawns: [number, number, number][];
  spawnI: number;
}

export function createAction(cfg: ActionConfig): ActionSim {
  if (cfg.kind === 'fortdef') return createFortDef(cfg);
  if (cfg.kind === 'traindef') return createTrainDef(cfg);
  const rng = new Rng(cfg.seed);
  const obs: Obstacle[] = [];
  let id = 0;
  const add = (k: ObKind, xpx: number, t = 0) => obs.push({ id: id++, k, x: xpx * FP, on: false, t, alive: true });
  let goal: number;
  const cars: [number, number][] = [];
  let limit: number;
  if (cfg.kind === 'fort') {
    const F = ACT.fort;
    const cap = !!cfg.capital;
    const len = cap ? F.capLength : F.length;
    limit = cap ? F.capLimit : F.limit[cfg.difficulty];
    goal = (len - 40) * FP;
    const n = F.count[cfg.difficulty] + (cap ? F.capExtra : 0);
    const span = Math.trunc((len - 600) / n);
    const kinds: ObKind[] = ['shooter', 'barrel', 'dog', 'bomb'];
    // 수도: 사수 · 통이 더 자주
    const pool: ObKind[] = cap ? ['shooter', 'barrel', 'shooter', 'barrel', 'dog', 'bomb'] : kinds;
    for (let i = 0; i < n; i++) {
      const x = 360 + i * span + rng.int(0, Math.trunc(span / 3));
      // 처음 넷은 종류를 하나씩 보여 준다
      add(i < 4 ? kinds[i] : rng.pick(pool), x, F.shooterEvery);
    }
  } else {
    const T = ACT.train;
    limit = T.limit;
    const nc = T.cars[cfg.difficulty];
    for (let i = 0; i < nc; i++) {
      const x0 = i * (T.car + T.gap);
      cars.push([x0 * FP, (x0 + T.car) * FP]);
    }
    goal = cars[nc - 1][1] - 20 * FP;
    const ne = T.enemies[cfg.difficulty];
    for (let i = 0; i < ne; i++) {
      const c = 1 + (i % (nc - 1));
      add('enemy', Math.trunc(cars[c][0] / FP) + rng.int(60, T.car - 40));
    }
    const nb = T.beams[cfg.difficulty];
    for (let i = 0; i < nb; i++) {
      // 신호 다리: 나타날 틱 (지붕에 오르고 3초 뒤 ~ 23초, 올라탄 객차가 앞일수록 덜 만난다)
      const at = 3 * TPS + Math.trunc((i * 20 * TPS) / nb) + rng.int(0, 3 * TPS);
      add('beam', -1000, at);
    }
  }
  const train = cfg.kind === 'train';
  return {
    cfg, t: 0, limit, x: train ? cars[cars.length - 1][1] + ACT.train.board.lead * FP : 40 * FP, y: 0, vy: 0, duck: false, punchT: 0, stunT: 0, invT: 0,
    prev: 0, goal, cars, obs, nextId: id, result: null, ev: [],
    phase: train ? 'board' : 'run', boardCar: -1, climbT: 0, runT: 0, drift: train ? ACT.train.board.drift : 0,
    face: 1, ladders: [], breach: 0, need: 0, barrels: 0, barrelCd: 0, spawns: [], spawnI: 0,
  };
}

function baseSim(cfg: ActionConfig, limit: number): ActionSim {
  return {
    cfg, t: 0, limit, x: 0, y: 0, vy: 0, duck: false, punchT: 0, stunT: 0, invT: 0, prev: 0, goal: 0, cars: [], obs: [], nextId: 0,
    result: null, ev: [], phase: 'run', boardCar: -1, climbT: 0, runT: 0, drift: 0,
    face: 1, ladders: [], breach: 0, need: 0, barrels: 0, barrelCd: 0, spawns: [], spawnI: 0,
  };
}

/** 나타나는 때를 틱 순서로 (같은 틱이면 적 먼저) */
const bySpawn = (x: [number, number, number], y: [number, number, number]) => x[0] - y[0] || x[1] - y[1];

function createFortDef(cfg: ActionConfig): ActionSim {
  const D = DEF.fortdef;
  const d = cfg.difficulty;
  const cap = !!cfg.capital;
  const rng = new Rng(cfg.seed);
  const a = baseSim(cfg, D.limit);
  const nl = D.ladders[d] + (cap ? D.capital.ladders : 0);
  const width = D.right - D.left;
  for (let i = 0; i < nl; i++) a.ladders.push((D.left + Math.trunc(((2 * i + 1) * width) / (2 * nl)) + rng.int(-30, 30)) * FP);
  const every = D.every[d] - (cap ? D.capital.every : 0);
  for (let t = D.first; t < D.limit - D.quiet; t += every + rng.int(-Math.trunc(every / 3), Math.trunc(every / 3))) a.spawns.push([t, 0, rng.int(0, nl - 1)]);
  const shot = D.shotEvery[d] - (cap ? D.capital.shotEvery : 0);
  for (let t = D.shotFirst; t < D.limit - D.aim; t += shot + rng.int(-Math.trunc(shot / 4), Math.trunc(shot / 4))) a.spawns.push([t, 1, 0]);
  a.spawns.sort(bySpawn);
  a.x = Math.trunc((D.left + D.right) / 2) * FP;
  a.need = D.need[d];
  a.barrels = D.barrels[d];
  return a;
}

function createTrainDef(cfg: ActionConfig): ActionSim {
  const D = DEF.traindef;
  const T = ACT.train;
  const d = cfg.difficulty;
  const rng = new Rng(cfg.seed);
  const a = baseSim(cfg, D.limit);
  const nc = D.cars[d];
  for (let i = 0; i < nc; i++) {
    const x0 = i * (T.car + T.gap);
    a.cars.push([x0 * FP, (x0 + T.car) * FP]);
  }
  // 적이 기관차(맨 앞) 뒤끝에 닿으면 실패
  a.goal = a.cars[nc - 1][0];
  const nr = D.raiders[d];
  const span = D.limit - D.quiet - D.first;
  for (let i = 0; i < nr; i++) a.spawns.push([D.first + Math.trunc((i * span) / nr) + rng.int(0, 50), 0, rng.int(0, nc - 2)]);
  a.spawns.sort(bySpawn);
  const nb = D.beams[d];
  for (let i = 0; i < nb; i++) {
    const at = 4 * TPS + Math.trunc((i * 22 * TPS) / nb) + rng.int(0, 3 * TPS);
    a.obs.push({ id: a.nextId++, k: 'beam', x: -1000 * FP, on: false, t: at, alive: true });
  }
  // 기관차 바로 뒤 객차 앞쪽에서 뒤(왼쪽)를 보고 시작
  a.x = a.cars[nc - 2][1] - 40 * FP;
  a.face = -1;
  return a;
}

const height = (a: ActionSim) => (a.duck ? ACT.duckH : ACT.standH) * FP;

/** 지붕 위인가 (열차: 객차 위, 요새: 늘) */
function onFloor(a: ActionSim, x: number): boolean {
  if (a.cfg.kind === 'fort') return true;
  return a.cars.some(([s, e]) => x >= s && x <= e);
}

function hitPlayer(a: ActionSim, by: ObKind): void {
  if (a.invT > 0) return;
  a.ev.push({ k: 'hit', by });
  a.stunT = ACT.stun;
  a.invT = ACT.stun + ACT.invuln;
  a.duck = false;
  a.x = Math.max(a.cfg.kind === 'train' ? a.cars[0][0] + 10 * FP : 20 * FP, a.x - ACT.knock * FP);
  // 밀려난 자리가 객차 사이면 앞 객차 끝으로
  if (!onFloor(a, a.x)) a.x = backToCar(a);
}

function backToCar(a: ActionSim): number {
  for (let i = a.cars.length - 1; i >= 0; i--) if (a.cars[i][1] <= a.x) return a.cars[i][1] - 30 * FP;
  return a.cars[0][0] + 10 * FP;
}

/** 몸이 높이 [lo, hi] (FP) 와 겹치나 */
const overlapsH = (a: ActionSim, lo: number, hi: number) => a.y <= hi && a.y + height(a) >= lo;

export function stepAction(a: ActionSim, bits: number): void {
  if (a.result) return;
  a.ev = [];
  const press = bits & ~a.prev;
  a.prev = bits;
  if (isDefense(a.cfg.kind)) {
    stepDefense(a, bits, press);
    return;
  }
  if (a.phase !== 'run') {
    stepBoard(a, bits, press);
    a.t++;
    if (!a.result && a.t >= a.limit) end(a, 'fail');
    return;
  }
  const grounded = a.y === 0 && a.vy === 0;
  if (a.invT > 0) a.invT--;

  // 조종
  if (a.stunT > 0) {
    a.stunT--;
  } else {
    a.duck = grounded && (bits & A_DUCK) !== 0;
    if (press & A_JUMP && grounded) {
      a.vy = ACT.jumpV;
      a.duck = false;
      a.ev.push({ k: 'jump' });
    }
    if (press & A_PUNCH && a.punchT === 0 && !a.duck) a.punchT = ACT.punch.total;
    if (!a.duck) {
      if (bits & A_RIGHT && !(bits & A_LEFT)) a.x += ACT.run;
      else if (bits & A_LEFT && !(bits & A_RIGHT)) a.x -= ACT.back;
    }
    const lo = a.cfg.kind === 'train' ? a.cars[0][0] + 4 * FP : 20 * FP;
    if (a.x < lo) a.x = lo;
  }
  // 점프 · 떨어짐
  if (a.vy !== 0 || a.y > 0) {
    a.y += a.vy;
    a.vy -= ACT.g;
    if (a.y <= 0) {
      a.y = 0;
      a.vy = 0;
    }
  }
  if (a.cfg.kind === 'train' && a.y === 0 && !onFloor(a, a.x)) {
    a.ev.push({ k: 'fall' });
    a.x = backToCar(a);
    a.stunT = ACT.train.fall;
    a.invT = ACT.train.fall;
  }

  // 주먹 (맞는 틱에 한 번)
  if (a.punchT > 0) {
    const k = ACT.punch.total - a.punchT;
    if (k === ACT.punch.from) {
      const hit = a.obs.find((o) => o.alive && (o.k === 'dog' || o.k === 'enemy') && o.x >= a.x - 8 * FP && o.x - a.x <= ACT.punch.reach * FP);
      if (hit) {
        hit.alive = false;
        a.ev.push({ k: 'kill', id: hit.id, by: hit.k });
      }
      a.ev.push({ k: 'punch', hit: !!hit });
    }
    a.punchT--;
  }

  // 장애물
  const F = ACT.fort;
  const T = ACT.train;
  const spawned: Obstacle[] = [];
  for (const o of a.obs) {
    if (!o.alive) continue;
    const ahead = o.x - a.x;
    switch (o.k) {
      case 'shooter':
        if (ahead > 0 && ahead <= F.shooterSee * FP) {
          o.t--;
          if (o.t <= 0) {
            o.t = F.shooterEvery;
            spawned.push({ id: a.nextId++, k: 'bullet', x: o.x, on: true, t: 0, alive: true });
            a.ev.push({ k: 'shot', x: Math.trunc(o.x / FP) });
          }
        }
        break;
      case 'bullet':
        o.x -= F.bulletV;
        if (o.x < 0) o.alive = false;
        else if (Math.abs(o.x - a.x) <= 8 * FP && overlapsH(a, F.bulletH * FP, F.bulletH * FP)) {
          o.alive = false;
          hitPlayer(a, 'bullet');
        }
        break;
      case 'barrel':
      case 'dog': {
        const see = o.k === 'barrel' ? F.barrelSee : F.dogSee;
        if (!o.on && ahead <= see * FP) o.on = true;
        if (o.on) o.x -= o.k === 'barrel' ? F.barrelV : F.dogV;
        if (o.x < 0) o.alive = false;
        else if (Math.abs(o.x - a.x) <= 12 * FP && overlapsH(a, 0, (o.k === 'barrel' ? F.barrelH : F.dogH) * FP)) {
          o.alive = false;
          hitPlayer(a, o.k);
        }
        break;
      }
      case 'bomb':
        if (!o.on && Math.abs(ahead) <= F.bombSee * FP) {
          o.on = true;
          o.t = F.bombFuse;
        }
        if (o.on) {
          o.t--;
          if (o.t <= 0) {
            o.alive = false;
            a.ev.push({ k: 'boom', x: Math.trunc(o.x / FP) });
            if (Math.abs(o.x - a.x) <= F.bombR * FP) hitPlayer(a, 'bomb');
          }
        }
        break;
      case 'enemy': {
        if (!o.on && ahead <= T.enemySee * FP) o.on = true;
        if (o.on && ahead > 0) {
          const nx = o.x - T.enemyV;
          if (onFloor(a, nx)) o.x = nx;
        }
        if (Math.abs(o.x - a.x) <= 14 * FP && overlapsH(a, 0, ACT.standH * FP)) hitPlayer(a, 'enemy');
        break;
      }
      case 'beam':
        if (!o.on && a.t - a.runT >= o.t) {
          o.on = true;
          o.x = a.x + T.beamFrom * FP;
        }
        if (o.on) {
          o.x -= T.beamV;
          if (o.x < a.x - 200 * FP) o.alive = false;
          else if (Math.abs(o.x - a.x) <= 10 * FP && overlapsH(a, T.beamLow * FP, 200 * FP)) {
            o.alive = false;
            hitPlayer(a, 'beam');
          }
        }
        break;
    }
  }
  if (spawned.length) a.obs.push(...spawned);
  if (a.cfg.kind === 'train') beamEnemies(a);
  // 다 쓴 장애물은 버린다 (배열이 자라지 않게)
  if (a.t % 120 === 0) a.obs = a.obs.filter((o) => o.alive);

  a.t++;
  if (a.x >= a.goal) end(a, 'win');
  else if (a.t >= a.limit) end(a, 'fail');
}

/** 열차 올라타기 · 기어오르기 (장애물은 아직 움직이지 않는다) */
function stepBoard(a: ActionSim, bits: number, press: number): void {
  const B = ACT.train.board;
  if (a.phase === 'climb') {
    a.drift = 0;
    if (--a.climbT <= 0) {
      a.phase = 'run';
      a.runT = a.t + 1;
      a.x = a.cars[a.boardCar][0] + 16 * FP;
      a.y = 0;
      a.vy = 0;
      a.invT = ACT.invuln;
      a.ev.push({ k: 'climbed' });
    }
    return;
  }
  const grounded = a.y === 0 && a.vy === 0;
  a.duck = false;
  if (press & A_JUMP && grounded) {
    a.vy = ACT.jumpV;
    a.ev.push({ k: 'jump' });
  }
  const r = (bits & A_RIGHT) !== 0;
  const l = (bits & A_LEFT) !== 0;
  a.drift = r && !l ? B.driftFast : l && !r ? B.driftSlow : B.drift;
  const xBefore = a.x;
  a.x -= a.drift;
  if (a.vy !== 0 || a.y > 0) {
    a.y += a.vy;
    a.vy -= ACT.g;
    if (a.y <= 0) {
      a.y = 0;
      a.vy = 0;
    }
  }
  if (a.y >= B.grabY * FP) {
    for (let i = a.cars.length - 2; i >= 0; i--) {
      const z = grabZone(a, i)!;
      // 이번 틱에 지나간 구간 [a.x, xBefore] 가 사다리에 걸치면 잡는다 (좁은 사다리를 한 틱에 건너뛰지 않게)
      if (a.x <= z[1] && xBefore >= z[0]) {
        a.phase = 'climb';
        a.boardCar = i;
        a.climbT = B.climb;
        a.x = z[0];
        a.vy = 0;
        a.ev.push({ k: 'grab', car: i });
        return;
      }
    }
  }
  if (a.x < a.cars[0][0] - B.miss * FP) end(a, 'fail');
}

/** 이 신호 다리 밑에서 이 적이 엎드리는가 (씨앗 · 다리 · 적 번호로만 정해진다) */
export function enemyDucks(a: ActionSim, beamId: number, enemyId: number): boolean {
  return mixSeed(mixSeed(a.cfg.seed, beamId), enemyId) % 100 < ACT.train.enemyDuck[a.cfg.difficulty];
}

/** 열차: 지붕 위 적(습격의 enemy · 막기의 달리는 raider)과 신호 다리 — 엎드리거나 맞아 떨어진다 */
function beamEnemies(a: ActionSim): void {
  const T = ACT.train;
  for (const o of a.obs) {
    if (!o.alive || (o.k !== 'enemy' && !(o.k === 'raider' && o.on))) continue;
    if (o.dk) o.dk--;
    for (const b of a.obs) {
      if (!b.alive || b.k !== 'beam' || !b.on) continue;
      const d = b.x - o.x;
      if (d < -10 * FP || d > T.duckSee * FP) continue;
      if (enemyDucks(a, b.id, o.id)) o.dk = T.duckT;
      else if (Math.abs(d) <= 10 * FP) {
        o.alive = false;
        a.ev.push({ k: 'kill', id: o.id, by: 'beam' });
        break;
      }
    }
  }
}

// ---------- 막기 ----------

/** 막기에서 맞음: 멈추고 dir 쪽으로 밀린다 */
function hitDef(a: ActionSim, by: ObKind, dir: 1 | -1): void {
  if (a.invT > 0) return;
  a.ev.push({ k: 'hit', by });
  a.stunT = ACT.stun;
  a.invT = ACT.stun + ACT.invuln;
  a.duck = false;
  a.punchT = 0;
  a.x += dir * ACT.knock * FP;
  clampDef(a);
  if (a.cfg.kind === 'traindef' && !onFloor(a, a.x)) a.x = nearCar(a);
}

function defBounds(a: ActionSim): [number, number] {
  if (a.cfg.kind === 'fortdef') return [DEF.fortdef.left * FP, DEF.fortdef.right * FP];
  return [a.cars[0][0] + 4 * FP, a.cars[a.cars.length - 1][1] - 10 * FP];
}

function clampDef(a: ActionSim): void {
  const [lo, hi] = defBounds(a);
  if (a.x < lo) a.x = lo;
  if (a.x > hi) a.x = hi;
}

/** 객차 사이에 빠졌을 때: 가까운 객차 끝 안쪽으로 */
function nearCar(a: ActionSim): number {
  for (let i = 0; i < a.cars.length - 1; i++) {
    const e = a.cars[i][1];
    const s = a.cars[i + 1][0];
    if (a.x > e && a.x < s) return a.x - e <= s - a.x ? e - 20 * FP : s + 20 * FP;
  }
  return backToCar(a);
}

/** 주먹이 닿는가: 보는 쪽으로 [−8, reach] px */
const inReach = (a: ActionSim, x: number, reach: number) => {
  const d = (x - a.x) * a.face;
  return d >= -8 * FP && d <= reach * FP;
};

function stepDefense(a: ActionSim, bits: number, press: number): void {
  const fort = a.cfg.kind === 'fortdef';
  const grounded = a.y === 0 && a.vy === 0;
  if (a.invT > 0) a.invT--;
  if (a.barrelCd > 0) a.barrelCd--;

  // 조종 (막기에서는 양쪽 같은 빠르기)
  if (a.stunT > 0) {
    a.stunT--;
  } else {
    a.duck = grounded && (bits & A_DUCK) !== 0;
    if (press & A_JUMP && grounded && !a.duck) {
      if (fort) dropBarrel(a);
      else {
        a.vy = ACT.jumpV;
        a.ev.push({ k: 'jump' });
      }
    }
    if (press & A_PUNCH && a.punchT === 0 && !a.duck) a.punchT = ACT.punch.total;
    const r = (bits & A_RIGHT) !== 0;
    const l = (bits & A_LEFT) !== 0;
    if (r !== l) {
      a.face = r ? 1 : -1;
      if (!a.duck) a.x += a.face * ACT.run;
    }
    clampDef(a);
  }
  if (a.vy !== 0 || a.y > 0) {
    a.y += a.vy;
    a.vy -= ACT.g;
    if (a.y <= 0) {
      a.y = 0;
      a.vy = 0;
    }
  }
  if (!fort && a.y === 0 && !onFloor(a, a.x)) {
    a.ev.push({ k: 'fall' });
    a.x = nearCar(a);
    a.stunT = ACT.train.fall;
    a.invT = ACT.train.fall;
  }

  // 새 적 · 겨눔
  while (a.spawnI < a.spawns.length && a.spawns[a.spawnI][0] <= a.t) {
    const [, type, place] = a.spawns[a.spawnI++];
    if (fort && type === 0) {
      a.obs.push({ id: a.nextId++, k: 'climber', x: a.ladders[place], on: true, t: 0, alive: true, h: 0, lad: place });
      a.ev.push({ k: 'come', x: Math.trunc(a.ladders[place] / FP) });
    } else if (fort) {
      a.obs.push({ id: a.nextId++, k: 'aim', x: a.x, on: true, t: DEF.fortdef.aim, alive: true });
      a.ev.push({ k: 'aim', x: Math.trunc(a.x / FP) });
    } else {
      const x = a.cars[place][0] + 10 * FP;
      a.obs.push({ id: a.nextId++, k: 'raider', x, on: false, t: DEF.traindef.climb, alive: true });
      a.ev.push({ k: 'come', x: Math.trunc(x / FP) });
    }
  }

  // 주먹 (맞는 틱에 한 번): 닿는 적 가운데 가장 급한 하나
  if (a.punchT > 0) {
    if (ACT.punch.total - a.punchT === ACT.punch.from) {
      let hit: Obstacle | null = null;
      for (const o of a.obs) {
        if (!o.alive) continue;
        if (fort) {
          if (o.k !== 'climber' || o.h! < (DEF.fortdef.climb - DEF.fortdef.punchTop) * FP || !inReach(a, o.x, DEF.fortdef.reach)) continue;
          if (!hit || o.h! > hit.h!) hit = o;
        } else {
          if (o.k !== 'raider' || !inReach(a, o.x, DEF.traindef.reach)) continue;
          if (!hit || o.x > hit.x) hit = o;
        }
      }
      if (hit) {
        hit.alive = false;
        a.ev.push({ k: 'kill', id: hit.id, by: hit.k });
      }
      a.ev.push({ k: 'punch', hit: !!hit });
    }
    a.punchT--;
  }

  // 적 · 통 · 사격
  const FD = DEF.fortdef;
  const top = FD.climb * FP;
  const climbV = FD.climbV[a.cfg.difficulty] + (a.cfg.capital ? FD.capital.climbV : 0);
  for (const o of a.obs) {
    if (!o.alive) continue;
    switch (o.k) {
      case 'climber':
        o.h! += climbV;
        if (o.h! >= top) {
          o.alive = false;
          a.breach++;
          a.ev.push({ k: 'breach', x: Math.trunc(o.x / FP) });
        }
        break;
      case 'drop':
        o.h! -= FD.barrelV;
        // 지나간 높이의 같은 사다리 적은 모두 떨어진다
        for (const c of a.obs) {
          if (c.alive && c.k === 'climber' && c.lad === o.lad && c.h! >= o.h!) {
            c.alive = false;
            a.ev.push({ k: 'kill', id: c.id, by: 'drop' });
          }
        }
        if (o.h! <= 0) o.alive = false;
        break;
      case 'aim':
        if (--o.t <= 0) {
          o.alive = false;
          a.ev.push({ k: 'shot', x: Math.trunc(o.x / FP) });
          if (Math.abs(o.x - a.x) <= FD.shotR * FP && !a.duck) hitDef(a, 'bullet', a.x >= o.x ? 1 : -1);
        }
        break;
      case 'raider':
        if (!o.on) {
          if (--o.t <= 0) o.on = true;
          break;
        }
        o.x += DEF.traindef.raiderV[a.cfg.difficulty];
        if (o.x >= a.goal) {
          o.alive = false;
          a.breach++;
          a.ev.push({ k: 'breach', x: Math.trunc(o.x / FP) });
        } else if (Math.abs(o.x - a.x) <= 14 * FP && overlapsH(a, 0, ACT.standH * FP)) hitDef(a, 'raider', 1);
        break;
      case 'beam': {
        const T = ACT.train;
        if (!o.on && a.t >= o.t) {
          o.on = true;
          o.x = a.x + T.beamFrom * FP;
        }
        if (o.on) {
          o.x -= T.beamV;
          if (o.x < a.x - 200 * FP) o.alive = false;
          else if (Math.abs(o.x - a.x) <= 10 * FP && overlapsH(a, T.beamLow * FP, 200 * FP)) {
            o.alive = false;
            hitDef(a, 'beam', -1);
          }
        }
        break;
      }
    }
  }
  if (!fort) beamEnemies(a);
  if (a.t % 120 === 0) a.obs = a.obs.filter((o) => o.alive);

  a.t++;
  const need = fort ? a.need : 1;
  if (a.breach >= need) end(a, 'fail');
  else if (a.t >= a.limit) end(a, 'win');
  else if (!a.spawns.some((s, i) => i >= a.spawnI && s[1] === 0) && !a.obs.some((o) => o.alive && (o.k === 'climber' || o.k === 'raider'))) {
    // 적이 더 나오지 않고 모두 떨어졌다 (남은 사수 겨눔은 상관없다)
    end(a, 'win');
  }
}

/** 요새 지키기: 가까운 사다리로 통을 굴린다 */
function dropBarrel(a: ActionSim): void {
  const FD = DEF.fortdef;
  if (a.barrels <= 0 || a.barrelCd > 0) return;
  let best = -1;
  let bd = FD.barrelNear * FP + 1;
  for (let i = 0; i < a.ladders.length; i++) {
    const d = Math.abs(a.ladders[i] - a.x);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  if (best < 0) return;
  a.barrels--;
  a.barrelCd = FD.barrelCd;
  a.obs.push({ id: a.nextId++, k: 'drop', x: a.ladders[best], on: true, t: 0, alive: true, h: FD.climb * FP, lad: best });
  a.ev.push({ k: 'drop', x: Math.trunc(a.ladders[best] / FP) });
}

function end(a: ActionSim, r: 'win' | 'fail'): void {
  a.result = r;
  a.ev.push({ k: 'end', result: r });
}

/** 입력을 다 쓰기 전에 멈춘 액션 = 실패 */
export function quitAction(a: ActionSim): void {
  if (!a.result) end(a, 'fail');
}
