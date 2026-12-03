/**
 * 시아대전 실시간 전투 (옆에서 본 전장, 1인 · 2인 공통, 1초 60틱 정수 시뮬레이션).
 *
 * 팀 0 = 왼쪽(오른쪽으로 전진), 팀 1 = 오른쪽(왼쪽으로 전진). 혼자 하기는 사람이 늘 팀 0 이다.
 * 틱마다 두 팀의 입력(0~16383, BITS_MASK)을 받아 stepBattle(b, in0, in1) 로 한 틱 나아간다. 끝나면 b.result 가 생긴다.
 *
 * 입력 비트 (팀마다):
 *   bit 0~1 (SEL 3) 조종할 병종 0 보병 · 1 기병 · 2 포병 (3 은 보병으로 본다). 고르지 않은 병종은 제자리에서 지킨다
 *   GO 4      보병: 누르는 동안 전진 (떼면 멈춰서 사격) · 기병: 돌진 시작 (돌진 중엔 방향을 못 바꿈) · 포병: 쏘기 (장전된 포 모두)
 *   BACK 8    보병: 뒤로 걷기
 *   UP 16 / DOWN 32  포병: 각도 올리기 · 내리기 (누르는 동안 3틱에 1도, 10~80도) ·
 *                    보병 · 기병: 누른 순간 그 병종 모두 한 줄 위(UP = 줄 번호 −1) · 아래로 (BTL.lane.move 틱 동안 옮기며 쏘지 · 걷지 · 돌진하지 못한다)
 *   RETREAT 64  후퇴 (그 팀이 진다, 남은 병력은 살아서 물러남)
 *   VOLLEY 128  누른 순간 일제 사격: 장전된 보병 모두 (걷는 중이어도) 명중 ×1.2 로 쏘고, 그 장전은 1.5배
 *   AUTO 256    🤖 자동(부관)이 이 팀을 조종하는 중: 이 팀 사격 · 장전 · 칼질 간격 ×100/90 (90% 빠르기)
 *   FORM 512·1024 (2비트, 값 v = (bits >> 9) & 3) 보병 대형 정하기: 0 그대로 · 1 기본 · 2 모여(2줄) · 3 흩어져
 *   TLANE 2048·4096·8192 (3비트, v = (bits >> 11) & 7) 포탄이 떨어질 줄 정하기: 0 그대로 · 1~4 = 줄 0~3 (5~7 무시)
 *
 * 줄(lane 0~3, 0 = 화면 맨 위 = 뒤): 보병 · 기병은 slot(처음 i % 4) + 병종별 옮김(off, −3~3)을 0~3 에 가둔 줄에 선다 (모여 = 1~2 줄).
 *   포탄은 떨어진 줄 100% · 옆 줄 40% · 그 밖 0. 보병은 가장 잘 맞힐 적을 쏘는데, 줄이 하나 다를 때마다 명중 ×(100 − 30)%.
 *   기병 돌진은 같은 줄의 적 보병에 막혀 붙어 싸우고 (BTL.cav.engage 틱 뒤 돌아감), 적 보병이 없는 줄로 달리면 뒤의 포까지 간다.
 *   기병 칼은 같은 줄 적 · 아무 줄의 포를 친다.
 * 진영 특성 (cfg.sides, config.ts FACTION_BATTLE): 기병 돌진 빠르기 · 포 장전 시간 %.
 *
 * 끝: 한 팀이 모두 쓰러짐(wipe) · 후퇴(retreat) · 시간 끝(time, 지키는 팀 cfg.defender 가 이김).
 * 요새 · 수도에서 지키면(cfg.fort) 지키는 팀 병사가 맞을 때 BTL.fortBlock % 는 흙벽이 막는다 (ev 'block') — 쓰러뜨리려면 약 1.3배를 맞혀야 하니 힘 약 130%.
 * 무작위는 모두 b.rng (전투 씨앗) 하나로, 정해진 순서대로만 뽑는다.
 */
import { ART, CAV, FACTION_BATTLE, FP, INF, TPS, cos1024, sin1024, type Force, type Side, type Terrain, type UnitType } from './config.ts';
import { Rng } from './rng.ts';

