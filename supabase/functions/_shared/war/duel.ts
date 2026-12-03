/**
 * 시아대전 1:1 대전 한 판 (두 사람, 화면 · 서버 공용).
 *
 * Duel 은 지도 상태만 갖는다 (AI 없음). 결정은 언제나 s.pending 의 진영(actor)이 하고, 전투만 두 사람이 같이 한다 (방장 기기가 계산).
 * 두 기기는 방장이 정한 순서의 acts(DuelAct[])를 똑같이 넣어 같은 상태를 계산한다 — 이 acts 가 한 판의 기록이다.
 * 끝나면 war-finish 가 replayDuel(같은 씨앗 · 같은 acts)로 다시 돌려 이긴 진영을 정한다.
 *
 * 기록 한 줄 (DuelAct) — Solo 의 SoloAct 와 같은 모양에 아래만 다르다:
 *   ['b', 1, 입력0, 입력1]          실시간 전투: 팀 0 = 청군(진영 0) · 팀 1 = 홍군(진영 1) 의 틱별 입력 기록 (전투 안 🤖 자동이 켜진 동안은 AI 가 낸 입력 그대로)
 *   ['b', 0]                      옛 기록만: 계산으로 끝낸 자동 전투 (지금 화면은 늘 실시간 전투라 만들지 않는다 — 다시 돌리기는 그대로 된다)
 *   ['q', 진영]                    그 진영 항복 (끊겨서 2분 넘게 안 돌아온 쪽도 이것으로 진다)
 * 시간이 다 되면 방장이 대신 넣는다: 명령 → ['e'], 습격 고르기 → ['r', 0], 요새 · 열차 → ['f'|'t', ''] (빈 기록 = 실패).
 * 전투 · 액션 씨앗은 지도 상태가 정한다 (pending.seed). 요새 공격은 보통 배치, 수도 요새는 어려움 배치.
 */
import { LOG_CAP, WAR_RULES, type Side, type Difficulty, MAP } from './config.ts';
import { battleForces, createMap, decideRaid, order, resign, resolveBattle, resolveFort, resolveTrain, MapError, REGIONS, isFort, type MapState, type Pending } from './map.ts';
import { BTL, createBattle, stepBattle, type BattleConfig, type BattleResult } from './battle.ts';
import { autoBattle } from './autobattle.ts';
import type { ActionConfig } from './action.ts';
import { LogError, LogReader, decodeLog } from './log.ts';
import { VerifyError, playActionLog } from './run.ts';

export type DuelAct =
  | ['m', number, number]
  | ['g', number, number]
  | ['s', number, number, number, number]
  | ['e']
  | ['b', 0]
  | ['b', 1, string, string]
  | ['f', string]
  | ['r', 0 | 1]
  | ['t', string]
  | ['q', Side];

export interface DuelSetup {
  seed: number;
  /** 배 지원군 이벤트 (기본 켜짐) */
  events?: boolean;
}

export interface DuelResult {
  winner: -1 | Side;
  why: NonNullable<MapState['why']>;
  turns: number;
  regions: [number, number];
  /** 직접 싸운 전투 수 · 자동 전투 수 */
  played: number;
  auto: number;
}

/** 1:1 대전 요새 배치 (수도는 어려움) */
export const DUEL_DIFFICULTY: Difficulty = 'normal';
/** 지도 턴 제한 (ms) · 습격 고르기 제한 · 요새 · 열차 (팝업 + 액션) 제한 · 끊긴 상대를 기다리는 시간 (이 안에 돌아오면 이어서 한다) */
export const DUEL_TIME = { orders: 60_000, raid: 30_000, action: 110_000, away: 120_000 } as const;

const isInt = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const isLog = (v: unknown) => typeof v === 'string' && v.length <= LOG_CAP.chars;

/** 두 팀의 입력 기록으로 전투를 끝까지 돌린다. 두 기록이 다 끝나도 결과가 안 나면 VerifyError('short battle') */
export function playBattleLogs(cfg: BattleConfig, log0: unknown, log1: unknown): BattleResult {
  const r0 = new LogReader(decodeLog(log0, BTL.maxTicks));
  const r1 = new LogReader(decodeLog(log1, BTL.maxTicks));
  const b = createBattle(cfg);
  for (;;) {
    const x = r0.next();
    const y = r1.next();
    if (x === null && y === null) break;
    if (x === null || y === null) throw new LogError('bad log');
    if (b.result) throw new LogError('after end');
    stepBattle(b, x, y);
  }
  if (!b.result) throw new VerifyError('short battle');
  return b.result;
}

