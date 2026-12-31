/**
 * 판 기록 조각 보내기 (bubble-finish). 조각은 지역을 깰 때마다 + 판이 끝날 때 하나씩 생기고, 반드시 순서대로 보낸다.
 *
 *  - 한 번에 하나만 보낸다. 앞 조각이 아직 못 갔으면 뒤 조각과 이어 붙여 한 번에 보낸다 (기록은 ',' 로 이으면 그대로 이어진다).
 *    붙인 조각은 서버 한계(LIMITS.chunkTicks · chunkChars)를 넘지 않게.
 *  - 통신 오류 · 5xx: 같은 seq 로 조금씩 늦춰 다시 보낸다 (retryMs). 다 실패하면 멈추고 onError(.., false) → 화면이 retry() 로 다시.
 *    다시 보낼 때는 처음 보낸 묶음(n · log · final)을 그대로 보낸다 — 그 사이 새 조각이 줄에 서도 붙이지 않는다
 *    (앞 묶음이 서버에 닿았는데 답만 잃었으면, 더 붙인 묶음을 'stale seq' 로 보낸 것으로 쳐서 새 조각이 빠진다).
 *  - 'stale seq' 인데 서버 seq 가 지금 + 1: 앞서 보낸 묶음이 닿았는데 답만 못 받은 것 → 그 묶음만 보낸 것으로 친다.
 *  - 마지막 조각을 다시 보냈는데 'already finished': 역시 닿은 것으로 친다.
 *  - 그 밖의 거절(4xx)은 되돌릴 수 없다 → dead (이 판은 더 못 보낸다).
 */
import { LIMITS } from '../rules.ts';
import { ApiError, type BubbleApi, type ChunkResult } from '../net/api.ts';

interface Piece { log: string; ticks: number; final: boolean }

/**
 * 기록 조각 하나를 서버 한계(LIMITS.chunkTicks · chunkChars) 안의 조각들로 나눈다 (기록은 ',' 로 이으면 그대로 이어진다).
 * 긴 한 줄("v:n", n 이 한계보다 큼)은 틱 수를 쪼갠다. 판 끝(final)은 마지막 조각에만.
 */
export function splitPiece(log: string, ticks: number, final: boolean): Piece[] {
  if (ticks <= LIMITS.chunkTicks && log.length <= LIMITS.chunkChars) return [{ log, ticks, final }];
  const out: Piece[] = [];
  let parts: string[] = [];
  let t = 0, chars = 0;
  const flush = () => {
    if (!parts.length) return;
    out.push({ log: parts.join(','), ticks: t, final: false });
    parts = []; t = 0; chars = 0;
  };
  for (const part of log.split(',')) {
    const i = part.indexOf(':');
    const v = part.slice(0, i);
    let n = parseInt(part.slice(i + 1), 36);
    while (n > 0) {
      const take = Math.min(n, LIMITS.chunkTicks - t);
      const s = `${v}:${take.toString(36)}`;
      if (take <= 0 || chars + s.length + 1 > LIMITS.chunkChars) { flush(); continue; }
      parts.push(s); t += take; chars += s.length + 1; n -= take;
    }
  }
  flush();
  if (!out.length) out.push({ log: '', ticks: 0, final: false });
  out[out.length - 1].final = final;
  return out;
}

export interface SenderOptions {
  retryMs?: number[];
  sleep?: (ms: number) => Promise<void>;
}

export class ChunkSender {
  seq = 0;
  /** 마지막으로 받은 답 */
  last: ChunkResult | null = null;
  /** 판 끝 조각까지 서버가 받았다 */
  finished = false;
  /** 되돌릴 수 없는 거절 (이 판은 더 못 보냄) */
  dead: ApiError | null = null;
  /** 다시 보내기를 다 써서 멈춤 (retry() 로 다시) */
  stalled = false;
  onResult: ((r: ChunkResult) => void) | null = null;
  onError: ((e: unknown, fatal: boolean) => void) | null = null;
  private pending: Piece[] = [];
  /** 지금 seq 로 보내는 중인 묶음 (답을 받거나 닿은 것이 확인될 때까지 바꾸지 않는다) */
  private inflight: { n: number; log: string; final: boolean } | null = null;
  private busy: Promise<void> | null = null;
  private readonly retryMs: number[];
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly api: BubbleApi, readonly run: string, opts: SenderOptions = {}) {
    this.retryMs = opts.retryMs ?? [1500, 3000, 6000, 10000];
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** 아직 못 보낸 조각이 있다 */
  get waiting() { return this.pending.length > 0; }

  /** 조각 하나를 줄에 세우고 보내기 시작. 줄이 빌 때(또는 멈출 때)까지 기다리는 Promise */
  push(log: string, ticks: number, final: boolean): Promise<void> {
    if (this.finished || this.dead) return Promise.resolve();
    // 한 지역에 30분 넘게 머문 조각은 서버 한계(chunkTicks · chunkChars)를 넘는다 → 한계 안의 조각 여럿으로 나눈다
    this.pending.push(...splitPiece(log, ticks, final));
    this.stalled = false; // 끊겨서 멈췄어도 새 조각이 오면 다시 해 본다 (그 사이 인터넷이 돌아왔을 수 있다)
    return this.kick();
  }

  /** 멈춘 뒤 다시 보내기 */
  retry(): Promise<void> {
    this.stalled = false;
    return this.kick();
  }

  /** 지금 보내는 것이 끝날 때까지 */
  idle(): Promise<void> { return this.busy ?? Promise.resolve(); }

  private kick(): Promise<void> {
    this.busy ??= this.loop().finally(() => { this.busy = null; });
    return this.busy;
  }

  /** 앞에서부터 한계 안에서 이어 붙일 수 있는 만큼 */
  private take(): { n: number; log: string; final: boolean } {
    let n = 0, ticks = 0, chars = 0, final = false;
    const logs: string[] = [];
    for (const p of this.pending) {
      if (n > 0 && (ticks + p.ticks > LIMITS.chunkTicks || chars + p.log.length + 1 > LIMITS.chunkChars)) break;
      n++; ticks += p.ticks; chars += p.log.length + 1;
      if (p.log) logs.push(p.log);
      if (p.final) { final = true; break; }
    }
    return { n, log: logs.join(','), final };
  }

  private delivered(n: number, final: boolean) {
    this.inflight = null;
    this.pending.splice(0, n);
    if (final) { this.finished = true; this.pending = []; }
  }

  private async loop() {
    let attempt = 0;
    while (this.pending.length && !this.dead && !this.stalled) {
      this.inflight ??= this.take();
      const { n, log, final } = this.inflight;
      try {
        const res = await this.api.chunk(this.run, this.seq, log, final);
        this.seq = res.seq || this.seq + 1;
        this.last = res;
        this.delivered(n, final || res.final);
        attempt = 0;
        this.onResult?.(res);
      } catch (e) {
        if (e instanceof ApiError) {
          if (e.message === 'stale seq' && e.serverSeq === this.seq + 1) {
            this.seq++;
            this.delivered(n, final);
            attempt = 0;
            continue;
          }
          if (e.message === 'already finished' && final) {
            this.delivered(n, true);
            continue;
          }
          this.dead = e;
          this.onError?.(e, true);
          return;
        }
        if (attempt < this.retryMs.length) {
          await this.sleep(this.retryMs[attempt++]);
          continue;
        }
        this.stalled = true;
        this.onError?.(e, false);
        return;
      }
    }
  }
}
