/**
 * 입력 기록 묶기 · 풀기 (config.ts 맨 위 설명). 틱마다 입력 비트 0~7.
 * '2a,6c' = 비트 2 를 10틱, 비트 6 을 12틱. 빈 문자열 = 0틱.
 */
import { LOG_CAP } from './config.ts';

export class LogError extends Error {}

/** 틱별 입력 → 기록 글자 */
export function encodeLog(bits: ArrayLike<number>): string {
  const out: string[] = [];
  let i = 0;
  while (i < bits.length) {
    const b = bits[i] & 7;
    let n = 1;
    while (i + n < bits.length && (bits[i + n] & 7) === b) n++;
    out.push(`${b}${n.toString(36)}`);
    i += n;
  }
  return out.join(',');
}

/** 기록을 이어서 적는 도구 (화면이 틱마다 push) */
export class LogWriter {
  private segs: string[] = [];
  private cur = -1;
  private n = 0;
  ticks = 0;
  push(bits: number): void {
    const b = bits & 7;
    if (b === this.cur) this.n++;
    else {
      if (this.n > 0) this.segs.push(`${this.cur}${this.n.toString(36)}`);
      this.cur = b;
      this.n = 1;
    }
    this.ticks++;
  }
  toString(): string {
    return this.n > 0 ? [...this.segs, `${this.cur}${this.n.toString(36)}`].join(',') : this.segs.join(',');
  }
  /** 구간 수 (상한 확인용) */
  get segments(): number {
    return this.segs.length + (this.n > 0 ? 1 : 0);
  }
}

/** 기록 글자 → [비트, 틱 수] 구간들. 모양이 틀리거나 상한을 넘으면 LogError('bad log' | 'too long') */
export function decodeLog(log: unknown, maxTicks: number): [number, number][] {
  if (typeof log !== 'string') throw new LogError('bad log');
  if (log.length > LOG_CAP.chars) throw new LogError('too long');
  if (log === '') return [];
  const parts = log.split(',');
  if (parts.length > LOG_CAP.segments) throw new LogError('too long');
  const out: [number, number][] = [];
  let total = 0;
  for (const p of parts) {
    if (!/^[0-7][0-9a-z]{1,4}$/.test(p)) throw new LogError('bad log');
    const n = parseInt(p.slice(1), 36);
    if (!(n >= 1)) throw new LogError('bad log');
    total += n;
    if (total > maxTicks) throw new LogError('too long');
    out.push([p.charCodeAt(0) - 48, n]);
  }
  return out;
}
