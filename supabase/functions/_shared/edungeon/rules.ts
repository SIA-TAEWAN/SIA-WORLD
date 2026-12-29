/**
 * 엘리멘탈 나이츠: 원소의 심연 규칙: 저장 상태와 동작. 화면 · 테스트 모드(?local=1) · 서버(edungeon-action)가 같은 코드를 쓴다.
 * 전투는 기기에서 돈다 (실시간 3D 라 서버가 똑같이 다시 돌릴 수 없다). 대신 —
 *   start  : 층의 씨앗과 떨어질 장비를 서버가 정해 상태에 적어 둔다
 *   finish : 기기는 '잡은 몬스터 번호 · 주운 장비 번호 · 걸린 시간'만 보낸다. 번호 · 시간 · 마릿수가 말이 되는지 보고, 보상은 여기서 계산한다
 * 장비 · 골드 · 강화 · 기술은 모두 여기서만 바뀐다.
 */
import {
  BASE, BOSS_LOOT, BOUNTIES, DEEDS, CHESTS, CORE, DIFFS, ELEMS, ELITE, GOBLIN, GEM_MAX, GRADES, K, KNIGHTS, MOB, OPTS, OPT_IDS, REGIONS, SLOTS, WEAR,
  abyssLevel, curve, gemOpt, gemRank, oldItemLv, mobHpRamp, monsterLevel, rankMul, tierFrom, tierLv, tierOf, tierStart, tierTop, type Elem, type Role, type Sex, type OptId, type SlotId,
} from './data.ts';
import { FAM_SLOTS, MASTERY, KINDS, PREFIX, SETS, SET_BOSS_PCT, SET_PCT, UNIQUE, armAt, sockMax, armOf, baseName, isJewel, setBase, tierFor, uniqAt, setKind, setsAt, uniqId, type UniqId } from './gear.ts';
import { LOAD, LOAD0, MOD_NODE, NODES, SKILL_NODE, STATS, STAT_PER_LV, STAT_PLAN, TREE, planOf, type KeyId } from './tree.ts';
import { PET, PETS } from './pets.ts';
import { JOURNEY, MIX_N, MYTH, MYTHIC, WORDS, journeyReward, seasonOf, tideOf } from './season.ts';
import { genFloor, goalOf, leastMs, shareOf, type Floor } from './floor.ts';
import { RULES, VARY } from './foes.ts';
import { Rng } from './rng.ts';

/** 2: 지역이 10층에서 5층으로 */
export const EDUNGEON_STATE = 4;
export class RuleError extends Error {}
const deny = (why: string): never => { throw new RuleError(why); };

export interface Item {
  id: number; s: SlotId; g: number; l: number; o: [OptId, number][];
  /** 강화 */ e: number;
  /** 홈: '' = 빈 홈 */ j: string[];
  /** 세트 (gear.ts SETS 번호, −1 없음) */ k: number;
  /** 종류 (gear.ts KINDS 번호, 없으면 0) */ b?: number;
  /** 고유 효과 (gear.ts UNIQUE 번호). 전설은 처음부터, 희귀 · 영웅은 새겨 넣으면 */ u?: number;
  /** 다시 뽑은 옵션의 번호 (그 뒤로는 그 줄만) · 다시 뽑은 횟수 */ r?: number; rn?: number;
  /** 조합식 (season.ts WORDS 번호) */ w?: number;
  /** 무기의 무거운 바탕 (gear.ts HEAVY) */ h?: 1;
  /** 잠금: 팔기 · 분해에서 빠진다 */ x?: 1;
}
export type Mode = 'story' | 'abyss';
export interface Run { id: string; mode: Mode; region: number; floor: number; diff: number; lv: number; seed: number; at: number; drops: Record<string, Item>; gems: Record<string, string>;
  /** 남의 판에 들어왔다 */ join?: boolean;
  /** 상자('0', '1' … = floor.spots 번호)와 고블린('g')에 든 것 */ box: Record<string, { items: Item[]; gem: string }> }
export interface Reward { id: string; won: boolean; xp: number; gold: number; items: Item[]; melted: number; dust: number; gems: string[]; lvFrom: number; lvTo: number; first: boolean; unlocked: string[]; record: boolean; coin?: boolean; /** 연 상자 수 */ chests?: number;
  /** 보스에게서 얻은 펫 알 · 조각. star = 알을 깐 뒤의 별 (0 = 조각만), dust = 별이 다 차서 받은 강화 조각 */ pet?: { i: number; bits: number; star: number; isNew: boolean; rare: boolean; dust: number };
  /** 신화 장비가 나왔다 (items 에도 들어 있다) · 신화 조각 · 시즌 기록 */ myth?: Item; shard?: number; /** 오늘 받을 신화 조각을 다 받았다 */ full?: boolean; season?: boolean }
export interface EdState {
  /** 이 캐릭터의 직업 (아직 안 만든 칸이면 null) */ first: Elem | null;
  v: number; knight: Elem; lv: number; xp: number; gold: number; dust: number; nid: number; pity: number;
  /** 직업마다 고른 모습 (없으면 처음 직업과 같은 쪽) */ look: Partial<Record<Elem, Sex>>;
  /** 지금 캐릭터의 칸 번호와, 쉬는 캐릭터들 (지금 칸 · 빈칸은 null) */ slot: number; alts: (Char | null)[];
  /** 업적마다 받은 단계 수 */ deed: number[];
  /** 펫마다 별(0 = 없다) · 조각 · 희귀한 색을 얻었나. 캐릭터끼리 함께 쓴다 */ pets: { s: number[]; n: number[]; c: number[] };
  /** 데리고 다니는 펫 (−1 = 없음) · 희귀한 색으로 */ pet: number; petc: 0 | 1;
  /** 신화 조각 */ shard: number; /** 보스 보상의 걸음: 이 시각 + 8초부터 다음 보스를 친다 (계정마다) */ pace: number; /** 앞으로 나아가는 걸음 (계정마다): 새로 깬 층 · 심연 기록 */ step: number; /** 처치의 걸음 (계정마다): 여러 판을 이어서 초당 12마리꼴 */ work: number; /** 다음 판에 떨어질 것의 씨앗 · 만든 시각 · 이미 받은 것 (계정마다) */ luck: { s: number; at: number; no: string[] }; /** 오늘 판에서 받은 신화 조각 · 떨어진 신화 (계정마다) */ cap: { day: number; n: number; m: number };
  /** 이번 시즌의 가장 깊은 심연 (시즌이 바뀌면 이 기록만 새로 잰다) · 받은 여정. 캐릭터끼리 함께 쓴다 */ season: { n: number; best: number; ms: number; got: number[] };
  bag: Item[]; /** 캐릭터끼리 함께 쓴다 */ stash: Item[]; eq: Record<string, Item>; gems: Record<string, number>;
  /** 기사마다 스킬 트리에 찍은 점수 (tree.ts 노드 차례) */
  tree: Record<Elem, number[]>;
  /** 기사마다 끼운 스킬 넷 (KNIGHTS.skills 번호 1 … 6) */
  load: Record<Elem, number[]>;
  /** 추출해 둔 고유 효과 (uniqId). 몇 번이든 새길 수 있다 */ codex: string[];
  /** 다시 뽑아 놓고 아직 안 고른 옵션 */ roll: { id: number; i: number; c: [OptId, number][] } | null;
  /** 기사마다 찍은 능력치 [힘, 체력, 민첩, 지혜] */
  stat: Record<Elem, number[]>;
  /** 난이도 → 지역 → 깬 층 수 (0 … 10) */
  cleared: number[][];
  abyss: { best: number; ms: number };
  shop: { day: number; items: (Item | null)[] };
  bounty: { day: number; ids: number[]; n: number[]; got: number[] };
  run: Run | null; last: Reward | null;
  tot: { kills: number; elites: number; bosses: number; floors: number };
}

/** 쉬는 캐릭터: 함께 쓰는 것(창고 · 펫 · 장비 번호 · 칸)을 뺀 나머지 */
export type Char = Omit<EdState, 'stash' | 'season' | 'pets' | 'nid' | 'slot' | 'alts' | 'pace' | 'step' | 'work' | 'luck' | 'cap'>;