export const SEL = 3;
export const GO = 4;
export const BACK = 8;
export const UP = 16;
export const DOWN = 32;
export const RETREAT = 64;
export const VOLLEY = 128;
export const AUTO_BIT = 256;
/** 보병 대형 값 (FORM 칸): 1 기본 · 2 모여 · 3 흩어져 */
export const FORM_SHIFT = 9;
/** 포탄 줄 값 (TLANE 칸): 1~4 = 줄 0~3 */
export const TLANE_SHIFT = 11;
/** 한 틱 입력이 쓰는 비트 (14비트) */
export const BITS_MASK = 16383;
/** 대형: 0 기본 · 1 모여 · 2 흩어져 */
export const FORM = { normal: 0, closed: 1, open: 2 } as const;
export const formBits = (f: number): number => (f + 1) << FORM_SHIFT;
export const tlaneBits = (lane: number): number => (lane + 1) << TLANE_SHIFT;

/** 전투 숫자 (px 단위는 그대로, 속도는 FP/틱) */
export const BTL = {
  fieldW: 960,
  edge: 24,
  maxTicks: 150 * TPS,
  inf: { hp: 1, speed: 8, range: 300, reload: 150, hitMax: 26, hitMin: 6, vsCharge: 34 },
  /** engage = 같은 줄 적 보병에 막힌 돌진이 붙어 싸우는 틱 (그 뒤 돌아간다) */
  cav: { hp: 1, charge: 32, back: 19, reach: 16, swing: 38, kill: [50, 50, 85] as readonly number[], engage: 120 },
  art: { hp: 2, reload: 360, v: 240, g: 4, angMin: 10, angMax: 80, angStart: 45, angTicks: 3, muzzle: 20, kill: [60, 45, 45] as readonly number[], r0: 14, rDiv: 30, lane: 1 },
  /** 줄: 한 줄 옮기는 틱 · 포탄 줄 차이별 % · 다른 줄을 쏠 때 줄 하나당 명중 −% (곱하기) */
  lane: { move: 24, shellPct: [100, 40, 0, 0] as readonly number[], shotPenalty: 30 },
  /** 보병 대형 (%, 곱하기): 모여 = 명중 125 · 포탄 130, 흩어져 = 명중 85 · 포탄 50 */
  form: { hit: [100, 125, 85] as readonly number[], shell: [100, 130, 50] as readonly number[] },
  /** 일제 사격: 명중 % · 그 장전 % */
  volley: { hitPct: 120, reloadPct: 150 },
  /** 🤖 자동(부관)이 조종하는 팀: 사격 · 장전 · 칼질 빠르기 % (간격 ×100/90) */
  autoSpeedPct: 90,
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
  /** 줄 (깊이 0~3, 0 = 화면 위) — 지금 서 있는 줄 (옮기는 중에는 떠난 줄) */
  lane: number;
  /** 가는 줄 (옮기는 중이 아니면 lane 과 같다) */
  to: number;
  /** 처음 자리 번호 (병종 안 순서 % 4) — 줄 = slot + 옮김 */
  slot: number;
  /** 기병: 적 보병에 막혀 붙어 싸운 틱 */
  eng: number;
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
  /** 떨어질 줄 */
  lane: number;
}

