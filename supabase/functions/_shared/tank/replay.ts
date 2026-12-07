/**
 * 시아탱크 판 다시 돌리기 (tank-finish · 화면 · 테스트가 같이 쓴다).
 *
 * 한 판 = 판 설정(사람 · 탱크 · 팀 · 아이템 · 맵 · 씨앗 · 바람 · 모드) + 턴 기록(TurnRecord[]).
 * 턴 기록은 온라인 대전에서 기기끼리 주고받는 것과 같다: 이동 걸음(runs) · 바로 쓴 아이템(used · usedAt) · 발사 입력(input, 시간 초과 null).
 * 모든 기기와 서버가 같은 Match 로 처음부터 다시 돌리므로 결과(이긴 팀 · 백발백중 점수)가 같다 (dmath.ts 참고).
 *
 * 서버가 믿지 않는 것 → 여기서 막는다:
 *   · 판 설정은 서버(tank_matches · tank_target_runs)가 정한 것만 쓴다 (씨앗 · 사람 · 탱크 · 아이템).
 *   · 열두빛(zodiac)은 고를 수 없다 ('random' 에서만 나온다) → 고른 값이 zodiac 이면 어흥이로 계산 (cleanTank).
 *   · 아이템은 3칸 · 1,000포인트 안에서만 (cleanItems, 넘치는 것은 뒤에서부터 버린다).
 *   · 턴 기록 모양 (턴 번호 · 걸음 수 · 각도 · 파워 · 무기 · 아이템 칸)을 하나하나 본다.
 */
import { ITEMS, ITEM_SLOTS, RANDOM_TANK_IDS, START_POINTS, TANKS, randomTank, type ItemId, type TankId } from './data.ts';
import { Match, type GameMode, type MatchOptions, type WindMode, WIND_STEPS } from './match.ts';
import { MAPS, RANDOM_MAP_IDS, type MapId } from './maps.ts';
import { Rng } from './rng.ts';
import { SUDDEN_TURN } from './sudden.ts';
import type { Difficulty, PlayerSetup, Team, TurnInput } from './types.ts';
import { aiItems, decideMove, decideShot } from './ai.ts';

/**
 * 판 규칙 판본. 같은 기록이 다른 결과를 내게 바뀌면 올린다 (SQL _tank_const('rules') 도 같이).
 * 1: 처음 (결정적 수학 dmath.ts, 온라인 서든데스 늘 켬)
 * 2: 사람 같은 AI (ai.ts: 영점 잡기 · 바람 읽기 오차 · 피하기 · 성격) — AI 판을 다시 돌리면 AI 가 다른 수를 둔다
 */
export const TANK_RULES = 2;

/** 한 판의 턴 수 한도 (서든데스로 물이 차올라 이보다 훨씬 전에 끝난다) */
export const MAX_TURNS = 400;
/** 한 턴의 걸음 수 한도 (탱크 이동량은 많아야 100쯤) */
export const MAX_STEPS = 2000;

/** 한 턴의 기록 (온라인 TurnRecord 와 같은 모양) */
export interface TurnLog {
  turn: number;
  /** 이동 기록. 부호 = 방향, 크기 = 걸음 수 */
  runs: number[];
  input: TurnInput | null;
  facing: 1 | -1;
  /** 이번 턴에 바로 쓴 아이템 칸 (수리킷) */
  used?: number[];
  /** used 마다 그 전에 걸은 걸음 수 (없으면 걸음 전에 썼다) */
  usedAt?: number[];
  /** 이 턴은 AI 가 쏘았다 (자리를 비워 넘겨받은 탱크) */
  ai?: 1;
}

export class VerifyError extends Error {}

/** 방 자리 한 칸 (rooms.players · tank_matches.players) */
export interface SeatIn {
  id?: string;
  name?: string;
  tank: string;
  team: number;
  items?: unknown;
}

/** 고를 수 없는 탱크는 어흥이로: 열두빛(zodiac)은 '랜덤'에서만 나온다. 모르는 id 도 어흥이 */
export function cleanTank(choice: string): TankId | 'random' {
  if (choice === 'random') return 'random';
  if (choice === 'zodiac' || !Object.prototype.hasOwnProperty.call(TANKS, choice)) return 'tiger';
  return choice as TankId;
}