const zeros = () => REGIONS.map(() => 0);
const newSeason = (n: number, got = JOURNEY.map(() => 0)): EdState['season'] => ({ n, best: 0, ms: 0, got });
const noPets = () => PETS.map(() => 0);
const perKnight = (n: number) => Object.fromEntries(ELEMS.map((e) => [e, Array<number>(n).fill(0)])) as Record<Elem, number[]>;
const loads = () => Object.fromEntries(ELEMS.map((e) => [e, [...LOAD0]])) as Record<Elem, number[]>;
export function newState(now: number, seed: number, nid = 1): EdState {
  const st: EdState = {
    first: null, v: EDUNGEON_STATE, knight: 'fire', lv: 1, xp: 0, gold: 100, dust: 0, nid, pity: 0, look: {}, slot: 0, alts: Array<null>(K.slots).fill(null), deed: DEEDS.map(() => 0), pets: { s: noPets(), n: noPets(), c: noPets() }, pet: -1, petc: 0, shard: 0, pace: 0, step: 0, work: 0, luck: { s: 0, at: 0, no: [] }, cap: { day: 0, n: 0, m: 0 }, season: newSeason(seasonOf(now)), bag: [], stash: [], eq: {}, gems: {},
    tree: perKnight(NODES), load: loads(), codex: [], roll: null, stat: perKnight(STATS.length),
    cleared: DIFFS.map(zeros), abyss: { best: 0, ms: 0 }, shop: { day: 0, items: [] }, bounty: { day: 0, ids: [], n: [], got: [] },
    run: null, last: null, tot: { kills: 0, elites: 0, bosses: 0, floors: 0 },
  };
  st.eq.weapon = { id: st.nid++, s: 'weapon', g: 0, l: 1, o: [], e: 0, j: [], k: -1, b: 0 };
  st.eq.armor = { id: st.nid++, s: 'armor', g: 0, l: 1, o: [], e: 0, j: [], k: -1 };
  daily(st, now, new Rng(seed));
  return st;
}
function toChar(st: EdState): Char { const { stash: _s, season: _e, pets: _p, nid: _n, slot: _o, alts: _a, pace: _w, step: _t, work: _k, luck: _l, cap: _q, ...c } = st; return c; }
/** 저장된 상태를 지금 모양으로 (빠진 칸은 새 상태의 값으로) */
export function cleanState(raw: unknown, now: number, inner = false): EdState {
  const base = newState(now, 1);
  if (!raw || typeof raw !== 'object') return base;
  const s = structuredClone(raw) as Partial<EdState>;
  const out = { ...base, ...s, tot: { ...base.tot, ...s.tot }, abyss: { ...base.abyss, ...s.abyss } } as EdState;
  // 트리 · 능력치가 생기기 전이거나 노드 수가 달라졌으면 점수를 모두 돌려준다
  for (const [k, n] of [['tree', NODES], ['stat', STATS.length]] as const) { out[k] = perKnight(n); for (const e of ELEMS) if (s[k]?.[e]?.length === n) out[k][e] = s[k]![e]; }
  // 직업 무기가 생기기 전의 무기는 지금 직업의 첫째 무기로
  for (const it of [...out.bag, ...out.stash, ...Object.values(out.eq)]) if (it.s === 'weapon') it.b ??= armOf(out.knight);
  if (out.eq.weapon && !canWear(out, out.eq.weapon)) out.eq.weapon.b = armOf(out.knight);
  out.load = loads(); for (const e of ELEMS) { const l = s.load?.[e]; if (Array.isArray(l) && l.length === 3) l.push([1, 2, 3, 4, 5, 6].find((i) => !l.includes(i))!); /* 칸이 셋이던 때 */ if (Array.isArray(l) && l.length === LOAD && new Set(l).size === LOAD && l.every((i) => i > 0 && !!KNIGHTS[e].skills[i])) out.load[e] = l; }
  { const q = (l: unknown, hi: number) => PETS.map((_, i) => Math.max(0, Math.min(hi, Math.floor(Number((l as number[] | undefined)?.[i]) || 0)))); out.pets = { s: q(s.pets?.s, PET.stars), n: q(s.pets?.n, 1e6), c: q(s.pets?.c, 1) }; }
  if (!Number.isInteger(out.pet) || !PETS[out.pet] || (!inner && !out.pets.s[out.pet])) out.pet = -1;
  if (out.pet < 0 || (!inner && !out.pets.c[out.pet])) out.petc = 0;
  { const q = s.season, n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0)); out.season = { n: n(q?.n) || base.season.n, best: n(q?.best), ms: n(q?.ms), got: JOURNEY.map((_, i) => (q?.got?.[i] ? 1 : 0)) }; out.shard = n(s.shard); out.pace = n(s.pace); out.step = n(s.step); out.work = n(s.work); out.luck = { s: n(s.luck?.s), at: n(s.luck?.at), no: Array.isArray(s.luck?.no) ? s.luck.no.filter((x) => typeof x === 'string').slice(0, 900) : [] }; out.cap = { day: n(s.cap?.day), n: n(s.cap?.n), m: n(s.cap?.m) }; }
  if (out.run) out.run.box ??= {};
  delete (out as { sk?: unknown }).sk;
  out.deed = DEEDS.map((_, i) => s.deed?.[i] ?? 0);
  // 한 캐릭터가 직업을 바꿔 쓰던 때의 저장: 쉬던 직업의 무기는 가방으로
  const arms = (s as { arms?: Record<string, Item | null> }).arms; if (arms) { for (const it of Object.values(arms)) if (it) out.bag.push(it); delete (out as { arms?: unknown }).arms; }
  if (!inner) { out.slot = Number.isInteger(s.slot) && s.slot! >= 0 && s.slot! < K.slots ? s.slot! : 0; out.alts = Array.from({ length: K.slots }, (_, i) => (i !== out.slot && s.alts?.[i]?.first ? toChar(cleanState(s.alts[i], now, true)) : null)); }
  // 고르는 화면이 생기기 전의 저장: 한 층이라도 깼으면 불 기사로 시작한 것
  if (s.first === undefined && s.cleared?.[0]?.some((x) => x > 0)) out.first = 'fire';
  const old = (s.v ?? 1) < 2; out.cleared = DIFFS.map((_, d) => REGIONS.map((__, r) => { const n = s.cleared?.[d]?.[r] ?? 0; return old ? Math.floor(n / 2) : n; }));
  // 레벨을 낮추기 전의 저장 (3판 앞): 장비의 레벨을 같은 단계의 지금 레벨로 옮긴다. 캐릭터의 레벨은 그대로 둔다
  if ((s.v ?? 1) < 3) { for (const it of [...out.bag, ...out.stash, ...Object.values(out.eq), ...out.shop.items]) if (it) it.l = oldItemLv(it.l); out.run = null; out.last = null; }
  // 층을 길게 하기 전의 저장 (4판 앞): 하던 판은 같은 씨앗으로 다른 층이 나오므로 버린다
  if ((s.v ?? 1) < 4) { out.run = null; out.last = null; }
  if (old) out.run = null; out.v = EDUNGEON_STATE;
  // 초반 필요 경험치를 줄이기 전의 저장: 이미 모은 경험치가 새 기준을 넘으면 그만큼 레벨이 오른다 (내려가는 일은 없다)
  { const up = addXp(out.lv, out.xp, 0); out.lv = up.lv; out.xp = up.xp; }
  return out;
}

// ── 날짜 ── 하루는 한국 시간 새벽 5시에 바뀐다
export const dayOf = (now: number): number => Math.floor((now + 4 * 3_600_000) / 86_400_000);
export const nextDayAt = (now: number): number => (dayOf(now) + 1) * 86_400_000 - 4 * 3_600_000;
/** 시즌이 바뀌었으면 시즌 기록만 새로 잰다. 캐릭터 · 장비 · 창고 · 받은 여정은 그대로 */
function turn(st: EdState, now: number): void { const n = seasonOf(now); if (st.season.n !== n) st.season = newSeason(n, st.season.got); }
/** 여정에서 지금까지 이룬 수 */
export function journeyNow(st: EdState, i: number): number {
  const j = JOURNEY[i], c = (d: number) => st.cleared[d].filter((n) => n >= K.floors).length;
  return { level: st.lv, elite: st.tot.elites, boss: st.tot.bosses, depth: st.abyss.best, clear0: c(0), clear1: c(1), clear2: c(2) }[j.id];
}
function daily(st: EdState, now: number, r: Rng): void {
  turn(st, now); const day = dayOf(now);
  if (st.cap.day !== day) st.cap = { day, n: 0, m: 0 };
  if (st.bounty.day !== day) {
    const ids = BOUNTIES.map((_, i) => i).filter((i) => BOUNTIES[i].id !== 'boss' || st.tot.bosses > 0);
    const pick: number[] = [];
    while (pick.length < 3) pick.push(ids.splice(r.int(ids.length), 1)[0]);
    st.bounty = { day, ids: pick, n: [0, 0, 0], got: [0, 0, 0] };
  }
  if (st.shop.day !== day) {
    const items: Item[] = [];
    for (let i = 0; i < 6; i++) items.push(rollItem(st, r, itemLevel(st), { min: i === 0 ? 2 : 1, find: 1 }));
    st.shop = { day, items };
  }
}
const itemLevel = (st: EdState): number => Math.max(1, st.lv);

// ── 레벨 ──
const mobXp = (lv: number): number => Math.round(BASE.xp * (1 + 0.12 * (lv - 1)));
/** 처음 다섯 레벨은 필요 경험치를 줄인다: 첫 층을 깨면 3레벨이 되어 둘째 스킬을 배운다. 6레벨부터는 그대로 (모두 합쳐 초반 한두 층의 몫) */
export const EARLY_XP = [0.15, 0.2, 0.4, 0.6, 0.8];
/** 다음 레벨까지: 그 레벨 층 하나의 0.8 … 2배. 이야기가 끝나는 80 뒤로는 가파르게 (99는 끝없는 심연에서 오래 걸려 닿는다) */
export const xpNeed = (lv: number): number => Math.round(185 * mobXp(lv) * (0.8 + 0.011 * lv) * (1 + 0.12 * Math.max(0, lv - 80)) * (EARLY_XP[lv - 1] ?? 1));
/** 경험치를 더한 뒤의 레벨과 남은 경험치. 층이 끝날 때(finish)와 사냥 중 화면의 미리 보기가 함께 쓴다 */
export function addXp(lv: number, xp: number, add: number): { lv: number; xp: number } {
  xp += add; while (lv < K.maxLv && xp >= xpNeed(lv)) { xp -= xpNeed(lv); lv++; }
  return { lv, xp: lv >= K.maxLv ? 0 : xp };
}
/** 레벨 차이: 너무 쉬운 몬스터는 덜 준다 */
const xpGap = (hero: number, mob: number): number => (hero - mob <= 4 ? 1 : Math.max(0.1, 1 - (hero - mob - 4) * 0.1));
const sum = (l: number[]): number => l.reduce((a, b) => a + b, 0);
export const skillPoints = (st: EdState, k: Elem = st.knight): number => st.lv - 1 - sum(st.tree[k]);
export const statPoints = (st: EdState, k: Elem = st.knight): number => STAT_PER_LV * (st.lv - 1) - sum(st.stat[k]);
/** 노드의 지금 등급 (처음부터 가진 등급까지) */
export const nodeRank = (st: EdState, i: number, k: Elem = st.knight): number => TREE[k][i].free + st.tree[k][i];
/** 이 노드를 못 찍는 까닭 ('' = 찍을 수 있다) */
export function nodeWhy(st: EdState, i: number, n = 1): '' | 'max' | 'chosen' | 'level low' | 'need node' | 'no point' {
  const o = TREE[st.knight][i];
  if (nodeRank(st, i) + n > o.max) return 'max';
  if (o.not >= 0 && nodeRank(st, o.not)) return 'chosen';
  if (st.lv < o.lv) return 'level low';
  if (o.need && nodeRank(st, o.need[0]) < o.need[1]) return 'need node';
  return skillPoints(st) < n ? 'no point' : '';
}
/** 추천대로 한 점: 찍을 노드 번호 (−1 = 더 없다) */
export function nextNode(st: EdState): number {
  for (const [i, to] of planOf(st.knight, st.load[st.knight])) if (nodeRank(st, i) < Math.min(to, TREE[st.knight][i].max) && !nodeWhy(st, i)) return i;
  return -1;
}
/** 추천 비율에서 가장 모자란 능력치 */
export function nextStat(st: EdState): number {
  const p = STAT_PLAN[st.knight], have = st.stat[st.knight];
  return p.map((w, i) => ({ i, v: w ? (have[i] + 1) / w : 1e9 })).sort((a, b) => a.v - b.v)[0].i;
}