export class Duel {
  s: MapState;
  acts: DuelAct[] = [];
  played = 0;
  auto = 0;
  readonly setup: DuelSetup;

  constructor(setup: DuelSetup) {
    if (!Number.isInteger(setup.seed)) throw new VerifyError('bad setup');
    this.setup = setup;
    this.s = createMap(setup.seed, { events: setup.events ?? true });
  }

  get over(): boolean {
    return this.s.winner !== null;
  }

  get pending(): Pending {
    return this.s.pending;
  }

  /** 지금 결정할 진영. 전투(두 사람 같이)와 끝은 null */
  get actor(): Side | null {
    const p = this.s.pending;
    return p.k === 'over' || p.k === 'battle' ? null : p.side;
  }

  /** 지금 전투 설정: 팀 = 진영 (팀 0 청군 왼쪽 · 팀 1 홍군 오른쪽). 화면은 내 진영이 왼쪽에 오게 거울로 그린다 */
  battleConfig(): BattleConfig {
    const p = this.s.pending;
    if (p.k !== 'battle') throw new VerifyError('no battle');
    const [att, def] = battleForces(this.s);
    return { seed: p.seed, terrain: p.terrain, forces: p.side === 0 ? [att, def] : [def, att], defender: (1 - p.side) as Side, fort: isFort(p.region) };
  }

  actionConfig(): ActionConfig {
    const p = this.s.pending;
    if (p.k !== 'fort' && p.k !== 'train') throw new VerifyError('no action');
    const capital = p.k === 'fort' && REGIONS[p.region].capital !== undefined;
    return capital ? { kind: p.k, seed: p.seed, difficulty: 'hard', capital } : { kind: p.k, seed: p.seed, difficulty: DUEL_DIFFICULTY };
  }

  /** 이 결정을 넣을 수 있는가 (상태는 그대로) */
  canAct(a: DuelAct): boolean {
    try {
      const copy = new Duel(this.setup);
      copy.s = structuredClone(this.s);
      copy.act(a);
      return true;
    } catch {
      return false;
    }
  }

  /** 결정 하나. 틀린 결정은 VerifyError */
  act(a: DuelAct): void {
    if (this.over) throw new VerifyError('after end');
    if (this.acts.length >= LOG_CAP.acts) throw new VerifyError('too long');
    if (!Array.isArray(a)) throw new VerifyError('bad act');
    const p = this.s.pending;
    const who = this.actor;
    try {
      switch (a[0]) {
        case 'q':
          if (a.length !== 2 || (a[1] !== 0 && a[1] !== 1)) throw new VerifyError('bad act');
          resign(this.s, a[1]);
          break;
        case 'm':
        case 'g':
        case 'e':
        case 's':
          if (p.k !== 'orders' || who === null) throw new VerifyError('bad act');
          if (a[0] === 'e' && a.length === 1) order(this.s, who, { t: 'end' });
          else if (a[0] === 'm' && a.length === 3 && isInt(a[1], 1, 1e6) && isInt(a[2], 0, 11)) order(this.s, who, { t: 'move', army: a[1], to: a[2] });
          else if (a[0] === 'g' && a.length === 3 && isInt(a[1], 1, 1e6) && isInt(a[2], 1, 1e6)) order(this.s, who, { t: 'merge', a: a[1], b: a[2] });
          else if (a[0] === 's' && a.length === 5 && a.slice(1).every((v) => isInt(v, 0, 99)))
            order(this.s, who, { t: 'split', army: a[1], f: { inf: a[2], cav: a[3], art: a[4] } });
          else throw new VerifyError('bad act');
          break;
        case 'b': {
          if (p.k !== 'battle') throw new VerifyError('bad act');
          const cfg = this.battleConfig();
          let r: BattleResult;
          if (a[1] === 0 && a.length === 2) {
            r = autoBattle(cfg.seed, cfg.terrain, cfg.forces, cfg.defender, isFort(p.region));
            this.auto++;
          } else if (a[1] === 1 && a.length === 4 && isLog(a[2]) && isLog(a[3])) {
            r = playBattleLogs(cfg, a[2], a[3]);
            this.played++;
          } else throw new VerifyError('bad act');
          const attTeam = p.side;
          resolveBattle(this.s, { attackerWon: r.winner === attTeam, att: r.survivors[attTeam], def: r.survivors[1 - attTeam] });
          break;
        }
        case 'f':
        case 't': {
          if (p.k !== (a[0] === 'f' ? 'fort' : 'train') || a.length !== 2 || !isLog(a[1])) throw new VerifyError('bad act');
          const ok = playActionLog(this.actionConfig(), a[1]);
          if (a[0] === 'f') resolveFort(this.s, ok);
          else resolveTrain(this.s, ok);
          break;
        }
        case 'r':
          if (p.k !== 'raid' || a.length !== 2 || (a[1] !== 0 && a[1] !== 1)) throw new VerifyError('bad act');
          decideRaid(this.s, a[1] === 1);
          break;
        default:
          throw new VerifyError('bad act');
      }
    } catch (e) {
      if (e instanceof MapError) throw new VerifyError('bad act');
      if (e instanceof LogError) throw new VerifyError(e.message);
      throw e;
    }
    this.acts.push(a);
  }

