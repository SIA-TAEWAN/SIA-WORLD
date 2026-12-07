/**
 * 시아대전 혼자 하기 한 판 (화면 · 서버 공용).
 *
 * Solo 는 지도 상태 + 상대 AI 를 갖고, 사람이 결정할 때까지 AI 차례를 알아서 진행한다. 사람의 결정은 act() 로 넣고
 * 그대로 acts 에 쌓인다 — 이 acts(JSON 배열)가 한 판의 기록이다 (중간 저장 war_save · 끝 war-finish 가 받는 것).
 * replaySolo(setup, acts) 는 같은 씨앗 · 같은 기록으로 처음부터 다시 돌려 결과를 낸다 (war-finish 가 쓰는 검증).
 *
 * 기록 한 줄 (SoloAct):
 *   ['m', 부대, 지역]            이동 (철도 두 칸 포함)
 *   ['g', 부대a, 부대b]          b 를 a 에 합치기
 *   ['s', 부대, 보병, 기병, 포병]  그만큼 떼어 새 부대
 *   ['p', 지역, 종류]            모병 (종류 = config BUY 번호: 0 보병 2명 · 1 기병 1명 · 2 포병 1문 · 3 새 부대)
 *   ['h', 부대, 바닷가]           배 타기 (다음 내 차례 처음에 그 바닷가에 내린다)
 *   ['e']                       턴 끝
 *   ['b', 1, 입력기록]           전투 (사람 = 팀 0, 왼쪽). 화면 안 🤖 자동이 켜진 동안은 자동 AI 가 낸 입력이 그대로 기록된다
 *   ['b', 0]                    옛 기록만: 계산으로 끝낸 자동 전투 (지금 화면은 만들지 않는다 — 저장된 판 · 옛 기록을 다시 돌리려고 남겨 둔다)
 *   ['f', 입력기록]              요새 공격 (사람이 공격할 때)
 *   ['r', 0|1]                  적 열차를 습격할지 · ['t', 입력기록] 열차 습격
 *   ['d', 입력기록]              막기: AI 가 내 요새(수도)를 공격하거나 내 열차를 습격할 때 사람이 지킨 기록 (fortdef · traindef, 빈 기록 = 못 지킴)
 *   ['q']                       항복
 * 입력기록 = log.ts 모양 (전투 비트는 battle.ts, 액션 비트는 action.ts 맨 위).
 * 전투 · 액션 씨앗은 지도 상태가 정한다 (pending.seed). 막기도 같은 pending.seed 로 actionConfig() 가 fortdef / traindef 를 만든다.
 * new Solo(setup, { aiActions: 'chance' }) 는 막기 화면 없이 예전처럼 확률(MAP.aiFortPct / aiRaidPct)로 정한다 — 사람이 없는 AI 끼리 판(밸런스)만,
 * 기록 검증(replaySolo · verifySolo)은 늘 막기 ('d') 를 기다린다. 전투 상대 AI 는 BattleAi(1, 난이도, mixSeed(seed, 1)).
 * setup.rules (기본 WAR_RULES) 가 적 AI 판본을 정한다 (config.ts aiGenOf: 6 = 예전 AI, 7 = 사람 같은 AI, 성향은 지도 AI 씨앗으로 —
 * 전투 AI 도 같은 성향). 규칙 6 으로 시작한 판(저장한 판 · 배포 때 두던 탭)은 6 으로 끝까지 다시 돌린다.
 * 기록이 판이 끝나기 전에 멈추면 항복으로 본다. 끝난 뒤에 더 있으면 'after end'.
 */
import { LOG_CAP, WAR_RULES, WAR_RULES_OK, aiGenOf, type Difficulty, type Side, MAP, DIFFICULTIES, total } from './config.ts';
import {
  actor, battleForces, createMap, decideRaid, mapChance, order, resign, resolveBattle, resolveFort, resolveTrain,
  MapError, REGIONS, isFort, type MapState, type Order, type Pending,
} from './map.ts';
import { BTL, createBattle, quitBattle, stepBattle, type BattleConfig, type BattleResult } from './battle.ts';
import { autoBattle } from './autobattle.ts';
import { actionLimit, createAction, quitAction, stepAction, type ActionConfig } from './action.ts';
import { BattleAi, MapAi } from './ai.ts';
import { LogError, LogReader, decodeLog } from './log.ts';
import { mixSeed } from './rng.ts';

export { WAR_RULES };

export class VerifyError extends Error {}

