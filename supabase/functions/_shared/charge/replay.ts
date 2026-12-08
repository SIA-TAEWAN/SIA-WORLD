/**
 * 시아돌격대 서버 검증 (charge-finish Edge Function · 화면 · 테스트가 같이 쓴다).
 *
 * ── 판 시뮬레이션 ──
 * sim.ts 의 step() 을 1초 60틱 고정으로 돌린다. 무작위가 없고(오늘의 길 코스는 날짜 씨앗), 계산은 + − × ÷ · Math.floor/round/sqrt
 * 와 dmath.ts 의 dpow 만 쓰므로 같은 입력이면 아이폰(JavaScriptCore)과 서버(V8)에서 비트 단위로 같은 결과가 나온다.
 * 판을 정하는 것: 스테이지 id(또는 끝없는 길 · 오늘의 길 + 날짜) · 대장 · 판을 시작할 때의 강화(charge_runs.upgrades).
 *
 * ── 입력 기록 (서버로 보내는 것) ──
 * 플레이어가 움직이는 것은 "손가락이 가리키는 좌우 위치"(RunState.targetX) 하나뿐이다. 화면은 틱마다 그 값을 정수 px 로
 * 맞춘 뒤(aimOf) step 하고, 그 값을 기록한다. 같은 값이 이어지는 구간을 `${값 36진법}` 또는 `${값 36진법}*${틱 수 36진법}`
 * 으로 쓰고 ',' 로 잇는다. 예) '0*2s,1,3,-5*a' = 0 을 100틱, 1, 3, −5 를 10틱. 빈 문자열 = 0틱.
 * 판이 끝난(클리어 · 전멸) 뒤의 입력은 넣지 않는다 (서버가 'after end' 로 거절). 기록이 판이 끝나기 전에 멈추면 그만두기(실패).
 *
 * ── 한 번에 ──
 * 판이 끝나면(그만두기 포함) 기록 전체를 한 번에 보내고, 서버가 처음부터 다시 돌린다. 봇 기준 틱당 1.4µs 안팎이라
 * 가장 긴 판(끝없는 길 1시간 = 216,000틱)도 0.3초쯤 — Edge Function CPU 한도(2초) 안이라 시아던전처럼 조각으로 나누지 않는다
 * (tests/replay.test.ts 가 잰다).
 */
import { modsOf, type Upgrades } from './growth.ts';
import { createRun, metersOf, progressOf, starsFor, step, type RunState } from './sim.ts';
import { DAILY_ID, ENDLESS_ID, dailyStage, endlessStage, stageOf, type StageDef } from './stages.ts';
import { missionStats, type MissionStats } from './missions.ts';

/** 같은 입력의 결과가 달라지는 규칙 · 판 변경이면 올린다 (SQL _charge_const('rules') 와 같이 — tests/sql.test.ts) */
export const CHARGE_RULES = 1;

export const TICKS_PER_SEC = 60;

export const REPLAY = {
  /** 스테이지 판 최대 틱 (SQL _charge_const('max_time') 1800초) */
  stageMaxTicks: 1800 * TICKS_PER_SEC,
  /** 끝없는 길 · 오늘의 길 최대 틱 (SQL endless_max_time 3600초) */
  endlessMaxTicks: 3600 * TICKS_PER_SEC,
  /** 기록 값의 범위 (손가락은 길 밖으로 얼마든지 끌 수 있다) */
  aimMax: 100_000,
  /** 기록 글자 수 상한 (1시간 내내 손가락을 움직여도 1MB 안팎) */
  chars: 3_000_000,
} as const;

export class ReplayError extends Error {}

export type RunMode = 'normal' | 'endless' | 'daily';

/** 손가락 위치 → 기록 값 (정수 px) */
export const aimOf = (x: number): number => {
  const v = Math.round(Number.isFinite(x) ? x : 0);
  return Math.max(-REPLAY.aimMax, Math.min(REPLAY.aimMax, v));
};

// ---------- 오늘의 길 씨앗 ----------

export const DAILY_GAME = 'charge';
export const DAILY_SALT = 'road';

