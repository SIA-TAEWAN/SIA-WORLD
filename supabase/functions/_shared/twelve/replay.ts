/**
 * 판 다시 돌려 보기 (서버 검증). 기기(app.ts)와 Edge Function twelve-action(action.ts)이 같이 쓴다.
 *
 * 맵 한 판 · 탑 한 층은 sim.ts 의 고정 간격(1/60초) 전투다. 기기는 간격마다 넣은 입력을 적어 두고(InputLog),
 * 서버는 판을 시작할 때 정해 둔 것(RunInit: 들고 들어간 장비 능력치 · 물약 · 드랍 판정 상태 + 서버 씨앗)으로 같은 전투를 만들어
 * 그 입력을 그대로 다시 돌린다. 경험치 · 엽전 · 드랍 · 별 · 탑 층은 다시 돌린 결과(reportOf · 층을 깼는지 · 걸린 시간)로만 준다 —
 * 기기가 보고하는 숫자(처치 수 · 시간 · 클리어)는 쓰지 않는다.
 *
 * 맵 판은 길 수 있어(한 시간까지) Edge Function 한 번의 CPU 안에 다 돌리지 못할 수 있다. 기기는 REPLAY.chunkTicks(3분)마다
 * 그때까지의 입력을 뒤에서 보내고(run_chunk), 서버는 그만큼 돌린 전투 상태(snapshot — JSON 글자)를 판 줄(twelve_runs.sim)에 둔다.
 * 끝(finish)에는 남은 입력만 보낸다. 탑은 한 층이 한 방이라 층마다 한 번에 보낸다 (REPLAY.floorTicks 까지).
 *
 * 같은 입력이 다른 결과를 내게 sim.ts · 데이터를 바꾸면 TWELVE_REPLAY 를 올린다 (진행 중인 판은 'old version' 으로 거절되고 기기는 새로 고친다).
 */
import { BOSSES, type BossId } from './data/bosses.ts';
import { ENEMIES } from './data/enemies.ts';
import type { Loadout } from './data/growth.ts';
import { heroOf } from './data/heroes.ts';
import type { MapDef } from './data/maps.ts';
import type { Mode } from './data/regions.ts';
import { TOWER, floorKind, floorMinTime, towerFloor } from './data/tower.ts';
import { WEAPONS } from './data/weapons.ts';
import type { DropCtx } from './drops.ts';
import { LIMITS, type RunReport } from './progress.ts';
import { createRun, fillFlow, noInput, step, type Enemy, type Input, type RunState } from './sim.ts';

/** 다시 돌려 보기 규칙 판본 (sim.ts · 전투 데이터가 같은 입력에 다른 결과를 내게 바뀌면 올린다) */
/** 2 = 2026-12-10 보통 모드 완화 (요괴 수 · 체력 · 공격 · 출구 비율 · 1·2지형 강화석 드랍) */
export const TWELVE_REPLAY = 2;

export const REPLAY = {
  /** 맵 판: 한 번에 보내는 · 받는 입력의 최대 간격 수 (3분. 봇 기준 가장 무거운 맵에서 서버 CPU 0.3초쯤) */
  chunkTicks: 10_800,
  /** 탑 한 층(방 하나, 요괴가 적다)의 최대 간격 수 (10분 — 더 오래 머문 층은 기록하지 못한다) */
  floorTicks: 36_000,
  /** 한 판의 최대 간격 수 (LIMITS.maxAge 초 — 그보다 오래된 판은 어차피 'too late') */
  maxTicks: LIMITS.maxAge * 60,
} as const;

export class ReplayError extends Error {}

// ---------- 입력 ----------

/** 이동 방향의 눈금 (−100 ~ 100 → −1 ~ 1). 0.01 칸은 조이스틱으로 느낄 수 없다 */
const AXIS = 100;
const SPAN = AXIS * 2 + 1;
const FLAGS = 128;
const CODES = SPAN * SPAN * FLAGS;

