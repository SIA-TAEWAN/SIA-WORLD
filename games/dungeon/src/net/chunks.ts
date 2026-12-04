/**
 * 판 기록 조각 보내기 (dungeon-finish). 시아보글 game/chunks.ts 와 같은 방식에 저장 지점 · 명령을 더했다.
 * 조각은 장을 깰 때 · 다음 장을 시작할 때(저장 지점) · 판이 끝날 때 · 한 장이 10분을 넘을 때 하나씩 생기고, 반드시 순서대로 보낸다.
 *
 *  - 한 번에 하나만 보낸다. 앞 조각이 아직 못 갔으면 뒤 조각과 이어 붙여 한 번에 보낸다 (입력은 ',', 명령은 ';' 로 이으면 그대로 이어진다).
 *    붙인 조각은 서버 한계(SERVER.chunkTicks)를 넘지 않고, 저장 지점 조각(save)이나 끝 조각(final)에서 멈춘다 — 저장 지점이 묻히지 않게.
 *  - 통신 오류 · 5xx: 같은 seq 로 한 번 더 보낸다 (retryMs). 그래도 안 되면 멈추고 onError(.., false) → 다음 조각이 생기거나 화면이 retry() 하면 다시.
 *    다시 보낼 때는 처음 보낸 묶음을 그대로 보낸다 — 그 사이 새 조각이 줄에 서도 붙이지 않는다
 *    (앞 묶음이 서버에 닿았는데 답만 잃었으면, 더 붙인 묶음을 'stale seq' 로 보낸 것으로 쳐서 새 조각이 빠진다).
 *  - 'stale seq' 인데 서버 seq 가 지금 + 1 이고 이 묶음을 앞서 보냈다가 통신 오류를 봤으면: 닿았는데 답만 못 받은 것 → 그 묶음만 보낸 것으로 친다.
 *    처음 보낸 묶음의 'stale seq' 는 다른 탭 · 기기가 이어하기(dungeon_load, seq + 2)를 한 것 → dead (예전 탭이 새 판 위에 기록하지 않게).
 *  - 마지막 조각을 다시 보냈는데 'already finished': 역시 닿은 것으로 친다.
 *  - 그 밖의 거절(4xx)은 되돌릴 수 없다 → dead (이 판은 더 못 보낸다).
 */
import { SERVER } from '../../../../supabase/functions/_shared/dungeon/server.ts';
import { ApiError, type ChunkAnswer, type DungeonApi } from './api.ts';

export interface Piece { log: string; cmds: string; ticks: number; final: boolean; save: boolean }
/** tried = 이 묶음을 보냈다가 통신 오류(답 없음)를 본 적이 있다 — 서버에 닿았을 수도 있다 */
interface Batch { n: number; log: string; cmds: string; final: boolean; tried?: boolean; waits?: number }

export interface SenderOptions {
  retryMs?: number[];
  sleep?: (ms: number) => Promise<void>;
}

/** 'too fast' 를 받았을 때: 30초마다 다시, 40번 (20분) 까지 — 그래도 안 되면 그때 멈춘다 */
const TOO_FAST_WAIT_MS = 30_000, TOO_FAST_TRIES = 40;

export class ChunkSender {
  /** 마지막으로 받은 답 */
  last: ChunkAnswer | null = null;
  /** 판 끝 조각까지 서버가 받았다 */
  finished = false;
  /** 되돌릴 수 없는 거절 (이 판은 더 못 보냄) */
  dead: ApiError | null = null;
  /** 다시 보내기를 다 써서 멈춤 (retry() · 다음 push 로 다시) */
  stalled = false;
  onResult: ((r: ChunkAnswer) => void) | null = null;
  onError: ((e: unknown, fatal: boolean) => void) | null = null;
  private pending: Piece[] = [];
  /** 지금 seq 로 보내는 중인 묶음 (답을 받거나 닿은 것이 확인될 때까지 바꾸지 않는다) */
  private inflight: Batch | null = null;
  private busy: Promise<void> | null = null;
  private readonly retryMs: number[];
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly api: DungeonApi, readonly run: string, public seq = 0, opts: SenderOptions = {}) {
    this.retryMs = opts.retryMs ?? [2000];
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** 아직 서버가 받지 않은 조각이 있다 */
  get waiting() { return this.pending.length > 0; }

  /** 조각 하나를 줄에 세우고 보내기 시작 (멈춰 있었으면 다시). 줄이 빌 때(또는 멈출 때)까지 기다리는 Promise */
  push(p: Piece): Promise<void> {
    if (this.finished || this.dead) return Promise.resolve();
    if (p.ticks === 0 && !p.final && !p.cmds) return this.kick();
    this.pending.push(p);
    this.stalled = false;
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

  /** 앞에서부터 한계 안에서 이어 붙일 수 있는 만큼 (저장 지점 · 끝 조각에서 멈춤) */
  private take(): Batch {
    let n = 0, ticks = 0, final = false;
    const logs: string[] = [];
    const cmds: string[] = [];
    for (const p of this.pending) {
      if (n > 0 && ticks + p.ticks > SERVER.chunkTicks) break;
      n++; ticks += p.ticks;
      if (p.log) logs.push(p.log);
      if (p.cmds) cmds.push(p.cmds);
      if (p.final) { final = true; break; }
      if (p.save) break;
    }
    return { n, log: logs.join(','), cmds: cmds.join(';'), final };
  }

  private delivered(n: number, final: boolean) {
    this.inflight = null;
    this.pending.splice(0, n);
    if (final) { this.finished = true; this.pending = []; }
  }

  private async loop() {
    let attempt = 0;
    while (this.pending.length && !this.dead && !this.stalled) {
      const b = (this.inflight ??= this.take());
      const { n, log, cmds, final } = b;
      try {
        const res = await this.api.chunk(this.run, this.seq, log, cmds, final);
        this.seq = res.seq || this.seq + 1;
        this.last = res;
        this.delivered(n, final || res.final);
        attempt = 0;
        this.onResult?.(res);
      } catch (e) {
        if (e instanceof ApiError) {
          // 앞서 통신 오류로 답을 못 받은 묶음만 '닿았다' 로 친다 (처음 보낸 묶음의 stale 은 다른 탭이 이어하기 한 것 — 그때는 dead)
          if (e.message === 'stale seq' && e.serverSeq === this.seq + 1 && b.tried) {
            this.seq++;
            this.delivered(n, final);
            attempt = 0;
            continue;
          }
          if (e.message === 'already finished' && final) {
            this.delivered(n, true);
            continue;
          }
          // 서버의 놀이 시간 장부가 아직 못 따라옴 (오래 끊겼다 한꺼번에 보낼 때 — 쉰 시간은 10분까지만 모인다): 판을 버리지 않고 기다렸다 다시
          if (e.message === 'too fast' && (b.waits = (b.waits ?? 0) + 1) <= TOO_FAST_TRIES) {
            b.tried = true;
            await this.sleep(TOO_FAST_WAIT_MS);
            continue;
          }
          this.dead = e;
          this.onError?.(e, true);
          return;
        }
        b.tried = true;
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
