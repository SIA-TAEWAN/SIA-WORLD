import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { UPGRADES, type Upgrades } from '../src/data/growth';
import { STAGES, dailyStage, endlessStage, stageOf, type StageDef } from '../src/data/stages';
import { autopilot } from '../src/game/autopilot';
import {
  CHARGE_RULES,
  LogWriter,
  REPLAY,
  ReplayError,
  aimOf,
  courseOf,
  dailySeedOf,
  decodeLog,
  encodeLog,
  isOver,
  newRun,
  replayInto,
  resultOf,
  takeTicks,
  tick,
  verifyWhole,
} from '../../../supabase/functions/_shared/charge/replay.ts';
import { dailySeed } from '../src/game/daily';
import { missionStats } from '../../../supabase/functions/_shared/charge/missions.ts';

const MAX_UP: Upgrades = Object.fromEntries(UPGRADES.map((u) => [u.key, u.max]));
const MID_UP: Upgrades = Object.fromEntries(UPGRADES.map((u) => [u.key, Math.round(u.max / 2)]));

/** 기기처럼: 틱마다 손가락 위치(여기서는 자동 조종 + 흔들림)를 정수로 맞춰 기록하고 한 틱 */
function play(stage: StageDef, leader: string, up: Upgrades, maxTicks: number, wobble = 0) {
  const s = newRun(stage, leader, up);
  const log = new LogWriter();
  let i = 0;
  while (!isOver(s) && i < maxTicks) {
    // 사람 손처럼 소수점이 섞인 값 (aimOf 가 정수로 맞춘다)
    const raw = autopilot(s) + (wobble ? Math.sin(i * 0.37) * wobble : 0) + 0.31;
    const aim = aimOf(raw);
    tick(s, aim);
    s.events.length = 0;
    log.push(aim);
    i++;
  }
  return { s, log };
}

describe('기록 글자', () => {
  it('묶고 풀면 같다', () => {
    const segs: [number, number][] = [[0, 100], [1, 1], [-5, 10], [279, 3], [-99999, 1]];
    expect(encodeLog(segs)).toBe('0*2s,1,-5*a,7r*3,-255r');
    expect(decodeLog(encodeLog(segs), 1000)).toEqual(segs);
    expect(decodeLog('', 10)).toEqual([]);
  });
  it('모양이 틀리거나 너무 길면 거절', () => {
    expect(() => decodeLog('0*0', 100)).toThrow(ReplayError);
    expect(() => decodeLog('x y', 100)).toThrow('bad log');
    expect(() => decodeLog('0*2s', 50)).toThrow('too long');
    expect(() => decodeLog(42, 50)).toThrow('bad log');
    expect(() => decodeLog('zzzzz', 50)).toThrow('bad log');
    expect(() => decodeLog((REPLAY.aimMax + 1).toString(36), 50)).toThrow('bad log');
  });
});

