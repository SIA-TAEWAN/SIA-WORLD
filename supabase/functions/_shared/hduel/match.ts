/**
 * 엘리멘탈 듀얼 한 판: 덱 5장 · ♥ 3개 · 최대 5라운드. 입력(소환 · 옮기기/합치기 · 고르기 · 준비 완료 · 강화 고르기)을 차례로 넣으면
 * 같은 씨앗에서는 늘 같은 판이 된다 (소환 결과 · 상대 AI · 전투가 모두 씨앗에서 나온다). 화면과 hduel-finish 가 같이 쓴다.
 * 입력 한 줄: ['s'] 소환 · ['m', 칸, 칸] 옮기기/합치기/맞바꾸기 · ['p', 0|1] 골라 소환의 고르기 · ['r'] 준비 완료 (['r', 틱] = 그 틱에 지휘를 씀) · ['b', 0|1|2] 강화 고르기
 */
import { BOOSTS, K, PAIR, ROLE, UNIT, UNIT_IDS, isDeck, type Elem, type OppKind } from './data.ts';
import { Battle, type BattleResult, type Board, type SideSetup } from './battle.ts';
import { Rng, subSeed } from './rng.ts';

export class RuleError extends Error {}
export type Input = ['s'] | ['m', number, number] | ['p', number] | ['r'] | ['r', number] | ['b', number];
export interface Side {
  deck: string[]; board: Board; mana: number; hearts: number; boost: string | null; boostElem: Elem | null;
}
export interface Stats { runs: number; wins: number; summons: number; merges: number; star3: number; star4: number; kills: number; damage: number; rounds: number }
export interface Match {
  seed: number; kind: OppKind; /** 도전의 탑 단계 (다른 상대는 0) */ level: number; round: number; phase: 'prep' | 'boost' | 'over';
  sides: [Side, Side];
  /** 골라 소환: 고를 두 유닛 */
  choice: string[] | null;
  /** 강화 고르기: 세 가지 */
  offer: string[] | null;
  /** 끝난 판: 0 내가 이김 · 1 상대 · −1 비김 */
  winner: number | null;
  stats: Stats;
  /** 지난 라운드들의 승자 */
  history: number[];
  /** 내 소환 · 합성 난수의 자리 (입력마다 이어서 쓴다) */
  myRng: number;
}
/** 준비 완료 한 번의 결과: 화면이 전투를 다시 그릴 재료 */
export interface RoundPlay { round: number; setup: [SideSetup, SideSetup]; seed: number; cmd: [number, number]; result: BattleResult }
/** 준비 완료를 누른 뒤, 전투를 보여 주기 전: 상대의 준비까지 끝난 판 (지휘는 화면이 전투 중에 정한다) */
export interface RoundPreview { round: number; setup: [SideSetup, SideSetup]; seed: number; cmd: [number, number] }

const side = (deck: string[]): Side => ({ deck: deck.slice(), board: new Array(K.cells).fill(null), mana: 0, hearts: K.hearts, boost: null, boostElem: null });
const manaOf = (round: number, s: Side, extra = 0) => K.manaBase + K.manaRound * round + (s.boost === 'mana' ? K.boostMana : 0) + extra;

/** AI 덱: 쉬움은 아무 5장, 보통 · 어려움은 짝 하나 + 3장 */
export function aiDeck(seed: number, kind: OppKind): string[] {
  const r = new Rng(subSeed(seed, 11));
  if (kind === 'easy') return r.shuffle(UNIT_IDS).slice(0, K.deck);
  const el = (Object.keys(PAIR) as Elem[])[r.int(10)];
  const rest = r.shuffle(UNIT_IDS.filter((u) => !PAIR[el].includes(u)));
  // 앞에 설 유닛이 하나는 있게
  const front = rest.find((u) => !ROLE[UNIT[u].role].ranged)!;
  const pick = [PAIR[el][0], PAIR[el][1], front, ...rest.filter((u) => u !== front)].slice(0, K.deck);
  return pick;
}

/** 상대가 라운드마다 더 받는 마나 (난이도 + 도전의 탑 단계) */
const oppMana = (m: Match): number => K.ai[m.kind].mana + (m.kind === 'tower' ? Math.min(m.level, K.towerCap) : 0);
export function newMatch(seed: number, deck: string[], oppDeck: string[], kind: OppKind, level = 0): Match {
  if (!isDeck(deck) || !isDeck(oppDeck)) throw new RuleError('bad deck');
  const m: Match = {
    seed: seed >>> 0, kind, level: kind === 'tower' ? level : 0, round: 1, phase: 'prep', sides: [side(deck), side(oppDeck)], choice: null, offer: null, winner: null,
    stats: { runs: 1, wins: 0, summons: 0, merges: 0, star3: 0, star4: 0, kills: 0, damage: 0, rounds: 0 }, history: [], myRng: subSeed(seed, 1),
  };
  m.sides[0].mana = manaOf(1, m.sides[0]);
  m.sides[1].mana = manaOf(1, m.sides[1], oppMana(m));
  return m;
}