export type SoloAct =
  | ['m', number, number]
  | ['g', number, number]
  | ['s', number, number, number, number]
  | ['p', number, number]
  | ['h', number, number]
  | ['e']
  | ['b', 0]
  | ['b', 1, string]
  | ['f', string]
  | ['r', 0 | 1]
  | ['t', string]
  | ['d', string]
  | ['q'];

export interface SoloSetup {
  seed: number;
  difficulty: Difficulty;
  /** 사람 진영 */
  side: Side;
  /** 배 지원군 이벤트 (기본 켜짐) */
  events?: boolean;
  /** 이 판을 시작한 규칙 판본 (기본 WAR_RULES, WAR_RULES_OK 중 하나) — 적 AI 판본이 이것으로 정해진다 */
  rules?: number;
}

export interface SoloResult {
  winner: -1 | Side;
  why: NonNullable<MapState['why']>;
  playerWon: boolean;
  /** 끝난 턴 (1~12) */
  turns: number;
  difficulty: Difficulty;
  side: Side;
  regions: [number, number];
  /** 사람이 직접 싸운 전투 수 · 자동 전투 수 */
  played: number;
  auto: number;
}

/** 입력 기록으로 전투를 끝까지 돌린다 (사람 = 팀 0, AI = 팀 1). 기록이 먼저 끝나면 사람 후퇴 */
export function playBattleLog(cfg: BattleConfig, ai: BattleAi, log: unknown): BattleResult {
  const reader = new LogReader(decodeLog(log, BTL.maxTicks));
  const b = createBattle(cfg);
  for (;;) {
    const bits = reader.next();
    if (bits === null) break;
    if (b.result) throw new LogError('after end');
    stepBattle(b, bits, ai.next(b));
  }
  quitBattle(b, 0);
  return b.result!;
}

/** 입력 기록으로 액션을 끝까지 돌린다. 기록이 먼저 끝나면 실패 */
export function playActionLog(cfg: ActionConfig, log: unknown): boolean {
  const a = createAction(cfg);
  const reader = new LogReader(decodeLog(log, actionLimit(cfg)));
  for (;;) {
    const bits = reader.next();
    if (bits === null) break;
    if (a.result) throw new LogError('after end');
    stepAction(a, bits);
  }
  quitAction(a);
  return a.result === 'win';
}

const isInt = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const isLog = (v: unknown) => typeof v === 'string' && v.length <= LOG_CAP.chars;

export interface SoloOptions {
  /** AI 의 요새 공격 · 열차 습격: 'defend' = 사람이 막기 액션 ('d') · 'chance' = 확률 (AI 끼리 판 전용, 기록 검증과 다르다) */
  aiActions?: 'defend' | 'chance';
}

/** 명령 → 기록 한 줄 (AI 명령을 사람 자리에 넣을 때 · 1:1 · 검사) */
export function orderAct(o: Order): ['m', number, number] | ['g', number, number] | ['s', number, number, number, number] | ['p', number, number] | ['h', number, number] | ['e'] {
  switch (o.t) {
    case 'move': return ['m', o.army, o.to];
    case 'merge': return ['g', o.a, o.b];
    case 'split': return ['s', o.army, o.f.inf, o.f.cav, o.f.art];
    case 'buy': return ['p', o.region, o.kind];
    case 'ship': return ['h', o.army, o.to];
    default: return ['e'];
  }
}

/** 명령 기록 한 줄 → 명령 (모양이 틀리면 null) */
export function actOrder(a: readonly unknown[]): Order | null {
  if (a[0] === 'e' && a.length === 1) return { t: 'end' };
  if (a[0] === 'm' && a.length === 3 && isInt(a[1], 1, 1e6) && isInt(a[2], 0, REGIONS.length - 1)) return { t: 'move', army: a[1] as number, to: a[2] as number };
  if (a[0] === 'g' && a.length === 3 && isInt(a[1], 1, 1e6) && isInt(a[2], 1, 1e6)) return { t: 'merge', a: a[1] as number, b: a[2] as number };
  if (a[0] === 's' && a.length === 5 && a.slice(1).every((v) => isInt(v, 0, 99))) {
    return { t: 'split', army: a[1] as number, f: { inf: a[2] as number, cav: a[3] as number, art: a[4] as number } };
  }
  if (a[0] === 'p' && a.length === 3 && isInt(a[1], 0, REGIONS.length - 1) && isInt(a[2], 0, 3)) return { t: 'buy', region: a[1] as number, kind: a[2] as 0 | 1 | 2 | 3 };
  if (a[0] === 'h' && a.length === 3 && isInt(a[1], 1, 1e6) && isInt(a[2], 0, REGIONS.length - 1)) return { t: 'ship', army: a[1] as number, to: a[2] as number };
  return null;
}

