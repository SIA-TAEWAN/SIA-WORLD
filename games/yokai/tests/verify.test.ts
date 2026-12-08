import { describe, expect, it } from 'vitest';
import { VerifyError, YOKAI_RULES, verifyRun } from '../src/rules.ts';
import { FIX } from './fixtures.ts';

const real = FIX.find(f => !f.god)!;
const v = (log: unknown, map = real.map, char: string = real.char, rules: unknown = YOKAI_RULES, seed = real.seed) => verifyRun({ map, char, seed }, { log, rules });
const why = (f: () => unknown) => { try { f(); return null; } catch (e) { return e instanceof VerifyError ? e.message : `other: ${e}`; } };

describe('verifyRun (서버 다시 돌리기)', () => {
  it('봇 기록은 깸, 같은 기록은 언제나 같은 결과', () => {
    const a = v(real.log);
    expect(a).toMatchObject({ result: 'clear', ticks: real.ticks, score: real.score, deaths: 0 });
    expect(v(real.log)).toEqual(a);
    expect(a.ms).toBe(Math.floor((real.ticks * 1000) / 60));
    expect(a.codex.boss.length).toBe(1);
    expect(a.codex.foe.length).toBeGreaterThan(1);
  });
  it('중간에 멈춘 기록은 포기 (실패, 점수 0)', () => {
    const segs = real.log.split(',');
    expect(v(segs.slice(0, segs.length >> 1).join(','))).toMatchObject({ result: 'fail', why: 'quit', score: 0 });
    expect(v('')).toMatchObject({ result: 'fail', why: 'quit', ticks: 0 });
  });
  it('입력을 바꾸면 결과가 달라진다', () => {
    const segs = real.log.split(',');
    const cut = segs.map((s, k) => (k > segs.length / 3 ? 'A' + s.slice(1) : s)).join(',');
    // 멈춰 선 채로 목숨을 다 잃으면 기록이 남아 있어도 판이 끝남 → 'after end' 도 '다른 결과'
    const err = why(() => v(cut));
    if (err) expect(err).toBe('after end');
    else {
      const r = v(cut);
      expect(r.result === 'clear' && r.score === real.score && r.ticks === real.ticks).toBe(false);
    }
  });
  it('끝난 뒤 입력 · 옛 규칙 · 없는 맵 · 캐릭터 · 모양이 틀린 기록은 거절', () => {
    expect(why(() => v(real.log + ',C5'))).toBe('after end');
    expect(why(() => v(real.log, real.map, real.char, YOKAI_RULES + 1))).toBe('old rules');
    expect(why(() => v(real.log, 13))).toBe('no level');
    expect(why(() => v(real.log, real.map, 'wolf'))).toBe('no level');
    expect(why(() => v(real.log, real.map, 'toString'))).toBe('no level');
    expect(why(() => v('!!'))).toBe('bad log');
    expect(why(() => v(`C${(40 * 60 * 60 + 1).toString(36)}`))).toBe('too long');
  });
});
