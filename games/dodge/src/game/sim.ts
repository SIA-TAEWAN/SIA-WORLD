/**
 * 시아피구 경기 시뮬레이션 — 고정 틱(60Hz) 순수 TypeScript. 화면 · 통신 · 서버와 상관없이 상태(JSON) + 입력 → 다음 상태.
 *
 *   createMatch(setup)          → Match  (팀 둘, 씨앗, 사람이 조종하는 팀, AI 실력, 컷인 길이)
 *   step(m, pads)               → SimEvent[]  pads[팀] = 그 팀 사람의 조작 (null = 그 팀은 모두 AI)
 *
 * 좌표: x 0~1200 (가운데 선 600, 왼쪽 = 팀 0 내야, 오른쪽 = 팀 1 내야), y 0~360 (0 = 먼 쪽), z = 높이.
 * 팀 0 외야는 오른쪽 코트 바깥(뒤 · 위 · 아래 옆줄), 팀 1 외야는 왼쪽 코트 바깥.
 * 무작위는 모두 m.rng(경기) · m.airng(AI) — 같은 씨앗 + 같은 입력이면 같은 경기.
 * 대전은 방장 기기만 이 시뮬레이션을 돌리고 상대 기기는 상태를 받아 그린다 (net/pvp.ts).
 */
import { nextRand } from './rng.ts';
import {
  COURT, FREEZE_FULL, FREEZE_SHORT, HOLD_LIMIT, MATCH_TICKS, SPECIAL_WINDOW, STEP_TICKS,
  baseDamage, catchWindow, dashSpeed, maxHp, playerDef, throwSpeed, walkSpeed,
  type AiSkill, type ShotEffect, type ShotKind, type Special, type Stats, type TeamTrait,
} from './data.ts';
import { aiPad } from './ai.ts';

export interface Pad {
  dx: number;
  dy: number;
  throw: boolean;
  pass: boolean;
  /** 받기 (날아오는 공이 없으면 숙여 피하기) */
  catch: boolean;
  jump: boolean;
  /** 달리기 시작 (두 번 누르기 · 달리기 버튼) */
  run: boolean;
}
export const NO_PAD: Pad = { dx: 0, dy: 0, throw: false, pass: false, catch: false, jump: false, run: false };

export type PState = 'stand' | 'walk' | 'dash' | 'throw' | 'duck' | 'down' | 'skid' | 'out';

export interface PlayerStats { hits: number; catches: number; specials: number; outs: number; thrown: number }

export interface Player {
  i: number;
  team: 0 | 1;
  /** 0~2 내야, 3 외야 */
  slot: number;
  id: string;
  s: Stats;
  hp: number;
  max: number;
  x: number;
  y: number;
  z: number;
  vz: number;
  /** 밀려나는 속도 (맞음 · 받고 밀림) */
  kx: number;
  ky: number;
  face: 1 | -1;
  st: PState;
  /** 지금 상태가 된 뒤 틱 */
  t: number;
  /** 쓰러짐 · 밀림 · 던지기 · 숙이기가 끝나는 틱 수 */
  lock: number;
  /** 달리기 시작 뒤 틱 (-1 = 안 달림) */
  dashT: number;
  dashDir: 1 | -1;
  /** 가운데 선에 닿아 멈춘 뒤 틱 (그 안에 던져야 반칙이 아니다) */
  brake: number;
  /** 점프 시작 뒤 틱 (-1 = 땅) */
  jumpT: number;
  jumpDash: boolean;
  /** 받기 남은 틱 · 다시 받기까지 */
  catchT: number;
  catchCd: number;
  duckCd: number;
  /** 느려짐 남은 틱 */
  slow: number;
  /** 다음 던지기가 자동 필살 (상대 필살슛을 잡음) */
  counter: boolean;
  revived: boolean;
  outT: number;
  stats: PlayerStats;
}

export interface Flight {
  id: number;
  team: 0 | 1;
  thrower: number;
  target: number;
  sx: number; sy: number; sz: number;
  tx: number; ty: number;
  T: number;
  t: number;
  kind: ShotKind;
  effect: ShotEffect;
  special: Special | null;
  /** 'normal' 보통 · 'dash' 달리기 슛 · 'special' 필살 */
  shot: 'normal' | 'dash' | 'special';
  dmg: number;
  speed: number;
  /** 분신슛의 진짜 공 줄 (-1 · 0 · 1) */
  lane: number;
  /** 맞힌 선수 (질풍슛은 둘까지) */
  hit: number[];
  /** 길(u ≤ 1)을 다 날고 그냥 날아가는 중 */
  free: boolean;
}

export interface Ball {
  mode: 'held' | 'fly' | 'pass' | 'loose';
  owner: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** 맞으면 아픈 공 */
  live: boolean;
  fly: Flight | null;
  pass: { to: number; sx: number; sy: number; sz: number; T: number; t: number } | null;
  /** 공을 든 지 틱 */
  holdT: number;
  /** 공을 가진 차례 번호 (AI 가 새 차례를 알아본다) */
  poss: number;
}

export interface TeamSetup {
  /** 내야 3 + 외야 1 (마지막이 외야) */
  members: string[];
  trait?: TeamTrait;
  skill: AiSkill;
  name: string;
}
export interface MatchSetup {
  seed: number;
  teams: [TeamSetup, TeamSetup];
  /** 사람이 조종하는 팀 */
  human: [boolean, boolean];
  /** 필살슛 화면 멈춤 */
  cutin?: 'full' | 'short' | 'off';
  /** 한 판 길이 (틱, 기본 3분) */
  ticks?: number;
}

export interface AiMem {
  poss: number;
  plan: 'throw' | 'dash' | 'jumpdash' | 'pass' | '';
  wait: number;
  aimStep: number;
  seen: number;
  act: 'catch' | 'jump' | 'side' | 'none' | '';
  at: number;
  side: number;
  gx: number;
  gy: number;
  regoal: number;
  /** 상대가 공을 잡은 소유 번호 — 그때 한 번만 자리를 다시 고른다 */
  oppPoss: number;
}