/** 아이템: 아는 것만, 3칸까지, 값 합이 START_POINTS(1,000) 안에서 (넘치면 뒤의 것을 버린다) */
export function cleanItems(items: unknown): ItemId[] {
  const out: ItemId[] = [];
  let spent = 0;
  if (!Array.isArray(items)) return out;
  for (const it of items) {
    if (out.length >= ITEM_SLOTS) break;
    if (typeof it !== 'string' || !Object.prototype.hasOwnProperty.call(ITEMS, it)) continue;
    const price = ITEMS[it as ItemId].price;
    if (spent + price > START_POINTS) continue;
    spent += price;
    out.push(it as ItemId);
  }
  return out;
}

/** 아이템이 규칙 안인가 (방에 들어갈 때 · 고를 때) */
export const itemsOk = (items: unknown): boolean =>
  Array.isArray(items) && items.length <= ITEM_SLOTS && cleanItems(items).length === items.length;

/** 방의 맵 ('random' 이면 씨앗으로) */
export function roomMap(map: string, seed: number): MapId {
  if (map === 'random' || !Object.prototype.hasOwnProperty.call(MAPS, map)) return new Rng((seed ?? 0) ^ 0x51ed270b).pick(RANDOM_MAP_IDS);
  return map as MapId;
}

/**
 * 방 자리 → 판의 탱크 설정. 모든 기기와 tank-finish 가 같은 결과를 낸다.
 * '랜덤' 탱크는 판의 씨앗으로, 2:1 이면 사람이 적은 팀에 AI(초보 또는 보통)가 한 명 들어온다.
 */
