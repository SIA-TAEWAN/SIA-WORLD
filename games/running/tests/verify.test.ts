import { describe, expect, it } from 'vitest';
import { DT, MIN_VALID_MS } from '../src/game/constants';
import { dailyTrack } from '../src/game/daily';
import { aiPress, type AiPlan } from '../src/game/ai';
import { newRunner, stepRunner, type Press } from '../src/game/sim';
import type { Obstacle } from '../src/game/track';
import {
  RACE_MAX_PRESSES, RACE_MAX_STEP, RACE_RULES, VerifyError, pressKindOf, verifyRun, type PressLog,
} from '../../../supabase/functions/_shared/race/verify.ts';

/**
 * 서버 기록 검증 (race-finish 가 쓰는 _shared/race/verify.ts):
 * 정상으로 달린 판의 누름 기록은 그대로 받고(같은 기록), 손댄 기록 · 거짓 기록은 거절한다.
 */

const DAYS = ['2026-11-20', '2026-11-23', '2026-12-01', '2026-12-03', '2027-01-15'];

/** 계획대로(잘 넘기 / 실수 섞기 / 쓸데없는 누름) 달리며 실제로 들어간 누름을 적는다 — 기기(RaceGame)가 적는 것과 같은 방식 */
function botRun(obs: readonly Obstacle[], plan: AiPlan, extra: (step: number) => Press = () => false): { ms: number; presses: PressLog } {
  const r = newRunner();
  const presses: PressLog = [];
  for (let step = 1; step <= RACE_MAX_STEP && r.finishMs === null; step++) {
    let p = aiPress(r, obs, plan);
    if (!p) p = extra(step);
    stepRunner(r, obs, p);
    if (p) {
      const k = pressKindOf(r.events);
      if (k !== null) presses.push([step, k]);
    }
    r.events.length = 0;
  }
  return { ms: r.finishMs!, presses };
}

const plan = (obs: readonly Obstacle[], missEvery = 0): AiPlan => ({
  react: 0.15,
  jump: Object.fromEntries(obs.map((o, i) => [o.id, missEvery && i % missEvery === 1 ? o.kind === 'boost' : o.kind !== 'boost'])),
});

const why = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    if (e instanceof VerifyError) return e.message;
    throw e;
  }
  return 'ok';
};

describe('정상 판은 그대로 받는다 (여러 날짜 · 실수 · 쓸데없는 누름)', () => {
  it('다시 달린 기록 = 기기 기록', () => {
    for (const day of DAYS) {
      const obs = dailyTrack(day);
      let s = 12345;
      const noise = () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const v = s / 0x100000000;
        return v < 0.01 ? 'jump' : v < 0.02 ? 'slide' : false;
      };
      for (const run of [botRun(obs, plan(obs)), botRun(obs, plan(obs, 3)), botRun(obs, plan(obs, 4), noise)]) {
        expect(run.ms).toBeGreaterThanOrEqual(MIN_VALID_MS);
        expect(verifyRun({ rules: RACE_RULES, day, presses: run.presses, ms: run.ms })).toMatchObject({ ms: run.ms, presses: run.presses });
      }
    }
  });
  it('출발만 하고 아무것도 안 넘어도 (넘어지며) 완주 기록이 맞다', () => {
    const day = DAYS[1];
    const r = newRunner();
    const obs = dailyTrack(day);
    for (let step = 1; r.finishMs === null; step++) {
      stepRunner(r, obs, step === 30);
      r.events.length = 0;
    }
    expect(verifyRun({ rules: RACE_RULES, day, presses: [[30, 0]], ms: r.finishMs })).toMatchObject({ ms: r.finishMs, presses: [[30, 0]] });
  });
});

describe('손댄 기록 · 거짓 기록은 거절', () => {
  const day = DAYS[1];
  const obs = dailyTrack(day);
  const run = botRun(obs, plan(obs));
  const ok = { rules: RACE_RULES, day, presses: run.presses, ms: run.ms };

  it('기록(ms)만 바꾸면 bad result (27초에 1위 만들기)', () => {
    expect(why(() => verifyRun({ ...ok, ms: 27000 }))).toBe('bad result');
    expect(why(() => verifyRun({ ...ok, ms: run.ms - 1 }))).toBe('bad result');
    expect(why(() => verifyRun({ ...ok, ms: String(run.ms) }))).toBe('bad result');
  });
  it('누름 없이 · 출발만 · 형식이 이상하면 거절', () => {
    expect(why(() => verifyRun({ ...ok, presses: [] }))).toBe('bad log');
    expect(why(() => verifyRun({ ...ok, presses: null }))).toBe('bad log');
    expect(why(() => verifyRun({ ...ok, presses: [[10, 3]] }))).toBe('bad log');
    expect(why(() => verifyRun({ ...ok, presses: [[0, 0]] }))).toBe('bad log');
    expect(why(() => verifyRun({ ...ok, presses: [[5.5, 0]] }))).toBe('bad log');
    expect(why(() => verifyRun({ ...ok, presses: [[RACE_MAX_STEP + 1, 0]] }))).toBe('bad log');
    expect(why(() => verifyRun({ ...ok, presses: [[20, 0], [20, 1]] }))).toBe('bad log');
    expect(why(() => verifyRun({ ...ok, presses: Array.from({ length: RACE_MAX_PRESSES + 1 }, (_, i) => [i + 1, 1]) }))).toBe('bad log');
  });
  it('들어가지 않은 누름 · 종류가 다른 누름 · 도착 뒤 누름이 끼면 bad log', () => {
    // 공중(점프 다음 걸음)에 점프를 하나 더 끼운다
    const j = run.presses.findIndex(([, k]) => k === 1);
    const air: PressLog = [...run.presses.slice(0, j + 1), [run.presses[j][0] + 1, 1], ...run.presses.slice(j + 1)];
    expect(why(() => verifyRun({ ...ok, presses: air }))).toBe('bad log');
    // 출발을 점프로 적음
    const kind: PressLog = run.presses.map(([s, k], i) => [s, i === 0 ? 1 : k]);
    expect(why(() => verifyRun({ ...ok, presses: kind }))).toBe('bad log');
    const after: PressLog = [...run.presses, [Math.ceil(run.ms / 1000 / DT) + 50, 1]];
    expect(why(() => verifyRun({ ...ok, presses: after }))).toBe('bad log');
  });
  it('누름을 하나 빼면(허들에 걸림) 기록이 달라져 거절', () => {
    const i = run.presses.findIndex(([, k], n) => n > 0 && k === 1);
    const dropped = run.presses.filter((_, n) => n !== i);
    expect(why(() => verifyRun({ ...ok, presses: dropped }))).not.toBe('ok');
  });
  it('다른 날짜 트랙 · 옛 규칙 · 이상한 날짜', () => {
    expect(why(() => verifyRun({ ...ok, day: '2026-11-24' }))).not.toBe('ok');
    expect(why(() => verifyRun({ ...ok, day: '2026-13-01' }))).toBe('bad day');
    expect(why(() => verifyRun({ ...ok, rules: RACE_RULES + 1 }))).toBe('old rules');
    expect(why(() => verifyRun({ ...ok, rules: undefined }))).toBe('old rules');
  });
  it('90초 안에 못 들어오면 no finish', () => {
    expect(why(() => verifyRun({ ...ok, presses: [[10800, 0]], ms: 90000 }))).toBe('no finish');
  });
});
