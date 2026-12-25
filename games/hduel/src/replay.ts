/**
 * 다시 보기 (보기만 한다): 끝난 내 판의 입력 기록을 규칙 코드(_shared/hduel)로 처음부터 다시 돌린다.
 * 이 파일은 판 자료를 받아 규칙에 넣을 뿐이다 — 저장도 서버 호출도 없다 (tests/replay.test.ts 가 지킨다).
 * 화면(ui/app.ts)과 시험 · PGlite 검사(scripts/pg-hduel-replay.ts)가 같은 ReplayFeeder 를 쓴다.
 */
import { HDUEL_RULES, K, UNIT_IDS, type OppKind } from '../../../supabase/functions/_shared/hduel/data.ts';
import { aiDeck, applyInput, newMatch, previewRound, verifyRun, type Input, type Match, type RoundPlay, type RoundPreview } from '../../../supabase/functions/_shared/hduel/match.ts';

/** 목록의 한 줄 (SQL hduel_replay_list). rules = 그 판을 시작한 규칙 번호 (모르면 null → '이전 버전') */
export interface ReplayRow { id: string; kind: OppKind; oppName: string; level: number; winner: number; rounds: number; at: string; rules: number | null }
/** 다시 돌릴 판 하나 (SQL hduel_replay_get · 방금 끝난 판). winner · rounds = 적혀 있는 결과 */
export interface ReplayData { seed: number; deck: string[]; oppDeck: string[]; kind: OppKind; level: number; log: Input[]; oppName: string; rules: number | null; winner: number; rounds: number }

const whole = (v: unknown, d: number): number => (typeof v === 'number' && Number.isInteger(v) ? v : d);
const units = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && UNIT_IDS.includes(x)) : []);
const kindOf = (v: unknown): OppKind | null => (typeof v === 'string' && Object.prototype.hasOwnProperty.call(K.ai, v) ? (v as OppKind) : null);

export function cleanReplayRow(raw: unknown): ReplayRow | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const kind = kindOf(r.kind);
  if (typeof r.id !== 'string' || !r.id || !kind) return null;
  return {
    id: r.id, kind, oppName: typeof r.oppName === 'string' ? r.oppName : '', level: Math.max(0, whole(r.level, 0)), winner: whole(r.winner, -1), rounds: Math.max(0, whole(r.rounds, 0)),
    at: typeof r.at === 'string' ? r.at : '', rules: typeof r.rules === 'number' ? r.rules : null,
  };
}
/** 받은 판 자료를 다듬는다. 다시 돌릴 재료가 빠져 있으면 null */
export function cleanReplay(raw: unknown): ReplayData | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const kind = kindOf(r.kind);
  if (!kind || typeof r.seed !== 'number' || !Number.isFinite(r.seed) || !Array.isArray(r.log)) return null;
  const seed = r.seed >>> 0;
  return {
    // 상대 덱이 적혀 있지 않으면 AI 덱: hduel-finish 와 같은 식 (씨앗에서 나온다)
    seed, deck: units(r.deck), oppDeck: r.oppDeck === null || r.oppDeck === undefined ? aiDeck(seed, kind) : units(r.oppDeck), kind, level: Math.max(0, whole(r.level, 0)),
    log: r.log as Input[], oppName: typeof r.oppName === 'string' ? r.oppName : '', rules: typeof r.rules === 'number' ? r.rules : null,
    winner: whole(r.winner, -2), rounds: whole(r.rounds, 0),
  };
}

/**
 * 그대로 다시 볼 수 있는 판인가: 지금 규칙으로 시작한 판이고, 기록을 처음부터 다시 돌린 결과가 적혀 있는 결과와 같을 때만.
 * 규칙 번호가 다르거나 모르는 판 · 기록이 어긋난 판 · 결과가 다른 판은 보여 주지 않는다 ('이 판은 다시 볼 수 없어요').
 */
export function canReplay(d: ReplayData): boolean {
  if (d.rules !== HDUEL_RULES) return false;
  try {
    const v = verifyRun(d.seed, d.deck, d.oppDeck, d.kind, d.log, d.level);
    return v.winner === d.winner && v.rounds === d.rounds;
  } catch {
    return false;
  }
}

/** 다시 보기의 한 걸음 */
export type ReplayStep =
  /** 준비 입력 하나를 판에 넣었다 (before = 넣기 전 내 판의 칸마다 '유닛★') */
  | { k: 'prep'; input: Input; before: string[] }
  /** 준비 완료: 이 전투를 보여 준 다음 commit() 으로 판에 넣는다 (그 라운드에 쓴 응원의 틱이 cmd 에 들어 있다) */
  | { k: 'battle'; pre: RoundPreview }
  | { k: 'end' };

/**
 * 기록을 한 줄씩 판에 넣는다. 판을 진행할 때와 같은 순서다: 준비 입력은 바로 넣고, 준비 완료는 전투를 먼저 보여 준 뒤에 넣는다.
 * canReplay 를 지난 자료만 넣을 것 (어긋난 기록이면 규칙이 RuleError 를 던진다).
 */
export class ReplayFeeder {
  readonly match: Match;
  private readonly log: Input[];
  private at = 0;
  private waiting = false;

  constructor(d: ReplayData) {
    this.log = d.log;
    this.match = newMatch(d.seed, d.deck, d.oppDeck, d.kind, d.level);
  }

  next(): ReplayStep {
    if (this.waiting) throw new Error('battle not committed');
    const m = this.match;
    if (m.phase === 'over' || this.at >= this.log.length) return { k: 'end' };
    const input = this.log[this.at];
    if (input[0] === 'r') {
      const pre = previewRound(m);
      pre.cmd[0] = input.length === 2 ? input[1] : -1;
      this.waiting = true;
      return { k: 'battle', pre };
    }
    const before = m.sides[0].board.map((c) => (c ? `${c.u}${c.s}` : ''));
    applyInput(m, input);
    this.at++;
    return { k: 'prep', input, before };
  }
  /** 보여 준 전투를 판에 넣는다 (준비 완료 입력) */
  commit(): RoundPlay {
    if (!this.waiting) throw new Error('no battle to commit');
    const play = applyInput(this.match, this.log[this.at]);
    if (!play) throw new Error('no battle to commit');
    this.waiting = false;
    this.at++;
    return play;
  }
}