export class Solo {
  s: MapState;
  ai: MapAi;
  acts: SoloAct[] = [];
  played = 0;
  auto = 0;
  readonly human: Side;
  readonly enemy: Side;
  readonly setup: SoloSetup;
  /** AI 의 요새 공격 · 열차 습격을 사람이 막는가 */
  readonly defends: boolean;

  constructor(setup: SoloSetup, opts: SoloOptions = {}) {
    this.setup = setup;
    this.defends = opts.aiActions !== 'chance';
    if (!DIFFICULTIES.includes(setup.difficulty) || (setup.side !== 0 && setup.side !== 1) || !Number.isInteger(setup.seed)) {
      throw new VerifyError('bad setup');
    }
    if (setup.rules !== undefined && !WAR_RULES_OK.includes(setup.rules)) throw new VerifyError('old rules');
    this.human = setup.side;
    this.enemy = (1 - setup.side) as Side;
    this.s = createMap(setup.seed, { events: setup.events ?? true });
    this.ai = new MapAi(this.enemy, setup.difficulty, mixSeed(setup.seed, 3), { gen: aiGenOf(setup.rules ?? WAR_RULES) });
    this.runAi();
  }

  get over(): boolean {
    return this.s.winner !== null;
  }

  /** 사람이 지금 결정할 것 (AI 차례 · 끝이면 null) */
  get waiting(): Pending | null {
    const p = this.s.pending;
    if (p.k === 'over') return null;
    if (p.k === 'battle' || p.side === this.human) return p;
    return this.defends && (p.k === 'fort' || p.k === 'train') ? p : null;
  }

  /** 지금 사람이 막아야 하는가 (AI 의 요새 공격 · 열차 습격 → actionConfig() 는 fortdef / traindef) */
  get defending(): boolean {
    const p = this.waiting;
    return !!p && (p.k === 'fort' || p.k === 'train') && p.side === this.enemy;
  }

  /** 지금 전투 설정 (사람 = 팀 0, sides = [사람 진영, AI 진영] → 진영 전투 특성) */
  battleConfig(): BattleConfig {
    const p = this.s.pending;
    if (p.k !== 'battle') throw new VerifyError('no battle');
    const [att, def] = battleForces(this.s);
    const humanAttacks = p.side === this.human;
    return {
      seed: p.seed, terrain: p.terrain, forces: humanAttacks ? [att, def] : [def, att], defender: humanAttacks ? 1 : 0, fort: isFort(p.region),
      sides: [this.human, this.enemy], bridgeHp: p.bridgeHp,
    };
  }

  /** 지금 전투의 상대 AI (화면 · 검증이 같은 것을 만든다) */
  battleAi(): BattleAi {
    const p = this.s.pending;
    if (p.k !== 'battle') throw new VerifyError('no battle');
    return new BattleAi(1, this.setup.difficulty, mixSeed(p.seed, 1), { gen: this.ai.gen, persona: this.ai.persona });
  }

  /** 지금 액션 설정 (요새 공격 · 열차 습격, AI 가 공격하면 요새 지키기 · 열차 지키기) */
  actionConfig(): ActionConfig {
    const p = this.s.pending;
    if (p.k !== 'fort' && p.k !== 'train') throw new VerifyError('no action');
    const capital = p.k === 'fort' && REGIONS[p.region].capital !== undefined;
    // 막기: 난이도 그대로, 내 수도는 더 어렵게 (capital)
    if (p.side === this.enemy) return { kind: p.k === 'fort' ? 'fortdef' : 'traindef', seed: p.seed, difficulty: this.setup.difficulty, capital };
    // 수도 요새는 늘 어려움 배치 + 수도 장애물 · 시간
    return capital ? { kind: p.k, seed: p.seed, difficulty: 'hard', capital } : { kind: p.k, seed: p.seed, difficulty: this.setup.difficulty };
  }

