/**
 * HAPPY WORLD 카드 게임 규칙 엔진 공통 규격 (맞고 · 세븐포커 · 블랙잭).
 *
 * - 순수 TypeScript. Deno(Edge Function)와 Node(vitest) 양쪽에서 돈다 → Deno·Node 전용 API 금지.
 *   상대 import는 반드시 `.ts` 확장자까지 쓴다 (Deno 규칙).
 * - 상태(S)는 JSON으로 저장할 수 있어야 한다 (함수·Map·Set·class 인스턴스·undefined 값 금지, 순수 객체/배열/숫자/문자열/불리언/null).
 *   상태는 서버(game_decks.meta)에만 저장되고 브라우저로는 view()의 결과만 간다.
 * - 엔진은 상태를 직접 고치지 말고 새 상태를 돌려준다 (structuredClone 후 수정해도 된다).
 * - 모든 난수는 인자로 받은 Rng만 쓴다 (Math.random 금지) → 테스트에서 시드로 재현 가능.
 * - 규칙 위반 행동은 EngineError를 던진다.
 */

export type SeatKind = 'human' | 'ai';

export interface SeatInfo {
  /** 자리 번호 (0부터) */
  seat: number;
  kind: SeatKind;
  /** 화면에 보일 이름 (닉네임 또는 "AI 호랑이") */
  name: string;
  /** 이번 판에 쓸 수 있는 최대 금액(지갑 잔액). null이면 무한(AI) */
  stack: number | null;
  /** 그 자리에 앉은 사람 (사람 자리만, 러너가 채운다. 없으면 모름) — 같은 자리에 다른 사람이 앉았는지 가를 때 쓴다 (룰렛) */
  userId?: string | null;
}

export interface Rng {
  /** [0, 1) */
  next(): number;
  /** 0 이상 n 미만 정수 */
  int(n: number): number;
}

export interface RoundInput<C> {
  /** 이번 판 참가 자리 (자리 번호 순) */
  seats: SeatInfo[];
  /** 기본 단위 (100 / 500 / 1000) */
  baseUnit: number;
  /** 지난 판에서 넘어온 값 (첫 판이면 null). 예: 맞고의 선·나가리 배수, 블랙잭의 남은 슈 */
  carry: C | null;
  rng: Rng;
}

/** 화면에 보낼 것: public은 방 참가자 모두에게, private[seat]는 그 자리 사람에게만 */
export interface View<P = unknown, Q = unknown> {
  public: P;
  private: Record<number, Q>;
}

/** 화면 연출용 사건 (고, 뻑, 블랙잭 등). id는 판 안에서 1부터 늘어나는 번호 */
export interface GameEvent {
  id: number;
  /** 사건 종류 (예: 'go', 'stop', 'ppeok', 'bomb', 'blackjack', 'allin') */
  t: string;
  seat?: number;
  [k: string]: unknown;
}

export interface Settlement<C> {
  /** 자리별 지갑 증감 (AI 자리 값은 기록용, 지갑에는 반영 안 함). 사람 자리 손실은 stack을 넘지 않는다 */
  deltas: Record<number, number>;
  /** 결과 화면에 보여 줄 요약 (JSON) */
  summary: unknown;
  /** 다음 판으로 넘길 값 */
  carry: C;
}

export interface Engine<S, A, C = unknown, P = unknown, Q = unknown> {
  readonly game: 'matgo' | 'gostop' | 'poker' | 'blackjack' | 'holdem' | 'roulette';
  /** 한 판 시작 (섞고 나누기) */
  newRound(input: RoundInput<C>): S;
  /** 지금 행동해야 하는 자리들. 비어 있으면 판이 끝났거나(done) 엔진이 스스로 진행할 차례가 없음 */
  pending(s: S): number[];
  /** 행동 적용. 규칙 위반이면 EngineError */
  apply(s: S, seat: number, action: A, rng: Rng): S;
  /** AI 행동 결정. 그 자리에서 볼 수 있는 정보(공개 + 자기 비공개)만 받는다 */
  ai(pub: P, priv: Q | undefined, seat: number, rng: Rng): A;
  /** 시간 초과 때 대신 할 행동 */
  timeout(s: S, seat: number, rng: Rng): A;
  /** 판이 끝났는가 */
  done(s: S): boolean;
  /** 정산 (done일 때만) */
  settle(s: S): Settlement<C>;
  /** 화면용 정보 */
  view(s: S): View<P, Q>;

