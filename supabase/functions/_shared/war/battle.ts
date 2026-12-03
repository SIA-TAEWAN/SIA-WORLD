/**
 * 시아대전 실시간 전투 (옆에서 본 전장, 1인 · 2인 공통, 1초 60틱 정수 시뮬레이션).
 *
 * 팀 0 = 왼쪽(오른쪽으로 전진), 팀 1 = 오른쪽(왼쪽으로 전진). 혼자 하기는 사람이 늘 팀 0 이다.
 * 틱마다 두 팀의 입력(0~127)을 받아 stepBattle(b, in0, in1) 로 한 틱 나아간다. 끝나면 b.result 가 생긴다.
 *
 * 입력 비트 (팀마다):
 *   bit 0~1 (SEL 3) 조종할 병종 0 보병 · 1 기병 · 2 포병 (3 은 보병으로 본다). 고르지 않은 병종은 제자리에서 지킨다
 *   GO 4      보병: 누르는 동안 전진 (떼면 멈춰서 사격) · 기병: 돌진 시작 (돌진 중엔 방향을 못 바꿈) · 포병: 쏘기 (장전된 포 모두)
 *   BACK 8    보병: 뒤로 걷기
 *   UP 16 / DOWN 32  포병 각도 올리기 · 내리기 (3틱에 1도, 10~80도)
 *   RETREAT 64  후퇴 (그 팀이 진다, 남은 병력은 살아서 물러남)
 *
 * 끝: 한 팀이 모두 쓰러짐(wipe) · 후퇴(retreat) · 시간 끝(time, 지키는 팀 cfg.defender 가 이김).
 * 요새 · 수도에서 지키면(cfg.fort) 지키는 팀 병사가 맞을 때 BTL.fortBlock % 는 흙벽이 막는다 (ev 'block') — 쓰러뜨리려면 약 1.3배를 맞혀야 하니 힘 약 130%.
 * 무작위는 모두 b.rng (전투 씨앗) 하나로, 정해진 순서대로만 뽑는다.
 */
import { ART, CAV, FP, INF, TPS, cos1024, sin1024, type Force, type Terrain, type UnitType } from './config.ts';
import { Rng } from './rng.ts';

export const SEL = 3;
export const GO = 4;
export const BACK = 8;
export const UP = 16;
export const DOWN = 32;
export const RETREAT = 64;

/** 전투 숫자 (px 단위는 그대로, 속도는 FP/틱) */
export const BTL = {
  fieldW: 960,
  edge: 24,
  maxTicks: 150 * TPS,
  inf: { hp: 1, speed: 8, range: 300, reload: 150, hitMax: 36, hitMin: 6, vsCharge: 34 },
  cav: { hp: 1, charge: 32, back: 19, reach: 16, swing: 38, kill: [50, 50, 85] as readonly number[] },
  art: { hp: 2, reload: 360, v: 240, g: 4, angMin: 10, angMax: 80, angStart: 45, angTicks: 3, muzzle: 20, kill: [60, 45, 45] as readonly number[], r0: 18, rDiv: 30 },
  forest: { hitPct: 60, cavPct: 70, blastPct: 80 },
  hill: { cx: 480, half: 230, h: 90 },
  bridge: { x0: 430, x1: 530, hp: 3 },
  /** 요새 · 수도를 지키는 병사가 맞아도 막는 비율 (%): 100 / (100 − 23) ≈ 1.3 → 힘 약 130% (자동 전투 AUTO.fortBonus 와 같은 뜻) */
  fortBlock: 23,
  /** 전진하는 병사가 적 맨 앞줄과 둘 간격 (px) */
  gap: 12,
};

/** 병사 상태 */
export const ST = { hold: 0, walk: 1, back: 2, charge: 3, ret: 4 } as const;

export interface Soldier {
  id: number;
  team: 0 | 1;
  type: UnitType;
  /** 위치 (FP) */
  x: number;
  /** 집 자리 (FP, 기병이 돌아올 곳) */
  home: number;
  /** 화면 줄 (깊이, 0~3) — 계산에는 안 쓴다 */
  lane: number;
  hp: number;
  /** 재장전 · 칼 휘두르기 남은 틱 */
  cd: number;
  st: number;
  alive: boolean;
}