  /** 사람의 결정 하나. 틀린 결정은 VerifyError('bad act') */
  act(a: SoloAct): void {
    if (this.over) throw new VerifyError('after end');
    if (this.acts.length >= LOG_CAP.acts) throw new VerifyError('too long');
    if (!Array.isArray(a)) throw new VerifyError('bad act');
    const p = this.waiting;
    try {
      switch (a[0]) {
        case 'q':
          if (a.length !== 1) throw new VerifyError('bad act');
          resign(this.s, this.human);
          break;
        case 'm':
        case 'g':
        case 'e':
        case 's':
        case 'p':
        case 'h': {
          const o = actOrder(a);
          if (!p || p.k !== 'orders' || !o) throw new VerifyError('bad act');
          order(this.s, this.human, o);
          break;
        }
        case 'b': {
          if (!p || p.k !== 'battle') throw new VerifyError('bad act');
          const cfg = this.battleConfig();
          let r: BattleResult;
          if (a[1] === 0 && a.length === 2) {
            r = autoBattle(cfg.seed, cfg.terrain, cfg.forces, cfg.defender, isFort(p.region));
            this.auto++;
          } else if (a[1] === 1 && a.length === 3 && isLog(a[2])) {
            r = playBattleLog(cfg, this.battleAi(), a[2]);
            this.played++;
          } else throw new VerifyError('bad act');
          const attTeam = cfg.defender === 1 ? 0 : 1;
          resolveBattle(this.s, { attackerWon: r.winner === attTeam, att: r.survivors[attTeam], def: r.survivors[1 - attTeam] });
          break;
        }
        case 'f':
        case 't': {
          if (!p || p.k !== (a[0] === 'f' ? 'fort' : 'train') || p.side !== this.human || a.length !== 2 || !isLog(a[1])) throw new VerifyError('bad act');
          const ok = playActionLog(this.actionConfig(), a[1]);
          if (a[0] === 'f') resolveFort(this.s, ok);
          else resolveTrain(this.s, ok);
          break;
        }
        case 'd': {
          if (!p || (p.k !== 'fort' && p.k !== 'train') || p.side !== this.enemy || a.length !== 2 || !isLog(a[1])) throw new VerifyError('bad act');
          const held = playActionLog(this.actionConfig(), a[1]);
          if (p.k === 'fort') resolveFort(this.s, !held);
          else resolveTrain(this.s, !held);
          break;
        }
        case 'r':
          if (!p || p.k !== 'raid' || a.length !== 2 || (a[1] !== 0 && a[1] !== 1)) throw new VerifyError('bad act');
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
    this.runAi();
  }

  /** 사람이 결정할 때까지 AI 차례를 진행 */
  private runAi(): void {
    for (let guard = 0; guard < 20000; guard++) {
      const p = this.s.pending;
      if (p.k === 'over' || this.waiting) return;
      if (actor(this.s) !== this.enemy) return;
      const d = this.setup.difficulty;
      if (p.k === 'orders') order(this.s, this.enemy, this.ai.nextOrder(this.s));
      else if (p.k === 'raid') decideRaid(this.s, this.ai.raid(this.s));
      else if (p.k === 'fort') resolveFort(this.s, mapChance(this.s, Math.trunc(MAP.aiFortPct[d] / (REGIONS[p.region].capital !== undefined ? 2 : 1))));
      else if (p.k === 'train') resolveTrain(this.s, mapChance(this.s, MAP.aiRaidPct[d]));
    }
    throw new Error('ai loop');
  }

  result(): SoloResult | null {
    const s = this.s;
    if (s.winner === null) return null;
    return {
      winner: s.winner, why: s.why!, playerWon: s.winner === this.human, turns: s.turn, difficulty: this.setup.difficulty, side: this.human,
      regions: [s.owner.filter((o) => o === 0).length, s.owner.filter((o) => o === 1).length], played: this.played, auto: this.auto,
    };
  }
}

/** 기록(acts)을 처음부터 다시 돌려 결과를 낸다. 끝나기 전에 멈춘 기록 = 항복 */
export function replaySolo(setup: SoloSetup, acts: unknown): SoloResult {
  if (!Array.isArray(acts)) throw new VerifyError('bad log');
  if (acts.length > LOG_CAP.acts) throw new VerifyError('too long');
  const g = new Solo(setup);
  for (const a of acts) g.act(a as SoloAct);
  if (!g.over) resign(g.s, g.human);
  return g.result()!;
}

/** war-finish 검증: 규칙 판본 · 기록 크기를 확인하고 다시 돌린다 */
export function verifySolo(setup: SoloSetup, report: { rules: unknown; log: unknown }): SoloResult {
  if (typeof report.rules !== 'number' || !WAR_RULES_OK.includes(report.rules)) throw new VerifyError('old rules');
  if (JSON.stringify(report.log ?? null).length > LOG_CAP.json) throw new VerifyError('too long');
  return replaySolo({ ...setup, rules: report.rules }, report.log);
}

/** 판의 총 병력 (화면 · 검사용) */
export const sideStrength = (s: MapState, side: Side): number => s.armies.filter((a) => a.side === side).reduce((n, a) => n + total(a), 0);