  // ── 아래는 선택 (룰렛처럼 정해진 시간마다 저절로 넘어가는 게임) ──
  /** 단계 마감 시각을 상태에 찍는다 (이미 있으면 그대로) */
  stamp?(s: S, now: number): S;
  /** 단계 마감 시각 (ms). 있으면 차례 제한 시간 대신 이 시각을 마감으로 쓴다 (undefined = 이 단계는 보통 차례 시간) */
  deadlineAt?(s: S): number | null | undefined;
  /** 사람 차례가 없을 때 마감이 지나면 다음 단계로 (그때 자리에 앉은 사람 정보를 받는다) */
  tick?(s: S, rng: Rng, seats: SeatInfo[]): S;
  /** 참이면 마감을 기다리지 않고 바로 tick (예: 모두 결과를 확인했다) */
  tickNow?(s: S): boolean;
  /** 행동 전에 먼저 지갑에서 뺄 금액 (확정 베팅). 없으면 null */
  charge?(s: S, seat: number, action: A): { spin: number; bets: unknown; total: number } | null;
  /** 결과가 나와 지급할 스핀 (없으면 null) */
  spinResult?(s: S): { spin: number; result: number } | null;
  /** 베팅을 받는 중인 스핀 번호 (아니면 null). 러너가 그 스핀의 확정 기록을 읽어 상태에 채운다 (adoptBets) */
  betSpin?(s: S): number | null;
  /**
   * 기록(SQL)에 남은 확정 베팅을 상태에 채운다: 아직 확정 안 된 자리만 확정으로. 모두 확정되면 결과까지 정한다.
   * (확정 요청과 마감 처리가 엇갈려 돈은 빠졌는데 상태에는 '안 걸었다'로 남는 일 방지)
   */
  adoptBets?(s: S, rows: { seat: number; bets: unknown }[], rng: Rng): S;
  /** 이미 처리됐거나 지난 단계의 행동이라 조용히 받아 넘길 것인가 (예: 룰렛 결과 '확인'을 두 번) */
  redundant?(s: S | null, seat: number, action: A): boolean;
  /**
   * 이 단계에서 그 자리를 맡은 사람 (단계가 시작될 때 앉아 있던 사람의 userId). undefined 면 모름(예전 상태) → 자리 번호로만 본다.
   * 러너는 지금 그 자리에 앉은 사람이 이 사람과 다르면(나간 뒤 다른 사람이 앉았다) 그 자리를 나간 자리처럼 자동으로 두고,
   * 새로 앉은 사람의 행동은 다음 단계부터 받는다 (룰렛: 스핀 도중 자리 주인이 바뀐 경우)
   */
  seatOwner?(s: S, seat: number): string | null | undefined;
  /**
   * 참이면 판 도중 나간 사람 자리는 AI 대신 시간 초과 행동(engine.timeout)으로 둔다
   * (포커·홀덤: 그 사람 지갑 전부를 걸고 AI 가 계속 두지 않게 — 공짜면 체크, 아니면 다이/폴드)
   */
  readonly leftUsesTimeout?: boolean;
  /**
   * 판 도중 나간 사람 자리에서 둘 행동 (있으면 leftUsesTimeout·AI 보다 먼저 쓴다).
   * 블랙잭: 베팅 단계면 이번 판은 쉬고, 이미 걸었으면 스탠드 (그 사람 칩을 AI 가 무작위로 걸거나 더블하지 않게)
   */
  leftAction?(s: S, seat: number): A;
  /**
   * 규칙 판 (기기에서 먼저 진행하는 게임만: 맞고). 서버와 화면이 같은 엔진 코드로 같은 판을 두므로,
   * 규칙이 바뀐 서버와 예전 화면이 만나면 영영 어긋난다 → 서로 이 값을 견주어 다르면 화면이 새로고침을 안내한다
   */
  readonly rulesVersion?: number;
}

export class EngineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EngineError';
  }
}

/** 시드 난수 (테스트용). 서버는 crypto 기반 Rng를 쓴다 */
export function seededRng(seed: number): Rng {
  let s = seed >>> 0 || 1;
  const next = () => {
    // mulberry32
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n) => Math.floor(next() * n) };
}

/** crypto.getRandomValues 기반 난수 (서버용) */
export function cryptoRng(): Rng {
  const buf = new Uint32Array(1);
  const next = () => {
    crypto.getRandomValues(buf);
    return buf[0] / 4294967296;
  };
  return {
    next,
    int: (n) => {
      // 치우침 없는 정수 (rejection sampling)
      const limit = Math.floor(4294967296 / n) * n;
      for (;;) {
        crypto.getRandomValues(buf);
        if (buf[0] < limit) return buf[0] % n;
      }
    },
  };
}

/** Fisher–Yates 섞기 (새 배열) */
export function shuffle<T>(arr: readonly T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 깊은 복사 (상태는 JSON이므로 안전) */
export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