export interface Shell {
  team: 0 | 1;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 쏜 자리 (FP) */
  x0: number;
}

export type BattleEvent =
  | { k: 'shot'; team: 0 | 1; x: number; tx: number; hit: boolean }
  | { k: 'slash'; team: 0 | 1; x: number; hit: boolean }
  | { k: 'fire'; team: 0 | 1; x: number }
  | { k: 'boom'; team: 0 | 1; x: number; r: number }
  | { k: 'die'; id: number; team: 0 | 1; type: UnitType }
  | { k: 'charge'; team: 0 | 1 }
  | { k: 'bridge'; hp: number }
  /** 요새 흙벽이 막았다 (x = px) */
  | { k: 'block'; team: 0 | 1; x: number };

export interface BattleConfig {
  seed: number;
  terrain: Terrain;
  /** [팀 0, 팀 1] 병력 */
  forces: [Force, Force];
  /** 시간이 끝나면 이기는 팀 (지키는 쪽) */
  defender: 0 | 1;
  /** 지키는 팀이 요새 · 수도에 있다 (맞아도 BTL.fortBlock % 를 막는다). 없으면 false */
  fort?: boolean;
  /** 강 지형 다리의 처음 힘 (지도 봄 = MAP.springBridge). 없으면 BTL.bridge.hp */
  bridgeHp?: number;
}

export type BattleWhy = 'wipe' | 'retreat' | 'time';

export interface BattleResult {
  winner: 0 | 1;
  why: BattleWhy;
  /** 팀별 살아남은 병력 */
  survivors: [Force, Force];
  ticks: number;
}

export interface Battle {
  cfg: BattleConfig;
  t: number;
  rng: Rng;
  soldiers: Soldier[];
  shells: Shell[];
  /** 팀별 포 각도 (도) */
  angle: [number, number];
  angT: [number, number];
  /** 팀별 지금 고른 병종 */
  sel: [UnitType, UnitType];
  /** 다리 남은 힘 (강 지형만, 0 = 무너짐, 다른 지형은 -1) */
  bridge: number;
  result: BattleResult | null;
  /** 이번 틱에 일어난 일 (화면용, stepBattle 마다 새로) */
  ev: BattleEvent[];
}

const px = (v: number) => Math.trunc(v / FP);
const dirOf = (team: 0 | 1) => (team === 0 ? 1 : -1);

/** 땅 높이 (FP). 산 지형만 가운데 언덕 */
export function groundAt(terrain: Terrain, x: number): number {
  if (terrain !== 'mountain') return 0;
  const { cx, half, h } = BTL.hill;
  const d = Math.abs(x - cx * FP);
  if (d >= half * FP) return 0;
  return Math.trunc(((half * FP - d) * h) / half);
}

export function createBattle(cfg: BattleConfig): Battle {
  const rng = new Rng(cfg.seed);
  const soldiers: Soldier[] = [];
  let id = 0;
  for (const team of [0, 1] as const) {
    const f = cfg.forces[team];
    const place = (type: UnitType, n: number, front: number, hp: number) => {
      for (let i = 0; i < n; i++) {
        const col = Math.trunc(i / 4);
        const xl = Math.max(BTL.edge + 4, front - col * 18); // 큰 부대도 마당 안에서 시작
        const x = (team === 0 ? xl : BTL.fieldW - xl) * FP;
        soldiers.push({ id: id++, team, type, x, home: x, lane: i % 4, hp, cd: 0, st: ST.hold, alive: true });
      }
    };
    place(INF, f.inf, 170, BTL.inf.hp);
    place(CAV, f.cav, 100, BTL.cav.hp);
    place(ART, f.art, 44, BTL.art.hp);
  }
  // 처음 장전은 엇갈리게 (팀 0 먼저, 같은 순서로 뽑는다)
  for (const s of soldiers) {
    if (s.type === INF) s.cd = rng.int(30, BTL.inf.reload);
    else if (s.type === ART) s.cd = rng.int(60, 120);
  }
  return {
    cfg, t: 0, rng, soldiers, shells: [], angle: [BTL.art.angStart, BTL.art.angStart], angT: [0, 0], sel: [INF, INF],
    bridge: cfg.terrain === 'river' ? (cfg.bridgeHp ?? BTL.bridge.hp) : -1, result: null, ev: [],
  };
}