export function roomSetups(players: readonly SeatIn[], seed: number, map: string): PlayerSetup[] {
  const list: PlayerSetup[] = players.map((p, i) => {
    const r = new Rng(((seed ?? 1) ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0);
    const c = cleanTank(String(p.tank ?? ''));
    const tank = c === 'random' ? randomTank(() => r.next()) : c;
    return { id: p.id, name: String(p.name ?? ''), tank, team: (p.team === 1 ? 1 : 0) as Team, ai: null, items: cleanItems(p.items) };
  });
  const n0 = list.filter((p) => p.team === 0).length;
  const n1 = list.length - n0;
  if (list.length === 3 && Math.abs(n0 - n1) === 1 && map !== 'target') {
    const r = new Rng(((seed ?? 1) ^ 0x2545f491) >>> 0);
    const easy = r.next() < 0.5;
    list.push({ name: easy ? 'AI(초보)' : 'AI(보통)', tank: r.pick(RANDOM_TANK_IDS), team: n0 < n1 ? 0 : 1, ai: easy ? 'easy' : 'normal', items: [] });
  }
  return list;
}

/** 온라인 판의 Match 설정 (서든데스는 늘 켠다) */
export function roomOptions(wind: string, mode: string, map: MapId): MatchOptions {
  return {
    wind: (Object.prototype.hasOwnProperty.call(WIND_STEPS, wind) ? wind : 'normal') as WindMode,
    mode: (mode === 'easy' ? 'easy' : 'normal') as GameMode,
    sudden: MAPS[map].practice ? 0 : SUDDEN_TURN,
  };
}

/** 백발백중 혼자(1) · 한 기기 둘이서(2) 판의 설정. 맵이 탱크 · 무기를 정하고 아이템은 쓰지 않는다 */
export function targetSetups(players: number): PlayerSetup[] {
  const list: PlayerSetup[] = [{ name: '1P', tank: 'rooster', team: 0, ai: null, items: [] }];
  if (players === 2) list.push({ name: '2P', tank: 'rooster', team: 1, ai: null, items: [] });
  return list;
}

const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const isNum = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/** 턴 기록 하나의 모양을 본다 (틀리면 VerifyError) */
export function checkTurn(r: unknown, turn: number): TurnLog {
  const t = r as TurnLog;
  if (!t || typeof t !== 'object') throw new VerifyError('bad log');
  if (t.turn !== turn) throw new VerifyError('bad turn');
  if (!Array.isArray(t.runs) || t.runs.length > MAX_STEPS) throw new VerifyError('bad runs');
  let steps = 0;
  for (const n of t.runs) {
    if (!isInt(n, -MAX_STEPS, MAX_STEPS) || n === 0) throw new VerifyError('bad runs');
    steps += Math.abs(n);
  }
  if (steps > MAX_STEPS) throw new VerifyError('bad runs');
  if (t.facing !== 1 && t.facing !== -1) throw new VerifyError('bad facing');
  const used = t.used ?? [];
  if (!Array.isArray(used) || used.length > ITEM_SLOTS || !used.every((s) => isInt(s, 0, ITEM_SLOTS - 1))) throw new VerifyError('bad used');
  if (t.usedAt !== undefined && (!Array.isArray(t.usedAt) || t.usedAt.length !== used.length || !t.usedAt.every((s) => isInt(s, 0, steps)))) throw new VerifyError('bad used');
  if (t.ai !== undefined && t.ai !== 1) throw new VerifyError('bad log');
  const i = t.input;
  if (i !== null) {
    if (!i || typeof i !== 'object') throw new VerifyError('bad input');
    if (!isNum(i.angle, -360, 360) || !isNum(i.power, 0, 100) || (i.facing !== 1 && i.facing !== -1) || !isInt(i.weapon, 0, 2)) throw new VerifyError('bad input');
    if (i.itemSlot !== null && !isInt(i.itemSlot, 0, ITEM_SLOTS - 1)) throw new VerifyError('bad input');
  }
  return t;
}

/**
 * 시작한 턴(m.startTurn 뒤)에 기록 한 턴을 적용한다. 화면(다른 기기의 턴 재생)과 같은 순서:
 * 바로 쓴 아이템은 usedAt(그 전에 걸은 걸음 수)에 맞춰 걸음 사이에, 걸음, 떨어지면 끝, 아니면 쏘기(없으면 넘기기).
 */
export function applyTurn(m: Match, rec: TurnLog): void {
  const t = m.cur;
  if (rec.ai && !t.ai) t.ai = 'normal';
  const used = rec.used ?? [];
  const at = rec.usedAt ?? used.map(() => 0);
  let u = 0;
  let walked = 0;
  const useDue = () => {
    while (u < used.length && at[u] <= walked) m.useItemNow(used[u++]);
  };
  useDue();
  outer: for (const n of rec.runs) {
    const dir: 1 | -1 = n > 0 ? 1 : -1;
    for (let i = 0; i < Math.abs(n); i++) {
      m.moveStep(dir);
      walked++;
      if (!t.alive) break outer;
      useDue();
    }
  }
  if (!t.alive) {
    m.checkWinner();
    return;
  }
  while (u < used.length) m.useItemNow(used[u++]);
  t.facing = rec.facing;
  if (rec.input) m.fire(rec.input);
  else m.skipTurn();
}

export interface ReplayResult {
  match: Match;
  /** 이긴 팀 (0 · 1), 무승부 -1, 기록이 판 끝 전에 멈췄으면 null */
  winner: Team | -1 | null;
  turns: number;
}

/** 판을 처음부터 기록대로 다시 돌린다 */
export function replay(setups: PlayerSetup[], mapId: MapId, seed: number, options: MatchOptions, log: unknown): ReplayResult {
  if (!Array.isArray(log) || log.length > MAX_TURNS) throw new VerifyError('bad log');
  const m = new Match(setups, mapId, seed, options);
  for (let i = 0; i < log.length; i++) {
    if (m.over) throw new VerifyError('extra turns');
    m.startTurn();
    if (m.over) throw new VerifyError('extra turns');
    applyTurn(m, checkTurn(log[i], m.turn));
  }
  // 마지막 턴 뒤 다음 턴을 시작하면서 물이 차올라 끝나는 판
  if (!m.over) m.startTurn();
  return { match: m, winner: m.over ? m.winner : null, turns: log.length };
}

/** 온라인 판 (tank_matches 한 줄) */
export interface MatchRow {
  seed: number;
  map: string;
  mode: string;
  wind: string;
  players: SeatIn[];
}

export function replayRoom(row: MatchRow, log: unknown): ReplayResult & { mapId: MapId; setups: PlayerSetup[] } {
  const seed = Number(row.seed);
  const mapId = roomMap(row.map, seed);
  const setups = roomSetups(row.players, seed, row.map);
  return { ...replay(setups, mapId, seed, roomOptions(row.wind, row.mode, mapId), log), mapId, setups };
}

/** 백발백중 한 판 → 1P 점수 */
export function replayTarget(seed: number, players: number, log: unknown): { score: number; hits: number; turns: number; done: boolean } {
  const r = replay(targetSetups(players), 'target', Number(seed), {}, log);
  const me = r.match.tanks[0];
  return { score: me.damageDealt, hits: me.hits ?? 0, turns: r.turns, done: r.winner !== null };
}

// ---------- AI 1:1 (보통 · 어려움, 게임 모드 일반 — 전적 · 해피코인에 반영되는 판, 187_tank_ai_verify.sql) ----------

/** AI 판 설정 = ai_matches.seed + setup (tank_ai_start 가 적는다) */
export interface AiGame {
  seed: number;
  /** 'normal' | 'hard' */
  difficulty: string;
  /** 내 탱크 ('random' 이면 씨앗으로) */
  tank: string;
  items?: unknown;
  /** AI 탱크 ('random' | 12지신) */
  oppTank: string;
  /** 'random' 이면 씨앗으로 (백발백중 맵은 안 된다) */
  map: string;
  wind: string;
  sudden: boolean;
  /** 관리자: 랜덤 탱크가 늘 열두빛 · 내 필살기 게이지가 늘 가득 (화면과 같게) */
  admin?: boolean;
}

/** GameScene 의 AI 난수 = new Rng(seed ^ AI_RNG_SALT) */
export const AI_RNG_SALT = 0x5bd1e995;
/** 한 번의 tank-finish 호출에서 다시 계산하는 AI 턴 수 (넘으면 진행을 저장하고 다음 호출에서 잇는다 — Edge Function CPU 한도) */
export const AI_TURNS_PER_CALL = 10;

/**
 * AI 판의 탱크 · 맵 · 설정. 화면(ui/offline.ts startGame)과 tank-finish 가 같이 쓴다.
 * 맵 → AI 탱크 → AI 아이템 → 내 랜덤 탱크 순으로 같은 Rng(seed ^ 0xabcdef) 에서 뽑는다.
 */
export function aiGame(g: AiGame, names: { me: string; ai: string } = { me: '나', ai: 'AI' }): { setups: PlayerSetup[]; mapId: MapId; options: MatchOptions } {
  const diff = g.difficulty;
  if (diff !== 'normal' && diff !== 'hard') throw new VerifyError('bad setup');
  const seed = Number(g.seed) >>> 0;
  const rng = new Rng(seed ^ 0xabcdef);
  let mapId: MapId;
  if (g.map === 'random') mapId = rng.pick(RANDOM_MAP_IDS);
  else if (Object.prototype.hasOwnProperty.call(MAPS, g.map) && !MAPS[g.map as MapId].practice) mapId = g.map as MapId;
  else throw new VerifyError('bad setup');
  if (g.oppTank !== 'random' && !RANDOM_TANK_IDS.includes(g.oppTank as TankId)) throw new VerifyError('bad setup');
  const oppTank: TankId = g.oppTank === 'random' ? randomTank(() => rng.next()) : (g.oppTank as TankId);
  const oppItems = aiItems(diff as Difficulty, rng);
  const c = cleanTank(String(g.tank ?? ''));
  const myTank: TankId = c === 'random' ? randomTank(() => rng.next(), !!g.admin) : c;
  return {
    setups: [
      { name: names.me, tank: myTank, team: 0, ai: null, items: cleanItems(g.items) },
      { name: names.ai, tank: oppTank, team: 1, ai: diff as Difficulty, items: oppItems },
    ],
    mapId,
    options: {
      wind: (Object.prototype.hasOwnProperty.call(WIND_STEPS, g.wind) ? g.wind : 'normal') as WindMode,
      mode: 'normal',
      sudden: g.sudden ? SUDDEN_TURN : 0,
      fullUlt: g.admin ? [0] : [],
    },
  };
}

/**
 * AI 탱크의 한 턴: 화면(GameScene.updateAi)과 같은 순서 — 이동 거리 → 걸음(막히면 멈춤) → 떨어졌으면 끝, 아니면 조준 → 쏘기.
 * Match 에 바로 두고, 그 턴의 기록을 돌려준다.
 */
export function aiTurn(m: Match, rng: Rng): TurnLog {
  const t = m.cur;
  const runs: number[] = [];
  let move = decideMove(m, t.ai!, rng);
  while (move !== 0) {
    const dir: 1 | -1 = move > 0 ? 1 : -1;
    if (!m.moveStep(dir)) break;
    const last = runs[runs.length - 1];
    if (last !== undefined && Math.sign(last) === dir) runs[runs.length - 1] += dir;
    else runs.push(dir);
    move -= dir;
  }
  if (!t.alive) {
    m.checkWinner();
    return { turn: m.turn, runs, input: null, facing: t.facing, used: [], usedAt: [], ai: 1 };
  }
  const shot = decideShot(m, t.ai!, rng);
  t.facing = shot.facing;
  m.fire(shot);
  return { turn: m.turn, runs, input: shot, facing: shot.facing, used: [], usedAt: [], ai: 1 };
}

const sameRuns = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
const sameInput = (a: TurnInput | null, b: TurnInput | null) =>
  a === null || b === null
    ? a === b
    : a.angle === b.angle && a.power === b.power && a.facing === b.facing && a.weapon === b.weapon && (a.itemSlot ?? null) === (b.itemSlot ?? null);

/** 어디까지 확인했는가 (ai_matches.progress): 확인한 기록 수 · 그때의 AI 난수 상태 · 그 앞 기록의 지문 */
export interface AiProgress {
  turns: number;
  rng: number;
  hash: string;
}

/** 기록 앞 n 턴의 지문 (SHA-256). 앞서 확인한 부분이 다음 호출에서 바뀌지 않았는지 본다 */
export async function logHash(log: readonly TurnLog[], n: number): Promise<string> {
  const canon = log.slice(0, n).map((r) => [
    r.turn,
    r.runs,
    r.input ? [r.input.angle, r.input.power, r.input.facing, r.input.weapon, r.input.itemSlot ?? null] : null,
    r.facing,
    r.used ?? [],
    r.usedAt ?? null,
    r.ai ?? 0,
  ]);
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(canon)));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface AiReplay extends ReplayResult {
  /** 기록 끝까지 확인했다 (false: AI 턴 한도에 닿아 progress 까지만) */
  done: boolean;
  progress: AiProgress;
}

