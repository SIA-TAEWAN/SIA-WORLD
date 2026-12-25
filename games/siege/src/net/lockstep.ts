/**
 * 1:1 락스텝 (입력만 주고받는다). 화면 · 통신과 떨어진 순수 모듈 — tests/lockstep.test.ts.
 *
 * 각 기기는 '내 입력이 정해진 틱의 끝'(myH, 그 앞 틱의 내 입력은 더 바뀌지 않는다)을 늘려 가며 보내고,
 * 상대의 끝(theirH)까지만 판을 돌린다. 새 입력은 지금 틱 + 지연(delay, 처음 4) 틱에 넣는다.
 *
 * 메시지 'ls' (방 채널 broadcast, 보통 0.1초마다 하나):
 *   { t:'ls', m: 판 번호, f: 들어 있는 입력의 시작 틱(상대가 받았다고 한 곳), h: 내 끝, a: 내가 받은 상대 끝, i: [[틱, 종류, 칸?], …] }
 *   종류: s 소환 · j 단지 · d 북 · q 항복. 메시지가 빠져도 상대가 받았다고 할 때(a)까지 다시 보내니 저절로 메워진다.
 *   f 가 내가 아는 끝보다 뒤면(사이가 빠짐) 그 메시지는 버린다 — 다음 메시지가 f 를 앞으로 당겨 다시 보낸다.
 * 해시 'h': { t:'h', m, k: 틱, v: hashState } — 100틱마다. 어긋나면 그 판은 무효.
 */
import { END_TICKS, MAX_INPUTS, type Input, type InputKind, type Side } from '../rules.ts';

export type WireInput = [number, string, number?];
export interface LsMsg {
  t: 'ls';
  m: string;
  f: number;
  h: number;
  a: number;
  i: WireInput[];
}
export interface HashMsg {
  t: 'h';
  m: string;
  k: number;
  v: number;
}

const CODE: Record<InputKind, string> = { summon: 's', jar: 'j', drum: 'd', quit: 'q' };
const KIND: Record<string, InputKind> = { s: 'summon', j: 'jar', d: 'drum', q: 'quit' };

export const START_DELAY = 4;
export const MAX_DELAY = 12;
/**
 * 한 편이 한 판에 넣을 수 있는 입력 수. 서버는 두 편을 합친 목록을 MAX_INPUTS(6000)까지만 받는다 (replay.ts 'too many') —
 * 상대 기기가 입력을 쏟아부어 내 끝 기록이 거절되지 않게 편마다 그 절반 아래로 막는다:
 * 내 입력 2998 + 내 항복 1, 상대 입력 2999 + (끊긴 상대의 항복 1) = 5999.
 */
export const SIDE_INPUT_MAX = MAX_INPUTS / 2 - 1;
/** 해시 비교 간격 (틱) */
export const HASH_EVERY = 100;

export class Lockstep {
  readonly me: Side;
  readonly peer: Side;
  readonly match: string;
  delay = START_DELAY;
  /** 내 입력이 정해진 끝 (이 틱 앞까지) */
  myH = 0;
  /** 상대 입력을 아는 끝 */
  theirH = 0;
  /** 상대가 받았다고 알려 준 내 끝 */
  peerAck = 0;
  private mine: Input[] = [];
  private theirs: Input[] = [];
  private queue: { kind: InputKind; arg?: number }[] = [];
  private byTick = new Map<number, Input[]>();
  private quitSent = false;
  private myHash = new Map<number, number>();
  private theirHash = new Map<number, number>();
  /** 어긋난 해시 틱 (없으면 -1) */
  desync = -1;
  /** 상대가 입력을 너무 많이 보냈다 (SIDE_INPUT_MAX 넘음) — 그 판은 무효 */
  overflow = false;
  /**
   * 상대의 끝(theirH)이 마지막으로 늘어난 때 (ms). '메시지가 왔다'가 아니라 '판이 나아갈 수 있게 됐다'를 센다 —
   * 끝을 늘리지 않는 ls · 해시 · 이모티콘만 보내며 판을 붙잡아 두는 상대도 30초 뒤 끊긴 것으로 본다.
   * 내가 상대를 기다리지 않는 동안(내 쪽이 늦을 때)은 화면이 progress() 로 다시 센다.
   */
  lastProgress: number;

