import { describe, expect, it } from 'vitest';
import { LOG_CAP, LogReader, LogWriter, decodeLog, encodeLog } from '../src/rules.ts';
import { why } from './helpers.ts';

describe('입력 기록', () => {
  it('묶고 풀면 같은 입력', () => {
    const bits = [0, 0, 4, 4, 4, 70, 127, 127, 1];
    const s = encodeLog(bits);
    expect(s).toBe('0.2,4.3,1y.1,3j.2,1.1');
    const r = new LogReader(decodeLog(s, 100));
    const back: number[] = [];
    for (let b = r.next(); b !== null; b = r.next()) back.push(b);
    expect(back).toEqual(bits);
    const w = new LogWriter();
    bits.forEach((b) => w.push(b));
    expect(w.toString()).toBe(s);
    expect(w.ticks).toBe(bits.length);
    expect(encodeLog([])).toBe('');
    expect(decodeLog('', 10)).toEqual([]);
  });
  it('14비트 입력 (전투 일제 사격 · 자동 · 대형 · 포탄 줄)도 그대로, 예전 0~127 기록도 읽힌다', () => {
    const bits = [0, 128, 256 | 4, 10239, 16383, 70];
    const r = new LogReader(decodeLog(encodeLog(bits), 100));
    const back: number[] = [];
    for (let b = r.next(); b !== null; b = r.next()) back.push(b);
    expect(back).toEqual(bits);
    expect(decodeLog('1y.1,3j.2', 10)).toEqual([[70, 1], [127, 2]]);
  });
  it('모양이 틀리거나 상한을 넘으면 거절', () => {
    expect(why(() => decodeLog(5, 10))).toBe('bad log');
    expect(why(() => decodeLog('4', 10))).toBe('bad log');
    expect(why(() => decodeLog('4.0', 10))).toBe('bad log');
    expect(why(() => decodeLog((16384).toString(36) + '.1', 10))).toBe('bad log'); // 14비트 넘음
    expect(why(() => decodeLog('zzzz.1', 10))).toBe('bad log');
    expect(why(() => decodeLog('4.1,,4.1', 10))).toBe('bad log');
    expect(why(() => decodeLog('4.b', 10))).toBe('too long');
    expect(why(() => decodeLog('x'.repeat(LOG_CAP.chars + 1), 10))).toBe('too long');
  });
});