export interface Match {
  tick: number;
  seed: number;
  rng: { r: number };
  airng: { r: number };
  p: Player[];
  ball: Ball;
  /** 남은 틱 */
  time: number;
  overtime: boolean;
  otTime: number;
  /** 시작 전 '준비' 남은 틱 */
  kick: number;
  /** 필살슛 화면 멈춤 남은 틱 · 컷인 정보 */
  freeze: number;
  cut: { p: number; name: string; color: string; len: number } | null;
  cutMode: 'full' | 'short' | 'off';
  ctrl: [number, number];
  human: [boolean, boolean];
  skill: [AiSkill, AiSkill];
  traits: [TeamTrait, TeamTrait];
  names: [string, string];
  flightId: number;
  ai: AiMem[];
  over: { winner: 0 | 1 | -1; why: 'ko' | 'time' | 'overtime' | 'draw' } | null;
  /** 마지막으로 경기를 끝낸 뒤 틱 (결과 연출) */
  overT: number;
}

export type SimEvent =
  | { k: 'whistle'; why: 'start' | 'end' | 'foul' | 'hold' }
  | { k: 'throw'; p: number; shot: 'normal' | 'dash' | 'special' }
  | { k: 'special'; p: number; name: string; color: string; jump: boolean }
  | { k: 'pass'; p: number; to: number }
  | { k: 'catch'; p: number; special: boolean }
  | { k: 'hit'; p: number; by: number; dmg: number; special: boolean; x: number; y: number }
  | { k: 'out'; p: number }
  | { k: 'revive'; p: number }
  | { k: 'glow'; p: number }
  | { k: 'step'; p: number }
  | { k: 'jump'; p: number }
  | { k: 'duck'; p: number }
  | { k: 'bounce'; x: number; y: number }
  | { k: 'quake'; x: number; y: number }
  | { k: 'pickup'; p: number }
  | { k: 'overtime' }
  | { k: 'end'; winner: 0 | 1 | -1 };

// ------------------------------------------------------------------ 자리 · 구역

/** 팀 t 의 앞쪽 방향 (상대 코트 쪽) */
export const dirOf = (t: 0 | 1): 1 | -1 => (t === 0 ? 1 : -1);
const INF = { y0: 12, y1: 348, back: 14, line: 10 };
/** 팀 t 내야의 x 범위 */
export function infieldX(t: 0 | 1): [number, number] {
  return t === 0 ? [INF.back, COURT.mid - INF.line] : [COURT.mid + INF.line, COURT.w - INF.back];
}
/** 외야 선수가 서는 띠 (상대 코트 바깥) */
const OUT_GAP = 22;
export function clampOutfield(t: 0 | 1, x: number, y: number): [number, number] {
  // 팀 0 외야 = 오른쪽 코트(600~1200) 바깥, 팀 1 = 왼쪽 코트(0~600) 바깥
  const [cx0, cx1] = t === 0 ? [COURT.mid, COURT.w] : [0, COURT.mid];
  const minX = t === 0 ? COURT.mid + 30 : COURT.wallX0 + 20;
  const maxX = t === 0 ? COURT.wallX1 - 20 : COURT.mid - 30;
  x = Math.max(minX, Math.min(maxX, x));
  y = Math.max(COURT.wallY0 + 14, Math.min(COURT.wallY1 - 10, y));
  const inside = x > cx0 - OUT_GAP && x < cx1 + OUT_GAP && y > -OUT_GAP && y < COURT.h + OUT_GAP;
  if (inside) {
    const back = t === 0 ? cx1 + OUT_GAP - x : x - (cx0 - OUT_GAP);
    const top = y + OUT_GAP;
    const bottom = COURT.h + OUT_GAP - y;
    const m = Math.min(back, top, bottom);
    if (m === back) x = t === 0 ? cx1 + OUT_GAP : cx0 - OUT_GAP;
    else if (m === top) y = -OUT_GAP;
    else y = COURT.h + OUT_GAP;
  }
  return [x, y];
}
/** 바닥의 한 점이 누구 구역인가: 내야(팀) 또는 외야(팀) */
export function areaOf(x: number, y: number): { team: 0 | 1; out: boolean } {
  const inCourt = x >= 0 && x <= COURT.w && y >= 0 && y <= COURT.h;
  if (inCourt) return { team: x < COURT.mid ? 0 : 1, out: false };
  return { team: x >= COURT.mid ? 0 : 1, out: true };
}

const START: [number, number][] = [[150, 90], [330, 180], [150, 270]];

function newPlayer(i: number, team: 0 | 1, slot: number, id: string): Player {
  const def = playerDef(id);
  const s = def.stats;
  let x: number;
  let y: number;
  if (slot < 3) {
    [x, y] = START[slot];
    if (team === 1) x = COURT.w - x;
  } else {
    [x, y] = team === 0 ? [COURT.w + 50, 180] : [-50, 180];
  }
  return {
    i, team, slot, id, s, hp: maxHp(s), max: maxHp(s), x, y, z: 0, vz: 0, kx: 0, ky: 0,
    face: slot < 3 ? dirOf(team) : (-dirOf(team) as 1 | -1), st: 'stand', t: 0, lock: 0,
    dashT: -1, dashDir: dirOf(team), brake: 0, jumpT: -1, jumpDash: false,
    catchT: 0, catchCd: 0, duckCd: 0, slow: 0, counter: false, revived: false, outT: 0,
    stats: { hits: 0, catches: 0, specials: 0, outs: 0, thrown: 0 },
  };
}

const emptyMem = (): AiMem => ({ poss: -1, plan: '', wait: 0, aimStep: 0, seen: -1, act: '', at: 0, side: 0, gx: 0, gy: 0, regoal: 0, oppPoss: -1 });