// ── 장비 ──
const slotOf = (s: SlotId) => SLOTS.find((x) => x.id === s)!;
/** 강화까지 더한 기본 능력 */
export function itemMain(it: Item): { atk: number; hp: number } {
  const s = slotOf(it.s), m = curve(tierLv(it.l)) * GRADES[it.g].mul * (1 + 0.08 * it.e);
  return { atk: s.atk * BASE.heroAtk * m, hp: s.hp * BASE.heroHp * m };
}
/** 등급마다 나올 수 있는 옵션 값 [작게, 크게]: 신화는 위쪽 절반에서 */
export const optSpan = (o: OptId, g: number): readonly [number, number] => { const [lo, hi] = OPTS[o].v; return [g > 4 ? Math.ceil((lo + hi) / 2) : lo, hi]; };
export function rollItem(st: EdState, r: Rng, lv: number, o: { min?: number; find?: number; force?: number; /** 나올 수 있는 세트 */ sets?: number[]; /** 꼭 세트로 */ set?: boolean; /** 이 칸들이 pct% 로 */ like?: { slots: SlotId[]; pct: number }; /** 이 칸으로, 지금 직업의 것만 (뽑기) */ slot?: SlotId } = {}): Item {
  let g = 0;
  if (o.set) g = 3;
  else if (o.force !== undefined) g = o.force;
  else {
    // 0.01% 단위. 좋은 난이도는 희귀 이상의 몫이 커진다 (일반에서 뺀다)
    const f = o.find ?? 1, x = r.int(10_000);
    let left = x;
    for (g = 4; g > 0; g--) { const p = Math.round(GRADES[g].pct * 100 * (g >= 2 ? f : 1)); if (left < p) break; left -= p; }
  }
  g = Math.max(g, o.min ?? 0);
  let s = o.slot ?? (o.like && r.chance(o.like.pct) ? o.like.slots[r.int(o.like.slots.length)] : SLOTS[r.int(SLOTS.length)].id), k = -1;
  // 세트는 영웅 등급에서만. 칸은 그 세트에 있는 것으로 다시 고른다
  if (o.set || (g === 3 && !o.slot && r.chance(SET_PCT))) { const from = o.sets ?? setsAt(lv); k = from[r.int(from.length)]; const in_ = Object.keys(SETS[k].piece) as SlotId[]; s = in_[r.int(in_.length)]; }
  // 무기는 지금 직업 것. 키우는 캐릭터가 여럿이면 가끔 다른 캐릭터의 것도 (창고로 건네준다)
  let who = st.knight;
  if (s === 'weapon' && !o.slot) { const l = st.alts.filter((c) => c && c.knight !== st.knight); if (l.length && r.chance(15)) who = l[r.int(l.length)]!.knight; }
  let b = k >= 0 ? setKind(k, s, who) : s === 'weapon' ? armOf(who, r.int(2)) : FAM_SLOTS.includes(s) && r.chance(40) ? KINDS[s].findIndex((x) => x.fam === MASTERY[st.knight].fam) : r.int(KINDS[s].length);
  // 단계 (디아블로 2 처럼): 앞선 바탕도 섞여 나오고, 전설 · 세트는 정해진 바탕으로만 나온다. 장신구는 바탕이 없어 늘 지금 레벨
  const lvl = Math.max(1, Math.min(lv, 100)), cur = tierOf(lvl); let tier = cur, u = -1;
  if (g >= 4) {
    // 전설: 지금까지 나온 바탕에 붙는 것 가운데 하나. 신화는 바탕을 가리지 않는다
    const can = UNIQUE[s].map((_, i) => i).filter((i) => g > 4 || isJewel(s) || tierFor(uniqAt(s, i)[1], cur) >= 0);
    u = can[r.int(can.length)];
    if (g === 4 && !isJewel(s)) { const [kb, base] = uniqAt(s, u); tier = tierFor(base, cur); b = s === 'weapon' ? armOf(who, kb) : kb; }
  } else if (k >= 0) { if (!isJewel(s)) { const t = tierFor(setBase(k), cur); if (t >= 0) tier = t; } }
  else if (!isJewel(s) && o.force === undefined && !o.slot && cur > 0) { const x = r.int(100); if (x >= 70) tier = x < 90 ? cur - 1 : r.int(cur); }
  // 홈: 등급이 주는 만큼은 꼭, 그 위로는 바탕이 품을 수 있는 데까지 운으로 (일반 · 고급에도 뚫려 나온다 — 조합식의 재료)
  const max = Math.max(GRADES[g].sockets, sockMax(s, tier % 5)); let socks: number = GRADES[g].sockets;
  if (!isJewel(s)) { const x = r.int(100); socks = Math.min(max, socks + (x < 62 ? 0 : x < 87 ? 1 : x < 97 ? 2 : 3)); }
  // 무기: 가벼운 바탕과 무거운 바탕이 반반. 전설은 고유 효과마다 정해져 있다
  const heavy = s === 'weapon' && (g === 4 ? u % 4 >= 2 : r.chance(50));
  const pool = [...OPT_IDS], opts: [OptId, number][] = [];
  // 전설은 넷 가운데 하나가 칸마다 정해진 고유 효과라 숫자 옵션은 셋
  for (let i = g === 4 ? 3 : GRADES[g].opts; i > 0; i--) {
    const id = pool.splice(r.int(pool.length), 1)[0], [lo, hi] = optSpan(id, g);
    opts.push([id, lo + r.int(hi - lo + 1)]);
  }
  return { id: st.nid++, s, g, l: tier === cur ? lvl : tierTop(tier), o: opts, e: 0, j: Array(socks).fill(''), k, b, ...(g >= 4 ? { u } : {}), ...(heavy ? { h: 1 as const } : {}) };
}
/** 고유 효과의 번호 (없으면 −1) */
export const uniqOf = (it: Item): number => it.u ?? (it.g >= 4 ? 0 : -1);
/** 신화의 힘 (없으면 null) */
export const mythOf = (it: Item) => (it.g > 4 ? MYTH[it.s] : null);
/** 직업의 숙련에 맞는 방어구인가 (세트 조각은 모두 맞는다) */
export const fits = (e: Elem, it: Item): boolean => FAM_SLOTS.includes(it.s) && (!!pieceOf(it) || kindOf(it).fam === MASTERY[e].fam);
/** 무기는 자기 직업 것만 */
export const canWear = (st: EdState, it: Item): boolean => it.s !== 'weapon' || kindOf(it).who === st.knight;
/** 필요한 [힘, 체력, 민첩, 지혜]. 세트 조각은 덜 든다 (다른 갈래끼리 섞여 있다) */
export const needOf = (it: Item): number[] => (kindOf(it).q ?? [0, 0, 0, 0]).map((q) => { const n = Math.floor((q / 100) * STAT_PER_LV * (tierFrom(it.l) - 1) * (pieceOf(it) ? 0.7 : 1)); return n < 3 ? 0 : n; });
/** 모자란 [힘, 체력, 민첩, 지혜] */
export const lackOf = (st: EdState, it: Item): number[] => needOf(it).map((n, i) => Math.max(0, n - st.stat[st.knight][i]));
export const meets = (st: EdState, it: Item): boolean => !lackOf(st, it).some((n) => n);
export const sexOf = (st: EdState, k: Elem = st.knight): Sex => st.look[k] ?? st.look[st.first ?? k] ?? 'm';
export const kindOf = (it: Item) => KINDS[it.s][it.b ?? 0] ?? KINDS[it.s][0];
/** 예전 저장의 세트 번호가 이 칸에 없는 조각을 가리키면 세트가 아니다 */
export const pieceOf = (it: Item): string => SETS[it.k]?.piece[it.s]?.[0] ?? '';
/** 바탕 장비의 이름: 종류 × 단계마다 따로 (세트 · 전설 · 신화는 제 이름 아래에 이것을 적는다) */
export const baseOf = (it: Item): string => baseName(it.s, it.b ?? 0, tierOf(it.l), !!it.h);
export const itemName = (it: Item): string => pieceOf(it) || mythOf(it)?.n || (it.g === 4 ? UNIQUE[it.s][it.u ?? 0].n : `${it.o[0] ? PREFIX[it.o[0][0]] + ' ' : ''}${baseOf(it)}`);