const empties = (b: Board) => b.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0);
/** 난수 한 번 (자리를 m.myRng 에 이어 둔다) */
function draw(m: Match, n: number): number {
  const r = new Rng(m.myRng);
  const v = r.int(n);
  m.myRng = subSeed(m.myRng, 7);
  return v;
}
function place(m: Match, s: Side, unit: string, star: number, rnd: (n: number) => number): number {
  const e = empties(s.board);
  const at = e[rnd(e.length)];
  s.board[at] = { u: unit, s: star };
  void m;
  return at;
}
/** 합치기: 별 하나 (행운 합성이면 20% 로 하나 더). 만든 별을 돌려준다 */
function merge(s: Side, from: number, to: number, lucky: boolean): number {
  const a = s.board[from]!;
  let star = a.s + 1;
  if (lucky && star < K.maxStar) star++;
  s.board[to] = { u: a.u, s: star };
  s.board[from] = null;
  return star;
}
export const canMerge = (b: Board, from: number, to: number): boolean => {
  const a = b[from]; const c = b[to];
  return !!a && !!c && from !== to && a.u === c.u && a.s === c.s && a.s < K.maxStar;
};
export const canSummon = (m: Match): boolean => m.phase === 'prep' && !m.choice && m.sides[0].mana >= K.summonCost && empties(m.sides[0].board).length > 0;

/** 상대 AI 의 준비: 합칠 수 있으면 합치고, 마나가 되면 소환하고, 역할대로 자리를 잡는다 */
function aiPrep(m: Match): void {
  const s = m.sides[1];
  const cfg = K.ai[m.kind];
  const r = new Rng(subSeed(m.seed, 100 + m.round));
  const mergeAll = () => {
    for (let again = true; again; ) {
      again = false;
      for (let i = 0; i < K.cells && !again; i++) for (let j = i + 1; j < K.cells && !again; j++) {
        if (canMerge(s.board, i, j)) { merge(s, i, j, s.boost === 'lucky' && r.chance(K.luckyPct)); again = true; }
      }
    }
  };
  mergeAll();
  while (s.mana >= K.summonCost && empties(s.board).length > 0) {
    if (cfg.waste && r.chance(cfg.waste)) break;
    s.mana -= K.summonCost;
    let unit = s.deck[r.int(K.deck)];
    if (s.boost === 'choose') {
      // 둘 중 합칠 수 있는 쪽
      const other = s.deck[r.int(K.deck)];
      const has = (u: string) => s.board.some((c) => c && c.u === u && c.s === 1);
      if (!has(unit) && has(other)) unit = other;
    }
    place(m, s, unit, 1, (n) => r.int(n));
    mergeAll();
  }
  if (!cfg.place) return;
  // 자리: 탱커 → 근접 → 원거리 순으로 앞줄부터, 줄은 가운데부터
  const rank = (u: string) => ({ tank: 0, melee: 1, fast: 2, ranged: 3, support: 4 })[UNIT[u].role];
  const units = s.board.filter((c) => c).map((c) => c!).sort((a, b) => rank(a.u) - rank(b.u) || b.s - a.s || (a.u < b.u ? -1 : a.u > b.u ? 1 : 0));
  const front = [5, 2, 8, 4, 1, 7, 3, 0, 6]; // 앞줄 가운데부터
  const back = [3, 0, 6, 4, 1, 7, 5, 2, 8];
  const b: Board = new Array(K.cells).fill(null);
  for (const c of units) {
    const order = ROLE[UNIT[c.u].role].ranged ? back : front;
    b[order.find((i) => !b[i])!] = c;
  }
  s.board = b;
}

function aiBoost(m: Match): void {
  const s = m.sides[1];
  const r = new Rng(subSeed(m.seed, 300));
  const offer = r.shuffle(BOOSTS.map((b) => b.id)).slice(0, 3);
  applyBoost(m, s, offer[r.int(3)], (n) => r.int(n));
}
function applyBoost(m: Match, s: Side, id: string, rnd: (n: number) => number): void {
  s.boost = id;
  if (id === 'elem') s.boostElem = UNIT[s.deck[rnd(K.deck)]].elem;
  if (id === 'reinforce') {
    if (empties(s.board).length) place(m, s, s.deck[rnd(K.deck)], 2, rnd);
    else s.mana += K.boostMana;
  }
}