export function createMatch(setup: MatchSetup): Match {
  const p: Player[] = [];
  for (const t of [0, 1] as const) {
    const mem = setup.teams[t].members;
    for (let s = 0; s < 4; s++) p.push(newPlayer(t * 4 + s, t, s, mem[s] ?? 'tiger'));
  }
  const m: Match = {
    tick: 0, seed: setup.seed >>> 0, rng: { r: setup.seed | 0 }, airng: { r: (setup.seed ^ 0x5bd1e995) | 0 },
    p,
    ball: { mode: 'held', owner: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, live: false, fly: null, pass: null, holdT: 0, poss: 0 },
    time: setup.ticks ?? MATCH_TICKS, overtime: false, otTime: 0, kick: 100, freeze: 0, cut: null, cutMode: setup.cutin ?? 'full',
    ctrl: [1, 5], human: setup.human, skill: [setup.teams[0].skill, setup.teams[1].skill],
    traits: [setup.teams[0].trait ?? 'none', setup.teams[1].trait ?? 'none'], names: [setup.teams[0].name, setup.teams[1].name],
    flightId: 0, ai: p.map(emptyMem), over: null, overT: 0,
  };
  // 첫 공: 씨앗으로 정한 팀의 가운데 내야 선수
  const first = nextRand(m.rng) < 0.5 ? 1 : 5;
  giveBall(m, first);
  return m;
}

// ------------------------------------------------------------------ 작은 도구

const alive = (q: Player) => q.st !== 'out';
const grounded = (q: Player) => q.jumpT < 0;
/** 맞을 수 있는 내야 선수인가 (쓰러진 동안 · 밀리는 동안은 무적) */
const hittable = (q: Player) => q.slot < 3 && q.st !== 'out' && q.st !== 'down';
const canAct = (q: Player) => q.st !== 'out' && q.st !== 'down' && q.st !== 'skid';
const dist = (ax: number, ay: number, bx: number, by: number) => Math.sqrt((ax - bx) ** 2 + (ay - by) ** 2);
/** 받기 여유: 필살슛은 1/2.5, 여의봉슛은 더 짧다 */
function windowFor(q: Player, f: Flight | null): number {
  let w = catchWindow(q.s);
  if (f?.special) w = Math.max(4, Math.round(w / 2.5));
  if (f?.kind === 'pulse') w = Math.max(3, Math.round(w * 0.7));
  if (f?.kind === 'cannon' && f.special) w = Math.max(3, w - 1);
  return w;
}
export const catchWindowOf = windowFor;

function setSt(q: Player, st: PState, lock = 0) {
  if (q.st !== st) q.t = 0;
  q.st = st;
  q.lock = lock;
}

export function giveBall(m: Match, i: number) {
  const b = m.ball;
  const q = m.p[i];
  b.mode = 'held';
  b.owner = i;
  b.live = false;
  b.fly = null;
  b.pass = null;
  b.holdT = 0;
  b.poss++;
  b.vx = b.vy = b.vz = 0;
  b.x = q.x;
  b.y = q.y;
  b.z = q.z + 40;
}

/** 팀 t 의 살아 있는 내야 선수 */
const infield = (m: Match, t: 0 | 1) => m.p.filter((q) => q.team === t && q.slot < 3 && alive(q));