// ── 기사 능력치 ──
export interface Stats {
  atk: number; hp: number; crit: number; cdmg: number; speed: number; aspd: number; status: number; cdr: number; skill: number; mana: number; gold: number; dr: number; /** 스킬 범위 +% */ area: number;
  uniq: Partial<Record<UniqId, true>>; /** 끼운 신화 */ myth: Partial<Record<SlotId, true>>; /** 시즌의 힘 (TIDES 번호, −1 = 없음) */ tide: number; /** 세트마다 끼운 조각 수 */ sets: number[]; /** 든 무기 (KINDS.weapon 번호) */ arm: number; /** 그 무기의 바탕 (BASE_MOD: 0 가벼움 · 1 묵직함) */ armBase: number; /** 숙련에 맞는 방어구 수 */ mast: number; /** 찍은 비기 */ key: KeyId | null; power: number;
}
/** eq 를 넘기면 그 장비로 (비교 창) */
/** 능력치가 모자란 장비는 힘을 잃는다. 단, 번호가 free 인 것은 채운 셈 친다 (바꾸면 어떨지 보기) */
export function statsOf(st: EdState, worn: Record<string, Item> = st.eq, free = -1): Stats {
  const eq: Record<string, Item> = {}; for (const k in worn) if (worn[k] && (worn[k].id === free || meets(st, worn[k]))) eq[k] = worn[k];
  const kn = KNIGHTS[st.knight], b = Object.fromEntries(OPT_IDS.map((i) => [i, 0])) as Record<OptId, number>;
  let atk = 0.35 * BASE.heroAtk * curve(st.lv), hp = 0.6 * BASE.heroHp * curve(st.lv);
  const uniq: Stats['uniq'] = {}, myth: Stats['myth'] = {}, on: Set<SlotId>[] = SETS.map(() => new Set());
  for (const { key } of WEAR) {
    const it = eq[key];
    if (!it) continue;
    const m = itemMain(it), [o, v] = kindOf(it).o; atk += m.atk; hp += m.hp; b[o] += v;
    for (const [o, v] of it.o) b[o] += v;
    for (const j of it.j) { const x = j ? gemOpt(j, it.s) : null; if (x) b[x[0]] += x[1]; } // 같은 보석도 칸의 묶음마다 효과가 다르다 (data.ts gemOpt)
    if (uniqOf(it) >= 0) uniq[uniqId(it.s, uniqOf(it))] = true;
    if (it.w !== undefined && WORDS[it.w]) for (const [o, v] of WORDS[it.w].o) b[o] += v;
    if (it.g > 4) myth[it.s] = true;
    if (pieceOf(it)) on[it.k].add(it.s); // 같은 조각 둘(반지)은 하나로 센다
  }
  const sets = on.map((x) => x.size), ma = MASTERY[st.knight], mast = FAM_SLOTS.filter((x) => eq[x] && fits(st.knight, eq[x])).length;
  b[ma.each[0]] += ma.each[1] * mast; if (mast === FAM_SLOTS.length) for (const [o, v] of ma.full) b[o] += v;
  if (myth.belt) b.hp += 20;
  let fx = 0;
  SETS.forEach((x, i) => x.fx.forEach((f) => { if (sets[i] < f.n) return; if (f.o) for (const [o, v] of f.o) b[o] += v; else fx++; }));
  let key: KeyId | null = null;
  TREE[st.knight].forEach((nd, i) => { const n = st.tree[st.knight][i]; if (!n) return; if (nd.o) b[nd.o[0]] += nd.o[1] * n; if (nd.key) key = nd.key; });
  if (PETS[st.pet]) { const [o, v] = PETS[st.pet].o; b[o] += v * (st.pets.s[st.pet] ?? 0); }
  // 찍은 능력치: 힘 · 체력은 장비 옵션과 곱해진다
  const p = Object.fromEntries(OPT_IDS.map((i) => [i, 0])) as Record<OptId, number>;
  STATS.forEach((x, i) => { for (const [o, v] of x.v) p[o] += v * st.stat[st.knight][i]; });
  for (const o of OPT_IDS) if (o !== 'atk' && o !== 'hp') b[o] = Math.round((b[o] + p[o]) * 10) / 10;
  const arm = worn.weapon && canWear(st, worn.weapon) ? (worn.weapon.b ?? 0) : armOf(st.knight), armBase = worn.weapon && canWear(st, worn.weapon) && worn.weapon.h ? 1 : 0, A = armAt(arm, !!armBase);
  const s = {
    atk: atk * kn.atk * (1 + b.atk / 100) * (1 + p.atk / 100), hp: Math.round(hp * kn.hp * (1 + b.hp / 100) * (1 + p.hp / 100)),
    crit: Math.min(75, 5 + b.crit), cdmg: 50 + b.cdmg, speed: kn.speed * (1 + Math.min(35, b.speed) / 100), aspd: kn.aspd * A.spd * (1 + Math.min(60, b.aspd) / 100),
    status: b.status, cdr: Math.min(45, b.cdr), skill: b.skill, mana: b.mana, gold: b.gold, dr: Math.min(60, b.dr), area: Math.min(60, b.area), uniq, myth, tide: tideOf(st.season.n), sets, arm, armBase, key, mast,
  };
  const dps = s.atk * (1 + (s.crit / 100) * (s.cdmg / 100)) * s.aspd * A.m * (1 + s.skill / 200 + s.cdr / 150 + s.area / 300 + s.mana / 600 + s.status / 800);
  return { ...s, power: Math.round((dps * 6 + (s.hp / (1 - s.dr / 100)) * 0.5) * (1 + 0.1 * Object.keys(uniq).length + 0.2 * Object.keys(myth).length + 0.08 * fx)) };
}
/** 기술의 지금 값 (등급 · 갈래 · 스킬 범위까지). rank 를 주면 그 등급으로 (다음 등급 보기) */
export function skillNow(st: EdState, i: number, area = statsOf(st).area, rank = nodeRank(st, SKILL_NODE[i])) {
  const sk = KNIGHTS[st.knight].skills[i], j = MOD_NODE[i].findIndex((n) => st.tree[st.knight][n] > 0);
  const br = j >= 0 ? sk.br[j] : null;
  return {
    ...sk, i, open: rank > 0, /** 갈래를 고르기 전의 지속 시간 */ dur0: sk.dur || 1, m: sk.m * rankMul(rank, i) * (br?.m ?? 1), r: sk.r * (br?.r ?? 1) * (1 + area / 100), cd: sk.cd * (br?.cd ?? 1), mp: sk.mp * (br?.mp ?? 1),
    dur: (sk.dur ?? 0) * (br?.dur ?? 1), hits: (sk.hits ?? 1) + (br?.hits ?? 0), stun: (sk.stun ?? 0) + (br?.stun ?? 0), heal: (sk.heal ?? 0) + (br?.heal ?? 0),
  };
}
export type SkillNow = ReturnType<typeof skillNow>;

// ── 층 ──
/** 고를 수 있는 층: 깬 층 모두와 이어서 할 층 (1층부터 차례로) */
export function floorsOpen(st: EdState, region: number, diff: number): number[] {
  if (!regionOpen(st, region, diff)) return [];
  const next = Math.min(K.floors, st.cleared[diff][region] + 1);
  return Array.from({ length: next }, (_, i) => i + 1);
}
/** 지역은 앞 지역의 보스를, 난이도는 앞 난이도의 다섯 지역을 모두 깨면 열린다 */
export const regionOpen = (st: EdState, region: number, diff: number): boolean =>
  !!REGIONS[region] && !!DIFFS[diff] && (region === 0 || st.cleared[diff][region - 1] >= K.floors) && (diff === 0 || st.cleared[diff - 1].every((n) => n >= K.floors));
export const abyssOpen = (st: EdState): boolean => st.cleared[0][0] >= K.floors;
/** 던전이 거친 정도: 보통 0 · 악몽 1 · 지옥 2. 심연은 깊이로 */
export const wildOf = (run: Run): number => (run.mode === 'abyss' ? (run.floor >= 25 ? 2 : run.floor >= 8 ? 1 : 0) : run.diff);
export const floorOf = (run: Run): Floor => genFloor(run.seed, run.mode === 'abyss' ? K.floors : run.floor, run.mode === 'story' && run.floor === K.floors, run.region, wildOf(run), run.mode === 'abyss');
const mobGold = (lv: number): number => Math.round(BASE.gold * (1 + 0.15 * (lv - 1)));

export interface Ctx { now: number; rnd(): number; uuid(): string; /** 관리자 계정: 배속만큼 시간 검사를 넉넉하게, 접속할 때마다 소모품을 가득 (서버가 계정을 보고 정한다) */ admin?: boolean }
/** 관리자 배속의 끝 */
export const FAST = 5;
/** 관리자의 소모품: 다 쓸 수 없을 만큼 */
const PLENTY = { gold: 99_999_999, dust: 9_999_999, gem: 999, shard: 9_999 } as const;
function fill(st: EdState): void { st.gold = Math.max(st.gold, PLENTY.gold); st.dust = Math.max(st.dust, PLENTY.dust); st.shard = Math.max(st.shard, PLENTY.shard); for (const e of CORE) for (let l = 1; l <= GEM_MAX; l++) st.gems[e + l] = Math.max(st.gems[e + l] ?? 0, PLENTY.gem); }
export interface RunOp { op: 'start' | 'end'; id: string; ms?: number; kills?: number; won?: boolean }
export interface Out { state: EdState; out: Record<string, unknown>; /** 판 기록 (해피코인 · 랭킹은 SQL 이 이것으로) */ run: RunOp | null }

export type ActionId = 'load' | 'gamble' | 'reroll' | 'rerollPick' | 'extract' | 'imprint' | 'ping' | 'start' | 'join' | 'finish' | 'equip' | 'unequip' | 'melt' | 'sell' | 'enhance' | 'gem' | 'gemUp' | 'skill' | 'skillAuto' | 'skillReset' | 'stat' | 'statAuto' | 'statReset' | 'knight' | 'slot' | 'drop' | 'deed' | 'stash' | 'lock' | 'buy' | 'bounty' | 'pet' | 'mix' | 'upgrade' | 'word' | 'forge' | 'journey';
const ACTIONS = new Set<string>(['load', 'gamble', 'reroll', 'rerollPick', 'extract', 'imprint', 'ping', 'start', 'join', 'finish', 'equip', 'unequip', 'melt', 'sell', 'enhance', 'gem', 'gemUp', 'skill', 'skillAuto', 'skillReset', 'stat', 'statAuto', 'statReset', 'knight', 'slot', 'drop', 'deed', 'stash', 'lock', 'buy', 'bounty', 'pet', 'mix', 'upgrade', 'word', 'forge', 'journey']);
export const isAction = (a: unknown): a is ActionId => typeof a === 'string' && ACTIONS.has(a);

const int = (v: unknown, lo: number, hi: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : deny('bad input'));
const elem = (v: unknown): Elem => (ELEMS.includes(v as Elem) ? (v as Elem) : deny('bad input'));
/** 겹치지 않는 번호 목록 */
function ids(v: unknown, max: number, hi = 1e9): number[] {
  if (!Array.isArray(v) || v.length > max) return deny('bad input');
  const out = v.map((x) => int(x, 0, hi));
  return new Set(out).size === out.length ? out : deny('bad input');
}

