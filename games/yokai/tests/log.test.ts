import { describe, expect, it } from 'vitest';
import { LOG_ABC, LogError, LogWriter, decodeLog, encodeLog } from '../src/rules.ts';

describe('입력 기록', () => {
  it('묶기 → 풀기 = 원래대로, LogWriter 와 encodeLog 가 같다', () => {
    let seed = 12345;
    const bits: number[] = [];
    for (let i = 0; i < 5000; i++) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      const b = (seed >>> 16) & 63;
      const n = 1 + ((seed >>> 8) % 40);
      for (let k = 0; k < n; k++) bits.push(b);
    }
    const log = encodeLog(bits);
    const w = new LogWriter();
    for (const b of bits) w.push(b);
    expect(w.toString()).toBe(log);
    expect(w.ticks).toBe(bits.length);
    const back: number[] = [];
    for (const [b, n] of decodeLog(log, 1e9)) for (let k = 0; k < n; k++) back.push(b);
    expect(back).toEqual(bits);
    expect(LOG_ABC).toHaveLength(64);
  });

  it('모양이 틀리거나 너무 길면 거절', () => {
    expect(() => decodeLog('C', 100)).toThrow(LogError);
    expect(() => decodeLog('C0', 100)).toThrow(LogError);
    expect(() => decodeLog('!3', 100)).toThrow(LogError);
    expect(() => decodeLog(5, 100)).toThrow(LogError);
    expect(() => decodeLog('C2t', 100)).toThrow('too long');
    expect(decodeLog('', 100)).toEqual([]);
    expect(decodeLog('C3,S9', 100)).toEqual([[2, 3], [18, 9]]);
  });
});
