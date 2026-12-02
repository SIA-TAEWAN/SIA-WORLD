/**
 * 시아대전 짧은 액션 두 가지 — 병사 한 명을 직접 조종하는 횡스크롤 (1초 60틱 정수 시뮬레이션, 위치 FP = 1/16 px).
 *
 *   fort  요새 공격: 요새 안을 오른쪽 끝 깃발까지 (45초). 방해 = 창문 사수의 총알(엎드려 피함) · 굴러오는 통(점프) ·
 *         뛰어드는 개(주먹 또는 점프) · 불붙은 폭탄(터지기 전에 지나가거나 물러남).
 *   train 열차 습격 (50초): ① 올라타기 — 병사는 선로 옆 땅에서 달리고, 더 빠른 열차가 뒤에서 와서 지나간다 (열차 기준
 *         좌표에서 병사가 뒤로 밀린다: → 빨리 달리면 천천히, ← 느리게 달리면 빨리). 객차 뒤끝 사다리(잡는 곳)에 맞춰 점프해
 *         점프 높이 grabY 이상에서 잡으면 그 객차 지붕으로 기어오른다. 놓치면 다음 객차, 맨 뒤 객차까지 놓치면 실패.
 *         앞쪽 객차일수록 사다리가 좁다 (지붕을 덜 넘는 대신 어렵다). 기관차에는 사다리가 없다.
 *         ② 지붕 달리기 — 객차 지붕을 넘어 맨 앞 기관차까지. 객차 사이는 점프 (빠지면 앞 객차 끝으로 돌아옴) ·
 *         지붕 위 적은 주먹으로 떨어뜨림 · 머리 위로 지나가는 신호 다리는 엎드려 피함 (나타나는 때는 지붕에 오른 뒤부터 잰다).
 * 맞으면 뒤로 밀리고 잠깐 멈춘다 (죽지 않는다). 시간 안에 끝에 닿으면 성공, 못 닿으면 실패.
 *
 * 입력 비트: RIGHT 1 · LEFT 2 · JUMP 4 (누른 순간만) · DUCK 8 · PUNCH 16 (누른 순간만)
 * createAction({ kind, seed, difficulty }) → stepAction(a, bits) 를 틱마다. 끝나면 a.result = 'win' | 'fail'.
 * 배치(장애물 · 객차)는 씨앗과 난이도로만 정해진다.
 */
import { FP, TPS, type Difficulty } from './config.ts';
import { Rng } from './rng.ts';

export const A_RIGHT = 1;
export const A_LEFT = 2;
export const A_JUMP = 4;
export const A_DUCK = 8;
export const A_PUNCH = 16;

export type ActionKind = 'fort' | 'train';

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
    limit: 45 * TPS,
    count: { easy: 6, normal: 8, hard: 10 } as Record<Difficulty, number>,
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

/** 열차 객차 i (0 = 맨 뒤) 의 사다리 [시작, 끝] (FP). 기관차(맨 앞)는 없음 → null */
export function grabZone(a: ActionSim, i: number): [number, number] | null {
  const n = a.cars.length;
  if (a.cfg.kind !== 'train' || i < 0 || i >= n - 1) return null;
  const B = ACT.train.board;
  const w = B.zone[a.cfg.difficulty] + B.zoneStep * (n - 2 - i);
  const s = a.cars[i][0];
  return [s, s + w * FP];
}

export type ObKind = 'shooter' | 'bullet' | 'barrel' | 'dog' | 'bomb' | 'enemy' | 'beam';

export interface Obstacle {
  id: number;
  k: ObKind;
  /** 위치 (FP) */
  x: number;
  /** 움직이는 중인가 (통 · 개 · 적: 보이면 움직인다, 폭탄: 불붙음) */
  on: boolean;
  /** 사수: 다음 사격까지 · 폭탄: 터질 때까지 · 신호 다리: 나타날 틱 */
  t: number;
  alive: boolean;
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
  | { k: 'end'; result: 'win' | 'fail' };

export interface ActionConfig {
  kind: ActionKind;
  seed: number;
  difficulty: Difficulty;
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
}

export function createAction(cfg: ActionConfig): ActionSim {
  const rng = new Rng(cfg.seed);
  const obs: Obstacle[] = [];
  let id = 0;
  const add = (k: ObKind, xpx: number, t = 0) => obs.push({ id: id++, k, x: xpx * FP, on: false, t, alive: true });
  let goal: number;
  const cars: [number, number][] = [];
  let limit: number;
  if (cfg.kind === 'fort') {
    const F = ACT.fort;
    limit = F.limit;
    goal = (F.length - 40) * FP;
    const n = F.count[cfg.difficulty];
    const span = Math.trunc((F.length - 600) / n);
    const kinds: ObKind[] = ['shooter', 'barrel', 'dog', 'bomb'];
    for (let i = 0; i < n; i++) {
      const x = 360 + i * span + rng.int(0, Math.trunc(span / 3));
      // 처음 넷은 종류를 하나씩 보여 준다
      add(i < 4 ? kinds[i] : rng.pick(kinds), x, F.shooterEvery);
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
  };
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

function end(a: ActionSim, r: 'win' | 'fail'): void {
  a.result = r;
  a.ev.push({ k: 'end', result: r });
}

/** 입력을 다 쓰기 전에 멈춘 액션 = 실패 */
export function quitAction(a: ActionSim): void {
  if (!a.result) end(a, 'fail');
}