// ── 값 ──
export const enhanceCost = (it: Item) => ({ gold: Math.round(12 * (1 + 0.15 * tierLv(it.l)) * (it.e + 1) * (1 + it.g * 0.4)), dust: Math.round((it.e + 1) * (1 + it.g) * (1 + tierLv(it.l) / 25)) });
export const enhancePct = (e: number): number => [100, 100, 95, 85, 75, 65, 55, 45, 35, 25][e] ?? 0;
/** 승급 (디아블로 2 의 조합): 같은 바탕의 다음 등급으로 — 기본 → 상급 → 정예. 강화 · 옵션 · 보석은 그대로. 장신구와 정예는 못 한다 */
export const canUpgrade = (it: Item): boolean => !isJewel(it.s) && tierOf(it.l) < 10;
export const upgradeTo = (it: Item): Item => ({ ...it, l: tierStart(tierOf(it.l) + 5) });
export const upgradeCost = (it: Item) => { const l = tierLv(upgradeTo(it).l); return { gold: Math.round(120 * (1 + 0.15 * l) * (1 + it.g * 0.4)), dust: Math.round(25 * (1 + it.g) * (1 + l / 25)) }; };
export const meltDust = (it: Item): number => Math.round([1, 3, 8, 20, 60, 200][it.g] * (1 + tierLv(it.l) / 25));
export const sellGold = (it: Item): number => Math.round(6 * (1 + 0.15 * tierLv(it.l)) * [1, 2, 4, 9, 25, 80][it.g]);
export const buyGold = (it: Item): number => sellGold(it) * 12;
/** 뽑기: 칸만 고르고 무엇이 나올지 모른다 */
export const gambleGold = (st: EdState): number => Math.round(110 * (1 + 0.15 * st.lv));
export const GAMBLE_FIND = 1.5;
/** 등급이 나올 확률(%), 일반부터. 좋은 등급의 몫이 find 배 */
export const gradePct = (find: number): number[] => { const p = GRADES.map((g, i) => (i >= 2 ? g.pct * find : g.pct)); p[0] = Math.max(0, 100 - sum(p.slice(1))); return p; };
/** 옵션 한 줄 다시 뽑기: 할수록 비싸진다 */
export const rerollCost = (it: Item) => { const n = 1 + 0.35 * Math.min(12, it.rn ?? 0); return { gold: Math.round(30 * (1 + 0.15 * tierLv(it.l)) * (1 + it.g * 0.4) * n), dust: Math.round((2 + 2 * it.g) * (1 + tierLv(it.l) / 25) * n) }; };
export const imprintCost = (it: Item) => ({ gold: Math.round(150 * (1 + 0.15 * tierLv(it.l))), dust: Math.round(30 * (1 + tierLv(it.l) / 25)) });
/** 고유 효과를 새길 수 있는 장비: 희귀부터, 세트가 아닌 것 */
export const canImprint = (it: Item): boolean => it.g >= 2 && !pieceOf(it);
/** 조합: 같은 등급 여럿 → 하나. 무엇이 나오는지 (null = 섞을 수 없다). 칸이 모두 같으면 그 칸으로 나온다 */
export function mixOf(l: Item[]): { g: number; set: number; slot: SlotId | null; lv: number; gold: number } | null {
  if (!l.length || l.some((x) => x.g !== l[0].g || x.x)) return null;
  const g = l[0].g, k = pieceOf(l[0]) ? l[0].k : -1, lv = Math.max(1, Math.round(sum(l.map((x) => x.l)) / l.length)), gold = Math.round(60 * (1 + 0.15 * lv) * (g + 1) * (g + 1));
  if (k >= 0 && l.length === 3 && l.every((x) => pieceOf(x) && x.k === k)) return { g, set: k, slot: null, lv, gold };
  if (l.length !== MIX_N[g]) return null;
  return { g: Math.min(4, g + 1), set: -1, slot: l.every((x) => x.s === l[0].s) ? l[0].s : null, lv, gold };
}
/** 조합식을 새기는 값 · 새길 수 있는 장비인가 */
export const wordCost = (it: Item) => ({ gold: Math.round(80 * (1 + 0.15 * tierLv(it.l))), dust: Math.round(15 * (1 + tierLv(it.l) / 25)) });
/** 조합식은 희귀 이상이거나 홈이 둘 이상 뚫린 장비에 (홈 많은 일반 바탕이 재료가 된다) */
export const canWord = (it: Item, w: number): boolean => (it.g >= 2 || it.j.length >= 2) && WORDS[w].s.includes(it.s) && it.w !== w;
export const forgeGold = (st: EdState): number => Math.round(2000 * (1 + 0.15 * st.lv));
export const resetGold = (st: EdState): number => 50 * st.lv;
export const gemOutGold = (st: EdState): number => 20 * st.lv;
/** 업적에서 지금까지 센 수 */
export const deedNow = (st: EdState, i: number): number => { const t = st.tot; return { kill: t.kills, elite: t.elites, boss: t.bosses, floor: t.floors, level: st.lv, depth: st.abyss.best, codex: st.codex.length, pure: 0, fast: 0, chest: 0 }[DEEDS[i].id]; };
export const deedReward = (n: number) => ({ gold: [500, 2000, 6000, 15000, 40000][n], dust: [10, 25, 50, 100, 200][n], gem: Math.min(5, n + 1) });
export const bountyReward = (st: EdState) => ({ gold: 150 + 60 * st.lv, dust: 10 + st.lv });