export type BattleEvent =
  /** lane = 쏜 병사 줄 · tl = 맞힐 적 줄 */
  | { k: 'shot'; team: 0 | 1; x: number; tx: number; hit: boolean; lane: number; tl: number }
  | { k: 'slash'; team: 0 | 1; x: number; hit: boolean; lane: number }
  | { k: 'fire'; team: 0 | 1; x: number }
  | { k: 'boom'; team: 0 | 1; x: number; r: number; lane: number }
  /** 일제 사격을 눌렀다 */
  | { k: 'volley'; team: 0 | 1 }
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
  /** [팀 0, 팀 1] 진영 — 진영 전투 특성(FACTION_BATTLE)을 쓴다. 없으면 특성 없음 */
  sides?: [Side, Side];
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
  /** 팀별 지난 틱 입력 (누른 순간 찾기) */
  prev: [number, number];
  /** 팀별 [보병, 기병] 줄 옮김 (−3~3) */
  off: [[number, number], [number, number]];
  /** 팀별 [보병, 기병] 줄 옮기기 남은 틱 · 그 옮기기 전체 틱 (그리기용) */
  lm: [[number, number], [number, number]];
  lmLen: [[number, number], [number, number]];
  /** 팀별 보병 대형 (FORM) */
  form: [number, number];
  /** 팀별 포탄 줄 */
  tgt: [number, number];
  /** 팀별 🤖 자동(부관) 켜짐 (지난 입력의 AUTO_BIT) */
  auto: [boolean, boolean];
  /** 팀별 이번 틱에 일제 사격을 눌렀다 */
  vol: [boolean, boolean];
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
        soldiers.push({ id: id++, team, type, x, home: x, lane: i % 4, to: i % 4, slot: i % 4, eng: 0, hp, cd: 0, st: ST.hold, alive: true });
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
    prev: [0, 0], off: [[0, 0], [0, 0]], lm: [[0, 0], [0, 0]], lmLen: [[0, 0], [0, 0]], form: [FORM.normal, FORM.normal],
    tgt: [BTL.art.lane, BTL.art.lane], auto: [false, false], vol: [false, false],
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

/** 줄 n 을 0~3 에 가둔다 */
const clampLane = (n: number) => Math.max(0, Math.min(3, n));

/** 병사가 설 줄 (대형 · 옮김을 따른다) */
export function laneFor(b: Battle, s: Soldier): number {
  if (s.type === ART) return s.slot;
  if (s.type === INF) {
    const base = b.form[s.team] === FORM.closed ? 1 + (s.slot & 1) : s.slot;
    return clampLane(base + b.off[s.team][0]);
  }
  return clampLane(s.slot + b.off[s.team][1]);
}

/** 팀 team 의 병종 k(0 보병 · 1 기병)를 새 줄로 옮기기 시작 (가장 먼 병사 기준 줄 하나당 BTL.lane.move 틱) */
function relane(b: Battle, team: 0 | 1, k: 0 | 1): void {
  let far = 0;
  for (const s of b.soldiers) {
    if (!s.alive || s.team !== team || s.type !== k) continue;
    s.to = laneFor(b, s);
    far = Math.max(far, Math.abs(s.to - s.lane));
  }
  b.lm[team][k] = far * BTL.lane.move;
  b.lmLen[team][k] = b.lm[team][k];
  if (far === 0) for (const s of b.soldiers) if (s.team === team && s.type === k) s.lane = s.to;
}

/** 줄을 옮기는 중인가 (보병 · 기병) */
const moving = (b: Battle, s: Soldier) => s.type !== ART && b.lm[s.team][s.type] > 0;

/** 팀 진영 특성 */
const trait = (b: Battle, team: 0 | 1) => (b.cfg.sides ? FACTION_BATTLE[b.cfg.sides[team]] : null);

/** 쏘기 · 장전 · 칼질 간격: 자동(부관)이 조종하는 팀은 ×100/90 */
const pace = (b: Battle, team: 0 | 1, cd: number) => (b.auto[team] ? Math.trunc((cd * 100) / BTL.autoSpeedPct) : cd);

/** 보병 s 가 적 o 를 맞힐 확률 (%) — 거리 · 숲 · 돌진 기병 · 줄 차이 · 대형 · 일제 사격 */
function shotPct(b: Battle, s: Soldier, o: Soldier, d: number, volley: boolean): number {
  const { hitMax, hitMin, range, vsCharge } = BTL.inf;
  let pct = hitMax - Math.trunc(((hitMax - hitMin) * Math.trunc(d / FP)) / range);
  if (b.cfg.terrain === 'forest') pct = Math.trunc((pct * BTL.forest.hitPct) / 100);
  if (o.type === CAV && o.st === ST.charge) pct += vsCharge;
  const dl = Math.abs(o.lane - s.lane);
  if (dl) pct = Math.trunc((pct * Math.max(0, 100 - BTL.lane.shotPenalty * dl)) / 100);
  pct = Math.trunc((pct * BTL.form.hit[b.form[s.team]]) / 100);
  if (volley) pct = Math.trunc((pct * BTL.volley.hitPct) / 100);
  return pct;
}