/** shared/daily.js 의 dailySeed 와 같은 식 (FNV-1a 32비트) */
export function dailySeed(game: string, day: string, salt = ''): number {
  const s = `${game}:${day}:${salt}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** 그날 오늘의 길 코스 씨앗 */
export const dailySeedOf = (day: string): number => dailySeed(DAILY_GAME, day, DAILY_SALT) >>> 0;

/** 판 → 처음 모양 (서버가 charge_runs 의 stage_id · mode · daily_day 로 만든다). 없는 판이면 null */
export function courseOf(stageId: string, mode: RunMode, day?: string | null): StageDef | null {
  if (mode === 'daily') return stageId === DAILY_ID && typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? dailyStage(dailySeedOf(day)) : null;
  if (mode === 'endless') return stageId === ENDLESS_ID ? endlessStage() : null;
  if (mode !== 'normal') return null;
  return stageOf(stageId) ?? null;
}

// ---------- 기록 ----------

/** 기록을 이어서 적는 도구 (화면이 틱마다 push) */
export class LogWriter {
  /** [값, 틱 수] 구간 */
  segs: [number, number][] = [];
  ticks = 0;
  push(x: number): void {
    const last = this.segs[this.segs.length - 1];
    if (last && last[0] === x) last[1]++;
    else this.segs.push([x, 1]);
    this.ticks++;
  }
}

/** 구간들 앞에서 n 틱만큼 복사 */
export function takeTicks(segs: readonly (readonly [number, number])[], n: number): [number, number][] {
  const out: [number, number][] = [];
  let left = n;
  for (const [x, c] of segs) {
    if (left <= 0) break;
    const k = Math.min(c, left);
    out.push([x, k]);
    left -= k;
  }
  return out;
}

export const ticksOf = (segs: readonly (readonly [number, number])[]) => segs.reduce((a, s) => a + s[1], 0);

export function encodeLog(segs: readonly (readonly [number, number])[]): string {
  return segs.map(([x, n]) => (n === 1 ? x.toString(36) : `${x.toString(36)}*${n.toString(36)}`)).join(',');
}

/** 기록 글자 → 구간. 모양이 틀리면 'bad log', maxTicks 를 넘으면 'too long' */
export function decodeLog(log: unknown, maxTicks: number): [number, number][] {
  if (typeof log !== 'string') throw new ReplayError('bad log');
  if (log.length > REPLAY.chars) throw new ReplayError('too long');
  if (log === '') return [];
  const out: [number, number][] = [];
  let total = 0;
  for (const p of log.split(',')) {
    const m = /^(-?[0-9a-z]{1,4})(?:\*([0-9a-z]{1,4}))?$/.exec(p);
    if (!m) throw new ReplayError('bad log');
    const x = parseInt(m[1], 36);
    const n = m[2] === undefined ? 1 : parseInt(m[2], 36);
    if (!Number.isInteger(x) || Math.abs(x) > REPLAY.aimMax || !(n >= 1)) throw new ReplayError('bad log');
    total += n;
    if (total > maxTicks) throw new ReplayError('too long');
    out.push([x, n]);
  }
  return out;
}

// ---------- 다시 돌리기 ----------

/** 판을 새로 만든다 (기기와 서버가 똑같이) */
export function newRun(stage: StageDef, leaderId: string, upgrades: Upgrades): RunState {
  return createRun(stage, leaderId, modsOf(upgrades));
}

export const isOver = (s: RunState) => s.phase === 'clear' || s.phase === 'fail';

/** 기기와 서버가 같이 쓰는 한 틱: 기록 값을 목표로 두고 한 번 진행 */
export function tick(s: RunState, aim: number): void {
  s.targetX = aim;
  step(s);
}

/** 상태 s 에서 구간들을 이어서 돌린다 → 돈 틱 수. 판이 끝난 뒤에도 입력이 있으면 'after end' */
export function replayInto(s: RunState, segs: readonly (readonly [number, number])[]): number {
  let ticks = 0;
  for (const [x, n] of segs) {
    for (let i = 0; i < n; i++) {
      if (isOver(s)) throw new ReplayError('after end');
      tick(s, x);
      s.events.length = 0;
      ticks++;
    }
  }
  return ticks;
}

/** 서버가 기록하는 판 결과 (charge_finish_verified 의 인자) */
export interface VerifiedResult {
  /** 판 시간 (초, 내림) = 틱 ÷ 60 */
  time: number;
  cleared: boolean;
  troops: number;
  kills: number;
  /** 0~1, 소수 셋째 자리 */
  progress: number;
  meters: number;
  bosses: number;
  /** 상자에서 얻은 엽전 */
  crate: number;
  stars: number;
}

/** 다시 돌린 상태 → 결과 (그만두기 · 기록이 끝나기 전에 멈춤 = 실패) */
export function resultOf(s: RunState, ticks: number): VerifiedResult {
  const cleared = s.phase === 'clear';
  return {
    time: Math.floor(ticks / TICKS_PER_SEC),
    cleared,
    troops: Math.max(0, Math.floor(s.troops)),
    kills: Math.max(0, Math.floor(s.kills)),
    progress: Math.round(progressOf(s) * 1000) / 1000,
    meters: Math.max(0, metersOf(s)),
    bosses: s.bosses,
    crate: Math.max(0, Math.floor(s.crateCoins)),
    stars: starsFor(s),
  };
}

/** 판 하나를 처음부터 끝까지 한 번에 (테스트 · 테스트 모드) */
export function verifyWhole(stage: StageDef, leaderId: string, upgrades: Upgrades, log: unknown): VerifiedResult & { ticks: number; stats: MissionStats } {
  const max = stage.id === ENDLESS_ID || stage.id === DAILY_ID ? REPLAY.endlessMaxTicks : REPLAY.stageMaxTicks;
  const s = newRun(stage, leaderId, upgrades);
  const ticks = replayInto(s, decodeLog(log, max));
  // 하루 미션 통계 (missions.ts): 다시 돌린 판 상태에서. 기록이 끝난 곳이 판의 끝 (그만두기 포함)
  return { ...resultOf(s, ticks), ticks, stats: missionStats(s, ticks, true) };
}
