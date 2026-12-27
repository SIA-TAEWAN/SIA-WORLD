/**
 * 방금 끝난 판 다시 보기 — 기록 먹이기(ReplayFeed)와 '그대로인가' 확인. 화면 · 서버 · 저장을 모르는 순수 모듈 (판 규칙만 쓴다).
 *
 * 서버는 턴 기록을 남기지 않는다 (tank-finish 가 다시 돌려 보고 버린다). 그래서 다시 보기는 방금 끝난 판만,
 * 기기 메모리에 남아 있는 판 설정 + 처음부터의 턴 기록으로 한다 — 새로고침하면 없다.
 * 같은 설정에 같은 턴 기록을 같은 순서로 먹이면 같은 판이 된다 (서버가 승패를 정하는 방법과 같다).
 * 그래도 '그대로가 아니면 보여 주지 않는다':
 *   · 열기 전에 끝까지 돌려 진짜 판의 끝(이긴 팀 · 판 지문)이 그대로 나오는지 본다 (openReplay → 안 되면 null).
 *   · 보는 동안에도 턴마다 두 번 (턴을 시작한 직후 · 그 턴을 계산한 직후) 판 지문을 맞춰 본다 (next · check).
 *   · 다 보고 나서 끝 상태를 한 번 더 본다 (matches).
 * 여기에는 결과 올리기 · 보상 · 미션 · 저장으로 가는 길이 하나도 없다 (tests/replayFeed.test.ts 가 이 파일과 화면 쪽을 읽어 본다).
 */
import { Match, type MatchOptions } from './match';
import { applyTurn, checkTurn, type TurnLog } from './replay';
import type { PlayerSetup } from './types';
import type { MapId } from '../data/maps';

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
  setups: PlayerSetup[];
  mapId: MapId;
  seed: number;
  options: MatchOptions;
  /** 판 처음부터 끝까지의 턴 기록 */
  log: TurnLog[];
  /** 진짜 판이 끝났을 때 이긴 팀 (무승부 -1) */
  winner: number;
  /** 진짜 판이 끝났을 때의 판 지문 (Match.stateHash) */
  hash: string;
  /** 그 판의 게임 속도 (다시 보기 1× 의 기준) */
  speed: number;
}