export function aliveCount(b: Battle, team: 0 | 1): Force {
  const f = { inf: 0, cav: 0, art: 0 };
  for (const s of b.soldiers) {
    if (!s.alive || s.team !== team) continue;
    if (s.type === INF) f.inf++;
    else if (s.type === CAV) f.cav++;
    else f.art++;
  }
  return f;
}

function kill(b: Battle, s: Soldier): void {
  s.alive = false;
  s.hp = 0;
  b.ev.push({ k: 'die', id: s.id, team: s.team, type: s.type });
}

function hurt(b: Battle, s: Soldier, dmg: number): void {
  // 요새 · 수도를 지키는 병사: 흙벽이 막는다 (b.rng 는 요새 전투에서만 더 뽑는다)
  if (b.cfg.fort && s.team === b.cfg.defender && b.rng.chance(BTL.fortBlock)) {
    b.ev.push({ k: 'block', team: s.team, x: px(s.x) });
    return;
  }
  s.hp -= dmg;
  if (s.hp <= 0) kill(b, s);
}

/** 팀 team 앞을 막는 적 맨 앞줄 (FP). 돌진 · 돌아가는 기병은 막지 않는다. 없으면 null */
function enemyFront(b: Battle, team: 0 | 1): number | null {
  let best: number | null = null;
  for (const s of b.soldiers) {
    if (!s.alive || s.team === team || s.st === ST.charge || s.st === ST.ret) continue;
    if (best === null || (team === 0 ? s.x < best : s.x > best)) best = s.x;
  }
  return best;
}

/** 가장 가까운 산 적 (거리 FP) */
function nearestEnemy(b: Battle, s: Soldier): [Soldier | null, number] {
  let best: Soldier | null = null;
  let bd = 0;
  for (const o of b.soldiers) {
    if (!o.alive || o.team === s.team) continue;
    const d = Math.abs(o.x - s.x);
    if (best === null || d < bd) {
      best = o;
      bd = d;
    }
  }
  return [best, bd];
}

const riverBroken = (b: Battle) => b.bridge === 0;

/** s 가 nx 로 가려 할 때 갈 수 있는 곳 (가장자리 · 무너진 강 · 적 줄). [갈 곳, 막혔나] */
function clampMove(b: Battle, s: Soldier, nx: number, front: number | null, passThrough: boolean): [number, boolean] {
  const lo = BTL.edge * FP;
  const hi = (BTL.fieldW - BTL.edge) * FP;
  let x = nx;
  let blocked = false;
  if (x < lo) { x = lo; blocked = true; }
  if (x > hi) { x = hi; blocked = true; }
  if (riverBroken(b)) {
    const x0 = BTL.bridge.x0 * FP;
    const x1 = BTL.bridge.x1 * FP;
    if (s.x <= x0 && x > x0) { x = x0; blocked = true; }
    if (s.x >= x1 && x < x1) { x = x1; blocked = true; }
  }
  if (!passThrough && front !== null) {
    const g = BTL.gap * FP;
    if (s.team === 0 && s.x <= front - g && x > front - g) { x = front - g; blocked = true; }
    if (s.team === 1 && s.x >= front + g && x < front + g) { x = front + g; blocked = true; }
  }
  return [x, blocked];
}

/** 이동 한 걸음 (오르막은 절반, 숲의 기병은 70%) */
function stepLen(b: Battle, s: Soldier, speed: number, dir: number): number {
  let v = speed;
  if (s.type === CAV && b.cfg.terrain === 'forest') v = Math.trunc((v * BTL.forest.cavPct) / 100);
  if (b.cfg.terrain === 'mountain' && groundAt('mountain', s.x + dir * v) > groundAt('mountain', s.x)) v = Math.trunc(v / 2);
  return v * dir;
}