const axis = (v: number) => (Math.round(Math.max(-1, Math.min(1, Number.isFinite(v) ? v : 0)) * AXIS) || 0) + AXIS;
/** 입력 → 정수 하나 (이동 x · y 눈금 + 버튼 7개) */
export function packInput(inp: Input): number {
  const f =
    (inp.attack ? 1 : 0) | (inp.skill[0] ? 2 : 0) | (inp.skill[1] ? 4 : 0) | (inp.unique ? 8 : 0) | (inp.roll ? 16 : 0) | (inp.potion[0] ? 32 : 0) | (inp.potion[1] ? 64 : 0);
  return (axis(inp.mx) * SPAN + axis(inp.my)) * FLAGS + f;
}
export function unpackInput(code: number): Input {
  const f = code % FLAGS;
  const xy = (code - f) / FLAGS;
  const y = xy % SPAN;
  const x = (xy - y) / SPAN;
  return {
    mx: (x - AXIS) / AXIS,
    my: (y - AXIS) / AXIS,
    attack: !!(f & 1),
    skill: [!!(f & 2), !!(f & 4)],
    unique: !!(f & 8),
    roll: !!(f & 16),
    potion: [!!(f & 32), !!(f & 64)],
  };
}

/**
 * 기기의 입력 기록. push 는 눈금에 맞춘 입력을 돌려준다 — 기기는 그것으로 전투를 돌린다 (서버가 다시 돌릴 입력과 똑같게).
 * 같은 입력이 이어지면 한 줄로 센다 (조이스틱은 손가락이 움직일 때만 바뀐다).
 */
export class InputLog {
  codes: number[] = [];
  counts: number[] = [];
  ticks = 0;
  push(inp: Input): Input {
    const c = packInput(inp);
    const n = this.codes.length;
    if (n && this.codes[n - 1] === c) this.counts[n - 1]++;
    else {
      this.codes.push(c);
      this.counts.push(1);
    }
    this.ticks++;
    return unpackInput(c);
  }
  /** [from, to) 간격의 기록 → 글자 ('<code>[*<count>]' 를 ',' 로, 36진수) */
  encode(from = 0, to = this.ticks): string {
    const out: string[] = [];
    let at = 0;
    for (let i = 0; i < this.codes.length && at < to; i++) {
      const a = Math.max(at, from);
      const b = Math.min(at + this.counts[i], to);
      if (b > a) out.push(b - a > 1 ? `${this.codes[i].toString(36)}*${(b - a).toString(36)}` : this.codes[i].toString(36));
      at += this.counts[i];
    }
    return out.join(',');
  }
}

export interface DecodedLog {
  codes: number[];
  counts: number[];
  ticks: number;
}
/** 글자 → 기록 (모양이 틀리거나 max 간격보다 길면 'bad log') */
export function decodeLog(v: unknown, max: number = REPLAY.chunkTicks): DecodedLog {
  if (typeof v !== 'string' || v.length > max * 8 + 16) throw new ReplayError('bad log');
  const out: DecodedLog = { codes: [], counts: [], ticks: 0 };
  if (!v) return out;
  for (const part of v.split(',')) {
    const m = /^([0-9a-z]{1,6})(?:\*([0-9a-z]{1,6}))?$/.exec(part);
    if (!m) throw new ReplayError('bad log');
    const code = parseInt(m[1], 36);
    const n = m[2] === undefined ? 1 : parseInt(m[2], 36);
    if (code >= CODES || n < 1) throw new ReplayError('bad log');
    out.codes.push(code);
    out.counts.push(n);
    out.ticks += n;
    if (out.ticks > max) throw new ReplayError('bad log');
  }
  return out;
}

/** 기록 글자를 size 간격씩 나눈다 (기기가 못 보낸 조각이 쌓였을 때 한 번에 받는 만큼씩 보내려고). 빈 기록은 [''] */
export function splitLog(text: string, size: number = REPLAY.chunkTicks): string[] {
  const d = decodeLog(text, REPLAY.maxTicks);
  const log = new InputLog();
  log.codes = d.codes;
  log.counts = d.counts;
  log.ticks = d.ticks;
  const out: string[] = [];
  for (let a = 0; a < d.ticks; a += size) out.push(log.encode(a, Math.min(d.ticks, a + size)));
  return out.length ? out : [''];
}