/** 상대의 준비를 끝내고 이 라운드의 전투 재료를 만든다 (m 을 바꾼다) */
function prepRound(m: Match): RoundPreview {
  aiPrep(m);
  const setup = m.sides.map((s) => ({ board: s.board.map((c) => (c ? { u: c.u, s: c.s } : null)), boost: s.boost, boostElem: s.boostElem, hearts: s.hearts })) as [SideSetup, SideSetup];
  const r = new Rng(subSeed(m.seed, 400 + m.round));
  return { round: m.round, setup, seed: subSeed(m.seed, 200 + m.round), cmd: [-1, K.ai[m.kind].cmd ? K.cmdFrom + r.int(K.cmdSpan) : -1] };
}
/** 화면용: 준비 완료를 누르면 벌어질 전투 (판은 바꾸지 않는다). 전투가 끝나면 ['r'] 또는 ['r', 지휘 틱] 을 넣는다 */
export function previewRound(m: Match): RoundPreview {
  if (m.phase !== 'prep' || m.choice) throw new RuleError('not prep');
  return prepRound(JSON.parse(JSON.stringify(m)) as Match);
}

/** 입력 하나를 판에 적용한다. 준비 완료면 그 라운드의 전투 재료를 돌려준다. 규칙에 어긋나면 RuleError */
export function applyInput(m: Match, input: Input): RoundPlay | null {
  if (!Array.isArray(input)) throw new RuleError('bad input');
  // 입력마다 정해진 길이만 (군더더기를 실어 보내 기록을 부풀리지 못하게)
  const len = ({ s: 1, r: 1, p: 2, b: 2, m: 3 } as Record<string, number>)[typeof input[0] === 'string' ? input[0] : ''];
  if (len === undefined || ((input as unknown[]).length !== len && !(input[0] === 'r' && (input as unknown[]).length === 2))) throw new RuleError('bad input');
  const me = m.sides[0];
  const int = (v: unknown, n: number): number => { if (!Number.isInteger(v) || (v as number) < 0 || (v as number) >= n) throw new RuleError('bad input'); return v as number; };
  switch (input[0]) {
    case 's': {
      if (!canSummon(m)) throw new RuleError('cannot summon');
      me.mana -= K.summonCost;
      m.stats.summons++;
      const unit = me.deck[draw(m, K.deck)];
      if (me.boost === 'choose') {
        let other = me.deck[draw(m, K.deck)];
        if (other === unit) other = me.deck[(me.deck.indexOf(unit) + 1 + draw(m, K.deck - 1)) % K.deck];
        m.choice = [unit, other];
      } else place(m, me, unit, 1, (n) => draw(m, n));
      return null;
    }
    case 'p': {
      if (m.phase !== 'prep' || !m.choice) throw new RuleError('no choice');
      const unit = m.choice[int(input[1], 2)];
      m.choice = null;
      place(m, me, unit, 1, (n) => draw(m, n));
      return null;
    }
    case 'm': {
      if (m.phase !== 'prep' || m.choice) throw new RuleError('not prep');
      const from = int(input[1], K.cells);
      const to = int(input[2], K.cells);
      if (from === to || !me.board[from]) throw new RuleError('bad move');
      if (canMerge(me.board, from, to)) {
        const star = merge(me, from, to, me.boost === 'lucky' && draw(m, 100) < K.luckyPct);
        m.stats.merges++;
        if (star >= 3) m.stats.star3++;
        if (star >= 4) m.stats.star4++;
      } else { const x = me.board[to]; me.board[to] = me.board[from]; me.board[from] = x; }
      return null;
    }
    case 'r': {
      if (m.phase !== 'prep' || m.choice) throw new RuleError('not prep');
      const mine = input.length === 2 ? int(input[1], K.battleTicks + 1) : -1;
      if (input.length === 2 && mine < 1) throw new RuleError('bad input');
      const pre = prepRound(m);
      const cmd: [number, number] = [mine, pre.cmd[1]];
      const { setup, seed } = pre;
      const result = new Battle(setup, seed, cmd).run();
      const play: RoundPlay = { round: m.round, setup, seed, cmd, result };
      m.history.push(result.winner);
      m.stats.rounds++;
      m.stats.kills += result.kills[0];
      for (const d of result.dealt[0]) m.stats.damage += d;
      if (result.winner === 0) m.sides[1].hearts--;
      else if (result.winner === 1) me.hearts--;
      if (me.hearts <= 0 || m.sides[1].hearts <= 0 || m.round >= K.rounds) {
        m.phase = 'over';
        m.winner = me.hearts === m.sides[1].hearts ? -1 : me.hearts > m.sides[1].hearts ? 0 : 1;
        if (m.winner === 0) m.stats.wins = 1;
        return play;
      }
      if (m.round === K.boostRound) {
        m.phase = 'boost';
        const r = new Rng(subSeed(m.seed, 301));
        m.offer = r.shuffle(BOOSTS.map((b) => b.id)).slice(0, 3);
        aiBoost(m);
        return play;
      }
      nextRound(m);
      return play;
    }
    case 'b': {
      if (m.phase !== 'boost' || !m.offer) throw new RuleError('no boost');
      const id = m.offer[int(input[1], 3)];
      m.offer = null;
      m.phase = 'prep';
      applyBoost(m, me, id, (n) => draw(m, n));
      nextRound(m);
      return null;
    }
    default:
      throw new RuleError('bad input');
  }
}
function nextRound(m: Match): void {
  const lost = m.history[m.history.length - 1]; // 진 쪽이 조금 더 받는다 (0 = 내가 이김 → 상대가 받는다)
  m.round++;
  m.phase = 'prep';
  m.sides[0].mana += manaOf(m.round, m.sides[0], lost === 1 ? K.comeback : 0);
  m.sides[1].mana += manaOf(m.round, m.sides[1], oppMana(m) + (lost === 0 ? K.comeback : 0));
}