/** 판 지문을 숫자 하나로 (턴마다 맞춰 볼 때 — 긴 판도 메모리를 거의 쓰지 않게) */
function mark(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * 끝난 판에서 다시 보기에 필요한 것을 떠 둔다 (설정은 그 판이 실제로 쓴 값 — 중간에 기준 기기 상태로 맞췄으면 그 값).
 * 끝나지 않은 판 · 처음부터의 턴 기록이 없는 기기(log 가 null) · 백발백중 · 모양이 틀려 뜰 수 없는 기록은 null.
 *
 * 절대 던지지 않는다: 판 끝(GameScene.finish)이 결과 화면을 띄우기 전에 부른다 — 여기서 던지면 결과 화면이 뜨지 않는다.
 * 다른 기기에서 받은 기록은 모양을 다듬고 다시 돌려 본 것이지만(net/trust.ts), 뜰 수 없는 것이 섞여 있어도 여기서 멈추지 않는다.
 * 모양은 맞지만 내용이 틀린 기록은 여기서 가리지 않는다 — 열 때 끝까지 돌려 보고 거절한다 (openReplay)
 */
export function recordOf(m: Match, log: readonly TurnLog[] | null, speed: number): ReplayData | null {
  if (!log || !m.over || m.practice) return null;
  try {
    return {
      setups: m.setups.map((s) => ({ ...s, items: [...s.items] })),
      mapId: m.mapId,
      seed: m.seed,
      options: { ...m.options, fullUlt: m.options.fullUlt ? [...m.options.fullUlt] : undefined },
      log: log.map((r) => ({ ...r, runs: [...r.runs], input: r.input ? { ...r.input } : null, used: r.used ? [...r.used] : undefined, usedAt: r.usedAt ? [...r.usedAt] : undefined })),
      winner: m.winner ?? -1,
      hash: m.stateHash(),
      speed,
    };
  } catch {
    return null;
  }
}

/** 기록의 판을 처음 상태로 새로 만든다 (진짜 판은 건드리지 않는다) */
export const newMatch = (d: ReplayData): Match => new Match(d.setups, d.mapId, d.seed, d.options);

/** 미리 돌려 본 판의 턴별 지문: pre = 그 턴을 시작한 직후, post = 그 턴을 계산한 직후 */
interface Plan {
  pre: number[];
  post: number[];
}

/**
 * 기록 먹이기: 화면(ui/replay.ts 가 GameScene 에 물리는 것)과 아래 drive 가 똑같이
 * next 로 이번 턴의 기록을 받고, 턴을 계산한 뒤 check 로 맞춰 본다.
 */
export class ReplayFeed {
  /** 지금까지 준 턴 수 */
  private at = 0;
  /** 판이 기록과 달라졌다 (더 주지 않는다) */
  broken = false;

  /** plan: openReplay 가 미리 돌려 만든 턴별 지문 */
  constructor(
    readonly data: ReplayData,
    private plan: Plan | null = null,
  ) {}

  /** 방금 시작한 턴(m.turn)의 기록. 판이 끝났거나 · 기록이 바닥났거나 · 판이 미리 돌려 본 것과 다르면 null */
  next(m: Match): TurnLog | null {
    if (this.broken) return null;
    const rec = this.data.log[this.at];
    if (!rec || m.over || m.current < 0 || rec.turn !== m.turn || (this.plan && this.plan.pre[this.at] !== mark(m.stateHash()))) {
      this.broken = true;
      return null;
    }
    this.at++;
    return rec;
  }

  /** 방금 계산한 턴(turn)의 판 지문이 미리 돌려 본 것과 같은가 */
  check(turn: number, hash: string): boolean {
    if (this.broken) return false;
    if (turn !== this.at || (this.plan && this.plan.post[turn - 1] !== mark(hash))) {
      this.broken = true;
      return false;
    }
    return true;
  }

  /** 남은 턴 기록 수 */
  get left(): number {
    return this.data.log.length - this.at;
  }

  /** 기록을 다 쓰고 판이 끝났으며, 그 끝(이긴 팀 · 판 지문)이 진짜 판과 같은가 */
  matches(m: Match): boolean {
    return !this.broken && this.left === 0 && m.over && (m.winner ?? -1) === this.data.winner && m.stateHash() === this.data.hash;
  }
}

/**
 * 화면(GameScene.nextTurn)과 같은 순서로 끝까지 돌린다: 끝났나 → 턴 시작 → (물이 차올라) 끝났나 → 이번 턴 기록 → 계산 → 맞춰 보기.
 * 턴 계산은 서버와 같은 applyTurn (화면은 같은 기록을 GameScene 의 '다른 기기 턴 재생'으로 돌린다).
 * seen: 턴마다 지문을 뜰 때 (pre = next 직전, post = 계산 직후)
 */
export function drive(feed: ReplayFeed, m: Match, seen?: (when: 'pre' | 'post', hash: string) => void): Match {
  for (;;) {
    if (m.over) return m;
    m.startTurn();
    if (m.over) return m;
    if (seen) seen('pre', m.stateHash());
    const rec = feed.next(m);
    if (!rec) return m;
    applyTurn(m, checkTurn(rec, m.turn));
    const hash = m.stateHash();
    if (seen) seen('post', hash);
    if (!feed.check(m.turn, hash)) return m;
  }
}

/**
 * 다시 보기를 연다. 기록을 끝까지 돌려 진짜 판의 끝이 그대로 나오면 화면에 물릴 먹이기를 만드는 함수를
 * (볼 때마다 새 먹이기 — '한 번 더'), 아니면 null 을 준다 (→ 화면은 NO_REPLAY 를 띄우고 열지 않는다).
 */
export function openReplay(data: ReplayData): (() => ReplayFeed) | null {
  try {
    const plan: Plan = { pre: [], post: [] };
    const dry = new ReplayFeed(data);
    const m = drive(dry, newMatch(data), (when, hash) => plan[when].push(mark(hash)));
    if (!dry.matches(m)) return null;
    return () => new ReplayFeed(data, plan);
  } catch {
    return null;
  }
}