/**
 * AI 판을 다시 돌린다. 내 턴은 기록대로, AI 턴은 서버가 AI 를 직접 돌려 기록과 똑같은지 본다 (다르면 VerifyError).
 * from: 앞 호출에서 확인한 곳 (그 앞 기록은 지문이 같아야 하고, 그 AI 턴은 다시 계산하지 않는다).
 * budget: 이번에 다시 계산할 AI 턴 수 (넘으면 done false · progress 를 저장해 다음 호출에서 잇는다).
 */
export async function replayAi(g: AiGame, log: unknown, from: AiProgress | null = null, budget = Infinity): Promise<AiReplay> {
  if (!Array.isArray(log) || log.length > MAX_TURNS) throw new VerifyError('bad log');
  const start = from ? from.turns : 0;
  if (!Number.isInteger(start) || start < 0 || start > log.length) throw new VerifyError('bad log');
  const { setups, mapId, options } = aiGame(g);
  const m = new Match(setups, mapId, Number(g.seed) >>> 0, options);
  const rng = new Rng((Number(g.seed) >>> 0) ^ AI_RNG_SALT);
  if (from && start > 0) rng.state = from.rng;
  const recs: TurnLog[] = [];
  let checked = 0;
  for (let i = 0; i < log.length; i++) {
    if (m.over) throw new VerifyError('extra turns');
    m.startTurn();
    if (m.over) throw new VerifyError('extra turns');
    const rec = checkTurn(log[i], m.turn);
    recs.push(rec);
    const isAi = !!m.cur.ai;
    if (!!rec.ai !== isAi) throw new VerifyError('bad ai turn');
    if (!isAi || i < start) {
      applyTurn(m, rec);
      continue;
    }
    if (checked >= budget) {
      // 여기까지 확인했다: 다음 호출이 이 턴부터 (앞 기록 지문으로 바뀌지 않았는지 본다)
      if (start > 0 && (await logHash(recs, start)) !== from!.hash) throw new VerifyError('log changed');
      return { match: m, winner: null, turns: log.length, done: false, progress: { turns: i, rng: rng.state, hash: await logHash(recs, i) } };
    }
    const exp = aiTurn(m, rng);
    checked++;
    if (rec.used?.length || !sameRuns(rec.runs, exp.runs) || !sameInput(rec.input, exp.input)) throw new VerifyError('bad ai turn');
  }
  if (start > 0 && (await logHash(recs, start)) !== from!.hash) throw new VerifyError('log changed');
  if (!m.over) m.startTurn();
  return { match: m, winner: m.over ? m.winner : null, turns: log.length, done: true, progress: { turns: log.length, rng: rng.state, hash: await logHash(recs, log.length) } };
}