/** 보병이 쏠 적: 사거리 안에서 맞힐 확률이 가장 높은 적 (같으면 가까운 적 · 먼저 온 적). [적, 거리, 확률] */
function infTarget(b: Battle, s: Soldier, volley: boolean): [Soldier | null, number, number] {
  let best: Soldier | null = null;
  let bd = 0;
  let bp = -1;
  const rf = BTL.inf.range * FP;
  for (const o of b.soldiers) {
    if (!o.alive || o.team === s.team) continue;
    const d = Math.abs(o.x - s.x);
    if (d > rf) continue;
    const p = shotPct(b, s, o, d, volley);
    if (p > bp || (p === bp && d < bd)) {
      best = o;
      bd = d;
      bp = p;
    }
  }
  return [best, bd, bp];
}

/** 기병 칼이 닿는 적: 같은 줄의 가장 가까운 적, 또는 아무 줄의 포 (닿는 거리 안) */
function cavTarget(b: Battle, s: Soldier): Soldier | null {
  let best: Soldier | null = null;
  let bd = 0;
  const reach = BTL.cav.reach * FP;
  for (const o of b.soldiers) {
    if (!o.alive || o.team === s.team) continue;
    if (o.lane !== s.lane && o.type !== ART) continue;
    const d = Math.abs(o.x - s.x);
    if (d > reach) continue;
    if (best === null || d < bd) {
      best = o;
      bd = d;
    }
  }
  return best;
}

