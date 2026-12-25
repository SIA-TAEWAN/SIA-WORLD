/**
 * 방금 끝난 판 다시 보기 — 기록 먹이기(ReplayFeed)와 '그대로인가' 확인. 화면 · 서버 · 저장을 모르는 순수 모듈 (판 규칙만 쓴다).
 *
 * 서버는 조작 목록을 남기지 않는다 (finger-finish 가 다시 돌려 보고 버린다). 그래서 다시 보기는 방금 끝난 판만,
 * 기기 메모리에 남아 있는 판 설정(cfg) + 조작 목록(log)으로 한다 — 새로고침하면 없다.
 * 판에는 무작위가 없으므로 같은 설정에 같은 조작을 같은 순서로 먹이면 같은 판이 된다.
 * 그래도 '그대로가 아니면 보여 주지 않는다':
 *   · 열기 전에 화면과 같은 순서로 끝까지 돌려 진짜 판의 끝 상태가 되는지 본다 (openReplay → 안 되면 null).
 *   · 보는 동안에도 턴마다 판 지문을 맞춰 본다 (ReplayFeed.next) — 다르면 더 먹이지 않는다.
 *   · 다 보고 나서 끝 상태를 한 번 더 본다 (ReplayFeed.matches).
 * 여기에는 기록 · 보상 · 미션 · 저장으로 가는 길이 하나도 없다 (tests/replay.test.ts 가 이 파일과 화면 쪽을 읽어 본다).
 */
import { beginShot, createRun, endTurn, stepShot, type RunConfig, type RunState, type ShotInput } from '../sim';

/** 화면 글 (이번에 다시 보기를 넣은 게임들이 같은 글을 쓴다) */
export const REPLAY_BUTTON = '🎬 다시 보기';
export const REPLAY_LABEL = '다시 보기 — 기록되지 않아요';
export const REPLAY_END = '다시 보기 끝';
export const REPLAY_AGAIN = '한 번 더';
export const REPLAY_LEAVE = '나가기';
export const NO_REPLAY = '이 판은 다시 볼 수 없어요';
/** 빠르기 버튼이 도는 순서 (1× → 2× → 4× → 1×) */
export const REPLAY_SPEEDS = [1, 2, 4] as const;
export const nextSpeed = (now: number): number => REPLAY_SPEEDS[(REPLAY_SPEEDS.indexOf(now as 1 | 2 | 4) + 1) % REPLAY_SPEEDS.length];

/** 방금 끝난 판 하나 (메모리에만 둔다) */
export interface ReplayData {
  cfg: RunConfig;
  inputs: ShotInput[];
  /** 진짜 판이 끝났을 때의 판 지문 */
  end: string;
}

const ended = (s: RunState) => s.phase === 'clear' || s.phase === 'fail';

/** 값을 글로: 속성 순서와 상관없이 같은 값이면 같은 글 (속성 이름순) */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canon(x)).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** 판 지문: 설정(cfg)을 뺀 판 상태 전부 (대원 · 요괴 · 턴 · 엽전 · 지금까지의 조작 …) */
export function fingerprint(s: RunState): string {
  const { cfg, ...rest } = s;
  void cfg;
  return canon(rest);
}

/** 지문을 숫자 하나로 (턴마다 맞춰 볼 때 — 긴 탑 판도 메모리를 거의 쓰지 않게) */
function mark(s: RunState): number {
  const text = fingerprint(s);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** 끝난 판에서 다시 보기에 필요한 것을 떠 둔다. 끝나지 않은 판(그만하기 등)은 null */
export function recordOf(s: RunState): ReplayData | null {
  if (!ended(s)) return null;
  return { cfg: s.cfg, inputs: s.log.map((i) => ({ a: i.a, p: i.p, s: i.s })), end: fingerprint(s) };
}

/**
 * 기록 먹이기: 화면(GameScene.replayStep)과 아래 drive 가 똑같이 next 로 다음 조작을 받아 쏜다.
 * run 은 처음 상태에서 새로 만든 판 — 진짜 판의 상태는 건드리지 않는다.
 */
export class ReplayFeed {
  readonly run: RunState;
  private at = 0;
  /** 판이 기록과 달라졌다 (더 먹이지 않는다) */
  broken = false;

  /** marks: 턴마다(그 턴을 쏘기 직전) 판 지문. openReplay 가 미리 돌려 만든다 */
  constructor(
    readonly data: ReplayData,
    private marks: readonly number[] | null = null,
  ) {
    this.run = createRun(data.cfg);
  }

  /** 다음에 쏠 조작. 조준 차례가 아니거나 · 판이 기록과 달라졌거나 · 기록이 바닥났으면 null */
  next(s: RunState): ShotInput | null {
    if (this.broken || s.phase !== 'aim') return null;
    const inp = this.data.inputs[this.at];
    // 판이 끝나지 않았는데 기록이 없다 · 이 턴의 판 모습이 미리 돌려 본 것과 다르다
    if (!inp || (this.marks && this.marks[this.at] !== mark(s))) {
      this.broken = true;
      return null;
    }
    this.at++;
    return { a: inp.a, p: inp.p, s: inp.s };
  }

  /** 남은 조작 수 */
  get left(): number {
    return this.data.inputs.length - this.at;
  }

  /** 기록을 다 쓰고 판이 끝났으며, 그 끝이 진짜 판과 같은가 */
  matches(s: RunState): boolean {
    return !this.broken && this.left === 0 && ended(s) && fingerprint(s) === this.data.end;
  }
}

/**
 * 화면(GameScene)과 같은 순서로 끝까지 돌린다: 다음 조작 → beginShot → 멈출 때까지 stepShot → endTurn.
 * seen: 턴마다 next 를 부르기 직전의 판 (턴 지문을 뜰 때)
 */
export function drive(feed: ReplayFeed, seen?: (s: RunState) => void): RunState {
  const s = feed.run;
  for (;;) {
    seen?.(s);
    const inp = feed.next(s);
    if (!inp) return s;
    beginShot(s, inp);
    while (s.phase === 'shot') stepShot(s);
    endTurn(s);
  }
}

/**
 * 다시 보기를 연다. 기록을 끝까지 돌려 진짜 판의 끝 상태가 그대로 나오면 화면에 물릴 먹이기를 만드는 함수를
 * (볼 때마다 새 먹이기 — '한 번 더'), 아니면 null 을 준다 (→ 화면은 NO_REPLAY 를 띄우고 열지 않는다).
 */
export function openReplay(data: ReplayData): (() => ReplayFeed) | null {
  try {
    const marks: number[] = [];
    const dry = new ReplayFeed(data);
    const s = drive(dry, (st) => marks.push(mark(st)));
    if (!dry.matches(s)) return null;
    return () => new ReplayFeed(data, marks);
  } catch {
    return null;
  }
}