/** 포탄이 날아가 떨어질 자리 (FP). 화면 조준선 · AI 조준용 (실제 포탄과 같은 식) */
export function shellLanding(terrain: Terrain, team: 0 | 1, x0: number, angle: number): number {
  const { v, g, muzzle } = BTL.art;
  const dir = dirOf(team);
  let x = x0;
  let y = muzzle * FP;
  const vx = Math.trunc((v * cos1024(angle)) / 1024) * dir;
  let vy = Math.trunc((v * sin1024(angle)) / 1024);
  for (let i = 0; i < 2000; i++) {
    x += vx;
    y += vy;
    vy -= g;
    if (x < 0 || x > BTL.fieldW * FP) return x;
    if (y <= groundAt(terrain, x)) return x;
  }
  return x;
}

function explode(b: Battle, sh: Shell): void {
  const dist = Math.abs(sh.x - sh.x0) / FP;
  let r = BTL.art.r0 + Math.trunc(dist / BTL.art.rDiv);
  if (b.cfg.terrain === 'forest') r = Math.trunc((r * BTL.forest.blastPct) / 100);
  b.ev.push({ k: 'boom', team: sh.team, x: px(sh.x), r });
  const rf = r * FP;
  for (const o of b.soldiers) {
    if (!o.alive || o.team === sh.team) continue;
    if (Math.abs(o.x - sh.x) > rf) continue;
    if (b.rng.chance(BTL.art.kill[o.type])) hurt(b, o, 1);
  }
  if (b.bridge > 0 && sh.x >= BTL.bridge.x0 * FP && sh.x <= BTL.bridge.x1 * FP) {
    b.bridge--;
    b.ev.push({ k: 'bridge', hp: b.bridge });
    if (b.bridge === 0) {
      // 다리 위에 있던 병사는 강에 빠진다
      for (const o of b.soldiers) {
        if (o.alive && o.x > BTL.bridge.x0 * FP && o.x < BTL.bridge.x1 * FP) kill(b, o);
      }
    }
  }
}

function teamInput(b: Battle, team: 0 | 1, bits: number): void {
  const sel = (bits & SEL) === 3 ? INF : ((bits & SEL) as UnitType);
  b.sel[team] = sel;
  const go = (bits & GO) !== 0;
  // 보병 상태 · 기병 돌진 시작
  let charged = false;
  for (const s of b.soldiers) {
    if (!s.alive || s.team !== team) continue;
    if (s.type === INF) s.st = sel === INF && go ? ST.walk : sel === INF && bits & BACK ? ST.back : ST.hold;
    else if (s.type === CAV && sel === CAV && go && s.st === ST.hold) {
      s.st = ST.charge;
      charged = true;
    }
  }
  if (charged) b.ev.push({ k: 'charge', team });
  // 포 각도
  if (sel === ART && (bits & (UP | DOWN)) && (bits & (UP | DOWN)) !== (UP | DOWN)) {
    b.angT[team]++;
    if (b.angT[team] >= BTL.art.angTicks) {
      b.angT[team] = 0;
      const a = b.angle[team] + (bits & UP ? 1 : -1);
      b.angle[team] = Math.max(BTL.art.angMin, Math.min(BTL.art.angMax, a));
    }
  } else b.angT[team] = 0;
  // 포 쏘기
  if (sel === ART && go) {
    const { v } = BTL.art;
    const ang = b.angle[team];
    for (const s of b.soldiers) {
      if (!s.alive || s.team !== team || s.type !== ART || s.cd > 0) continue;
      const dir = dirOf(team);
      b.shells.push({
        team, x: s.x, y: BTL.art.muzzle * FP, x0: s.x,
        vx: Math.trunc((v * cos1024(ang)) / 1024) * dir, vy: Math.trunc((v * sin1024(ang)) / 1024),
      });
      s.cd = BTL.art.reload;
      b.ev.push({ k: 'fire', team, x: px(s.x) });
    }
  }
}