  result(): DuelResult | null {
    const s = this.s;
    if (s.winner === null) return null;
    return {
      winner: s.winner, why: s.why!, turns: Math.min(s.turn, MAP.turns),
      regions: [s.owner.filter((o) => o === 0).length, s.owner.filter((o) => o === 1).length], played: this.played, auto: this.auto,
    };
  }
}

/** 기록(acts)을 처음부터 다시 돌려 결과를 낸다. 끝나지 않은 기록은 VerifyError('not over') */
export function replayDuel(setup: DuelSetup, acts: unknown): DuelResult {
  if (!Array.isArray(acts)) throw new VerifyError('bad log');
  if (acts.length > LOG_CAP.acts) throw new VerifyError('too long');
  const g = new Duel(setup);
  for (const a of acts) g.act(a as DuelAct);
  if (!g.over) throw new VerifyError('not over');
  return g.result()!;
}

/** war-finish 1:1 검증: 규칙 판본 · 기록 크기를 확인하고 다시 돌린다 */
export function verifyDuel(setup: DuelSetup, report: { rules: unknown; log: unknown }): DuelResult {
  if (report.rules !== WAR_RULES) throw new VerifyError('old rules');
  if (JSON.stringify(report.log ?? null).length > LOG_CAP.json * 2) throw new VerifyError('too long');
  return replayDuel(setup, report.log);
}

/** war-finish 에 오는 1:1 대전 끝 기록 */
export interface PvpReport {
  mode: 'pvp';
  rules: number;
  /** 방 코드:판 번호 (한 번만 기록) */
  room: string;
  seed: number;
  /** [청군 사용자, 홍군 사용자] */
  players: [string, string];
  log: DuelAct[];
}
export type PvpCheck =
  | { ok: true; room: string; winner: string; loser: string; turns: number; result: DuelResult }
  | { ok: true; room: string; draw: true; turns: number; result: DuelResult }
  | { ok: false; error: string; status: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PVP_ROOM = /^[a-z0-9]{4,24}:[0-9]{1,16}$/;

/**
 * war-finish 1:1 검사 (순수 함수 — tests/duel.test.ts): 보낸 사람이 두 사람 중 하나인지, 방 · 씨앗 모양, 규칙 판본을 보고
 * 기록을 처음부터 다시 돌려 이긴 사람 · 진 사람을 정한다. 무승부는 draw (기록하지 않는다).
 */
export function checkPvpReport(body: unknown, userId: string): PvpCheck {
  const b = (body ?? {}) as Partial<PvpReport>;
  if (b.rules !== WAR_RULES) return { ok: false, error: 'old rules', status: 409 };
  const room = typeof b.room === 'string' && PVP_ROOM.test(b.room) ? b.room : null;
  const seed = Number.isInteger(b.seed) && (b.seed as number) >= 0 && (b.seed as number) < 2 ** 31 ? (b.seed as number) : null;
  const pl = Array.isArray(b.players) && b.players.length === 2 && b.players.every((p) => typeof p === 'string' && UUID.test(p)) ? (b.players as [string, string]) : null;
  if (!room || seed === null || !pl || pl[0].toLowerCase() === pl[1].toLowerCase()) return { ok: false, error: 'bad game', status: 400 };
  if (!pl.some((p) => p.toLowerCase() === userId.toLowerCase())) return { ok: false, error: 'not a player', status: 403 };
  let r: DuelResult;
  try {
    r = verifyDuel({ seed }, { rules: b.rules, log: b.log });
  } catch (e) {
    if (e instanceof VerifyError) return { ok: false, error: e.message, status: e.message === 'old rules' ? 409 : 400 };
    throw e;
  }
  if (r.winner === -1) return { ok: true, room, draw: true, turns: r.turns, result: r };
  return { ok: true, room, winner: pl[r.winner], loser: pl[1 - r.winner], turns: r.turns, result: r };
}