/** 기록대로 s 를 돌린다. 판이 끝났는데(클리어 · 쓰러짐) 입력이 남아 있으면 'bad log' (기기는 끝난 뒤로는 적지 않는다) */
export function replayInto(s: RunState, log: DecodedLog): void {
  for (let i = 0; i < log.codes.length; i++) {
    const inp = unpackInput(log.codes[i]);
    for (let k = 0; k < log.counts[i]; k++) {
      if (s.phase !== 'play') throw new ReplayError('bad log');
      step(s, inp);
      s.events.length = 0;
    }
  }
}

// ---------- 판을 여는 것 ----------

/** 판을 시작할 때 서버가 정해 적어 두는 것 (기기도 이것으로 전투를 만든다) */
export interface RunInit {
  /** 규칙 판본 (TWELVE_REPLAY) */
  v: number;
  /** 들고 들어간 대원 · 무기 · 장비 능력치 (progress.ts 의 loadoutOf) */
  lo: Loadout;
  /** 들고 들어간 물약 [체력 소·중·대, 마력 소·중·대] */
  stock: number[][];
  /** 맵 판: 드랍 판정 상태 (progress.ts 의 dropCtx — 떨어진 것이 땅에 남는 자리가 전투 무작위를 쓴다) */
  drops?: DropCtx;
}
/** 맵 판의 서버 쪽 전투 (twelve_runs.sim): 시작 때 정한 것 · 지금까지 돌린 간격 수 · 그때의 전투 상태 */
export interface MapSim {
  init: RunInit;
  ticks: number;
  snap: string | null;
}
/** 탑 판의 서버 쪽 전투 (twelve_tower_runs.sim): 시작 때 정한 것 · 다음 층에 들고 가는 물약 · 이어 가는 체력 · 마력 */
export interface TowerSim {
  init: RunInit;
  stock: number[][];
  carry: { hp: number; mp: number } | null;
}

/** 서버 씨앗 → 전투 씨앗 (맵 판 · 탑 층). 드랍 씨앗과 갈라 둔다 */
const mix = (a: number) => {
  let h = a >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
};
export const combatSeed = (seed: number) => mix((seed ^ 0x5bd1e995) >>> 0) || 1;
export const towerSeed = (seed: number, floor: number) => mix((Math.imul(seed >>> 0, 31) + Math.imul(floor, 0x27d4eb2d)) >>> 0) || 1;

/** 맵 판의 전투를 처음 상태로 (기기 · 서버 같은 식) */
export const newMapRun = (map: MapDef, mode: Mode, seed: number, init: RunInit, god = false): RunState =>
  createRun(map, mode, init.lo, { seed: combatSeed(seed), stock: init.stock, drops: init.drops, god });
/** 탑 한 층의 전투를 처음 상태로 (기기 · 서버 같은 식) */
export const newTowerFloor = (floor: number, seed: number, init: RunInit, stock: number[][], carry: { hp: number; mp: number } | null, god = false): RunState =>
  createRun(towerFloor(floor), 'normal', init.lo, { seed: towerSeed(seed, floor), stock, carry: carry ?? undefined, god });

// ---------- 전투 상태 저장 (맵 판을 조각으로 다시 돌릴 때) ----------

type Plain = Record<string, unknown>;
/** JSON 에 없는 수(무한 · NaN · −0)도 그대로 남긴다 */
const keepNum = (_k: string, v: unknown) =>
  typeof v === 'number' && (!Number.isFinite(v) || Object.is(v, -0)) ? { $n: Object.is(v, -0) ? '-0' : String(v) } : v;
const backNum = (_k: string, v: unknown) => {
  if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && typeof (v as Plain).$n === 'string') {
    const t = (v as Plain).$n as string;
    return t === '-0' ? -0 : Number(t);
  }
  return v;
};

