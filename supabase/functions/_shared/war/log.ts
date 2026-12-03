/**
 * 틱별 입력 기록 묶기 · 풀기 (전투 · 요새 공격 · 열차 습격 공용).
 * 입력은 틱마다 0~16383 정수(14비트 묶음 LOG_BITS, 뜻은 battle.ts · action.ts 맨 위; 예전 기록은 0~127 = 값 1~2글자). 같은 값이 이어지는 구간을 '값.틱수' (둘 다 36진수) 로 적고 ',' 로 잇는다.
 *   '4.1a,0.5' = 값 4 를 46틱, 값 0 을 5틱. 빈 문자열 = 0틱.
 */
import { LOG_CAP } from './config.ts';

export class LogError extends Error {}

/** 한 틱 입력 최대값 (battle.ts BITS_MASK 와 같다) */
export const LOG_BITS = 16383;

const seg = (b: number, n: number) => `${b.toString(36)}.${n.toString(36)}`;

/** 틱별 입력 → 기록 글자 */
export function encodeLog(bits: ArrayLike<number>): string {
  const w = new LogWriter();
  for (let i = 0; i < bits.length; i++) w.push(bits[i]);
  return w.toString();
}

/** 기록을 이어서 적는 도구 (화면이 틱마다 push) */
export class LogWriter {
  private segs: string[] = [];
  private cur = -1;
  private n = 0;
  ticks = 0;
  push(bits: number): void {
    const b = bits & LOG_BITS;
    if (b === this.cur) this.n++;
    else {
      if (this.n > 0) this.segs.push(seg(this.cur, this.n));
      this.cur = b;
      this.n = 1;
    }
    this.ticks++;
  }
  /** 처음부터 다시 적기 */
  reset(): void {
    this.segs = [];
    this.cur = -1;
    this.n = 0;
    this.ticks = 0;
  }
  toString(): string {
    return this.n > 0 ? [...this.segs, seg(this.cur, this.n)].join(',') : this.segs.join(',');
  }
  get segments(): number {
    return this.segs.length + (this.n > 0 ? 1 : 0);
  }
}

/** 기록 글자 → [값, 틱 수] 구간들. 모양이 틀리거나 상한을 넘으면 LogError('bad log' | 'too long') */
export function decodeLog(log: unknown, maxTicks: number): [number, number][] {
  if (typeof log !== 'string') throw new LogError('bad log');
  if (log.length > LOG_CAP.chars) throw new LogError('too long');
  if (log === '') return [];
  const parts = log.split(',');
  if (parts.length > LOG_CAP.segments) throw new LogError('too long');
  const out: [number, number][] = [];
  let total = 0;
  for (const p of parts) {
    const m = /^([0-9a-z]{1,3})\.([0-9a-z]{1,4})$/.exec(p);
    if (!m) throw new LogError('bad log');
    const b = parseInt(m[1], 36);
    const n = parseInt(m[2], 36);
    if (!(b >= 0 && b <= LOG_BITS) || !(n >= 1)) throw new LogError('bad log');
    total += n;
    if (total > maxTicks) throw new LogError('too long');
    out.push([b, n]);
  }
  return out;
}

/** 구간들을 틱마다 하나씩 돌려주는 읽개 (끝나면 null) */
export class LogReader {
  private k = 0;
  private i = 0;
  private segs: [number, number][];
  constructor(segs: [number, number][]) {
    this.segs = segs;
  }
  next(): number | null {
    while (this.k < this.segs.length && this.i >= this.segs[this.k][1]) {
      this.k++;
      this.i = 0;
    }
    if (this.k >= this.segs.length) return null;
    this.i++;
    return this.segs[this.k][0];
  }
}
