/**
 * 입력 기록 묶기 · 풀기 (config.ts 맨 위 설명). 틱마다 입력 비트 0~63.
 * 'C3,S9' = 비트 2 (→) 를 3틱, 비트 18 (→+점프) 을 9틱. 빈 문자열 = 0틱.
 */
import { LOG_ABC, LOG_CAP } from './config.ts';

export class LogError extends Error {}

const seg = (b: number, n: number) => `${LOG_ABC[b & 63]}${n.toString(36)}`;

/** 틱별 입력 → 기록 글자 */
export function encodeLog(bits: ArrayLike<number>): string {
  const out: string[] = [];
  let i = 0;
  while (i < bits.length) {
    const b = bits[i] & 63;
    let n = 1;
    while (i + n < bits.length && (bits[i + n] & 63) === b) n++;
    out.push(seg(b, n));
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
    const b = bits & 63;
    if (b === this.cur) this.n++;
    else {
      if (this.n > 0) this.segs.push(seg(this.cur, this.n));
      this.cur = b;
      this.n = 1;
    }
    this.ticks++;
  }
  toString(): string {
    return this.n > 0 ? [...this.segs, seg(this.cur, this.n)].join(',') : this.segs.join(',');
  }
  /** 구간 수 (상한 확인용) */
  get segments(): number {
    return this.segs.length + (this.n > 0 ? 1 : 0);
  }
}

/** 기록 글자 → [비트, 틱 수] 구간들. 모양이 틀리거나 상한을 넘으면 LogError('bad log' | 'too long') */
export function decodeLog(log: unknown, maxTicks: number = LOG_CAP.ticks): [number, number][] {
  if (typeof log !== 'string') throw new LogError('bad log');
  if (log.length > LOG_CAP.chars) throw new LogError('too long');
  if (log === '') return [];
  const parts = log.split(',');
  if (parts.length > LOG_CAP.segments) throw new LogError('too long');
  const out: [number, number][] = [];
  let total = 0;
  for (const p of parts) {
    if (!/^[A-Za-z0-9_-][0-9a-z]{1,5}$/.test(p)) throw new LogError('bad log');
    const b = LOG_ABC.indexOf(p[0]);
    const n = parseInt(p.slice(1), 36);
    if (b < 0 || !(n >= 1)) throw new LogError('bad log');
    total += n;
    if (total > maxTicks) throw new LogError('too long');
    out.push([b, n]);
  }
  return out;
}