export function runAction(before: EdState, action: ActionId, args: unknown[], cx: Ctx): Out {
  const st = structuredClone(before);
  const r = new Rng(cx.rnd());
  daily(st, cx.now, r);
  const res: Out = { state: st, out: {}, run: null };
  const own = (id: unknown): { it: Item; at: 'bag' | 'eq'; key: string; i: number } => {
    const i = st.bag.findIndex((x) => x.id === id);
    if (i >= 0) return { it: st.bag[i], at: 'bag', key: '', i };
    const key = Object.keys(st.eq).find((k) => st.eq[k].id === id);
    return key ? { it: st.eq[key], at: 'eq', key, i: -1 } : deny('no item');
  };
  const pay = (gold: number, dust = 0) => { if (st.gold < gold) deny('no gold'); if (st.dust < dust) deny('no dust'); st.gold -= gold; st.dust -= dust; };
  /** 가방에서 여러 개 꺼내기 (팔기 · 분해) */
  const take = (v: unknown): Item[] => {
    const want = new Set(ids(v, 200)), out = st.bag.filter((x) => want.has(x.id) && !x.x);
    if (!out.length) deny('no item');
    st.bag = st.bag.filter((x) => !out.includes(x));
    for (const it of out) for (const j of it.j) if (j) st.gems[j] = (st.gems[j] ?? 0) + 1; // 박힌 보석은 돌려준다
    return out;
  };

  switch (action) {
    case 'ping': break; // 관리자의 소모품은 맨 끝에서 채운다
    case 'start': res.run = start(st, args, cx); break;
    case 'join': res.run = start(st, args, cx, true); break;
    case 'finish': res.run = finish(st, args, cx); res.out.reward = st.last; break;
    case 'equip': {
      const f = own(args[0]);
      if (f.at !== 'bag') deny('no item');
      let key = f.it.s as string;
      if (f.it.s === 'ring') key = args[1] === 'ring1' || args[1] === 'ring2' ? (args[1] as string) : !st.eq.ring1 ? 'ring1' : 'ring2';
      if (!canWear(st, f.it)) deny('other knight');
      if (!meets(st, f.it)) deny('need stat');
      const old = st.eq[key];
      st.bag.splice(f.i, 1); st.eq[key] = f.it;
      if (old) st.bag.push(old);
      break;
    }
    case 'unequip': {
      const key = String(args[0]);
      if (!Object.hasOwn(st.eq, key)) deny('no item');
      if (st.bag.length >= K.bag) deny('bag full');
      st.bag.push(st.eq[key]); delete st.eq[key];
      break;
    }
    case 'melt': { const l = take(args[0]), d = l.reduce((a, x) => a + meltDust(x), 0); st.dust += d; const sh = l.filter((x) => x.g > 4).length * MYTHIC.back; st.shard += sh; res.out = { dust: d, n: l.length, shard: sh }; break; }
    case 'sell': { const l = take(args[0]), g = l.reduce((a, x) => a + sellGold(x), 0); st.gold += g; res.out = { gold: g, n: l.length }; break; }
    case 'enhance': {
      const { it } = own(args[0]);
      if (it.e >= K.maxEnh) deny('max');
      const c = enhanceCost(it); pay(c.gold, c.dust);
      const ok = r.chance(enhancePct(it.e)); // 실패해도 장비는 그대로
      if (ok) it.e++;
      res.out = { ok };
      break;
    }
    case 'gem': { // 홈에 넣기(보석 열쇠) · 빼기(null)
      const { it } = own(args[0]), i = int(args[1], 0, it.j.length - 1), key = args[2];
      if (key === null) { if (!it.j[i]) deny('no gem'); pay(gemOutGold(st)); st.gems[it.j[i]] = (st.gems[it.j[i]] ?? 0) + 1; it.j[i] = ''; break; }
      if (typeof key !== 'string' || !Object.hasOwn(st.gems, key) || !(st.gems[key] > 0)) return deny('no gem');
      if (it.j[i]) deny('socket used');
      if (!--st.gems[key]) delete st.gems[key];
      it.j[i] = key;
      break;
    }
    case 'gemUp': {
      const key = String(args[0]), lv = Number(key.slice(-1));
      if (!Object.hasOwn(st.gems, key) || st.gems[key] < 3) deny('no gem');
      if (!(lv < GEM_MAX)) deny('max');
      st.gems[key] -= 3; if (!st.gems[key]) delete st.gems[key];
      const up = key.slice(0, -1) + (lv + 1); st.gems[up] = (st.gems[up] ?? 0) + 1;
      res.out = { gem: up };
      break;
    }
    case 'skill': { // 노드 번호, 몇 점
      const i = int(args[0], 0, NODES - 1), n = int(args[1] ?? 1, 1, 20), no = nodeWhy(st, i, n);
      if (no) deny(no);
      st.tree[st.knight][i] += n;
      // 새로 배운 스킬은 아직 못 쓰는 스킬이 든 칸에 끼운다
      const q = SKILL_NODE.indexOf(i as never), l = st.load[st.knight], e = l.findIndex((x) => !nodeRank(st, SKILL_NODE[x]));
      if (q > 0 && !l.includes(q) && e >= 0) l[e] = q;
      break;
    }
    case 'load': { // 칸 0 … 3 에 스킬 1 … 6. 이미 다른 칸에 있으면 서로 바꾼다
      const i = int(args[0], 0, LOAD - 1), q = int(args[1], 1, KNIGHTS[st.knight].skills.length - 1), l = st.load[st.knight], was = l.indexOf(q);
      if (!nodeRank(st, SKILL_NODE[q])) deny('need node');
      if (was >= 0) l[was] = l[i];
      l[i] = q;
      break;
    }
    case 'gamble': {
      const s = SLOTS.find((x) => x.id === args[0]) ?? deny('bad input');
      if (st.bag.length >= K.bag) deny('bag full');
      pay(gambleGold(st));
      const it = rollItem(st, r, itemLevel(st), { slot: s.id, find: GAMBLE_FIND });
      st.bag.push(it); res.out = { item: it };
      break;
    }
    case 'reroll': { // 두 가지를 뽑아 놓고 고르게 한다 (rerollPick)
      const { it } = own(args[0]), i = int(args[1], 0, it.o.length - 1);
      if (it.r !== undefined && it.r !== i) deny('chosen');
      const c = rerollCost(it); pay(c.gold, c.dust);
      const pool = OPT_IDS.filter((o) => !it.o.some((x, q) => q !== i && x[0] === o)), two: [OptId, number][] = [];
      for (let q = 0; q < 2; q++) { const o = pool.splice(r.int(pool.length), 1)[0], [lo, hi] = optSpan(o, it.g); two.push([o, lo + r.int(hi - lo + 1)]); }
      it.r = i; it.rn = (it.rn ?? 0) + 1; st.roll = { id: it.id, i, c: two };
      break;
    }
    case 'rerollPick': { // 0 = 그대로, 1 · 2 = 새 옵션
      const n = int(args[0], 0, 2), q = st.roll ?? deny('no item');
      if (n) own(q.id).it.o[q.i] = q.c[n - 1];
      st.roll = null;
      break;
    }
    case 'extract': { // 전설 장비를 없애고 고유 효과를 책에 적는다
      const f = own(args[0]), key = uniqId(f.it.s, uniqOf(f.it));
      if (f.at !== 'bag' || f.it.g !== 4 || f.it.x) deny('no item');
      if (st.codex.includes(key)) deny('claimed');
      take([f.it.id]); st.codex.push(key);
      break;
    }
    case 'imprint': {
      const { it } = own(args[0]), u = int(args[1], 0, UNIQUE[it.s].length - 1);
      if (!canImprint(it) || uniqOf(it) === u) deny('bad input');
      if (!st.codex.includes(uniqId(it.s, u))) deny('locked');
      const c = imprintCost(it); pay(c.gold, c.dust); it.u = u;
      break;
    }
    case 'skillAuto': {
      let n = 0;
      for (let i = nextNode(st); i >= 0; i = nextNode(st)) { st.tree[st.knight][i]++; n++; }
      if (!n) deny('no point');
      res.out = { n };
      break;
    }
    case 'skillReset': pay(resetGold(st)); st.tree[st.knight].fill(0); break;
    case 'stat': {
      const i = int(args[0], 0, STATS.length - 1), n = int(args[1] ?? 1, 1, 100);
      if (statPoints(st) < n) deny('no point');
      st.stat[st.knight][i] += n;
      break;
    }
    case 'statAuto': {
      const n = statPoints(st);
      if (n <= 0) deny('no point');
      for (let q = 0; q < n; q++) st.stat[st.knight][nextStat(st)]++;
      res.out = { n };
      break;
    }
    case 'statReset': pay(resetGold(st)); st.stat[st.knight].fill(0); break;
    case 'knight': { // 빈칸에 캐릭터 만들기. 만든 뒤에는 모습(남녀)만 바꾼다
      const k = elem(args[0]); if (st.first && k !== st.knight) deny('locked');
      if (args[1] === 'm' || args[1] === 'f') st.look[k] = args[1];
      if (!st.first) { // 첫 무기와 오늘의 상점을 그 직업에 맞춘다
        st.first = st.knight = k; if (st.eq.weapon) st.eq.weapon.b = armOf(k);
        st.shop.day = 0; daily(st, cx.now, r);
      }
      break;
    }
    case 'slot': { const i = int(args[0], 0, K.slots - 1); if (i !== st.slot) { const me = toChar(st); me.run = null; if (st.first) st.alts[st.slot] = me; enter(st, i, cx, r); } break; }
    case 'drop': { // 캐릭터 지우기. 함께 쓰는 창고는 그대로
      const i = int(args[0], 0, K.slots - 1); if (i === st.slot) { if (!st.first) deny('no item'); enter(st, i, cx, r); } else { if (!st.alts[i]) deny('no item'); st.alts[i] = null; }
      break;
    }
    case 'deed': {
      const i = int(args[0], 0, DEEDS.length - 1), n = st.deed[i]; if (n >= DEEDS[i].goals.length) deny('claimed'); if (deedNow(st, i) < DEEDS[i].goals[n]) deny('not yet');
      const w = deedReward(n), gem = CORE[r.int(4)] + w.gem; st.deed[i]++; st.gold += w.gold; st.dust += w.dust; st.gems[gem] = (st.gems[gem] ?? 0) + 1; res.out = { ...w, gem };
      break;
    }
    case 'stash': { // 창고로(true) · 가방으로(false)
      const [a, b, cap, full] = args[1] ? [st.bag, st.stash, K.stash, 'stash full'] as const : [st.stash, st.bag, K.bag, 'bag full'] as const;
      const i = a.findIndex((x) => x.id === args[0]);
      if (i < 0) deny('no item');
      if (b.length >= cap) deny(full);
      b.push(a.splice(i, 1)[0]);
      break;
    }
    case 'lock': { const { it } = own(args[0]); if (it.x) delete it.x; else it.x = 1; break; }
    case 'buy': {
      const i = int(args[0], 0, st.shop.items.length - 1), it = st.shop.items[i];
      if (!it) return deny('no item');
      if (st.bag.length >= K.bag) deny('bag full');
      pay(buyGold(it)); st.bag.push(it); st.shop.items[i] = null;
      break;
    }
    case 'pet': { // 데리고 다닐 펫 (−1 = 쉬게 한다), 희귀한 색으로
      const i = int(args[0], -1, PETS.length - 1), c = int(args[1] ?? 0, 0, 1) as 0 | 1;
      if (i >= 0 && (!st.pets.s[i] || (c && !st.pets.c[i]))) deny('locked');
      st.pet = i; st.petc = i < 0 ? 0 : c;
      break;
    }
    case 'upgrade': { // 장비 번호. 다음 등급의 첫 레벨이 되어야 올릴 수 있다
      const { it } = own(args[0]);
      if (!canUpgrade(it)) deny('max');
      const to = upgradeTo(it); if (st.lv < to.l) deny('low level');
      const c = upgradeCost(it); pay(c.gold, c.dust); it.l = to.l;
      break;
    }
    case 'mix': { // 장비 번호들
      const want = ids(args[0], 5), l = want.map((id) => st.bag.find((x) => x.id === id) ?? deny('no item')), m = mixOf(l) ?? deny('bad mix');
      pay(m.gold); take(want);
      const it = m.set >= 0 ? rollItem(st, r, m.lv, { set: true, sets: [m.set] }) : rollItem(st, r, m.lv, { force: m.g, slot: m.slot ?? undefined });
      st.bag.push(it); res.out = { item: it };
      break;
    }
    case 'word': { // 장비 번호, 조합식 번호
      const { it } = own(args[0]), w = int(args[1], 0, WORDS.length - 1), W = WORDS[w], c = wordCost(it);
      if (!canWord(it, w)) deny('bad input');
      for (const [k, n] of Object.entries(W.gem)) if ((Object.hasOwn(st.gems, k) ? st.gems[k] : 0) < n) deny('no gem');
      pay(c.gold, c.dust);
      for (const [k, n] of Object.entries(W.gem)) if (!(st.gems[k] -= n)) delete st.gems[k];
      it.w = w;
      break;
    }
    case 'forge': { // 신화 조각으로 고른 칸의 신화를 만든다
      const s = SLOTS.find((x) => x.id === args[0]) ?? deny('bad input');
      if (st.bag.length >= K.bag) deny('bag full');
      if (st.shard < MYTHIC.need) deny('no shard');
      pay(forgeGold(st), MYTHIC.dust); st.shard -= MYTHIC.need;
      const it = rollItem(st, r, itemLevel(st), { force: 5, slot: s.id });
      st.bag.push(it); res.out = { item: it };
      break;
    }
    case 'journey': {
      const i = int(args[0], 0, JOURNEY.length - 1);
      if (st.season.got[i]) deny('claimed'); if (journeyNow(st, i) < JOURNEY[i].goal) deny('not yet');
      const w = journeyReward(i), gem = CORE[r.int(4)] + w.gem; st.season.got[i] = 1;
      st.gold += w.gold; st.dust += w.dust; st.shard += w.shard; st.gems[gem] = (st.gems[gem] ?? 0) + 1; res.out = { ...w, gem };
      break;
    }
    case 'bounty': {
      const i = int(args[0], 0, 2), b = st.bounty;
      if (b.got[i]) deny('claimed');
      if (b.n[i] < BOUNTIES[b.ids[i]].goal) deny('not yet');
      b.got[i] = 1;
      const w = bountyReward(st), gem = CORE[r.int(4)] + gemRank(st.lv);
      st.gold += w.gold; st.dust += w.dust; st.gems[gem] = (st.gems[gem] ?? 0) + 1;
      res.out = { ...w, gem };
      break;
    }
  }
  if (cx.admin) fill(st);
  return res;
}

/** 칸 i 의 캐릭터로 (비었으면 새로 만들 준비). 창고 · 펫 · 장비 번호 · 칸은 그대로 */
function enter(st: EdState, i: number, cx: Ctx, r: Rng): void {
  const { stash, season, pets, alts, nid, pace, step, work, luck, cap } = st, next = alts[i], c = next ?? newState(cx.now, cx.rnd(), nid), top = next ? nid : (c as EdState).nid; alts[i] = null;
  for (const k of Object.keys(st)) delete (st as unknown as Record<string, unknown>)[k];
  Object.assign(st, c, { stash, season, pets, alts, pace, step, work, luck, cap, slot: i, nid: top }); daily(st, cx.now, r);
}
/**
 * join: 남의 판에 들어간다. args[0] = 그 판의 { region, floor, diff, seed } — 기기가 아니라 서버(Edge Function)가 그 판에서 읽어 넣는다.
 * 층은 같고, 떨어지는 것은 내 난수로 따로 정한다 (서로 뺏지 않는다). 지역만 열려 있으면 앞선 층에도 들어갈 수 있고, 진행은 차례대로 깬 층만 오른다
 */