  constructor(me: Side, match: string, now = Date.now()) {
    this.me = me;
    this.peer = (1 - me) as Side;
    this.match = match;
    this.lastProgress = now;
  }

  /** 상대를 기다리고 있지 않다 (또는 내가 자리를 비웠다 돌아왔다): 끊김 시간을 다시 센다 */
  progress(now = Date.now()) {
    this.lastProgress = now;
  }
  /** 지금 틱을 못 돌리는 까닭이 상대인가 (상대의 끝이 모자란다) */
  waitingPeer(tick: number) {
    return tick >= this.theirH;
  }

  /** 내 입력 하나 (다음 advance 때 틱이 정해진다). 항복 뒤에는 받지 않는다 */
  push(kind: InputKind, arg?: number) {
    if (this.quitSent) return;
    // 내 입력도 한도까지만 (항복 자리는 남긴다) — 넘는 입력은 버린다
    if (kind !== 'quit' && this.mine.length + this.queue.length >= SIDE_INPUT_MAX - 1) return;
    if (kind === 'quit') this.quitSent = true;
    this.queue.push(arg == null ? { kind } : { kind, arg });
  }

  get quitting() {
    return this.quitSent;
  }

  /** 판이 tick 에 있을 때: 내 입력을 tick + delay 까지 정한다 */
  advance(tick: number) {
    const at = Math.max(this.myH, tick + this.delay);
    for (const q of this.queue) this.add(q.arg == null ? [at, this.me, q.kind] : [at, this.me, q.kind, q.arg], true);
    this.queue = [];
    this.myH = Math.max(this.myH, at + 1);
  }

  private add(inp: Input, mine: boolean) {
    (mine ? this.mine : this.theirs).push(inp);
    const l = this.byTick.get(inp[0]);
    if (l) l.push(inp);
    else this.byTick.set(inp[0], [inp]);
  }

  /** 이 틱을 돌릴 수 있는가 (두 쪽 입력을 다 안다) */
  ready(tick: number) {
    return tick < this.theirH && tick < this.myH;
  }

  /** 이 틱의 두 쪽 입력 */
  inputsAt(tick: number): Input[] {
    return this.byTick.get(tick) ?? [];
  }

  /** 보낼 메시지 */
  outgoing(): LsMsg {
    const i: WireInput[] = [];
    for (const x of this.mine) {
      if (x[0] < this.peerAck) continue;
      i.push(x[3] == null ? [x[0], CODE[x[2]]] : [x[0], CODE[x[2]], x[3]]);
    }
    return { t: 'ls', m: this.match, f: this.peerAck, h: this.myH, a: this.theirH, i };
  }

  /** 받은 메시지. 쓸모 있었으면 true */
  receive(msg: LsMsg, now = Date.now()): boolean {
    if (!msg || msg.t !== 'ls' || msg.m !== this.match) return false;
    if (Number.isInteger(msg.a) && msg.a > this.peerAck) this.peerAck = Math.min(msg.a, this.myH);
    if (!Number.isInteger(msg.f) || !Number.isInteger(msg.h) || msg.f > this.theirH || msg.h <= this.theirH) return true;
    const got: Input[] = [];
    const list = Array.isArray(msg.i) ? msg.i : [];
    // 한 메시지에 한 판 한도보다 많이 들어 있을 수 없다 (받지 않은 내 입력 전부여도 그 아래다)
    if (list.length > SIDE_INPUT_MAX) {
      this.overflow = true;
      return false;
    }
    for (const w of list) {
      if (!Array.isArray(w)) continue;
      const [tk, code, arg] = w;
      const kind = KIND[code];
      if (!kind || !Number.isInteger(tk) || tk < this.theirH || tk >= msg.h) continue;
      if (kind === 'summon' && !(Number.isInteger(arg) && arg! >= 0 && arg! <= 5)) continue;
      got.push(kind === 'summon' ? [tk, this.peer, kind, arg] : [tk, this.peer, kind]);
    }
    if (this.theirs.length + got.length > SIDE_INPUT_MAX) {
      this.overflow = true;
      return false;
    }
    got.sort((a, b) => a[0] - b[0]);
    for (const g of got) this.add(g, false);
    this.theirH = msg.h;
    this.lastProgress = now;
    return true;
  }