export const MAX_LOG = 1500;
export interface Verified { winner: number; rounds: number; stats: Stats; hearts: [number, number] }
/** 서버 확인: 기록을 처음부터 다시 돌린다. 판이 끝나지 않았거나 규칙에 어긋나면 RuleError */
export function verifyRun(seed: number, deck: unknown, oppDeck: unknown, kind: unknown, log: unknown, level: unknown = 0): Verified {
  if (!isDeck(deck) || !isDeck(oppDeck) || !(typeof kind === 'string' && kind in K.ai)) throw new RuleError('bad run');
  if (!Array.isArray(log) || log.length > MAX_LOG) throw new RuleError('bad log');
  if (!Number.isInteger(level) || (level as number) < 0 || (level as number) > K.towerMax) throw new RuleError('bad run');
  const m = newMatch(seed, deck, oppDeck, kind as OppKind, level as number);
  for (const row of log) {
    if (m.phase === 'over') throw new RuleError('bad log');
    applyInput(m, row as Input);
  }
  if (m.phase !== 'over' || m.winner === null) throw new RuleError('not over');
  return { winner: m.winner, rounds: m.round, stats: m.stats, hearts: [m.sides[0].hearts, m.sides[1].hearts] };
}

/** 스스로 두는 사람 대신 (시험 · 맞추기용): 상대 AI 와 같은 방식으로 내 편을 둔다 */
export function botInputs(m: Match, r: Rng): Input[] {
  const out: Input[] = [];
  const me = m.sides[0];
  const act = (i: Input) => { out.push(i); return applyInput(m, i); };
  if (m.phase === 'boost') { act(['b', r.int(3)]); return out; }
  for (let guard = 0; guard < 200; guard++) {
    if (m.choice) { act(['p', r.int(2)]); continue; }
    let merged = false;
    for (let i = 0; i < K.cells && !merged; i++) for (let j = i + 1; j < K.cells && !merged; j++) if (canMerge(me.board, i, j)) { act(['m', i, j]); merged = true; }
    if (merged) continue;
    if (canSummon(m)) { act(['s']); continue; }
    break;
  }
  // 자리 잡기: 앞에 설 유닛을 앞줄로
  const front = [5, 2, 8, 4, 1, 7, 3, 0, 6];
  const back = [3, 0, 6, 4, 1, 7, 5, 2, 8];
  for (let pass = 0; pass < 12; pass++) {
    let moved = false;
    for (let i = 0; i < K.cells && !moved; i++) {
      const c = me.board[i];
      if (!c) continue;
      const order = ROLE[UNIT[c.u].role].ranged ? back : front;
      const better = order.find((x) => !me.board[x] && order.indexOf(x) < order.indexOf(i));
      if (better !== undefined) { act(['m', i, better]); moved = true; }
    }
    if (!moved) break;
  }
  act(['r', K.cmdFrom + r.int(K.cmdSpan)]);
  return out;
}