function start(st: EdState, args: unknown[], cx: Ctx, join = false): RunOp {
  st.first ??= st.knight;
  const p = join ? ((args[0] ?? {}) as Record<string, unknown>) : null; if (join && (!p || typeof p !== 'object')) deny('no party');
  if (p) args = ['story', p.region, p.floor, p.diff];
  const mode: Mode = args[0] === 'abyss' ? 'abyss' : args[0] === 'story' ? 'story' : deny('bad input');
  let region = 0, floor = 1, diff = 0, lv = 1;
  const seed = p ? int(p.seed, 0, 0xffffffff) : cx.rnd() >>> 0;
  if (mode === 'story') {
    region = int(args[1], 0, REGIONS.length - 1); floor = int(args[2], 1, K.floors); diff = int(args[3], 0, DIFFS.length - 1);
    if (p ? !regionOpen(st, region, diff) : !floorsOpen(st, region, diff).includes(floor)) deny('locked');
    lv = monsterLevel(region, floor, diff);
  } else {
    if (!abyssOpen(st)) deny('locked');
    floor = int(args[1], 1, 9999);
    // 다음 깊이까지만. 아래로는 언제든 다시 갈 수 있다
    if (floor > st.abyss.best + 1) deny('locked');
    lv = abyssLevel(floor); region = seed % REGIONS.length;
  }
  const run: Run = { id: `${cx.uuid()}:${region}.${diff}.${mode === 'abyss' ? 0 : floor}`, mode, region, floor, diff, lv, seed, at: cx.now, drops: {}, gems: {}, box: {} };
  if (p) run.join = true;
  const f = floorOf(run), find = K.dropFind * (mode === 'abyss' ? Math.min(3, 1 + floor / 25) : DIFFS[diff].find);
  // 떨어질 것은 계정의 씨앗에서 정한다: 끝내지 않고 다시 시작하면 같은 것이 나온다 (좋은 것이 나올 때까지 다시 시작하지 못하게). 씨앗은 finish 에서 바뀐다.
  // 받은 것이 있는 씨앗은 30초가 지나면 새로 (일찍 쓰러진 다음 층의 상자가 비지 않게)
  if (!st.luck.s || (st.luck.no.length && cx.now - st.luck.at >= FAIR.fresh * 1000)) st.luck = { s: cx.rnd() || 1, at: cx.now, no: [] };
  // 이미 받은 번호는 받은 횟수만큼 다른 줄기에서 정한다: 다음 층의 같은 번호 상자가 비지 않고, 다시 시작해도 바뀌지 않는다
  const no = new Map<string, number>(); for (const x of st.luck.no) no.set(x, (no.get(x) ?? 0) + 1);
  const luck = (n: number, key = ''): Rng => new Rng((st.luck.s ^ Math.imul(n + 1, 0x9e3779b1) ^ Math.imul(no.get(key) ?? 0, 0x85ebca6b)) >>> 0);
  let k = 0; const thin = thinOf(mode, region, floor, diff);
  // 세트는 지역이 아니라 이 층의 몬스터 레벨로 정한다 (rollItem 의 setsAt)
  const gem = (r: Rng) => (region < 4 && r.chance(50) ? CORE[region] : CORE[r.int(4)]) + gemRank(lv);
  f.mobs.forEach((m, i) => {
    if (m.role === 'goblin' || m.tiny) return;
    const r = luck(i, 'm' + i);
    const boss = m.role === 'boss', first = boss && st.cleared[diff][region] < K.floors && (!p || st.cleared[diff][region] === floor - 1); // 남의 판에 따라 들어온 사람은 제 차례일 때만 첫 처치 보상
    if (!boss && r.int(10_000) >= (m.trait ? K.dropElite : K.dropMob) * thin * 100) return;
    // 200개가 나오는 동안 전설이 없었으면 다음 것은 전설
    const pity = st.pity + ++k > K.pity;
    if (pity) k = -1e6;
    run.drops[i] = rollItem(st, r, lv, { find, min: first ? 2 : boss ? 1 : 0, force: pity ? 4 : undefined, set: boss && !pity && r.chance(SET_BOSS_PCT) });
  });
  f.mobs.forEach((m, i) => { const r = luck(1000 + i, 'e' + i); if (m.role === 'boss' || (m.trait && r.chance(20))) run.gems[i] = gem(r); });
  const fill = (key: string, n: number, min: number, pct: number, r: Rng) => { run.box[key] = { items: Array.from({ length: n }, () => rollItem(st, r, lv, { find, min })), gem: r.chance(pct) ? gem(r) : '' }; };
  f.spots.forEach((p, i) => { if (p.kind === 'chest') { const c = CHESTS[p.v], r = luck(2000 + i, 'x' + i); fill(String(i), r.chance(c.item) ? c.items : 0, c.min, c.gem, r); } });
  // 보스의 전리품: 그 보스가 잘 주는 칸으로
  if (f.boss) { const like = BOSS_LOOT[region], r = luck(3000); run.box.b = { items: Array.from({ length: like.items }, () => rollItem(st, r, lv, { find: find * like.find, min: 1, like })), gem: '' }; }
  // 고블린은 빨리 되풀이할 수 있어 씨앗마다 한 번만
  if (!no.has('xg') && f.mobs.some((m) => m.role === 'goblin')) fill('g', GOBLIN.items, GOBLIN.min, 100, luck(3001));
  st.run = run; st.last = st.last ? { ...st.last, items: [], myth: undefined } : null;
  return { op: 'start', id: run.id };
}

/** 펫: 보스를 잡은 뒤에 여기서 정한다 (판을 시작할 때 정하면 기기가 미리 보고 알이 나올 때까지 다시 시작할 수 있다). 첫 지역의 보스는 첫 알을 꼭 준다.
 * 조각이 다 모이면 그 자리에서 알이 된다. 같은 펫의 알은 별이 되고, 별이 다 찼으면 강화 조각 */
function hatch(st: EdState, i: number, diff: number, r: Rng, rw: Reward): NonNullable<Reward['pet']> {
  const P = st.pets, had = P.s[i], egg = (i === 0 && !had) || r.chance(PET.egg[diff]), color = egg && r.chance(PET.rare[diff]), bits = egg ? 0 : PET.bits[diff]; let eggs = egg ? 1 : 0, dust = 0; P.n[i] += bits;
  if (P.n[i] >= PET.need) { P.n[i] -= PET.need; eggs++; }
  for (let q = 0; q < eggs; q++) if (P.s[i] < PET.stars) P.s[i]++; else dust += PET.dust;
  const rare = color && !P.c[i]; if (color) P.c[i] = 1;
  if (eggs && !had && st.pet < 0) { st.pet = i; st.petc = color ? 1 : 0; } // 첫 펫은 바로 따라나선다
  rw.dust += dust; st.dust += dust;
  return { i, bits, star: eggs ? P.s[i] : 0, isNew: !had && eggs > 0, rare, dust };
}
/** 말이 되는 판의 기준. 봇이 여섯 직업으로 깬 576판에서 가장 빠른 것의 여러 배 (처치 초당 12, 목표 체력은 초당 공격력의 68배, 한 층 15초). dps 는 스킬 1점이 +15% 가 된 만큼(20등급 2.33배 → 3.85배) 올렸다 */
const FAIR = { kills: 20, party: 40, dps: 250, work: 12, step: 10_000, fresh: 30 } as const;
/** 몬스터 한 마리의 몫 (경험치 · 골드 · 드롭): 이야기 층은 K.thin. 몬스터가 줄어든 층은 그만큼 크다 */
export const thinOf = (mode: Mode, region: number, floor: number, diff: number): number => (mode !== 'story' ? 1 : K.thin * shareOf(region, floor, diff, floor === K.floors));
/** 몬스터 한 마리의 몫 (경험치 · 골드의 배수) */
const shareOfMob = (run: Run, m: Floor['mobs'][number]): number => MOB[m.role].xp * (m.role !== 'boss' && m.role !== 'goblin' ? thinOf(run.mode, run.region, run.floor, run.diff) : 1) * (m.trait ? ELITE.xp : m.tiny ? 0.3 : 1);
/**
 * 잡은 몬스터로 얻는 경험치. finish 가 이것으로 정하고, 사냥 중 화면의 경험치 막대도 같은 함수로 미리 보여 준다 (그래서 어긋나지 않는다).
 *   lv = 영웅의 레벨(판을 시작할 때 그대로), won = 층을 깼다(25% 더). 층에 없는 번호는 건너뛴다
 */