/** 전투 상태 → 글자. 맵 · 대원 · 무기 · 요괴 정의는 이름만 (다시 열 때 데이터에서 찾는다), 바닥 · 길 찾기 표는 맵에서 다시 만든다 */
export function snapshot(s: RunState): string {
  const { map: _m, hero: _h, weapon: _w, grid: _g, dist: _d, boss, events: _e, enemies, ...rest } = s;
  return JSON.stringify({ ...rest, enemies: enemies.map(({ def: _def, bossDef, ...e }) => ({ ...e, bossDef: bossDef?.id ?? null })), boss: boss?.id ?? 0 }, keepNum);
}

/** snapshot 의 글자 → 전투 상태 (map = 그 판의 맵) */
export function restore(map: MapDef, text: string): RunState {
  const o = JSON.parse(text, backNum) as Plain & { enemies: Plain[]; boss: number; loadout: Loadout; cols: number; rows: number; distCell: number };
  const cols = o.cols;
  const rows = o.rows;
  // 바닥은 createRun 과 같은 식으로 맵에서 (전투는 바닥을 바꾸지 않는다)
  const base = createRun(map, 'normal', o.loadout);
  if (base.cols !== cols || base.rows !== rows) throw new ReplayError('bad state');
  const enemies = o.enemies.map((e) => ({ ...e, def: ENEMIES[e.kind as keyof typeof ENEMIES], bossDef: e.bossDef ? BOSSES[e.bossDef as BossId] : null }) as unknown as Enemy);
  if (enemies.some((e) => !e.def || (e.bossDef === undefined))) throw new ReplayError('bad state');
  const s = {
    ...(o as unknown as RunState),
    map,
    hero: heroOf(o.loadout.hero),
    weapon: WEAPONS[o.loadout.weapon],
    grid: base.grid,
    dist: new Int16Array(cols * rows).fill(-1),
    enemies,
    boss: enemies.find((e) => e.id === o.boss) ?? null,
    events: [],
  } as RunState;
  fillFlow(s, o.distCell);
  return s;
}

// ---------- 결과 ----------

/** 다시 돌린 전투 → 판 결과 (기기의 결과 화면도 같은 식으로 만든다). deaths = '다시 도전'으로 이어 온 횟수 — 서버는 twelve_load 가 센 fails 를 넘긴다 */
export function reportOf(s: RunState, run: { id: string; map: string; mode: Mode; hero: string }, deaths: number): RunReport {
  return {
    run: run.id,
    map: run.map,
    mode: run.mode,
    hero: s.hero.id,
    // 서버는 한 판 LIMITS.maxTime 초까지만 받는다 (화면을 켜 둔 채 오래 세워 둔 판도 기록되게 자른다)
    time: Math.min(LIMITS.maxTime, Math.floor(s.t)),
    cleared: s.phase === 'clear',
    kills: { ...s.kills },
    elites: s.eliteKills,
    boss: s.bossDead,
    chest: s.chest,
    deaths,
    potions: s.used.map((r) => [...r]),
  };
}

/** 탑: 이 층까지 이 판에서 논 시간 (초, 정수). 층마다 최소 시간 아래로는 내리지 않는다 */
export const towerTime = (played: number, s: RunState, floor: number) => Math.max(Math.floor(played + Math.min(s.t, LIMITS.maxTime)), played + floorMinTime(floor));

/** 탑: 깬 층 다음에 들고 가는 물약 · 이어 가는 체력 · 마력 (보스 층 뒤에는 가득) */
export function towerNext(s: RunState, floor: number): { stock: number[][]; carry: { hp: number; mp: number } } {
  const st = s.stats;
  const heal = floorKind(floor) === 'boss' ? 1 : TOWER.heal;
  return { stock: s.stock.map((r) => [...r]), carry: { hp: Math.min(st.hp, s.p.hp + st.hp * heal), mp: Math.min(st.mp, s.p.mp + st.mp * heal) } };
}

export { noInput };