/** 돌진하는 기병 s 앞(진행 방향)의 같은 줄 적 보병 가운데 가장 가까운 자리 (FP), 없으면 null */
function laneInfFront(b: Battle, s: Soldier): number | null {
  const dir = dirOf(s.team);
  let best: number | null = null;
  for (const o of b.soldiers) {
    if (!o.alive || o.team === s.team || o.type !== INF || o.lane !== s.lane) continue;
    if ((o.x - s.x) * dir < 0) continue;
    if (best === null || (o.x - best) * dir < 0) best = o.x;
  }
  return best;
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
  b.ev.push({ k: 'boom', team: sh.team, x: px(sh.x), r, lane: sh.lane });
  const rf = r * FP;
  for (const o of b.soldiers) {
    if (!o.alive || o.team === sh.team) continue;
    if (Math.abs(o.x - sh.x) > rf) continue;
    // 떨어진 줄 100% · 옆 줄 40% · 그 밖 0, 보병은 대형 (모여 130% · 흩어져 50%)
    const lp = BTL.lane.shellPct[Math.abs(o.lane - sh.lane)];
    if (!lp) continue;
    let pct = Math.trunc((BTL.art.kill[o.type] * lp) / 100);
    if (o.type === INF) pct = Math.trunc((pct * BTL.form.shell[b.form[o.team]]) / 100);
    if (b.rng.chance(pct)) hurt(b, o, 1);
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

function teamInput(b: Battle, team: 0 | 1, raw: number): void {
  const bits = raw & BITS_MASK;
  const pressed = bits & ~b.prev[team];
  b.prev[team] = bits;
  b.auto[team] = (bits & AUTO_BIT) !== 0;
  const sel = (bits & SEL) === 3 ? INF : ((bits & SEL) as UnitType);
  b.sel[team] = sel;
  const go = (bits & GO) !== 0;
  // 대형 · 포탄 줄
  const fv = (bits >> FORM_SHIFT) & 3;
  if (fv && fv - 1 !== b.form[team]) {
    b.form[team] = fv - 1;
    relane(b, team, INF);
  }
  const tv = (bits >> TLANE_SHIFT) & 7;
  if (tv >= 1 && tv <= 4) b.tgt[team] = tv - 1;
  // 보병 · 기병 줄 옮기기 (누른 순간, 옮기는 중이 아닐 때 · 기병은 모두 제자리일 때)
  if ((sel === INF || sel === CAV) && pressed & (UP | DOWN) && (bits & (UP | DOWN)) !== (UP | DOWN)) {
    const k = sel as 0 | 1;
    const idle = b.lm[team][k] === 0 && (k === INF || b.soldiers.every((s) => !s.alive || s.team !== team || s.type !== CAV || s.st === ST.hold));
    const o = Math.max(-3, Math.min(3, b.off[team][k] + (pressed & UP ? -1 : 1)));
    if (idle && o !== b.off[team][k]) {
      b.off[team][k] = o;
      relane(b, team, k);
    }
  }
  // 보병 상태 · 기병 돌진 시작
  let charged = false;
  const infMove = b.lm[team][INF] > 0;
  const cavMove = b.lm[team][CAV] > 0;
  for (const s of b.soldiers) {
    if (!s.alive || s.team !== team) continue;
    if (s.type === INF) s.st = infMove ? ST.hold : sel === INF && go ? ST.walk : sel === INF && bits & BACK ? ST.back : ST.hold;
    else if (s.type === CAV && sel === CAV && go && s.st === ST.hold && !cavMove) {
      s.st = ST.charge;
      s.eng = 0;
      charged = true;
    }
  }
  if (charged) b.ev.push({ k: 'charge', team });
  b.vol[team] = (pressed & VOLLEY) !== 0;
  if (b.vol[team]) b.ev.push({ k: 'volley', team });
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
    const tr = trait(b, team);
    const reload = tr ? Math.trunc((BTL.art.reload * tr.artReloadPct) / 100) : BTL.art.reload;
    for (const s of b.soldiers) {
      if (!s.alive || s.team !== team || s.type !== ART || s.cd > 0) continue;
      const dir = dirOf(team);
      b.shells.push({
        team, x: s.x, y: BTL.art.muzzle * FP, x0: s.x, lane: b.tgt[team],
        vx: Math.trunc((v * cos1024(ang)) / 1024) * dir, vy: Math.trunc((v * sin1024(ang)) / 1024),
      });
      s.cd = pace(b, team, reload);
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

  // 줄 옮기기
  for (const team of [0, 1] as const) {
    for (const k of [INF, CAV] as const) {
      if (b.lm[team][k] <= 0) continue;
      if (--b.lm[team][k] === 0) for (const s of b.soldiers) if (s.team === team && s.type === k) s.lane = s.to;
    }
  }

  // 움직임
  for (const s of b.soldiers) {
    if (!s.alive) continue;
    const dir = dirOf(s.team);
    if (s.type === INF && (s.st === ST.walk || s.st === ST.back)) {
      const d = s.st === ST.walk ? dir : -dir;
      [s.x] = clampMove(b, s, s.x + stepLen(b, s, BTL.inf.speed, d), fronts[s.team], s.st === ST.back);
    } else if (s.type === CAV && s.st === ST.charge) {
      const tr = trait(b, s.team);
      const speed = tr ? Math.trunc((BTL.cav.charge * tr.cavChargePct) / 100) : BTL.cav.charge;
      let [nx, blocked] = clampMove(b, s, s.x + stepLen(b, s, speed, dir), null, true);
      // 같은 줄 적 보병에 막힌다 (붙어 싸우다 BTL.cav.engage 틱 뒤 돌아간다)
      const f = laneInfFront(b, s);
      let engaged = false;
      if (f !== null) {
        const stop = f - dir * BTL.gap * FP;
        if ((nx - stop) * dir > 0) {
          nx = (s.x - stop) * dir > 0 ? s.x : stop;
          engaged = true;
        }
      }
      s.x = nx;
      if (engaged && ++s.eng >= BTL.cav.engage) s.st = ST.ret;
      if (blocked && !engaged) s.st = ST.ret;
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
      const volley = b.vol[s.team] && s.st !== ST.back;
      if ((s.st !== ST.hold && !volley) || moving(b, s)) continue;
      const [o, , pct] = infTarget(b, s, volley);
      if (!o) continue;
      const hit = b.rng.chance(pct);
      b.ev.push({ k: 'shot', team: s.team, x: px(s.x), tx: px(o.x), hit, lane: s.lane, tl: o.lane });
      if (hit) hurt(b, o, 1);
      let cd = BTL.inf.reload + b.rng.int(0, 30);
      if (volley) cd = Math.trunc((cd * BTL.volley.reloadPct) / 100);
      s.cd = pace(b, s.team, cd);
    } else if (s.type === CAV) {
      if (moving(b, s)) continue;
      const o = cavTarget(b, s);
      if (!o) continue;
      const hit = b.rng.chance(BTL.cav.kill[o.type]);
      b.ev.push({ k: 'slash', team: s.team, x: px(s.x), hit, lane: s.lane });
      if (hit) hurt(b, o, o.type === ART ? 2 : 1);
      s.cd = pace(b, s.team, BTL.cav.swing);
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

// ---------------------------------------------------------------- AI · 화면 도우미 (규칙은 바꾸지 않는다)

/** 보병(k 0) · 기병(k 1) 병사 slot 이 옮김 off · 대형 form 일 때 설 줄 */
export function laneWith(slot: number, k: 0 | 1, off: number, form: number): number {
  const base = k === INF && form === FORM.closed ? 1 + (slot & 1) : slot;
  return clampLane(base + off);
}

/** 포탄이 쏜 자리에서 dist px 날아가 터질 때 반지름 (px) */
export function blastRadius(terrain: Terrain, distPx: number): number {
  let r = BTL.art.r0 + Math.trunc(distPx / BTL.art.rDiv);
  if (terrain === 'forest') r = Math.trunc((r * BTL.forest.blastPct) / 100);
  return r;
}

/** 날고 있는 포탄이 떨어질 자리 (FP) · 남은 틱 · 반지름 (px). 마당 밖이면 null */
export function shellFall(b: Battle, sh: Shell): { x: number; ticks: number; r: number } | null {
  let { x, y, vy } = sh;
  for (let i = 1; i < 2000; i++) {
    x += sh.vx;
    y += vy;
    vy -= BTL.art.g;
    if (x < 0 || x > BTL.fieldW * FP) return null;
    if (y <= groundAt(b.cfg.terrain, x)) return { x, ticks: i, r: blastRadius(b.cfg.terrain, Math.trunc(Math.abs(x - sh.x0) / FP)) };
  }
  return null;
}

/** 포탄을 줄 lane 에 떨어뜨리면 foes 가운데 몇이 맞을지 (쓰러뜨릴 확률 합, %) — 가장 많이 모인 줄 고르기용 */
export function laneScore(b: Battle, foes: Soldier[], lane: number): number {
  let n = 0;
  for (const o of foes) {
    const lp = BTL.lane.shellPct[Math.abs(o.lane - lane)];
    if (!lp) continue;
    let p = Math.trunc((BTL.art.kill[o.type] * lp) / 100);
    if (o.type === INF) p = (p * BTL.form.shell[b.form[o.team]]) / 100;
    n += Math.trunc(p);
  }
  return n;
}

/** foes 가 가장 많이 맞을 줄 (같으면 BTL.art.lane 에 가까운 줄) */
export function densestLane(b: Battle, foes: Soldier[]): number {
  let best = BTL.art.lane;
  let bs = laneScore(b, foes, best);
  for (const l of [0, 2, 3]) {
    const v = laneScore(b, foes, l);
    if (v > bs) {
      bs = v;
      best = l;
    }
  }
  return best;
}

function finish(b: Battle, winner: 0 | 1, why: BattleWhy): void {
  b.result = { winner, why, survivors: [aliveCount(b, 0), aliveCount(b, 1)], ticks: b.t };
}

/** 입력을 다 쓰기 전에 멈춘 전투 = 사람 팀(quitter) 후퇴 */
export function quitBattle(b: Battle, quitter: 0 | 1): void {
  if (!b.result) finish(b, (1 - quitter) as 0 | 1, 'retreat');
}