/** (x,y) 에서 가장 가까운 팀 t 내야 선수 (없으면 외야) */
function nearestOf(m: Match, t: 0 | 1, x: number, y: number): Player {
  const list = infield(m, t);
  const pool = list.length ? list : m.p.filter((q) => q.team === t && q.slot === 3);
  let best = pool[0];
  let bd = Infinity;
  for (const q of pool) {
    const d = dist(q.x, q.y, x, y);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

/** 공을 상대에게 넘긴다 (반칙 · 시간 끌기) */
function turnover(m: Match, from: 0 | 1, ev: SimEvent[], why: 'foul' | 'hold') {
  const holder = m.p[m.ball.owner];
  const to = nearestOf(m, (1 - from) as 0 | 1, holder?.x ?? COURT.mid, holder?.y ?? 180);
  giveBall(m, to.i);
  ev.push({ k: 'whistle', why });
}

// ------------------------------------------------------------------ 한 틱

export function step(m: Match, pads: [Pad | null, Pad | null]): SimEvent[] {
  const ev: SimEvent[] = [];
  m.tick++;
  if (m.over) {
    m.overT++;
    tickPlayers(m, [NO_PAD, NO_PAD, NO_PAD, NO_PAD, NO_PAD, NO_PAD, NO_PAD, NO_PAD], ev, true);
    tickBall(m, ev);
    return ev;
  }
  if (m.freeze > 0) {
    m.freeze--;
    if (m.freeze === 0) m.cut = null;
    return ev;
  }
  if (m.kick > 0) {
    m.kick--;
    holdBall(m);
    if (m.kick === 0) ev.push({ k: 'whistle', why: 'start' });
    return ev;
  }
  chooseCtrl(m);
  const input: Pad[] = m.p.map((q) => {
    if (m.human[q.team] && m.ctrl[q.team] === q.i) return pads[q.team] ?? NO_PAD;
    return aiPad(m, q);
  });
  tickPlayers(m, input, ev, false);
  tickBall(m, ev);
  tickTraits(m, ev);
  tickClock(m, ev);
  return ev;
}

/** 내가 조종할 선수: 공을 가진 선수 → 날아오는 공의 목표 → 떨어진 공에 가장 가까운 선수 → 지금 선수 */
function chooseCtrl(m: Match) {
  const b = m.ball;
  for (const t of [0, 1] as const) {
    const cur = m.p[m.ctrl[t]];
    let next = cur;
    if (b.mode === 'held' && m.p[b.owner].team === t) next = m.p[b.owner];
    else if (b.mode === 'pass' && b.pass && m.p[b.pass.to].team === t) next = m.p[b.pass.to];
    else if (b.mode === 'fly' && b.fly && b.fly.team !== t) {
      const tg = m.p[b.fly.target];
      if (tg && tg.team === t && hittable(tg)) next = tg;
    } else if (b.mode === 'loose') {
      const a = areaOf(b.x, b.y);
      if (a.team === t) {
        const pool = m.p.filter((q) => q.team === t && canAct(q) && (a.out ? q.slot === 3 : q.slot < 3));
        let bd = Infinity;
        for (const q of pool) {
          const d = dist(q.x, q.y, b.x, b.y);
          if (d < bd) { bd = d; next = q; }
        }
      }
    }
    // 외야 선수는 공을 가졌을 때만, 탈락한 선수는 넘긴다
    if (!alive(next) || (next.slot === 3 && !(b.mode === 'held' && b.owner === next.i) && !(b.mode === 'pass' && b.pass?.to === next.i) && !(b.mode === 'loose' && areaOf(b.x, b.y).out))) {
      const list = infield(m, t);
      if (list.length) next = list.reduce((a, q) => (dist(q.x, q.y, b.x, b.y) < dist(a.x, a.y, b.x, b.y) ? q : a));
    }
    m.ctrl[t] = next.i;
  }
}

function tickPlayers(m: Match, input: Pad[], ev: SimEvent[], ending: boolean) {
  const b = m.ball;
  for (const q of m.p) {
    const pad = input[q.i];
    q.t++;
    if (q.catchT > 0) {
      q.catchT--;
      if (q.catchT === 0) q.catchCd = 14;
    } else if (q.catchCd > 0) q.catchCd--;
    if (q.duckCd > 0) q.duckCd--;
    if (q.slow > 0) q.slow--;

    if (q.st === 'out') {
      q.outT++;
      // 코트 밖으로 걸어 나간다
      if (q.outT > 40) q.y += q.y < 180 ? -2 : 2;
      continue;
    }
    // 공중 (점프 · 맞아서 튐)
    if (q.z > 0 || q.vz !== 0) {
      q.z += q.vz;
      q.vz -= 0.42;
      if (q.jumpT >= 0) q.jumpT++;
      if (q.z <= 0) {
        q.z = 0;
        q.vz = 0;
        q.jumpT = -1;
        q.jumpDash = false;
        if (q.st === 'dash') { q.dashT = -1; setSt(q, 'stand'); }
      }
    }
    if (q.lock > 0) {
      q.lock--;
      if (q.lock === 0 && (q.st === 'down' || q.st === 'skid' || q.st === 'throw' || q.st === 'duck')) setSt(q, 'stand');
    }
    // 밀려남
    if (q.kx !== 0 || q.ky !== 0) {
      q.x += q.kx;
      q.y += q.ky;
      q.kx *= 0.86;
      q.ky *= 0.86;
      if (Math.abs(q.kx) < 0.1) q.kx = 0;
      if (Math.abs(q.ky) < 0.1) q.ky = 0;
    }
    if (ending || !canAct(q) || q.st === 'throw') {
      clampPos(q);
      continue;
    }
    const holding = b.mode === 'held' && b.owner === q.i;
    const spdMul = q.slow > 0 ? 0.6 : 1;
    const walk = walkSpeed(q.s) * spdMul;

    // 달리기 시작
    if (pad.run && q.dashT < 0 && grounded(q) && q.st !== 'duck') {
      q.dashT = 0;
      q.brake = 0;
      q.dashDir = pad.dx !== 0 ? (pad.dx > 0 ? 1 : -1) : q.face;
      q.face = q.dashDir;
      setSt(q, 'dash');
    }
    if (q.dashT >= 0) {
      // 반대로 누르면 멈춘다
      if (pad.dx !== 0 && Math.sign(pad.dx) !== q.dashDir && grounded(q)) {
        q.dashT = -1;
        setSt(q, 'stand');
      } else {
        q.dashT++;
        if (q.brake === 0) q.x += q.dashDir * dashSpeed(q.s) * spdMul;
        q.y += pad.dy * walk * 0.5;
        if (grounded(q) && q.dashT % STEP_TICKS === 0) ev.push({ k: 'step', p: q.i });
        if (holding && q.slot < 3) {
          const def = playerDef(q.id);
          const at = def.step * STEP_TICKS;
          if (grounded(q) && q.dashT === at - SPECIAL_WINDOW) ev.push({ k: 'glow', p: q.i });
        }
      }
    } else if (q.st !== 'duck') {
      const vx = pad.dx * walk;
      const vy = pad.dy * walk * 0.8;
      q.x += vx;
      q.y += vy;
      if (pad.dx !== 0) q.face = pad.dx > 0 ? 1 : -1;
      if (grounded(q)) setSt(q, vx !== 0 || vy !== 0 ? 'walk' : 'stand');
    }
    // 내야: 가운데 선 — 달리다 닿으면 멈칫, 공을 들고 그대로 있으면 반칙
    if (q.slot < 3) {
      const [x0, x1] = infieldX(q.team);
      const lineX = q.team === 0 ? x1 : x0;
      const atLine = q.team === 0 ? q.x >= lineX : q.x <= lineX;
      if (atLine && q.dashT >= 0) {
        q.brake++;
        if (holding && q.brake > 10) {
          q.dashT = -1;
          setSt(q, 'stand');
          turnover(m, q.team, ev, 'foul');
          clampPos(q);
          continue;
        }
        if (!holding) { q.dashT = -1; setSt(q, 'stand'); }
      }
    }
    // 점프
    if (pad.jump && grounded(q) && q.st !== 'duck') {
      q.vz = 7.2;
      q.z = 0.01;
      q.jumpT = 0;
      q.jumpDash = q.dashT >= 0;
      ev.push({ k: 'jump', p: q.i });
    }
    // 던지기 · 패스
    if (holding && pad.throw) doThrow(m, q, pad, ev);
    else if (holding && pad.pass) doPass(m, q, pad, ev);
    else if (!holding && pad.catch) {
      const f = b.fly;
      const incoming = b.mode === 'fly' && f && f.team !== q.team && b.live;
      if (incoming && q.slot < 3) {
        if (q.catchT === 0 && q.catchCd === 0) {
          q.catchT = windowFor(q, f);
          // 받을 때는 공 쪽을 본다
          q.face = b.x >= q.x ? 1 : -1;
        }
      } else if (q.duckCd === 0 && grounded(q) && q.slot < 3) {
        q.dashT = -1;
        setSt(q, 'duck', 24);
        q.duckCd = 70;
        ev.push({ k: 'duck', p: q.i });
      }
    }
    // 공을 들지 않았으면 공 쪽을 본다 (움직이지 않을 때)
    if (!holding && pad.dx === 0 && q.dashT < 0 && q.st !== 'duck') {
      const fx = b.x - q.x;
      if (Math.abs(fx) > 20) q.face = fx > 0 ? 1 : -1;
    }
    clampPos(q);
  }
  // 떨어진 공 줍기
  if (b.mode === 'loose' && b.z < 26) {
    const a = areaOf(b.x, b.y);
    let best: Player | null = null;
    let bd = 30;
    for (const q of m.p) {
      if (q.team !== a.team || !canAct(q) || q.st === 'throw') continue;
      if (a.out !== (q.slot === 3)) continue;
      const d = dist(q.x, q.y, b.x, b.y);
      if (d < bd) { bd = d; best = q; }
    }
    if (best && !ending) {
      giveBall(m, best.i);
      ev.push({ k: 'pickup', p: best.i });
    }
  }
}

/** 이 선수가 설 수 있는 자리로 (내야 = 자기 코트, 외야 = 상대 코트 바깥 띠) */
export function zoneClamp(q: Player, x: number, y: number): [number, number] {
  if (q.slot < 3) {
    const [x0, x1] = infieldX(q.team);
    return [Math.max(x0, Math.min(x1, x)), Math.max(INF.y0, Math.min(INF.y1, y))];
  }
  return clampOutfield(q.team, x, y);
}

function clampPos(q: Player) {
  if (q.st === 'out') return;
  [q.x, q.y] = zoneClamp(q, q.x, q.y);
}

// ------------------------------------------------------------------ 던지기

/** 던질 상대: 바라보는 쪽 가장 가까운 상대 (방향을 누르면 그쪽 우선). 추적슛은 체력이 가장 적은 상대 */
export function pickTarget(m: Match, q: Player, dy: number, weakest = false): Player | null {
  const opp = m.p.filter((o) => o.team !== q.team && o.slot < 3 && alive(o));
  if (!opp.length) return null;
  if (weakest) return opp.reduce((a, o) => (o.hp < a.hp ? o : a));
  let best = opp[0];
  let bs = Infinity;
  for (const o of opp) {
    let s = dist(q.x, q.y, o.x, o.y);
    if (dy !== 0 && (o.y - q.y) * dy < -20) s += 400;
    if (dy !== 0 && (o.y - q.y) * dy > 20) s -= 120;
    if (o.st === 'down') s += 150;
    if (s < bs) { bs = s; best = o; }
  }
  return best;
}

/** 지금 던지면 필살인가: 'step' 걸음 필살 · 'jump' 점프 필살 · null */
export function specialNow(q: Player): 'step' | 'jump' | null {
  if (q.slot === 3) return null;
  if (q.counter) return 'step';
  const def = playerDef(q.id);
  if (q.jumpT >= 0 && q.jumpDash) {
    const apex = Math.round(7.2 / 0.42);
    if (Math.abs(q.jumpT - apex) <= SPECIAL_WINDOW - 1) return 'jump';
    return null;
  }
  if (q.dashT >= 0 && grounded(q)) {
    if (Math.abs(q.dashT - def.step * STEP_TICKS) <= SPECIAL_WINDOW) return 'step';
  }
  return null;
}

function doThrow(m: Match, q: Player, pad: Pad, ev: SimEvent[]) {
  const sp = specialNow(q);
  const def = playerDef(q.id);
  const special = sp ? (sp === 'jump' ? def.jumpShot : def.stepShot) : null;
  const tgt = pickTarget(m, q, pad.dy, special?.kind === 'homing');
  if (!tgt) return;
  const running = q.dashT >= 0 || q.jumpDash;
  const shot: Flight['shot'] = special ? 'special' : running ? 'dash' : 'normal';
  const fast = m.traits[q.team] === 'fastball' ? 1.15 : 1;
  let speed = throwSpeed(q.s) * fast * (special ? 1.3 * special.speed : running ? 1.2 : 1);
  const dmg = Math.round(baseDamage(q.s) * (special ? 2.1 * special.power : running ? 1.35 : 1));
  const kind: ShotKind = special ? special.kind : 'straight';
  const sx = q.x + q.face * 18;
  const sy = q.y;
  const sz = q.z + 36;
  const d = dist(sx, sy, tgt.x, tgt.y);
  let T = Math.max(10, d / speed);
  if (kind === 'float') T *= 1.7;
  if (kind === 'lob' || kind === 'drop') T *= 1.35;
  if (kind === 'orbit') T *= 1.7;
  if (kind === 'skip' || kind === 'crawl' || kind === 'spiral' || kind === 'kink2') T *= 1.15;
  if (kind === 'cannon') speed *= 0.9;
  const lane = kind === 'decoy' ? Math.floor(nextRand(m.rng) * 3) - 1 : 0;
  m.flightId++;
  const b = m.ball;
  b.mode = 'fly';
  b.live = true;
  b.owner = -1;
  b.pass = null;
  b.fly = {
    id: m.flightId, team: q.team, thrower: q.i, target: tgt.i, sx, sy, sz, tx: tgt.x, ty: tgt.y,
    T: Math.round(T), t: 0, kind, effect: special ? special.effect : 'none', special, shot, dmg, speed, lane, hit: [], free: false,
  };
  b.x = sx;
  b.y = sy;
  b.z = sz;
  q.counter = false;
  q.stats.thrown++;
  q.dashT = -1;
  setSt(q, 'throw', 12);
  ev.push({ k: 'throw', p: q.i, shot });
  if (special) {
    q.stats.specials++;
    const len = m.cutMode === 'full' ? FREEZE_FULL : m.cutMode === 'short' ? FREEZE_SHORT : 0;
    ev.push({ k: 'special', p: q.i, name: special.name, color: special.color, jump: sp === 'jump' });
    if (len > 0) {
      m.freeze = len;
      m.cut = { p: q.i, name: special.name, color: special.color, len };
    }
  }
}

function doPass(m: Match, q: Player, pad: Pad, ev: SimEvent[]) {
  const mates = m.p.filter((o) => o.team === q.team && o.i !== q.i && alive(o) && o.st !== 'down');
  if (!mates.length) return;
  let to: Player;
  if (q.slot === 3) {
    // 외야 → 가장 가까운 내야 (방향을 누르면 그쪽)
    to = mates.filter((o) => o.slot < 3).reduce((a, o) => {
      const sa = dist(q.x, q.y, a.x, a.y) - (pad.dy !== 0 && (a.y - q.y) * pad.dy > 0 ? 200 : 0);
      const so = dist(q.x, q.y, o.x, o.y) - (pad.dy !== 0 && (o.y - q.y) * pad.dy > 0 ? 200 : 0);
      return so < sa ? o : a;
    }, mates.find((o) => o.slot < 3) ?? mates[0]);
  } else if (pad.dy !== 0) {
    const inner = mates.filter((o) => o.slot < 3 && (o.y - q.y) * pad.dy > 10);
    to = inner.length ? inner.reduce((a, o) => (Math.abs(o.y - q.y) < Math.abs(a.y - q.y) ? o : a)) : (mates.find((o) => o.slot === 3) ?? mates[0]);
  } else {
    to = mates.find((o) => o.slot === 3) ?? mates[0];
  }
  const b = m.ball;
  const d = dist(q.x, q.y, to.x, to.y);
  b.mode = 'pass';
  b.live = false;
  b.owner = -1;
  b.fly = null;
  b.pass = { to: to.i, sx: q.x + q.face * 14, sy: q.y, sz: q.z + 38, T: Math.max(16, Math.round(d / 13)), t: 0 };
  q.dashT = -1;
  setSt(q, 'throw', 8);
  ev.push({ k: 'pass', p: q.i, to: to.i });
}

// ------------------------------------------------------------------ 공

function holdBall(m: Match) {
  const b = m.ball;
  if (b.mode !== 'held') return;
  const q = m.p[b.owner];
  b.x = q.x + q.face * 14;
  b.y = q.y + 1;
  b.z = q.z + (q.st === 'duck' ? 22 : 40);
}

/** 길을 따라 나는 공의 자리 (u = 0~1) — 그림도 같은 함수로 분신 · 꼬리를 그린다 */
export function flightPos(f: Flight, u: number, lane = f.lane): [number, number, number] {
  const dx = f.tx - f.sx;
  const dy = f.ty - f.sy;
  const len = Math.max(1, Math.sqrt(dx * dx + dy * dy));
  const nx = -dy / len;
  const ny = dx / len;
  const lerp = (a: number, c: number, k: number) => a + (c - a) * k;
  let w = u;
  if (f.kind === 'float') w = u < 0.6 ? u * 0.4167 : 0.25 + (u - 0.6) * 1.875;
  let x = lerp(f.sx, f.tx, w);
  let y = lerp(f.sy, f.ty, w);
  let z = lerp(f.sz, 30, u);
  let off = 0;
  switch (f.kind) {
    case 'zigzag': {
      const k = (u * 4) % 2;
      off = 60 * (k < 1 ? 1 - Math.abs(k * 2 - 1) : -(1 - Math.abs((k - 1) * 2 - 1)));
      break;
    }
    case 'wave': off = 75 * Math.sin(u * Math.PI * 2); break;
    case 'decoy': off = lane * 60 * Math.sin(Math.PI * u); break;
    case 'spiral': off = 50 * (1 - u) * Math.sin(u * Math.PI * 6); z += 26 * (1 - u) * Math.cos(u * Math.PI * 6); break;
    case 'lob': z += 210 * 4 * u * (1 - u); break;
    case 'skip': z = 6 + 72 * Math.abs(Math.sin(u * Math.PI * 3)) * (1 - u * 0.4); break;
    case 'crawl': z = u < 0.78 ? 5 : 5 + 38 * ((u - 0.78) / 0.22); break;
    case 'drop': {
      if (u < 0.62) {
        const v = u / 0.62;
        x = lerp(f.sx, f.tx, v);
        y = lerp(f.sy, f.ty, v);
        z = f.sz + (240 - f.sz) * (1 - (1 - v) * (1 - v));
      } else {
        const v = (u - 0.62) / 0.38;
        x = f.tx;
        y = f.ty;
        z = 240 - 232 * v * v;
      }
      break;
    }
    case 'orbit': {
      const R0 = 95;
      const ux = dx / len;
      const uy = dy / len;
      if (u < 0.42) {
        const v = u / 0.42;
        x = lerp(f.sx, f.tx - ux * R0, v);
        y = lerp(f.sy, f.ty - uy * R0, v);
      } else {
        const v = (u - 0.42) / 0.58;
        const th = v * Math.PI * 2;
        const R = R0 * (1 - v);
        const c = Math.cos(th);
        const s = Math.sin(th);
        x = f.tx + (-ux * c + uy * s) * R;
        y = f.ty + (-uy * c - ux * s) * R * 0.8;
      }
      z = 32;
      break;
    }
    case 'kink': {
      const cx = (f.sx + f.tx) / 2 + nx * 150;
      const cy = (f.sy + f.ty) / 2 + ny * 150 * 0.6;
      if (u < 0.5) { x = lerp(f.sx, cx, u * 2); y = lerp(f.sy, cy, u * 2); } else { x = lerp(cx, f.tx, u * 2 - 1); y = lerp(cy, f.ty, u * 2 - 1); }
      break;
    }
    case 'kink2': {
      const c1x = f.sx + dx * 0.33 + nx * 110;
      const c1y = f.sy + dy * 0.33 + ny * 110 * 0.6;
      const c2x = f.sx + dx * 0.66 - nx * 110;
      const c2y = f.sy + dy * 0.66 - ny * 110 * 0.6;
      if (u < 1 / 3) { x = lerp(f.sx, c1x, u * 3); y = lerp(f.sy, c1y, u * 3); } else if (u < 2 / 3) { x = lerp(c1x, c2x, u * 3 - 1); y = lerp(c1y, c2y, u * 3 - 1); } else { x = lerp(c2x, f.tx, u * 3 - 2); y = lerp(c2y, f.ty, u * 3 - 2); }
      break;
    }
    default: break;
  }
  x += nx * off;
  y += ny * off * 0.6;
  return [x, y, z];
}

/** 공이 지금 보이는가 (번개 발톱슛은 가운데서 사라진다) */
export function ballVisible(b: Ball): boolean {
  const f = b.fly;
  if (b.mode !== 'fly' || !f || f.free || f.kind !== 'blink') return true;
  const u = f.t / f.T;
  return u < 0.3 || u > 0.72;
}

function tickBall(m: Match, ev: SimEvent[]) {
  const b = m.ball;
  if (b.mode === 'held') {
    holdBall(m);
    if (!m.over) {
      b.holdT++;
      if (b.holdT >= HOLD_LIMIT) turnover(m, m.p[b.owner].team, ev, 'hold');
    }
    return;
  }
  if (b.mode === 'pass' && b.pass) {
    const ps = b.pass;
    ps.t++;
    const to = m.p[ps.to];
    const u = Math.min(1, ps.t / ps.T);
    b.x = ps.sx + (to.x - ps.sx) * u;
    b.y = ps.sy + (to.y - ps.sy) * u;
    b.z = ps.sz + (to.z + 40 - ps.sz) * u + 90 * 4 * u * (1 - u);
    if (u >= 1) {
      if (canAct(to)) giveBall(m, to.i);
      else loose(b, 0, 0, 2);
    }
    return;
  }
  if (b.mode === 'fly' && b.fly) {
    flyStep(m, b, b.fly, ev);
    return;
  }
  // 떨어진 공
  if (b.mode === 'loose') physics(b, ev);
}

function loose(b: Ball, vx: number, vy: number, vz: number) {
  b.mode = 'loose';
  b.live = false;
  b.fly = null;
  b.pass = null;
  b.owner = -1;
  b.vx = vx;
  b.vy = vy;
  b.vz = vz;
}

function physics(b: Ball, ev: SimEvent[]) {
  b.x += b.vx;
  b.y += b.vy;
  b.z += b.vz;
  b.vz -= 0.45;
  if (b.z <= 0) {
    b.z = 0;
    if (b.vz < -1.5) ev.push({ k: 'bounce', x: b.x, y: b.y });
    b.vz = -b.vz * 0.45;
    if (b.vz < 1) b.vz = 0;
    b.vx *= 0.82;
    b.vy *= 0.82;
  }
  if (b.z === 0) {
    b.vx *= 0.965;
    b.vy *= 0.965;
  }
  if (b.x < COURT.wallX0) { b.x = COURT.wallX0; b.vx = Math.abs(b.vx) * 0.6; }
  if (b.x > COURT.wallX1) { b.x = COURT.wallX1; b.vx = -Math.abs(b.vx) * 0.6; }
  if (b.y < COURT.wallY0) { b.y = COURT.wallY0; b.vy = Math.abs(b.vy) * 0.6; }
  if (b.y > COURT.wallY1) { b.y = COURT.wallY1; b.vy = -Math.abs(b.vy) * 0.6; }
  // 한가운데 선 위에 멈추면 한쪽으로 굴린다
  if (Math.abs(b.vx) < 0.2 && Math.abs(b.y - 180) < 200 && Math.abs(b.x - COURT.mid) < 4) b.vx = b.x < COURT.mid ? -0.6 : 0.6;
}

function flyStep(m: Match, b: Ball, f: Flight, ev: SimEvent[]) {
  f.t++;
  const px = b.x;
  const py = b.y;
  const pz = b.z;
  if (f.kind === 'homing' && !f.free) {
    const tg = m.p[f.target];
    const dx = tg.x - b.x;
    const dy = tg.y - b.y;
    const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    if (f.t === 1) { b.vx = (dx / d) * f.speed; b.vy = (dy / d) * f.speed; }
    // 천천히 꺾여 따라간다 (보고 피할 수 있게)
    b.vx += ((dx / d) * f.speed - b.vx) * 0.07;
    b.vy += ((dy / d) * f.speed - b.vy) * 0.07;
    b.x += b.vx;
    b.y += b.vy;
    b.z += (32 - b.z) * 0.1;
    if (f.t > f.T * 2 || !alive(tg)) { f.free = true; b.vz = 0; }
  } else if (!f.free) {
    const u = f.t / f.T;
    if (u <= 1) {
      [b.x, b.y, b.z] = flightPos(f, u);
    } else {
      f.free = true;
      b.vx = b.x - px;
      b.vy = b.y - py;
      b.vz = b.z - pz;
      if (f.kind === 'drop') { b.vx = 0; b.vy = 0; }
    }
  }
  if (f.free) {
    b.x += b.vx;
    b.y += b.vy;
    b.z += b.vz;
    b.vz -= 0.18;
  }
  // 맞힘 · 받기
  const hitR = f.kind === 'cannon' ? 30 : 22;
  for (const q of m.p) {
    if (q.team === f.team || !hittable(q) || f.hit.includes(q.i)) continue;
    const dx = b.x - q.x;
    const dy = b.y - q.y;
    if (Math.abs(dx) > hitR || Math.abs(dy) > hitR * 0.75) continue;
    const h = q.st === 'duck' ? 24 : 58;
    if (b.z < q.z - 4 || b.z > q.z + h) continue;
    contact(m, b, f, q, ev);
    if (b.mode !== 'fly') return;
  }
  // 땅에 닿음 → 죽은 공 (땅울림 · 엉덩방아는 충격파)
  if (b.z <= 0) {
    b.z = 0;
    if (f.effect === 'quake') shock(m, f, b.x, b.y, ev, -1);
    const vx = f.free ? b.vx * 0.5 : (b.x - px) * 0.5;
    const vy = f.free ? b.vy * 0.5 : (b.y - py) * 0.5;
    ev.push({ k: 'bounce', x: b.x, y: b.y });
    loose(b, vx, vy, 3);
    return;
  }
  // 벽
  if (b.x < COURT.wallX0 || b.x > COURT.wallX1 || b.y < COURT.wallY0 || b.y > COURT.wallY1 || f.t > 400) {
    const vx = -(b.x - px) * 0.35;
    const vy = -(b.y - py) * 0.35;
    b.x = Math.max(COURT.wallX0, Math.min(COURT.wallX1, b.x));
    b.y = Math.max(COURT.wallY0, Math.min(COURT.wallY1, b.y));
    loose(b, vx, vy, 1);
  }
}

function contact(m: Match, b: Ball, f: Flight, q: Player, ev: SimEvent[]) {
  const dirX = Math.sign(b.x - (m.p[f.thrower]?.x ?? b.x)) || dirOf(f.team);
  if (q.catchT > 0) {
    // 받았다
    q.catchT = 0;
    q.catchCd = 0;
    q.stats.catches++;
    const sp = f.shot === 'special';
    if (sp) {
      q.counter = true;
      q.kx = dirX * (f.kind === 'cannon' ? 9 : 6);
      q.dashT = -1;
      setSt(q, 'skid', 16);
    }
    if (f.kind === 'cannon') {
      // 대포 · 쇠뿔: 받아도 조금 아프다
      q.hp = Math.max(1, q.hp - Math.round(f.dmg * 0.15));
    }
    giveBall(m, q.i);
    ev.push({ k: 'catch', p: q.i, special: sp });
    return;
  }
  hit(m, f, q, f.dmg, dirX, ev, true);
  if (m.over) { loose(b, -dirX * 2, 0, 5); return; }
  if (f.effect === 'blast') shock(m, f, q.x, q.y, ev, q.i, true);
  if (f.effect === 'quake' || f.effect === 'freeze') shock(m, f, q.x, q.y, ev, q.i);
  f.hit.push(q.i);
  if (f.effect === 'pierce' && f.hit.length < 2) return;
  // 튕겨 나간다
  const bx = b.vx || (b.x - f.sx) / Math.max(1, f.t);
  loose(b, -bx * 0.25 + (nextRand(m.rng) - 0.5) * 2, (nextRand(m.rng) - 0.5) * 3, 5.5);
}

function hit(m: Match, f: Flight, q: Player, dmg: number, dirX: number, ev: SimEvent[], direct: boolean) {
  const by = m.p[f.thrower];
  q.hp = Math.max(0, q.hp - dmg);
  q.catchT = 0;
  q.dashT = -1;
  q.kx = dirX * (f.shot === 'special' ? 7 : 4);
  q.vz = direct ? 4 : 3;
  q.z = Math.max(q.z, 0.01);
  q.jumpT = -1;
  const stun = f.effect === 'stun' && direct ? 110 : 50;
  setSt(q, 'down', stun);
  if (f.effect === 'slow' && direct) q.slow = 300;
  if (direct && by) by.stats.hits++;
  ev.push({ k: 'hit', p: q.i, by: f.thrower, dmg, special: f.shot === 'special', x: q.x, y: q.y });
  if (m.overtime && dmg > 0) {
    finish(m, f.team, 'overtime', ev);
    return;
  }
  if (q.hp <= 0) knockOut(m, q, by, ev);
}

function knockOut(m: Match, q: Player, by: Player | undefined, ev: SimEvent[]) {
  q.st = 'out';
  q.outT = 0;
  q.counter = false;
  if (by) by.stats.outs++;
  ev.push({ k: 'out', p: q.i });
  if (m.ball.mode === 'held' && m.ball.owner === q.i) loose(m.ball, 0, 0, 2);
  if (!infield(m, q.team).length && !reviveLeft(m, q.team)) finish(m, (1 - q.team) as 0 | 1, 'ko', ev);
}

/** 해골 병사단: 아직 한 번 되살아날 수 있나 */
const reviveLeft = (m: Match, t: 0 | 1) => m.traits[t] === 'revive' && !m.p.some((q) => q.team === t && q.revived);

/** 충격파 · 폭발 · 울림: 둘레 선수 */
function shock(m: Match, f: Flight, x: number, y: number, ev: SimEvent[], skip: number, dmg = false) {
  ev.push({ k: 'quake', x, y });
  for (const q of m.p) {
    if (q.team === f.team || q.i === skip || !hittable(q)) continue;
    if (q.z > 30) continue;
    const d = dist(q.x, q.y, x, y);
    if (d > (dmg ? 100 : 130)) continue;
    if (dmg) hit(m, f, q, Math.round(f.dmg * 0.45), Math.sign(q.x - x) || 1, ev, false);
    else {
      q.dashT = -1;
      setSt(q, 'down', f.effect === 'freeze' ? 45 : 32);
    }
    if (m.over) return;
  }
}

function tickTraits(m: Match, ev: SimEvent[]) {
  for (const t of [0, 1] as const) {
    if (m.traits[t] === 'regen' && m.tick % 240 === 0) {
      for (const q of infield(m, t)) q.hp = Math.min(q.max, q.hp + 2);
    }
    if (m.traits[t] === 'revive') {
      const dead = m.p.find((q) => q.team === t && q.slot < 3 && q.st === 'out' && !q.revived && q.outT > 150);
      if (dead && !m.p.some((q) => q.team === t && q.revived)) {
        dead.revived = true;
        dead.hp = Math.round(dead.max * 0.4);
        dead.x = t === 0 ? 60 : COURT.w - 60;
        dead.y = 180;
        setSt(dead, 'stand');
        ev.push({ k: 'revive', p: dead.i });
      }
    }
  }
}

function tickClock(m: Match, ev: SimEvent[]) {
  if (m.over) return;
  if (m.overtime) {
    m.otTime++;
    if (m.otTime >= 90 * 60) finish(m, -1, 'draw', ev);
    return;
  }
  m.time--;
  if (m.time > 0) return;
  const a = infield(m, 0);
  const c = infield(m, 1);
  const ha = a.reduce((s, q) => s + q.hp, 0);
  const hc = c.reduce((s, q) => s + q.hp, 0);
  if (a.length !== c.length) finish(m, a.length > c.length ? 0 : 1, 'time', ev);
  else if (ha !== hc) finish(m, ha > hc ? 0 : 1, 'time', ev);
  else {
    m.overtime = true;
    ev.push({ k: 'overtime' });
  }
}

function finish(m: Match, winner: 0 | 1 | -1, why: 'ko' | 'time' | 'overtime' | 'draw', ev: SimEvent[]) {
  if (m.over) return;
  m.over = { winner, why };
  ev.push({ k: 'whistle', why: 'end' });
  ev.push({ k: 'end', winner });
}

/** 경기 활약 (결과 화면) */
export function mvpOf(m: Match, team: 0 | 1): Player {
  const list = m.p.filter((q) => q.team === team);
  const score = (q: Player) => q.stats.hits * 3 + q.stats.outs * 4 + q.stats.catches * 3 + q.stats.specials * 2;
  return list.reduce((a, q) => (score(q) > score(a) ? q : a));
}

/** 팀 t 의 내야에 남은 선수 수 */
export const leftOf = (m: Match, t: 0 | 1) => infield(m, t).length;