  /** 상대가 끊겼다: 상대가 아직 정하지 않은 첫 틱에 상대 항복을 넣는다 (그 틱까지는 돌릴 수 있게) */
  forfeitPeer(): number {
    const at = this.theirH;
    this.add([at, this.peer, 'quit'], false);
    this.theirH = at + 1;
    return at;
  }

  /**
   * 내가 자리를 비웠다 (화면을 가렸거나 연결이 끊긴 채 PEER_TIMEOUT 넘게): 상대를 끊긴 것으로 치지 않고 내가 진다.
   * 아직 정하지 않은 내 첫 틱에 내 항복을 넣고, 그 틱까지 돌 수 있게 상대의 끝을 맞춘다 (상대는 이미 나를 항복 처리했을 것이다).
   * 두 기기의 목록은 다를 수 있지만 이긴 편은 같다 → 서버가 진 사람의 보고로 기록한다.
   */
  concede(): number {
    if (this.quitSent) return this.myH - 1;
    const at = this.myH;
    this.quitSent = true;
    this.queue = [];
    this.add([at, this.me, 'quit'], true);
    this.myH = at + 1;
    this.theirH = Math.max(this.theirH, at + 1);
    return at;
  }

  /** 늦어서 기다린 일이 잦으면 지연을 늘린다 */
  grow() {
    if (this.delay < MAX_DELAY) this.delay++;
  }

  /** 내 해시 (틱 k 를 돌린 뒤). 상대 것과 비교할 메시지를 돌려준다 */
  myHashAt(k: number, v: number): HashMsg {
    this.myHash.set(k, v);
    this.check(k);
    return { t: 'h', m: this.match, k, v };
  }
  receiveHash(msg: HashMsg) {
    if (!msg || msg.t !== 'h' || msg.m !== this.match || !Number.isInteger(msg.k)) return;
    this.theirHash.set(msg.k, msg.v >>> 0);
    this.check(msg.k);
  }
  private check(k: number) {
    const a = this.myHash.get(k);
    const b = this.theirHash.get(k);
    if (a != null && b != null && a !== b && this.desync < 0) this.desync = k;
  }

  /** 두 쪽 입력 전부 (틱 순서, endTick 까지) — 두 기기가 저마다 siege-finish 에 보낸다 (같은 목록 → 서버가 두 보고를 맞춰 본다) */
  log(endTick: number): Input[] {
    // 4:00 에 끝난 판은 endTick = END_TICKS 다. 그 틱의 입력은 적용되지 않고 replay 가 'past end' 로 거절하니 뺀다
    const last = Math.min(endTick, END_TICKS - 1);
    // 틱 → 편 → 그 편에서 넣은 순서 (두 기기가 같은 목록을 만들게)
    const tag = (list: Input[]) => list.map((x, n) => ({ x, n })).filter((o) => o.x[0] <= last);
    return [...tag(this.mine), ...tag(this.theirs)]
      .sort((a, b) => a.x[0] - b.x[0] || a.x[1] - b.x[1] || a.n - b.n)
      .map((o) => o.x);
  }
}