describe('다시 돌리기', () => {
  it('규칙 판본은 1 이상', () => expect(CHARGE_RULES).toBeGreaterThanOrEqual(1));

  it('기기에서 돌린 판을 기록대로 다시 돌리면 결과가 같다 (스테이지 여러 개, 대장 여러 명)', () => {
    const picks: [string, string, Upgrades][] = [['1-1', 'rat', {}], ['1-5', 'cat', {}], ['3-2', 'tiger', MID_UP], ['7-5', 'pig', MAX_UP], ['12-5', 'dragon', MAX_UP]];
    for (const [id, leader, up] of picks) {
      const st = stageOf(id)!;
      const { s, log } = play(st, leader, up, REPLAY.stageMaxTicks, 40);
      const v = verifyWhole(st, leader, up, encodeLog(log.segs));
      expect(v.ticks).toBe(log.ticks);
      expect(v).toEqual({ ...resultOf(s, log.ticks), ticks: log.ticks, stats: missionStats(s, log.ticks, true) });
      expect(v.troops).toBe(s.troops);
    }
  }, 60_000);

  it('보통 강화 + 자동 조종: 60스테이지 모두 서버 검증으로 클리어 (거짓 거절 없음)', () => {
    let stars = 0;
    for (const st of STAGES) {
      const f = (st.region - 1) / 11;
      const up: Upgrades = Object.fromEntries(UPGRADES.filter((u) => u.key !== 'coin').map((u) => [u.key, Math.round(u.max * f)]));
      const { s, log } = play(st, 'rat', up, REPLAY.stageMaxTicks);
      const v = verifyWhole(st, 'rat', up, encodeLog(log.segs));
      expect(v.cleared, st.id).toBe(true);
      expect(v.troops).toBe(s.troops);
      stars += v.stars;
    }
    expect(stars).toBeGreaterThan(60);
  }, 60_000);

  it('바꾼 기록 · 판이 끝난 뒤의 입력 · 다른 대장 · 다른 강화는 결과가 다르거나 거절된다', () => {
    const st = stageOf('2-3')!;
    const { s, log } = play(st, 'rat', {}, REPLAY.stageMaxTicks);
    expect(isOver(s)).toBe(true);
    const good = encodeLog(log.segs);
    // 끝난 뒤에도 입력
    expect(() => verifyWhole(st, 'rat', {}, `${good},0*3c`)).toThrow('after end');
    // 가운데에 서 있기만 한 기록은 같은 결과를 못 낸다
    let lazySame = false;
    try {
      const lazy = verifyWhole(st, 'rat', {}, encodeLog([[0, log.ticks]]));
      lazySame = lazy.troops === s.troops && lazy.cleared === (s.phase === 'clear');
    } catch (e) {
      expect((e as Error).message).toBe('after end');
    }
    expect(lazySame).toBe(false);
    // 기록이 중간에 멈추면 그만두기(실패)
    const half = verifyWhole(st, 'rat', {}, encodeLog(takeTicks(log.segs, Math.floor(log.ticks / 2))));
    expect(half.cleared).toBe(false);
    expect(half.stars).toBe(0);
    expect(half.progress).toBeGreaterThan(0);
    expect(half.progress).toBeLessThan(1);
    // 강화가 다르면 결과도 다르다 (서버는 판을 시작할 때의 강화로 돌린다)
    let strongSame = false;
    try {
      const strong = verifyWhole(st, 'rat', MAX_UP, good);
      strongSame = strong.troops === s.troops && strong.ticks === log.ticks && strong.kills === s.kills;
    } catch (e) {
      expect((e as Error).message).toBe('after end');
    }
    expect(strongSame).toBe(false);
  });

  it('판 → 처음 모양: 서버가 판 줄로 같은 코스를 만든다', () => {
    expect(courseOf('1-3', 'normal')).toBe(stageOf('1-3'));
    expect(courseOf('nope', 'normal')).toBeNull();
    expect(courseOf('endless', 'endless')?.items).toEqual(endlessStage().items);
    expect(courseOf('endless', 'normal')).toBeNull();
    expect(courseOf('daily', 'daily', '2026-12-03')?.items).toEqual(dailyStage(dailySeedOf('2026-12-03')).items);
    expect(courseOf('daily', 'daily', null)).toBeNull();
    expect(courseOf('daily', 'endless')).toBeNull();
    expect(dailySeedOf('2026-12-03')).toBe(dailySeed('charge', '2026-12-03', 'road'));
  });

  it('가장 긴 판(끝없는 길 1시간)도 서버 CPU 한도 안에서 한 번에 돈다 (그래서 조각으로 나누지 않는다)', () => {
    const st = dailyStage(dailySeedOf('2026-12-03'));
    const { log } = play(st, 'dragon', MAX_UP, REPLAY.endlessMaxTicks, 20);
    // 세 번 재서 가장 빠른 값으로 본다 (다른 시험과 함께 돌 때 한 번만 재면 부하로 흔들린다)
    let ms = Infinity;
    let n = 0;
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      const s = newRun(st, 'dragon', MAX_UP);
      n = replayInto(s, log.segs);
      ms = Math.min(ms, performance.now() - t0);
    }
    const perTick = (ms * 1000) / n;
    console.log(`끝없는 길 봇: ${n}틱 (${Math.round(n / 60)}초), ${Math.round(ms)}ms, 틱당 ${perTick.toFixed(2)}µs, 기록 ${encodeLog(log.segs).length}글자`);
    // 1시간짜리(216,000틱)도 1.5초 안에 (Edge Function CPU 한도 2초. 이 기계에서 틱당 1.4µs ≈ 0.3초, 여러 시험이 함께 돌아 느려져도)
    expect((perTick * REPLAY.endlessMaxTicks) / 1000).toBeLessThan(1500);
  }, 60_000);
});

describe('엔진마다 같은 결과', () => {
  it('판 규칙 파일은 엔진마다 마지막 자리가 다를 수 있는 Math 함수를 쓰지 않는다 (dmath.ts 의 dpow 를 쓴다)', () => {
    const dir = new URL('../../../supabase/functions/_shared/charge/', import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts') && f !== 'dmath.ts' && f !== 'autopilot.ts');
    expect(files).toContain('sim.ts');
    for (const f of files) {
      const code = readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(code.match(/Math\.(pow|exp|log\w*|sin|cos|tan|asin\w*|acos\w*|atan\w*|cbrt|hypot|random|fround|expm1)\b/g) ?? [], f).toEqual([]);
      expect(code.includes('**'), f).toBe(false);
    }
  });
});