/** 한 틱 나아간다. 끝났으면 아무것도 안 한다 */
export function stepBattle(b: Battle, in0: number, in1: number): void {
  if (b.result) return;
  b.ev = [];
  if ((in0 | in1) & RETREAT) {
    // 두 팀이 같은 틱에 후퇴하면 공격하는 쪽이 물러난 것으로 본다
    const loser: 0 | 1 = in0 & RETREAT && in1 & RETREAT ? ((1 - b.cfg.defender) as 0 | 1) : in0 & RETREAT ? 0 : 1;
    finish(b, (1 - loser) as 0 | 1, 'retreat');
    return;
  }
  teamInput(b, 0, in0);
  teamInput(b, 1, in1);
  const fronts: [number | null, number | null] = [enemyFront(b, 0), enemyFront(b, 1)];

  // 움직임
  for (const s of b.soldiers) {
    if (!s.alive) continue;
    const dir = dirOf(s.team);
    if (s.type === INF && (s.st === ST.walk || s.st === ST.back)) {
      const d = s.st === ST.walk ? dir : -dir;
      [s.x] = clampMove(b, s, s.x + stepLen(b, s, BTL.inf.speed, d), fronts[s.team], s.st === ST.back);
    } else if (s.type === CAV && s.st === ST.charge) {
      const [nx, blocked] = clampMove(b, s, s.x + stepLen(b, s, BTL.cav.charge, dir), null, true);
      s.x = nx;
      if (blocked) s.st = ST.ret;
    } else if (s.type === CAV && s.st === ST.ret) {
      const back = -dir;
      const [nx, blocked] = clampMove(b, s, s.x + stepLen(b, s, BTL.cav.back, back), null, true);
      const passed = dir === 1 ? nx <= s.home : nx >= s.home;
      if (passed) {
        s.x = s.home;
        s.st = ST.hold;
      } else {
        s.x = nx;
        if (blocked) s.st = ST.hold;
      }
    }
  }

  // 싸움
  for (const s of b.soldiers) {
    if (!s.alive) continue;
    if (s.cd > 0) s.cd--;
    if (s.cd > 0) continue;
    if (s.type === INF) {
      if (s.st !== ST.hold) continue;
      const [o, d] = nearestEnemy(b, s);
      if (!o || d > BTL.inf.range * FP) continue;
      const { hitMax, hitMin, range, reload, vsCharge } = BTL.inf;
      let pct = hitMax - Math.trunc(((hitMax - hitMin) * Math.trunc(d / FP)) / range);
      if (b.cfg.terrain === 'forest') pct = Math.trunc((pct * BTL.forest.hitPct) / 100);
      if (o.type === CAV && o.st === ST.charge) pct += vsCharge;
      const hit = b.rng.chance(pct);
      b.ev.push({ k: 'shot', team: s.team, x: px(s.x), tx: px(o.x), hit });
      if (hit) hurt(b, o, 1);
      s.cd = reload + b.rng.int(0, 30);
    } else if (s.type === CAV) {
      const [o, d] = nearestEnemy(b, s);
      if (!o || d > BTL.cav.reach * FP) continue;
      const hit = b.rng.chance(BTL.cav.kill[o.type]);
      b.ev.push({ k: 'slash', team: s.team, x: px(s.x), hit });
      if (hit) hurt(b, o, o.type === ART ? 2 : 1);
      s.cd = BTL.cav.swing;
    }
  }

  // 포탄
  const g = BTL.art.g;
  const keep: Shell[] = [];
  for (const sh of b.shells) {
    sh.x += sh.vx;
    sh.y += sh.vy;
    sh.vy -= g;
    if (sh.x < 0 || sh.x > BTL.fieldW * FP) continue;
    if (sh.y <= groundAt(b.cfg.terrain, sh.x)) explode(b, sh);
    else keep.push(sh);
  }
  b.shells = keep;

  b.t++;
  const a0 = b.soldiers.some((s) => s.alive && s.team === 0);
  const a1 = b.soldiers.some((s) => s.alive && s.team === 1);
  if (!a0 || !a1) finish(b, !a0 && !a1 ? b.cfg.defender : a0 ? 0 : 1, 'wipe');
  else if (b.t >= BTL.maxTicks) finish(b, b.cfg.defender, 'time');
}

function finish(b: Battle, winner: 0 | 1, why: BattleWhy): void {
  b.result = { winner, why, survivors: [aliveCount(b, 0), aliveCount(b, 1)], ticks: b.t };
}

/** 입력을 다 쓰기 전에 멈춘 전투 = 사람 팀(quitter) 후퇴 */
export function quitBattle(b: Battle, quitter: 0 | 1): void {
  if (!b.result) finish(b, (1 - quitter) as 0 | 1, 'retreat');
}
