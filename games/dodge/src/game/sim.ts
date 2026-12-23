/**
 * 시아피구 경기 시뮬레이션 — 고정 틱(60Hz) 순수 TypeScript. 화면 · 통신 · 서버와 상관없이 상태(JSON) + 입력 → 다음 상태.
 *
 *   createMatch(setup)          → Match  (팀 둘, 씨앗, 사람이 조종하는 팀, AI 실력, 컷인 길이)
 *   step(m, pads)               → SimEvent[]  pads[팀] = 그 팀 사람의 조작 (null = 그 팀은 모두 AI)
 *
 * 좌표: x 0~COURT.w (가운데 선 COURT.mid, 왼쪽 = 팀 0 내야, 오른쪽 = 팀 1 내야), y 0~COURT.h (0 = 먼 쪽), z = 높이.
 * 체력은 없다: 내야 선수는 한 번 맞으면(직접 · 폭발에 휩쓸림) 바로 탈락, 받으면 산다. 외야 선수는 맞지 않는다.
 * 팀 0 외야는 오른쪽 코트 바깥(뒤 · 위 · 아래 옆줄), 팀 1 외야는 왼쪽 코트 바깥.
 * 무작위는 모두 m.rng(경기) · m.airng(AI) — 같은 씨앗 + 같은 입력이면 같은 경기.
 * 대전은 방장 기기만 이 시뮬레이션을 돌리고 상대 기기는 상태를 받아 그린다 (net/pvp.ts).
 */
import { nextRand } from './rng.ts';
import {
  COURT, COURT_K, FREEZE_FULL, FREEZE_SHORT, HOLD_LIMIT, JUST_CATCH_K, JUST_FREEZE, JUST_HALF, JUST_SLOW, JUST_SPEED, JUST_TICKS, MATCH_TICKS, SPECIAL_WINDOW, SPEED_K, STEP_TICKS, TEAM_HOLD_LIMIT, WALK_K,
  catchWindow, dashSpeed, playerDef, strongDiv, throwSpeed, walkSpeed,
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
  /**
   * 던지기/받기 한 버튼 (터치 · J 키 · 게임패드 A): 이 틱에 공을 들고 있으면 던지기, 아니면 받기(날아오는 공이 없으면 숙이기).
   * 기기가 아니라 시뮬레이션이 정한다 — 대전 손님의 화면은 몇 틱 늦은 상태라, 손님 쪽에서 던지기/받기를 고르면
   * 막 공을 잡은 순간 등에 엉뚱한 쪽이 나간다. 방장이 그 틱의 실제 상태로 고르면 늘 맞다.
   */
  act: boolean;
}
export const NO_PAD: Pad = { dx: 0, dy: 0, throw: false, pass: false, catch: false, jump: false, run: false, act: false };

export type PState = 'stand' | 'walk' | 'dash' | 'throw' | 'duck' | 'down' | 'skid' | 'out';

export interface PlayerStats { hits: number; catches: number; specials: number; outs: number; thrown: number }

export interface Player {
  i: number;
  team: 0 | 1;
  /** 0~2 내야, 3 외야 */
  slot: number;
  id: string;
  s: Stats;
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
  /** 받기를 누른 때의 받기 여유 (저스트 캐치 판정: 창의 가운데에 닿았나) */
  catchW: number;
  /** 저스트 캐치 뒤 남은 틱 — 이 안에 던지면 자동 반격슛 */
  just: number;
  /** 다음 던지기가 자동 필살 (상대 필살슛을 잡음) */
  counter: boolean;
  revived: boolean;
  outT: number;
  /**
   * 외야 → 내야 들어가기 (주인 2026-12-08: "안에 선수가 죽으면 외야 선수가 안으로"): 0 = 아님, 1 옆줄로 · 2 옆줄 따라 · 3 내야 자리로.
   * 들어가는 동안은 맞지도 · 움직이지도 않는다. 목표 자리 = enterX · enterY
   */
  enter: number;
  enterX: number;
  enterY: number;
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
  speed: number;
  /** 저스트 캐치 반격슛 (빠르고 받기 여유가 짧다) */
  just?: boolean;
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
  /** 공을 가진 팀 (-1 = 아직) · 그 팀이 던지지 않고(패스만 돌리며) 공을 가진 틱 — TEAM_HOLD_LIMIT 를 넘으면 상대 공 */
  team: number;
  teamT: number;
  /** 공을 가진 차례 번호 (AI 가 새 차례를 알아본다) */
  poss: number;
}

export interface TeamSetup {
  /** 내야 3 + 외야 1 (마지막이 외야) */
  members: string[];
  trait?: TeamTrait;
  skill: AiSkill;
  name: string;
  /** 빠진 채 시작하는 선수 (연승전: 앞 경기에서 탈락해 아직 못 돌아온 선수 id, 내야 자리에 있어야 한다 — setup.ts streakSetup) */
  out?: string[];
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
  /** 혼자 하는 판의 도움 (리그 · 연습만, 대전은 없음) — `Assist` */
  assist?: Assist;
}

/**
 * 혼자 하는 판의 사람 도움 (첫 3분 검토 2026-12-10, `npm run novice`):
 *  - fetch: 사람이 1초 넘게 아무것도 안 누르는 동안 공이 우리 구역에 떨어져 있으면 그 선수를 AI 가 주우러 간다
 *    (같은 편 AI 는 사람이 줍게 비켜 있어서, 줍는 줄 모르면 경기가 몇 분이고 멈춰 있었다)
 *  - catchK: 내가 조종하는 선수의 받기 여유 배수 (리그 쉬움 첫 두 팀만 1 보다 크다)
 *  - minT: 사람이 없는 팀(AI)이 던진 공이 날아오는 가장 짧은 틱 (리그 쉬움 첫 두 팀만 0 보다 크다)
 */