export function killXp(run: Run, f: Floor, kills: number[], lv: number, won: boolean): number {
  let xp = 0; for (const i of kills) { const m = f.mobs[i]; if (m) xp += mobXp(run.lv) * shareOfMob(run, m); }
  xp *= xpGap(lv, run.lv) * (1 + RULES[f.rule].up / 100); if (won) xp *= 1.25;
  return Math.round(xp);
}
/** 첫 지역(보통)의 여느 몬스터는 무르다: 갓 시작한 기사는 한 마리씩 잡아서, 그대로 두면 한 층이 4분을 넘는다 (보스는 그대로) */
export const FIRST_HP = 0.6;
/** 몬스터의 체력 (혼자일 때). 전투(src/sim/world.ts)도 이것을 쓴다 */
export function mobLife(run: (Pick<Run, 'mode' | 'floor' | 'diff' | 'lv'> & { region?: number }) | null, m: { role: Role; trait: number; v?: number; tiny?: boolean }, lv = run?.lv ?? 1): number {
  const vy = m.role === 'boss' || m.role === 'goblin' ? null : VARY[m.role][m.v ?? 0], d = run?.mode === 'abyss' ? 1 + (run.floor - 1) * 0.012 : DIFFS[run?.diff ?? 0].hp;
  return BASE.mobHp * mobHpRamp(lv) * curve(lv) * MOB[m.role].hp * d * (m.trait ? ELITE.hp * (m.trait === 2 ? 1.6 : m.trait === 8 ? 0.8 : 1) : 1) * (vy?.hp ?? 1) * (m.tiny ? 0.35 : 1) * (m.role !== 'boss' && m.role !== 'goblin' && run?.mode === 'story' && !run.diff && run.region === 0 ? FIRST_HP : 1);
}
/** args: 판 번호, { won, ms, kills: 번호[], picks: 번호[], pots, open: 연 상자의 번호[] } */
function finish(st: EdState, args: unknown[], cx: Ctx): RunOp | null {
  const id = args[0];
  if (st.last && st.last.id === id) return null; // 답을 못 받아 다시 보낸 것: 받은 보상을 그대로 다시 알려 준다
  const run = st.run;
  if (!run || run.id !== id) return deny('no run');
  const q = (args[1] ?? {}) as Record<string, unknown>, f = floorOf(run);
  const ms = int(q.ms, 0, 6 * 3_600_000), pots = int(q.pots, 0, K.potions + K.manas + 4);
  let kills = ids(q.kills, f.mobs.length, f.mobs.length - 1), picks = ids(q.picks, f.mobs.length, f.mobs.length - 1); const dead = new Set(kills), open = ids(q.open ?? [], f.spots.length, f.spots.length - 1);
  // 다 깨 가는 판에 막 들어온 사람은 너무 짧아서 깬 것으로 치지 않는다 (잡은 것과 주운 것은 받는다)
  const won = q.won === true && !(run.join && Number(q.ms) < K.minRunMs);
  // 스토리는 서버가 잰 시간으로 본다: 화면을 끄면 기기의 시간은 멈추고, 돌아오면 동료가 잡은 것이 한꺼번에 온다
  const least = leastMs(f), fast = cx.admin ? FAST : 1, past = Math.max(0, cx.now - run.at) * fast, took = run.mode === 'abyss' ? Math.min(ms, past) : past;
  // 말이 되는 판인가: 서버가 잰 시간보다 오래 싸웠을 수 없고, 시간에 견줘 너무 많이 잡았을 수 없다
  // 스토리는 넷이 함께 잡은 것도 세므로 넉넉하게
  const sec = took / 1000, rate = run.mode === 'abyss' ? FAIR.kills : FAIR.party;
  if (past < ms - 3000 || kills.length > 3 + Math.min(20, sec * 5) + sec * rate) deny('bad result');
  // 이미 깬 층을 쉬지 않고 도는 것: 여러 판을 이어서 초당 12마리꼴 (1분치는 몰아서)
  { const w = Math.max(st.work, cx.now - 60_000) + (kills.length * 1000) / (FAIR.work * fast); if (w > cx.now) deny('bad result'); st.work = Math.ceil(w); }
  if (won && (!dead.has(goalOf(f)) || took < least)) deny('bad result');
  if (run.mode === 'abyss' && won && ms > K.abyssSec * 1000 + 500) deny('bad result');
  // 심연은 혼자 한다: 그 공격력으로 그 시간에 잡을 수 있는 목표여야 한다
  if (run.mode === 'abyss' && won && mobLife(run, f.mobs[goalOf(f)]) > statsOf(st).atk * FAIR.dps * sec) deny('bad result');
  // 새로 깬 층과 심연 기록은 10초에 하나꼴 (다섯까지는 몰아서)
  if (won && (run.mode === 'abyss' ? run.floor > st.abyss.best || (seasonOf(run.at) === st.season.n && run.floor > st.season.best) : run.floor === st.cleared[run.diff][run.region] + 1)) { const one = FAIR.step / fast, from = Math.max(st.step, cx.now - FAIR.step * 5); if (from + one > cx.now) deny('bad result'); st.step = from + one; }
  if (picks.some((i) => !dead.has(i) || !run.drops[i])) deny('bad result');
  // 상자는 하나에 4초 넘게 걸린다 (들어가자마자 다 열었다고 할 수 없게)
  if (open.some((i) => f.spots[i].kind !== 'chest') || open.length * 4000 > took) deny('bad result');
  // 닿을 수 없는 시간에 잡았다는 보스는 치지 않는다. 보스는 여러 판을 이어서 8초에 하나꼴(다섯까지는 몰아서)로만 친다:
  // 들어갔다 나오기를 되풀이해 조각 · 신화 · 펫을 받지 못하게. 층을 읽고 결과를 보는 시간이 있어 정직한 사람은 걸리지 않는다
  let early = !run.join && took < least;
  if (!early && kills.some((i) => f.mobs[i].role === 'boss')) { const one = K.minRunMs / fast, from = Math.max(st.pace, cx.now - K.minRunMs * 5); if (from + one > cx.now) early = true; else st.pace = from + one; }
  if (early) { const slow = (i: number): boolean => f.mobs[i].role !== 'boss'; kills = kills.filter(slow); picks = picks.filter(slow); }

  const lvFrom = st.lv, gm = run.mode === 'abyss' ? 1.2 : DIFFS[run.diff].gold, s = statsOf(st);
  let gold = 0, elites = 0, bosses = 0;
  const gems: string[] = [];
  for (const i of kills) {
    const m = f.mobs[i]; gold += mobGold(run.lv) * shareOfMob(run, m);
    if (m.trait) elites++; if (m.role === 'boss') bosses++;
    if (run.gems[i]) gems.push(run.gems[i]);
    if (run.drops[i]) st.pity = run.drops[i].g === 4 ? 0 : st.pity + 1;
  }
  // 상자와 고블린: 든 것은 바로 받는다
  const found: Item[] = [], boxes = open.map((i) => ({ key: String(i), gold: CHESTS[f.spots[i].v].gold as number }));
  if (kills.some((i) => f.mobs[i].role === 'goblin')) boxes.push({ key: 'g', gold: GOBLIN.gold }); if (bosses) boxes.push({ key: 'b', gold: 0 });
  for (const b of boxes) { gold += mobGold(run.lv) * b.gold; const x = run.box[b.key]; if (x) { found.push(...x.items); if (x.gem) gems.push(x.gem); } }
  gold *= 1 + RULES[f.rule].up / 100;
  // 층 클리어 보상: 잡은 만큼의 25%를 더 (쓰러지거나 돌아가면 이것만 못 받는다)
  if (won) gold *= 1.25;
  gold *= gm * (1 + s.gold / 100);
  const xp = killXp(run, f, kills, st.lv, won); gold = Math.round(gold);
  const rw: Reward = { id: run.id, won, xp, gold, items: [], melted: 0, dust: 0, gems, lvFrom, lvTo: lvFrom, first: false, unlocked: [], record: false, chests: open.length };
  st.gold += gold;
  // 신화: 펫의 알처럼 판이 끝난 뒤에 여기서 정한다 (시작할 때 정하면 기기가 미리 보고 다시 시작할 수 있다)
  const deep = run.mode === 'abyss' && won && run.floor >= MYTHIC.depth, mr = new Rng(cx.rnd()), odds = deep ? Math.min(MYTHIC.abyssMax, MYTHIC.abyss + (run.floor - MYTHIC.depth) * MYTHIC.abyssPer) : bosses ? MYTHIC.boss[run.diff] : 0;
  if (mr.int(10_000) < odds * 100 && st.cap.m < MYTHIC.dayDrop) { st.cap.m++; found.push((rw.myth = rollItem(st, mr, run.lv, { force: 5, slot: SLOTS[mr.int(SLOTS.length)].id }))); }
  const gain = deep ? 1 + Math.floor(run.floor / 20) : bosses ? MYTHIC.bits[run.diff] : 0, bits = Math.min(gain, MYTHIC.day - st.cap.n); if (gain) { st.shard += bits; st.cap.n += bits; if (bits) rw.shard = bits; if (st.cap.n >= MYTHIC.day) rw.full = true; }
  // 씨앗: 깼거나 30초 넘게 싸웠으면 새로, 아니면 그대로 두고 받은 것만 지운다
  if (won || sec >= FAIR.fresh) st.luck = { s: cx.rnd() || 1, at: cx.now, no: [] };
  else st.luck.no = [...st.luck.no, ...picks.map((i) => 'm' + i), ...kills.filter((i) => run.gems[i]).map((i) => 'e' + i), ...boxes.map((b) => 'x' + b.key)].slice(-900);
  const picked = [...picks.map((i) => run.drops[i]), ...found].sort((a, b) => b.g - a.g);
  for (const it of picked) {
    // 가방이 차면 영웅 이상은 함께 쓰는 창고로, 나머지는 분해. 신화는 넘쳐도 가방에
    if (st.bag.length < K.bag || it.g > 4) { st.bag.push(it); rw.items.push(it); } else if (it.g >= 3 && st.stash.length < K.stash) { st.stash.push(it); rw.items.push(it); } else { rw.melted++; rw.dust += meltDust(it); }
  }
  st.dust += rw.dust;
  for (const g of gems) st.gems[g] = (st.gems[g] ?? 0) + 1;
  if (bosses) rw.pet = hatch(st, run.region, run.diff, new Rng(cx.rnd()), rw);
  st.tot.kills += kills.length; st.tot.elites += elites; st.tot.bosses += bosses;

  if (won) {
    st.tot.floors++;
    if (run.mode === 'story') {
      const c = st.cleared[run.diff];
      if (run.floor === c[run.region] + 1) {
        c[run.region] = run.floor; rw.first = true;
        if (run.floor === K.floors) {
          if (run.diff === 0 && REGIONS[run.region + 1]) rw.unlocked.push(REGIONS[run.region + 1].name);
          if (run.diff === 0 && run.region === 0) rw.unlocked.push('끝없는 심연');
          if (DIFFS[run.diff + 1] && regionOpen(st, 0, run.diff + 1)) rw.unlocked.push(DIFFS[run.diff + 1].name);
        }
      }
    } else {
      // 시즌 기록은 그 시즌에 들어간 판만
      const q = st.season; if (seasonOf(run.at) === q.n && (run.floor > q.best || (run.floor === q.best && ms < q.ms))) { q.best = run.floor; q.ms = ms; rw.season = true; }
      if (run.floor > st.abyss.best || (run.floor === st.abyss.best && ms < st.abyss.ms)) { st.abyss = { best: run.floor, ms }; rw.record = true; }
    }
  }
  { const up = addXp(st.lv, st.xp, xp); st.lv = up.lv; st.xp = up.xp; }
  rw.lvTo = st.lv;
  const add: Record<string, number> = { kill: kills.length, elite: elites, boss: bosses, floor: won ? 1 : 0, pure: won && !pots ? 1 : 0, fast: won && ms <= 240_000 ? 1 : 0, chest: open.length };
  st.bounty.ids.forEach((b, i) => { st.bounty.n[i] = Math.min(BOUNTIES[b].goal, st.bounty.n[i] + add[BOUNTIES[b].id]); });
  st.last = rw; st.run = null;
  return { op: 'end', id: run.id, ms, kills: kills.length, won };
}
