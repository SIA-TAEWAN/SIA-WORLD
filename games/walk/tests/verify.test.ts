import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOG_CAP, STAGES, VerifyError, WALK_RULES, buildEndless, buildStage, createRun, encodeLog, step, endlessChunk, extendEndless, verifyRun } from '../src/rules.ts';
import { solveHard } from '../src/bot.ts';

const BOT = JSON.parse(readFileSync(new URL('./fixtures/bot.json', import.meta.url), 'utf8')) as { n: number; ticks: number; score: number; log: string }[];
const v = (stage: number | null, log: unknown, seed = 0, rules: unknown = WALK_RULES) => verifyRun({ stage, seed }, { log, rules });
const why = (f: () => unknown) => { try { f(); return null; } catch (e) { return e instanceof VerifyError ? e.message : `other: ${e}`; } };

describe('verifyRun', () => {
  const b1 = BOT[0];
  it('봇 기록은 깸 · 점수가 같다', () => {
    const r = v(1, b1.log);
    expect(r).toMatchObject({ stage: 1, result: 'clear', why: 'clear', score: b1.score, stars: 3, ticks: b1.ticks, misses: 0, gold: 1, distance: 0 });
  });
  it('다른 판에 보내면 깨지 못한다 (실패 또는 거절)', () => {
    const r = (() => { try { return v(2, b1.log); } catch (e) { return e; } })();
    if (r instanceof VerifyError) expect(r.message).toBe('after end');
    else expect((r as { result: string }).result).toBe('fail');
  });
  it('중간에 멈춘 기록은 포기(실패, 점수 0)', () => {
    const segs = b1.log.split(',');
    const r = v(1, segs.slice(0, Math.floor(segs.length / 2)).join(','));
    expect(r).toMatchObject({ result: 'fail', why: 'quit', score: 0, stars: 0 });
    expect(v(1, '')).toMatchObject({ result: 'fail', why: 'quit', ticks: 0 });
  });
  it('끝난 뒤에 입력이 더 있으면 거절', () => {
    expect(why(() => v(1, b1.log + ',2a'))).toBe('after end');
  });
  it('입력을 바꾸면 결과가 달라진다 (깸이 아니거나 점수 · 틱이 다름)', () => {
    // 봇은 평지에서도 뛰어 다닐 때가 있어 (빠르기 같음) 점프 하나를 빼면 같을 수 있다 → 중간부터 점프를 모두 뺀다
    const segs = b1.log.split(',');
    const i = segs.findIndex((s, k) => k > 20 && s[0] === '6');
    const cut = segs.map((s, k) => (k >= i && s[0] === '6' ? '2' + s.slice(1) : s));
    const r = v(1, cut.join(','));
    expect(r.result === 'clear' && r.score === b1.score && r.ticks === b1.ticks).toBe(false);
  });
  it('모양이 틀린 기록 · 상한을 넘은 기록 · 옛 규칙 · 없는 판은 거절', () => {
    expect(why(() => v(1, 'x1'))).toBe('bad log');
    expect(why(() => v(1, '2'))).toBe('bad log');
    expect(why(() => v(1, '20'))).toBe('bad log');
    expect(why(() => v(1, 42))).toBe('bad log');
    expect(why(() => v(1, '2a,,2a'))).toBe('bad log');
    expect(why(() => v(1, '8a'))).toBe('bad log');
    expect(why(() => v(1, `0${(LOG_CAP.stageTicks + 1).toString(36)}`))).toBe('too long');
    expect(why(() => v(1, Array(LOG_CAP.segments + 1).fill('01').join(',')))).toBe('too long');
    expect(why(() => v(1, b1.log, 0, WALK_RULES + 1))).toBe('old rules');
    expect(why(() => v(0, b1.log))).toBe('no level');
    expect(why(() => v(STAGES.length + 1, b1.log))).toBe('no level');
    expect(why(() => v(1.5, b1.log))).toBe('no level');
  });
  it('시간이 다 되면 실패 (끝난 뒤 입력은 거절)', () => {
    const limit = STAGES[0].limit * 60 + 600; // 모래시계를 주워도 넘는 틱
    const r = (() => { try { return v(1, `0${limit.toString(36)}`); } catch (e) { return (e as Error).message; } })();
    expect(r).toBe('after end');
    expect(v(1, `0${(STAGES[0].limit * 60).toString(36)}`)).toMatchObject({ result: 'fail', why: 'time' });
  });
  it('끝없는 모드: 씨앗마다 다시 돌려 거리를 정한다, 점수 = 거리', () => {
    let seed = 1;
    while (endlessChunk(seed, 0).spec[0] !== 'pond') seed++;
    const run = createRun({ endless: true, seed });
    const bits: number[] = [];
    while (!run.s.result) { step(run, 2, null); bits.push(2); }
    expect(why(() => v(null, encodeLog([...bits, 2]), seed))).toBe('after end');
    const r = v(null, encodeLog(bits), seed);
    expect(r.stage).toBeNull();
    expect(r.result).toBe('fail');
    expect(r.why).toBe('fall');
    expect(r.score).toBe(r.distance);
    expect(r.distance).toBeGreaterThan(0);
  });
});

describe('봇 (지금 돌려 봄)', () => {
  for (const n of [1, 13, 24, 36]) {
    it(`${n}판을 노미스로 깬다`, () => {
      const d = STAGES[n - 1];
      const r = solveHard(buildStage(d), { maxTicks: d.limit * 60 });
      expect(r).not.toBeNull();
      const res = v(n, r!.log);
      expect([res.result, res.misses]).toEqual(['clear', 0]);
    });
  }
  // 씨앗마다 따로 (한 it 이 오래 쉬지 않고 돌면 vitest 일꾼 RPC 가 시간 초과로 실패한다 — CI 에서 136초 걸려 실패함)
  for (const seed of [11, 22, 33]) {
    it(`끝없는 모드 처음 25조각을 한 번도 안 걸리고 시간 안에 간다 (씨앗 ${seed})`, () => {
      const w = buildEndless(seed);
      extendEndless(w, 25000);
      const r = solveHard(w, { goalX: w.gates[24].x, maxTicks: 60 * 60 * 10 });
      expect(r, `씨앗 ${seed}`).not.toBeNull();
      expect(r!.state.misses).toBe(0);
    }, 120_000);
  }
});