export interface Assist { fetch: boolean; catchK: number; minT: number }
/** 사람이 이만큼(1초) 아무것도 안 누르면 떨어진 공을 대신 주우러 간다 */
export const IDLE_FETCH = 60;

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
  /** 저스트 캐치 느린 화면 남은 틱 (두 번에 한 번만 시뮬레이션이 간다) */
  slow: number;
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
  /** 팀마다 외야 선수가 이미 내야로 들어갔나 (한 번만) */
  sub: [boolean, boolean];
  /** 혼자 하는 판의 도움 (없으면 null — 대전) */
  assist: Assist | null;
  /** 팀마다 사람이 아무것도 안 누른 틱 */
  idle: [number, number];
}

export type SimEvent =
  | { k: 'whistle'; why: 'start' | 'end' | 'foul' | 'hold' | 'team' } // hold = 한 선수 5초 · team = 팀 15초
  | { k: 'throw'; p: number; shot: 'normal' | 'dash' | 'special'; just?: boolean }
  | { k: 'special'; p: number; name: string; color: string; jump: boolean }
  | { k: 'pass'; p: number; to: number }
  | { k: 'catch'; p: number; special: boolean; just?: boolean }
  | { k: 'hit'; p: number; by: number; special: boolean; x: number; y: number }
  | { k: 'out'; p: number }
  | { k: 'revive'; p: number }
  /** 외야 선수 p 가 내야로 들어가고, 탈락한 out 은 외야로 나간다 */
  | { k: 'sub'; p: number; out: number }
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
const INF = { y0: 12, y1: COURT.h - 12, back: 14, line: 10 };
/** 팀 t 내야의 x 범위 */
export function infieldX(t: 0 | 1): [number, number] {
  return t === 0 ? [INF.back, COURT.mid - INF.line] : [COURT.mid + INF.line, COURT.w - INF.back];
}
/** 외야 선수가 서는 띠 (상대 코트 바깥) */
const OUT_GAP = 22;
/** 외야 선수가 가운데 선에서 떨어져 서는 거리 */
const OUT_MID = 30;
export function clampOutfield(t: 0 | 1, x: number, y: number): [number, number] {
  // 팀 0 외야 = 오른쪽 코트(mid~w) 바깥, 팀 1 = 왼쪽 코트(0~mid) 바깥
  const [cx0, cx1] = t === 0 ? [COURT.mid, COURT.w] : [0, COURT.mid];
  const minX = t === 0 ? COURT.mid + OUT_MID : COURT.wallX0 + 20;
  const maxX = t === 0 ? COURT.wallX1 - 20 : COURT.mid - OUT_MID;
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

/** 처음 자리 (팀 0 기준, 팀 1 은 좌우 뒤집기): 뒤 위 · 앞 가운데 · 뒤 아래 */
const START: [number, number][] = [[COURT.w * 0.125, COURT.h * 0.25], [COURT.w * 0.275, COURT.h * 0.5], [COURT.w * 0.125, COURT.h * 0.75]];

function newPlayer(i: number, team: 0 | 1, slot: number, id: string): Player {
  const def = playerDef(id);
  const s = def.stats;
  let x: number;
  let y: number;
  if (slot < 3) {
    [x, y] = START[slot];
    if (team === 1) x = COURT.w - x;
  } else {
    [x, y] = team === 0 ? [COURT.w + 40, COURT.h / 2] : [-40, COURT.h / 2];
  }
  return {
    i, team, slot, id, s, x, y, z: 0, vz: 0, kx: 0, ky: 0,
    face: slot < 3 ? dirOf(team) : (-dirOf(team) as 1 | -1), st: 'stand', t: 0, lock: 0,
    dashT: -1, dashDir: dirOf(team), brake: 0, jumpT: -1, jumpDash: false,
    catchT: 0, catchCd: 0, duckCd: 0, slow: 0, catchW: 0, just: 0, counter: false, revived: false, outT: 0, enter: 0, enterX: 0, enterY: 0,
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
    ball: { mode: 'held', owner: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, live: false, fly: null, pass: null, holdT: 0, team: -1, teamT: 0, poss: 0 },
    time: setup.ticks ?? MATCH_TICKS, overtime: false, otTime: 0, kick: 100, freeze: 0, slow: 0, cut: null, cutMode: setup.cutin ?? 'full',
    ctrl: [1, 5], human: setup.human, skill: [setup.teams[0].skill, setup.teams[1].skill],
    traits: [setup.teams[0].trait ?? 'none', setup.teams[1].trait ?? 'none'], names: [setup.teams[0].name, setup.teams[1].name],
    flightId: 0, ai: p.map(emptyMem), over: null, overT: 0, sub: [false, false],
    assist: setup.assist ?? null, idle: [0, 0],
  };
  // 빠진 채 시작하는 선수: 처음부터 탈락 (코트에 보이지 않는다). 내야가 비지 않게 한 명은 남긴다
  for (const t of [0, 1] as const) {
    const out = setup.teams[t].out ?? [];
    for (const q of p) {
      if (q.team !== t || q.slot >= 3 || !out.includes(q.id)) continue;
      if (p.filter((x) => x.team === t && x.slot < 3 && x.st !== 'out').length <= 1) break;
      q.st = 'out';
      q.outT = 9999;
    }
    const inf = p.filter((x) => x.team === t && x.slot < 3 && x.st !== 'out');
    if (p[m.ctrl[t]].st === 'out') m.ctrl[t] = inf[Math.min(1, inf.length - 1)].i;
  }
  // 첫 공: 씨앗으로 정한 팀의 가운데 내야 선수 (빠졌으면 그 팀이 조종하는 선수)
  const first = nextRand(m.rng) < 0.5 ? m.ctrl[0] : m.ctrl[1];
  giveBall(m, first);
  return m;
}

// ------------------------------------------------------------------ 작은 도구

const alive = (q: Player) => q.st !== 'out';
const grounded = (q: Player) => q.jumpT < 0;
/** 맞을 수 있는 내야 선수인가: 탈락 · 들어오는 중이면 아니다. 충격파로 쓰러진(down) 선수는 맞는다 (직접 맞으면 바로 'out') */
export const hittable = (q: Player) => q.slot < 3 && q.st !== 'out' && q.enter === 0;
const canAct = (q: Player) => q.st !== 'out' && q.st !== 'down' && q.st !== 'skid' && q.enter === 0;
const dist = (ax: number, ay: number, bx: number, by: number) => Math.sqrt((ax - bx) ** 2 + (ay - by) ** 2);
/** 받기 여유: 필살슛은 1/(1.9~2.7, 버티기), 달리기 슛은 버티기가 낮으면 조금 짧다, 여의봉슛은 더 짧다 */
function windowFor(q: Player, f: Flight | null): number {
  let w = catchWindow(q.s);
  if (f?.special) w = Math.max(4, Math.round(w / strongDiv(q.s)));
  else if (f?.shot === 'dash') w -= Math.max(0, 3 - q.s.tuf);
  if (f?.kind === 'pulse') w = Math.max(3, Math.round(w * 0.8));
  if (f?.kind === 'cannon' && f.special) w = Math.max(3, w - 1);
  if (f?.just) w = Math.max(4, Math.round(w * JUST_CATCH_K));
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
  if (b.team !== q.team) { b.team = q.team; b.teamT = 0; }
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
function turnover(m: Match, from: 0 | 1, ev: SimEvent[], why: 'foul' | 'hold' | 'team') {
  const holder = m.p[m.ball.owner];
  const to = nearestOf(m, (1 - from) as 0 | 1, holder?.x ?? COURT.mid, holder?.y ?? COURT.h / 2);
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
  // 저스트 캐치 뒤 느린 화면: 두 번에 한 번만 간다
  if (m.slow > 0) {
    m.slow--;
    if (m.slow % 2 === 1) return ev;
  }
  if (m.kick > 0) {
    m.kick--;
    holdBall(m);
    if (m.kick === 0) ev.push({ k: 'whistle', why: 'start' });
    return ev;
  }
  chooseCtrl(m);
  const input: Pad[] = m.p.map((q) => {
    if (m.human[q.team] && m.ctrl[q.team] === q.i) {
      const pad = pads[q.team] ?? NO_PAD;
      const busy = pad.dx !== 0 || pad.dy !== 0 || pad.throw || pad.pass || pad.catch || pad.jump || pad.run || pad.act;
      m.idle[q.team] = busy ? 0 : m.idle[q.team] + 1;
      // 도움: 가만히 있는 사이 공이 우리 구역에 떨어져 있으면 AI 가 대신 주우러 간다 (aiPad 의 fetcher)
      if (m.assist?.fetch && m.idle[q.team] >= IDLE_FETCH && m.ball.mode === 'loose') {
        const a = areaOf(m.ball.x, m.ball.y);
        if (a.team === q.team && a.out === (q.slot === 3)) return aiPad(m, q);
      }
      return pad;
    }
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
      if (tg && tg.team === t && hittable(tg) && canAct(tg)) next = tg;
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
    if (!alive(next) || next.enter > 0 || (next.slot === 3 && !(b.mode === 'held' && b.owner === next.i) && !(b.mode === 'pass' && b.pass?.to === next.i) && !(b.mode === 'loose' && areaOf(b.x, b.y).out))) {
      const list = infield(m, t).filter(canAct);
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
    if (q.just > 0) q.just--;

    if (q.st === 'out') {
      q.outT++;
      // 맞고 바로 탈락해도 튕겨 오르고 밀려나는 모습은 그대로 (hit 이 준 vz · kx)
      if (q.z > 0 || q.vz !== 0) {
        q.z += q.vz;
        q.vz -= 0.42;
        if (q.z <= 0) { q.z = 0; q.vz = 0; }
      }
      if (q.kx !== 0 || q.ky !== 0) {
        q.x += q.kx;
        q.y += q.ky;
        q.kx *= 0.86;
        q.ky *= 0.86;
        if (Math.abs(q.kx) < 0.1) q.kx = 0;
        if (Math.abs(q.ky) < 0.1) q.ky = 0;
      }
      // 외야로 나가기로 한 선수 (외야 선수와 자리를 바꿈): 잠깐 쓰러져 있다가 외야 띠에서 다시 선다
      if (q.slot === 3 && q.outT >= 70 && !m.over) {
        const xMid = q.team === 0 ? COURT.mid + COURT.w / 4 : COURT.w / 4;
        [q.x, q.y] = clampOutfield(q.team, xMid, q.y < COURT.h / 2 ? -OUT_GAP : COURT.h + OUT_GAP);
        q.z = 0; q.vz = 0; q.kx = 0; q.ky = 0; q.jumpT = -1; q.dashT = -1;
        q.face = -dirOf(q.team) as 1 | -1;
        setSt(q, 'stand');
        continue;
      }
      // 코트 밖으로 걸어 나간다
      if (q.outT > 40) q.y += q.y < COURT.h / 2 ? -2 : 2;
      continue;
    }
    if (q.enter > 0) {
      enterStep(q);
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
    // 사람이 조종하는 선수만 걷는 쪽을 본다 — AI 는 걸어도(뒷걸음 · 옆걸음) 공 쪽을 본다 (주인: "상대 선수들이 아직도 반대쪽을 봄")
    const steered = m.human[q.team] && m.ctrl[q.team] === q.i;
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
      if (steered && Math.abs(pad.dx) >= 0.35) q.face = pad.dx > 0 ? 1 : -1;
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
    // 던지기 · 패스 (act = 던지기/받기 한 버튼: 공을 들었으면 던지기, 아니면 받기)
    if (holding && (pad.throw || pad.act)) doThrow(m, q, pad, ev);
    else if (holding && pad.pass) doPass(m, q, pad, ev);
    else if (!holding && (pad.catch || pad.act)) {
      const f = b.fly;
      const incoming = b.mode === 'fly' && f && f.team !== q.team && b.live;
      if (incoming && q.slot < 3) {
        if (q.catchT === 0 && q.catchCd === 0) {
          q.catchT = windowFor(q, f);
          // 도움(리그 쉬움 첫 두 팀): 내가 조종하는 선수는 받기 여유가 더 길다
          if (steered && m.assist && m.assist.catchK > 1) q.catchT = Math.round(q.catchT * m.assist.catchK);
          q.catchW = q.catchT;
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
    // 가로로 움직이지 않으면 공 쪽을 본다 (주인: "움직이는 선수 빼고 공 쪽을 보게"). 위아래로만 걷거나 AI 가 아주 조금씩
    // 자리를 고칠 때도 공을 본다. AI 선수는 걸을 때도 언제나 (달릴 때만 달리는 쪽). 공을 든 선수는 상대 쪽(외야는 코트 쪽)을 본다.
    const stillX = !steered || Math.abs(pad.dx) < 0.35 || Math.abs(pad.dx) < Math.abs(pad.dy) * 0.5;
    if (stillX && q.dashT < 0 && q.st !== 'duck') {
      if (holding) {
        const opp = m.p.filter((o) => o.team !== q.team && o.slot < 3 && alive(o));
        const ax = opp.length ? opp.reduce((s2, o) => s2 + o.x, 0) / opp.length : COURT.mid;
        if (Math.abs(ax - q.x) > 10) q.face = ax > q.x ? 1 : -1;
      } else {
        const fx = b.x - q.x;
        if (Math.abs(fx) > 12) q.face = fx > 0 ? 1 : -1;
      }
    }
    const preX = q.x;
    clampPos(q);
    // 벽 · 구역 끝에 막힌 달리기는 멈춘다 (내야 앞 가운데 선은 위의 brake 규칙)
    if (q.dashT >= 0 && q.brake === 0 && (preX - q.x) * q.dashDir > 0.01) {
      q.dashT = -1;
      if (grounded(q)) setSt(q, 'stand');
    }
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

/** 받기 어려운 상태인가: 던지는 중 · 달리는 중 · 밀리는 중 · 받기를 막 놓침 · 느려짐 · 공중 */
const busy = (o: Player) => o.st === 'throw' || o.st === 'skid' || o.dashT >= 0 || o.catchCd > 0 || o.slow > 0 || o.jumpT >= 0;

/** 빈틈 점수 (작을수록 노리기 좋다): 가까울수록, 받기 어려운 상태일수록 (쓰러진 선수는 받지도 피하지도 못한다) */
export function exposure(q: Player, o: Player): number {
  let s = dist(q.x, q.y, o.x, o.y);
  if (busy(o) || o.st === 'down') s -= 260 * COURT_K;
  return s;
}

/** 던질 상대: 바라보는 쪽 가장 가까운 상대 (방향을 누르면 그쪽 우선). exposed = 빈틈이 가장 큰 상대 (추적슛 · AI 조준) */
export function pickTarget(m: Match, q: Player, dy: number, exposed = false): Player | null {
  const opp = m.p.filter((o) => o.team !== q.team && hittable(o));
  if (!opp.length) return null;
  if (exposed) return opp.reduce((a, o) => (exposure(q, o) < exposure(q, a) ? o : a));
  let best = opp[0];
  let bs = Infinity;
  for (const o of opp) {
    let s = dist(q.x, q.y, o.x, o.y);
    if (dy !== 0 && (o.y - q.y) * dy < -20) s += 400 * COURT_K;
    if (dy !== 0 && (o.y - q.y) * dy > 20) s -= 120 * COURT_K;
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
  // 저스트 캐치 반격슛: 걸음을 맞추지 않아도 센 공 (달리기 슛으로 친다)
  const just = !special && q.just > 0;
  const shot: Flight['shot'] = special ? 'special' : running || just ? 'dash' : 'normal';
  const fast = m.traits[q.team] === 'fastball' ? 1.15 : 1;
  let speed = throwSpeed(q.s) * fast * (special ? 1.3 * special.speed : just ? JUST_SPEED : running ? 1.2 : 1);
  const kind: ShotKind = special ? special.kind : 'straight';
  const sx = q.x + q.face * 18;
  const sy = q.y;
  const sz = q.z + 36;
  const d = dist(sx, sy, tgt.x, tgt.y);
  let T = Math.max(10, d / speed);
  if (kind === 'float') T *= 1.7;
  if (kind === 'lob' || kind === 'drop') T *= 1.35;
  if (kind === 'orbit') T *= 1.7;
  if (kind === 'skip' || kind === 'crawl' || kind === 'spiral' || kind === 'kink2' || kind === 'curve' || kind === 'split') T *= 1.15;
  if (kind === 'stop' || kind === 'ricochet' || kind === 'grow') T *= 1.25;
  if (kind === 'boomerang' || kind === 'meteor') T *= 1.5;
  // 도움(리그 쉬움 첫 두 팀): 상대(AI 팀) 공은 적어도 minT 틱 날아온다 — 가까이서 던져도 받기 · 피하기를 볼 틈
  if (m.assist && m.assist.minT > 0 && !m.human[q.team]) T = Math.max(T, m.assist.minT);
  const lane = kind === 'decoy' ? Math.floor(nextRand(m.rng) * 3) - 1 : 0; // split: 진짜 공은 가운데 (0)
  m.flightId++;
  const b = m.ball;
  b.mode = 'fly';
  b.live = true;
  b.owner = -1;
  b.pass = null;
  b.fly = {
    id: m.flightId, team: q.team, thrower: q.i, target: tgt.i, sx, sy, sz, tx: tgt.x, ty: tgt.y,
    T: Math.round(T), t: 0, kind, effect: special ? special.effect : 'none', special, shot, speed, lane, hit: [], free: false,
  };
  if (just) b.fly.just = true;
  q.just = 0;
  b.x = sx;
  b.y = sy;
  b.z = sz;
  q.counter = false;
  b.teamT = 0;
  q.stats.thrown++;
  q.dashT = -1;
  setSt(q, 'throw', 12);
  ev.push(just ? { k: 'throw', p: q.i, shot, just } : { k: 'throw', p: q.i, shot });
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
  const mates = m.p.filter((o) => o.team === q.team && o.i !== q.i && alive(o) && o.st !== 'down' && o.enter === 0);
  if (!mates.length) return;
  let to: Player;
  if (q.slot === 3) {
    // 외야 → 가장 가까운 내야 (방향을 누르면 그쪽)
    to = mates.filter((o) => o.slot < 3).reduce((a, o) => {
      const sa = dist(q.x, q.y, a.x, a.y) - (pad.dy !== 0 && (a.y - q.y) * pad.dy > 0 ? 200 * COURT_K : 0);
      const so = dist(q.x, q.y, o.x, o.y) - (pad.dy !== 0 && (o.y - q.y) * pad.dy > 0 ? 200 * COURT_K : 0);
      return so < sa ? o : a;
    }, mates.find((o) => o.slot < 3) ?? mates[0]);
  } else if (pad.dy !== 0) {
    const inner = mates.filter((o) => o.slot < 3 && (o.y - q.y) * pad.dy > 10);
    to = inner.length ? inner.reduce((a, o) => (Math.abs(o.y - q.y) < Math.abs(a.y - q.y) ? o : a)) : (mates.find((o) => o.slot === 3) ?? mates[0]);
  } else {
    // 보는(누르는) 쪽으로 준다 (주인: "뒤를 보고 패스했는데 멀리 외야로 감"): 앞(상대 코트) = 외야, 뒤 = 그쪽 가까운 내야 동료
    const dir = pad.dx !== 0 ? Math.sign(pad.dx) : q.face;
    const out = mates.find((o) => o.slot === 3);
    const inner = mates.filter((o) => o.slot < 3);
    const ahead = inner.filter((o) => (o.x - q.x) * dir > 4);
    const near = (list: Player[]) => list.reduce((a, o) => (dist(q.x, q.y, o.x, o.y) < dist(q.x, q.y, a.x, a.y) ? o : a));
    if (dir === dirOf(q.team)) to = out ?? (inner.length ? near(inner) : mates[0]);
    else to = ahead.length ? near(ahead) : inner.length ? near(inner) : (out ?? mates[0]);
  }
  const b = m.ball;
  const d = dist(q.x, q.y, to.x, to.y);
  b.mode = 'pass';
  b.live = false;
  b.owner = -1;
  b.fly = null;
  b.pass = { to: to.i, sx: q.x + q.face * 14, sy: q.y, sz: q.z + 38, T: Math.max(16, Math.round(d / (13 * SPEED_K))), t: 0 };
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
  /** 옆으로 휘는 너비는 코트에 맞춰 줄인다 (높이 z 는 선수 키 기준이라 그대로) */
  const W = COURT_K;
  let w = u;
  if (f.kind === 'float') w = u < 0.6 ? u * 0.4167 : 0.25 + (u - 0.6) * 1.875;
  // 멈칫: 반쯤 빨리 와서 잠깐 서 있다가 번개처럼
  if (f.kind === 'stop') w = u < 0.3 ? (u / 0.3) * 0.45 : u < 0.62 ? 0.45 : 0.45 + ((u - 0.62) / 0.38) * 0.55;
  let x = lerp(f.sx, f.tx, w);
  let y = lerp(f.sy, f.ty, w);
  let z = lerp(f.sz, 30, u);
  let off = 0;
  switch (f.kind) {
    case 'zigzag': {
      const k = (u * 4) % 2;
      off = 60 * W * (k < 1 ? 1 - Math.abs(k * 2 - 1) : -(1 - Math.abs((k - 1) * 2 - 1)));
      break;
    }
    case 'wave': off = 75 * W * Math.sin(u * Math.PI * 2); break;
    case 'decoy': off = lane * 60 * W * Math.sin(Math.PI * u); break;
    case 'spiral': off = 50 * W * (1 - u) * Math.sin(u * Math.PI * 6); z += 26 * (1 - u) * Math.cos(u * Math.PI * 6); break;
    case 'lob': z += 210 * 4 * u * (1 - u); break;
    // 휘는 쪽은 코트 가운데 쪽 (옆줄 가까이서 던져도 벽에 닿지 않게)
    case 'curve': off = inward(f, ny) * 150 * W * Math.sin(Math.PI * u); break;
    case 'split': off = lane * 95 * W * Math.sin(Math.PI * u); z += lane * 26 * Math.sin(Math.PI * u); break;
    case 'grow': z += 18 * Math.sin(Math.PI * u); break;
    case 'boomerang': {
      // 상대 옆을 지나 뒤로 돌아서 들어온다 (2차 베지어: 조절점 = 상대 뒤쪽 옆)
      const ux = dx / len;
      const uy = dy / len;
      const sg = inward(f, ny);
      const cx = f.tx + ux * 230 * W + sg * nx * 170 * W;
      const cy = f.ty + uy * 230 * W + sg * ny * 170 * W * 0.6;
      const a = (1 - u) * (1 - u), c2 = 2 * u * (1 - u), e = u * u;
      x = a * f.sx + c2 * cx + e * f.tx;
      y = a * f.sy + c2 * cy + e * f.ty;
      break;
    }
    case 'ricochet': {
      // 가까운 옆줄(코트 위 · 아래 끝)에 튕겨 꺾여 온다
      const wy = f.ty < COURT.h / 2 ? -6 : COURT.h + 6;
      const bx = (f.sx + f.tx) / 2;
      if (u < 0.5) { x = lerp(f.sx, bx, u * 2); y = lerp(f.sy, wy, u * 2); } else { x = lerp(bx, f.tx, u * 2 - 1); y = lerp(wy, f.ty, u * 2 - 1); }
      break;
    }
    case 'meteor': {
      // 던진 자리에서 하늘로 솟아 (화면 밖) → 상대 머리 위에서 빠르게 내리꽂힘
      if (u < 0.4) { x = f.sx; y = f.sy; z = f.sz + 460 * (u / 0.4) * (u / 0.4); }
      else if (u < 0.6) { x = f.tx; y = f.ty; z = f.sz + 460; }
      else { const v = (u - 0.6) / 0.4; x = f.tx; y = f.ty; z = f.sz + 460 - (f.sz + 460 - 20) * v; }
      break;
    }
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
      const R0 = 95 * W;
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
      const cx = (f.sx + f.tx) / 2 + nx * 150 * W;
      const cy = (f.sy + f.ty) / 2 + ny * 150 * W * 0.6;
      if (u < 0.5) { x = lerp(f.sx, cx, u * 2); y = lerp(f.sy, cy, u * 2); } else { x = lerp(cx, f.tx, u * 2 - 1); y = lerp(cy, f.ty, u * 2 - 1); }
      break;
    }
    case 'kink2': {
      const c1x = f.sx + dx * 0.33 + nx * 110 * W;
      const c1y = f.sy + dy * 0.33 + ny * 110 * W * 0.6;
      const c2x = f.sx + dx * 0.66 - nx * 110 * W;
      const c2y = f.sy + dy * 0.66 - ny * 110 * W * 0.6;
      if (u < 1 / 3) { x = lerp(f.sx, c1x, u * 3); y = lerp(f.sy, c1y, u * 3); } else if (u < 2 / 3) { x = lerp(c1x, c2x, u * 3 - 1); y = lerp(c1y, c2y, u * 3 - 1); } else { x = lerp(c2x, f.tx, u * 3 - 2); y = lerp(c2y, f.ty, u * 3 - 2); }
      break;
    }
    default: break;
  }
  x += nx * off;
  y += ny * off * 0.6;
  return [x, y, z];
}

/** 옆으로 휘는 공이 코트 가운데(세로) 쪽으로 휘게 하는 부호 (+1 = 법선 n 쪽) */
function inward(f: Flight, ny: number): number {
  return (COURT.h / 2 - (f.sy + f.ty) / 2) * ny >= 0 ? 1 : -1;
}

/** 공이 지금 보이는가 (번개 발톱슛은 가운데서 사라진다) */
export function ballVisible(b: Ball): boolean {
  const f = b.fly;
  if (b.mode !== 'fly' || !f || f.free) return true;
  const u = f.t / f.T;
  if (f.kind === 'meteor') return u < 0.38 || u > 0.62;
  if (f.kind !== 'blink') return true;
  return u < 0.3 || u > 0.72;
}

function tickBall(m: Match, ev: SimEvent[]) {
  const b = m.ball;
  if (b.mode === 'held') {
    holdBall(m);
    if (!m.over) {
      b.holdT++;
      b.teamT++;
      if (b.holdT >= HOLD_LIMIT || b.teamT >= TEAM_HOLD_LIMIT) turnover(m, m.p[b.owner].team, ev, b.holdT >= HOLD_LIMIT ? 'hold' : 'team');
    }
    return;
  }
  if (b.mode === 'pass' && b.pass) {
    const ps = b.pass;
    ps.t++;
    b.teamT++;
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
  // 한가운데 선 위에 멈추면 한쪽으로 굴린다. 코트 밖(옆줄 바깥)이면 외야 선수가 닿는 곳(가운데에서 OUT_MID 너머)까지
  const outside = b.y < 0 || b.y > COURT.h;
  if (Math.abs(b.vx) < 0.2 && Math.abs(b.x - COURT.mid) < (outside ? OUT_MID : 4)) b.vx = (b.x < COURT.mid ? -1 : 1) * (outside ? 1.5 : 0.6);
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
      if (f.kind === 'drop' || f.kind === 'meteor') { b.vx = 0; b.vy = 0; }
    }
  }
  if (f.free) {
    b.x += b.vx;
    b.y += b.vy;
    b.z += b.vz;
    b.vz -= 0.18;
  }
  // 맞힘 · 받기
  const hitR = hitRadius(f, f.t);
  for (const q of m.p) {
    if (q.team === f.team || !hittable(q) || f.hit.includes(q.i)) continue;
    if (!inHitBox(q, b.x, b.y, b.z, hitR)) continue;
    contact(m, b, f, q, ev);
    if (b.mode !== 'fly') return;
  }
  // 땅에 닿음 → 죽은 공 (땅울림 · 엉덩방아는 충격파)
  if (b.z <= 0) {
    b.z = 0;
    if (f.effect === 'quake') shock(m, f, b.x, b.y, ev, -1);
    // 폭발은 땅에 떨어져도 터진다 (둘레 선수 탈락 — 맞혔을 때 터지는 것과 같은 범위)
    else if (f.effect === 'blast') shock(m, f, b.x, b.y, ev, -1, true);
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

/** 공의 맞는 범위 (대포는 크고, 쇠뿔은 날아오며 커진다) — AI 가 받기 타이밍을 잴 때도 쓴다 */
export function hitRadius(f: Flight, t: number): number {
  if (f.kind === 'cannon') return 30;
  if (f.kind === 'grow' && !f.free) return 22 + 14 * Math.min(1, t / f.T);
  return 22;
}
/** 공(x,y,z)이 선수 q 의 몸에 닿았나 */
export function inHitBox(q: Player, x: number, y: number, z: number, hitR: number): boolean {
  if (Math.abs(x - q.x) > hitR || Math.abs(y - q.y) > hitR * 0.75) return false;
  return z >= q.z - 4 && z <= q.z + (q.st === 'duck' ? 24 : 58);
}

function contact(m: Match, b: Ball, f: Flight, q: Player, ev: SimEvent[]) {
  const dirX = Math.sign(b.x - (m.p[f.thrower]?.x ?? b.x)) || dirOf(f.team);
  if (q.catchT > 0) {
    // 받았다. 누른 뒤 지난 틱이 받기 창의 한가운데면 저스트 캐치
    const just = Math.abs(q.catchW - q.catchT - (q.catchW - 1) / 2) <= JUST_HALF;
    q.catchT = 0;
    q.catchCd = 0;
    q.stats.catches++;
    const sp = f.shot === 'special';
    if (sp) {
      // 필살을 받으면 밀려난다 (대포 · 쇠뿔은 더 멀리 · 더 오래). 버티기가 높으면 덜 밀린다
      q.counter = true;
      const heavy = f.kind === 'cannon' || f.kind === 'grow';
      q.kx = dirX * (heavy ? 9 : 6) * (1.3 - q.s.tuf * 0.1) * WALK_K;
      q.dashT = -1;
      setSt(q, 'skid', heavy ? 26 - q.s.tuf * 2 : 16);
    }
    if (just) {
      // 짧게 멈췄다가 느리게 — 그 선수의 다음 던지기는 반격슛 (필살을 잡았으면 필살 카운터가 먼저)
      q.just = JUST_TICKS;
      if (m.freeze < JUST_FREEZE) m.freeze = JUST_FREEZE;
      m.slow = JUST_SLOW;
    }
    giveBall(m, q.i);
    ev.push({ k: 'catch', p: q.i, special: sp, just });
    return;
  }
  hit(m, f, q, dirX, ev, true);
  if (m.over) { loose(b, -dirX * 2, 0, 5); return; }
  if (f.effect === 'blast') shock(m, f, q.x, q.y, ev, q.i, true);
  // 맞은 선수는 어차피 탈락 → 울림 · 포효 · 양털은 둘레 선수에게 걸린다
  if (f.effect === 'quake' || f.effect === 'freeze' || f.effect === 'stun' || f.effect === 'slow') shock(m, f, q.x, q.y, ev, q.i);
  f.hit.push(q.i);
  if (f.effect === 'pierce' && f.hit.length < 2) return;
  // 튕겨 나간다
  const bx = b.vx || (b.x - f.sx) / Math.max(1, f.t);
  loose(b, -bx * 0.25 + (nextRand(m.rng) - 0.5) * 2, (nextRand(m.rng) - 0.5) * 3, 5.5);
}

/** 맞음 = 탈락 (한 방). 직접 맞음 · 폭발에 휩쓸림 모두 */
function hit(m: Match, f: Flight, q: Player, dirX: number, ev: SimEvent[], direct: boolean) {
  if (m.over) return; // 끝 휘슬 뒤에 날던 공은 아무도 탈락시키지 않는다 (결과표의 남은 선수 수가 바뀌지 않게)
  const by = m.p[f.thrower];
  q.catchT = 0;
  q.dashT = -1;
  q.kx = dirX * (f.shot === 'special' ? 7 : 4) * WALK_K;
  q.vz = direct ? 4 : 3;
  q.z = Math.max(q.z, 0.01);
  q.jumpT = -1;
  setSt(q, 'down', 50);
  if (direct && by) by.stats.hits++;
  ev.push({ k: 'hit', p: q.i, by: f.thrower, special: f.shot === 'special', x: q.x, y: q.y });
  knockOut(m, q, by, ev);
  // 연장(서든 데스): 먼저 한 명을 쓰러뜨린 쪽이 이긴다
  if (m.overtime) finish(m, f.team, 'overtime', ev);
}

function knockOut(m: Match, q: Player, by: Player | undefined, ev: SimEvent[]) {
  q.st = 'out';
  q.outT = 0;
  q.counter = false;
  q.just = 0;
  if (by) by.stats.outs++;
  ev.push({ k: 'out', p: q.i });
  if (m.ball.mode === 'held' && m.ball.owner === q.i) loose(m.ball, 0, 0, 2);
  substitute(m, q, ev);
  if (!infield(m, q.team).length && !reviveLeft(m, q.team)) finish(m, (1 - q.team) as 0 | 1, 'ko', ev);
}

/**
 * 첫 탈락 때 한 번: 외야 선수가 내야로 걸어 들어오고 (옆줄 → 옆줄 따라 → 자기 코트 자리), 탈락한 선수는 외야로 나간다.
 * 그래서 팀마다 내야에서 쓰러질 수 있는 선수는 4명, 외야에는 늘 한 명이 있다.
 */
function substitute(m: Match, q: Player, ev: SimEvent[]) {
  // 연장(서든 데스)에서는 이 탈락으로 경기가 끝나니 바꾸지 않는다
  if (q.slot >= 3 || m.sub[q.team] || m.over || m.overtime) return;
  const o = m.p.find((x) => x.team === q.team && x.slot === 3 && alive(x));
  if (!o) return;
  m.sub[q.team] = true;
  // 외야 선수가 공을 들고 있었으면 (반칙이 아니니 호루라기 없이) 상대 쪽 가장 가까운 선수에게
  if (m.ball.mode === 'held' && m.ball.owner === o.i) giveBall(m, nearestOf(m, (1 - o.team) as 0 | 1, o.x, o.y).i);
  if (m.ball.mode === 'pass' && m.ball.pass?.to === o.i) loose(m.ball, 0, 0, 2);
  o.slot = q.slot;
  q.slot = 3;
  const [sx, sy] = START[o.slot];
  o.enterX = o.team === 0 ? sx : COURT.w - sx;
  o.enterY = sy;
  o.enter = 1;
  o.dashT = -1; o.jumpT = -1; o.z = 0; o.vz = 0; o.kx = 0; o.ky = 0; o.catchT = 0; o.counter = false;
  setSt(o, 'walk');
  ev.push({ k: 'sub', p: o.i, out: q.i });
}

/** 들어가는 걸음 (한 틱) */
function enterStep(q: Player) {
  // 지금 서 있는 옆줄 바깥 띠를 따라 돈다 (상대 코트를 가로지르지 않게). 뒤쪽 띠에 있으면 들어갈 자리 쪽 옆줄로
  const top = q.y < 0 ? true : q.y > COURT.h ? false : q.enterY < COURT.h / 2;
  const sideY = top ? -OUT_GAP * 0.6 : COURT.h + OUT_GAP * 0.6;
  const [gx, gy] = q.enter === 1 ? [q.x, sideY] : q.enter === 2 ? [q.enterX, sideY] : [q.enterX, q.enterY];
  const dx = gx - q.x;
  const dy = gy - q.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  const v = ENTER_SPEED;
  if (Math.abs(dx) > 1) q.face = dx > 0 ? 1 : -1;
  setSt(q, 'walk');
  if (d <= v) {
    q.x = gx;
    q.y = gy;
    q.enter = q.enter >= 3 ? 0 : q.enter + 1;
    if (q.enter === 0) { setSt(q, 'stand'); q.face = dirOf(q.team); }
  } else {
    q.x += (dx / d) * v;
    q.y += (dy / d) * v;
  }
}
/** 외야 → 내야 걷는 빠르기 (코트를 2초 남짓에 돈다) */
const ENTER_SPEED = 9 * SPEED_K;

/** 해골 병사단: 아직 한 번 되살아날 수 있나 */
const reviveLeft = (m: Match, t: 0 | 1) => m.traits[t] === 'revive' && !m.p.some((q) => q.team === t && q.revived);

/** 충격파 · 폭발 · 울림: 둘레 선수 (폭발 = 휩쓸린 선수도 탈락, 땅울림 · 새벽 울림 · 포효 = 잠깐 쓰러짐, 양털 = 느려짐) */
function shock(m: Match, f: Flight, x: number, y: number, ev: SimEvent[], skip: number, dmg = false) {
  ev.push({ k: 'quake', x, y });
  for (const q of m.p) {
    if (q.team === f.team || q.i === skip || !hittable(q)) continue;
    if (q.z > 30) continue;
    const d = dist(q.x, q.y, x, y);
    if (d > (dmg ? 80 : 110) * Math.sqrt(COURT_K)) continue;
    if (dmg) hit(m, f, q, Math.sign(q.x - x) || 1, ev, false);
    else if (f.effect === 'slow') q.slow = 300;
    else {
      q.dashT = -1;
      q.catchT = 0;
      setSt(q, 'down', f.effect === 'stun' ? 70 : f.effect === 'freeze' ? 60 : 32);
    }
    if (m.over) return;
  }
}

function tickTraits(m: Match, ev: SimEvent[]) {
  for (const t of [0, 1] as const) {
    if (m.traits[t] === 'revive') {
      const dead = m.p.find((q) => q.team === t && q.slot < 3 && q.st === 'out' && !q.revived && q.outT > 150);
      if (dead && !m.p.some((q) => q.team === t && q.revived)) {
        dead.revived = true;
        dead.z = 0; dead.vz = 0; dead.kx = 0; dead.ky = 0; dead.jumpT = -1; dead.dashT = -1;
        dead.x = t === 0 ? 40 : COURT.w - 40;
        dead.y = COURT.h / 2;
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
  // 시간 끝: 내야에 남은 선수가 많은 쪽, 같으면 연장(서든 데스)
  const a = infield(m, 0).length;
  const c = infield(m, 1).length;
  if (a !== c) finish(m, a > c ? 0 : 1, 'time', ev);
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
