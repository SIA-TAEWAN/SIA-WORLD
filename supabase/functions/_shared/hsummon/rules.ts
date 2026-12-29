/**
 * 엘리멘탈 소환사의 상태와 동작 (PRD). 서버(hsummon-action)가 서버 시각 · 서버 난수로 돌리고, 테스트 모드(?local=1)는 같은 코드를 기기에서 돌린다.
 *
 *   runAction(state, action, args, { now, rnd, sia, inbox }) → { state, spend, out, took }
 *     spend = 이 동작에 쓰는 해피코인 (저장할 때 SQL 이 지갑에서 뺀다) · out = 화면에 보여 줄 결과 · took = 받아 넣은 서버 우편 번호
 *
 * 전투는 start 로 씨앗과 팀 스냅숏을 저장하고, 기기가 보낸 입력 기록을 finish 에서 처음부터 다시 돌려 확인한다.
 * 뽑기 난수는 상태에 씨앗을 두지 않고 부르는 쪽(rnd)이 준다 — 기기가 미리 알 수 없다.
 */
import { Battle, replay, type Result } from './battle.ts';
import {
  BOSSES, CHAR, CHARS, DG, ELEMS, GEAR, GEARS, HS_RULES, K, KNIGHTS, MOBS, STAGES, STARTERS,
  cutText, dayOf, dgFight, dowOf, hardLevel, hellLevel, isBossStage, maxStage, seasonOf, stageFight, stageLevel, tierLevel, dgLevel, towerFight, weekOf,
  type Fight, type Spec,
} from './data.ts';
import { AR_ACTIONS, arAction, arAdvance, arDot, arFight, arFinish, arForfeit, arRec, arStart, arSync, cleanAr, isArAction, newAr, type ArCtx, type ArH, type ArOp, type ArRec, type ArState, type Opp } from './arena.ts';
import { DC, DC_KINDS, WB, dailyOf, dcFight, dcOf, dcResOk, dcTeamOk, wbFight, wbLevel, wbOf, wbOpen, wbPts, type DcState, type WbState } from './daily.ts';
import { HP_ACTIONS, cleanHp, hpAction, hpJoin, hpSync, hpUse, type Helper, type HpState } from './helper.ts';
import { BOND_N, bondRead, bondAction, bondDot, cleanBond, newBond } from './bonds.ts';
import { EV, cleanCfg, cleanReward, dgMul, evDefault, featured, isWeekend, openOn, pickKey, pullsClaimOn, pullsOn, type EvCfg, type Featured } from './events.ts';

export class RuleError extends Error {}
const no = (m: string): never => { throw new RuleError(m); };

/** x = 전투로 쌓인 경험치 (다음 레벨까지 — 스테이지를 이기면 오른다, gainXp). 없으면 0 */
export interface Char { u: number; c: string; st: number; lv: number; tr: number; lk: number; g: [number, number, number]; x?: number }
export interface Gear { u: number; g: string; p: number; lk: number }
/** pick = 전설 보스 선택권 (pickC) */
/** ess = 원소 정수 (지옥 난이도의 보상 — 초월 재료) */
export interface Reward { ess?: number; dia?: number; gold?: number; exp?: number; stone?: number; tc?: number; tg?: number; hsel?: number; pick?: number; gear?: string[]; chars?: string[] }
export interface Mail { i: number; t: string; r: Reward; at: number }
/** tier = 던전의 단계. 스테이지에서는 난이도 (0 보통 · 1 어려움 · 2 지옥) */
export interface Run {
  k: 'stage' | 'tower' | 'dg' | 'arena' | 'daily' | 'wboss'; id: number; tier: number; seed: number; my: (Spec | null)[]; at: number; v: number;
  /** 출전한 캐릭터의 번호 (my 와 같은 차례, 빈 칸 0): 이기면 전투 경험치를 받는다. 예전에 시작한 판에는 없다 */
  u?: number[];
  /** 아레나: 상대의 방어 팀 · 상대 (arena.ts) */
  /** 도우미가 끼어 있으면: 누구의 캐릭터인가 · my 의 몇 번째인가 (helper.ts) */
  hp?: { n: string; at: number };
  foe?: Spec[]; opp?: Pick<Opp, 'id' | 'bot' | 'n' | 'r' | 'pw'>;
}
const RUNS: readonly unknown[] = ['stage', 'tower', 'dg', 'arena', 'daily', 'wboss'] satisfies Run['k'][];
export interface HsState {
  v: number; at: number; born: number; nid: number;
  dia: number; gold: number; exp: number; stone: number; tc: number; tg: number; hsel: number;
  /** 천장 횟수 · 받아 둔 선택권 */
  pc: number; pg: number; pickC: number; pickG: number;
  starter: string; free10: number;
  chars: Char[]; gears: Gear[]; team: number[]; teams: { n: string; t: number[] }[];
  stars: number[];
  /** 어려움 난이도의 별 (스테이지마다 0 … 3). 옛 저장에는 없다 — 모두 0 으로 읽는다 */
  hstars: number[];
  /** 지옥 난이도의 별 · 원소 정수. 옛 저장에는 없다 — 0 으로 읽는다 */
  xstars: number[]; ess: number;
  day: number; week: number; season: number;
  /** 오늘 쓴 소탕 · 산 횟수 · 어려움 소탕 · 지옥 소탕 (따로 센다) */
  sweep: { used: number; bought: number; h: number; x: number };
  dg: { best: number[]; used: number[] };
  tower: { best: number; at: number; team: string[]; base: number; tried: number };
  run: Run | null;
  att: { day: number; n: number; total: number; got: number[] };
  dm: { p: number[]; c: number[]; all: number };
  wm: { p: number[]; c: number[]; all: number };
  cnt: Record<string, number>;
  ach: Record<string, number>;
  dex: Record<string, number>; dexGot: Record<string, number>; gdex: Record<string, number>;
  mail: Mail[];
  pass: { xp: number; f: number; n: number; p: number; bn: number; bp: number };
  sub: { n: number; p: number; nd: number; pd: number };
  pkg: number;
  nb: number[];
  story: number[];
  /** 이벤트 진행: 오픈 출석(id = 그 이벤트의 시작 시각 · 받은 횟수 · 마지막으로 받은 날) · 누적 뽑기(id · 횟수 · 받은 단계) · 복귀 선물을 받은 시각 */
  ev: { open: { id: number; n: number; day: number }; pulls: { id: number; n: number; got: number[] }; back: number };
  /** 서버가 동작마다 적어 주는 이벤트 설정 (기간) */
  evc: EvCfg;
  /** 아레나 (arena.ts) */
  ar: ArState;
  /** 인연: 캐릭터 id → 읽은 이야기 수 0 … 3 (bonds.ts). 옛 저장에는 없다 — 빈 기록으로 읽는다 */
  bond: Record<string, number>;
  /** 오늘의 도전 · 주간 보스 (daily.ts). 한 번도 안 했으면 없다 */
  dc?: DcState; wb?: WbState;
  /** 도우미: 내 대표 · 오늘의 후보와 횟수 (helper.ts). 도우미 창을 연 적이 없으면 없다 */
  hp?: HpState;
}
/** 서버가 넣어 주는 우편 (주간 탑 순위 보상은 dia, 쿠폰은 reward) */
export interface Grant { id: number; title: string; dia?: number; reward?: unknown }
/** ev = 서버의 이벤트 설정 (없으면 상태에 적힌 것을 그대로 둔다) */
/** ar = 서버가 주는 아레나 점수 · 방어 기록 · 상대 후보 (테스트 모드에는 없다 — arena.ts) */
export interface Ctx { now: number; rnd: () => number; sia?: number; inbox?: Grant[]; ev?: unknown; ar?: ArCtx; /** 관리자 계정: 접속할 때마다 다이아 · 골드 · 경험치 물약을 가득 (서버가 계정을 보고 정한다. 관리자는 랭킹에서 빠져 있다) */ admin?: boolean;
  /** 다른 사람과 이어지는 것 (읽기만): 주간 보스 순위 · 도우미 후보 */
  soc?: SocCtx }
export interface SocCtx { wbRank?: unknown; helpers?: unknown }
/** 저장할 때 SQL (hsummon_commit_soc) 이 할 일: lend = 빌린 도우미의 번호 (횟수 · 차단 · 빌려준 쪽 보상) · rec = 아레나 한 판의 다시 보기 */
export interface SocOp { lend?: number; rec?: ArRec }
/** 관리자 계정이 접속할 때 채워 주는 양 (주인 요청 2026-12-27) */
export const ADMIN_FILL = { dia: 1_000_000, gold: 100_000_000, exp: 5_000_000 } as const;
/** ar = 아레나 한 판의 결과: 저장할 때 SQL 이 점수에 더한다 */
export interface ActionResult { state: HsState; spend: number; out: Record<string, unknown>; took: number[]; ar?: ArOp; soc?: SocOp }

export const ACTIONS = [
  'ping', 'starter', 'free10', 'pull', 'pick', 'hero', 'level', 'fuse', 'fuseAll', 'trans', 'sell', 'lock', 'glock',
  'equip', 'unequip', 'autoEquip', 'autoEquipTeam', 'enh', 'enhAll', 'team', 'saveTeam', 'loadTeam',
  'start', 'finish', 'quit', 'sweep', 'sweepBuy', 'dgSweep', 'attend', 'attendTotal', 'mission', 'missionAll',
  'ach', 'achAll', 'dex', 'dexAll', 'mail', 'mailAll', 'pass', 'passBuy', 'buyDia', 'buySub', 'buyPkg', 'newbie', 'story',
  'evOpen', 'evPulls', 'coupon',
  'bond', 'wbRank', ...HP_ACTIONS,
  ...AR_ACTIONS,
] as const;
export type ActionId = (typeof ACTIONS)[number];
export const isAction = (a: unknown): a is ActionId => typeof a === 'string' && (ACTIONS as readonly string[]).includes(a);

export const BAG_MAX = 300;

export function newState(now: number): HsState {
  const day = dayOf(now), week = weekOf(day);
  return {
    v: HS_RULES, at: now, born: now, nid: 1,
    dia: 0, gold: 2000, exp: 30, stone: 0, tc: 0, tg: 0, hsel: 0,
    pc: 0, pg: 0, pickC: 0, pickG: 0, starter: '', free10: 0,
    chars: [], gears: [], team: [0, 0, 0, 0], teams: [],
    stars: Array.from({ length: STAGES }, () => 0), hstars: Array.from({ length: STAGES }, () => 0),
    xstars: Array.from({ length: STAGES }, () => 0), ess: 0,
    day, week, season: seasonOf(week),
    sweep: { used: 0, bought: 0, h: 0, x: 0 }, dg: { best: [0, 0, 0], used: [0, 0, 0] },
    tower: { best: 0, at: 0, team: [], base: 0, tried: 0 },
    run: null,
    att: { day: 0, n: 0, total: 0, got: [] },
    dm: { p: [0, 0, 0, 0, 0], c: [0, 0, 0, 0, 0], all: 0 }, wm: { p: [0, 0, 0, 0], c: [0, 0, 0, 0], all: 0 },
    cnt: {}, ach: {}, dex: {}, dexGot: {}, gdex: {}, mail: [],
    pass: { xp: 0, f: 0, n: 0, p: 0, bn: 0, bp: 0 }, sub: { n: 0, p: 0, nd: 0, pd: 0 }, pkg: 0, nb: [], story: [],
    ev: { open: { id: 0, n: 0, day: 0 }, pulls: { id: 0, n: 0, got: [] }, back: 0 }, evc: evDefault(),
    ar: newAr(now),
    bond: newBond(),
  };
}
/** 저장된 값 v 를 새 상태의 값 b 와 같은 꼴로 읽는다: 숫자는 0 이상의 정수, 칸 수가 정해진 줄은 그 칸 수만큼. 꼴이 다르면 b */
function like<T>(b: T, v: unknown): T {
  if (typeof b === 'number') return (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : b) as T;
  if (Array.isArray(b)) return (Array.isArray(v) ? (b.length ? b.map((x, i) => like(x, v[i])) : v) : b) as T;
  return b;
}
/** 저장된 상태를 읽는다: 없는 칸 · 꼴이 이상한 칸은 새 상태의 값으로 채운다 (칸이 늘어도 옛 저장을 읽을 수 있게 · 한 칸이 깨져도 모든 동작이 멈추지 않게) */
export function cleanState(raw: unknown, now: number): HsState {
  const base = newState(now);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const s = { ...base, ...r } as HsState;
  for (const k of ['sweep', 'dg', 'tower', 'att', 'dm', 'wm', 'pass', 'sub'] as const) {
    const from = (r[k] && typeof r[k] === 'object' ? r[k] : {}) as Record<string, unknown>;
    const to: Record<string, unknown> = { ...from };
    for (const [f, b] of Object.entries(base[k])) to[f] = like(b, from[f]);
    (s as unknown as Record<string, unknown>)[k] = to;
  }
  for (const k of ['at', 'born', 'nid', 'dia', 'gold', 'exp', 'stone', 'tc', 'tg', 'hsel', 'pc', 'pg', 'pickC', 'pickG', 'day', 'week', 'season'] as const) s[k] = like(base[k], r[k]);
  for (const k of ['cnt', 'ach', 'dex', 'dexGot', 'gdex'] as const) if (!s[k] || typeof s[k] !== 'object') s[k] = {};
  for (const k of ['chars', 'gears', 'mail', 'teams', 'nb', 'story'] as const) if (!Array.isArray(s[k])) (s as unknown as Record<string, unknown>)[k] = [];
  if (!Array.isArray(s.team) || s.team.length !== K.team) s.team = [0, 0, 0, 0];
  // 별 기록 (보통 · 어려움 · 지옥): 0 … 3 의 정수 STAGES 칸. 스테이지가 70개이던 때의 저장은 뒤를 0 으로 채운다 (기록을 지우지 않는다), 없으면 빈 기록
  const starRow = (v: unknown): number[] => Array.from({ length: STAGES }, (_, i) => (Array.isArray(v) ? Math.min(3, Math.max(0, Math.floor(n0(v[i])))) : 0));
  s.stars = starRow(r.stars); s.hstars = starRow(r.hstars); s.xstars = starRow(r.xstars);
  s.ess = Math.max(0, Math.floor(n0(r.ess)));
  s.chars = s.chars.filter((c) => c && CHAR[c.c] && Number.isSafeInteger(c.u));
  for (const c of s.chars) {
    c.st = Math.min(maxStage(CHAR[c.c]), Math.max(1, like(1, c.st))); c.lv = Math.min(K.lvCap[3], Math.max(1, like(1, c.lv))); c.tr = Math.min(K.maxTr, like(0, c.tr));
    c.g = like<[number, number, number]>([0, 0, 0], c.g);
    const x = Math.floor(Number(c.x)); if (x > 0) c.x = x; else delete c.x;
  }
  s.gears = s.gears.filter((g) => g && GEAR[g.g] && Number.isSafeInteger(g.u));
  for (const g of s.gears) g.p = Math.min(K.maxPlus, like(0, g.p));
  s.team = s.team.map((u) => (s.chars.some((c) => c.u === u) ? u : 0));
  s.mail = s.mail.filter((m) => m && m.r && typeof m.r === 'object');
  // 새 번호는 이미 있는 번호보다 뒤에서 (같은 번호가 둘이 되지 않게)
  for (const u of [...s.chars.map((x) => x.u), ...s.gears.map((x) => x.u), ...s.mail.map((x) => x.i)]) if (u >= s.nid) s.nid = u + 1;
  s.teams = s.teams.filter((t) => t && Array.isArray(t.t));
  // 규칙 버전이 다르거나 전투를 만들 수 없는 판은 버린다
  if (s.run && (s.run.v !== HS_RULES || !RUNS.includes(s.run.k) || !Array.isArray(s.run.my) || !s.run.my.some(Boolean) || !s.run.my.every((x) => !x || !!CHAR[x.c]))) s.run = null;
  const e = (r.ev && typeof r.ev === 'object' ? r.ev : {}) as Record<string, unknown>;
  const eo = (e.open && typeof e.open === 'object' ? e.open : {}) as Record<string, unknown>;
  const ep = (e.pulls && typeof e.pulls === 'object' ? e.pulls : {}) as Record<string, unknown>;
  s.ev = {
    open: { id: n0(eo.id), n: Math.min(Math.max(Math.floor(n0(eo.n)), 0), EV.open.rewards.length), day: n0(eo.day) },
    pulls: { id: n0(ep.id), n: Math.max(Math.floor(n0(ep.n)), 0), got: Array.isArray(ep.got) ? ep.got.filter((x): x is number => Number.isSafeInteger(x)) : [] },
    back: n0(e.back),
  };
  s.evc = cleanCfg(r.evc);
  s.ar = cleanAr(r.ar, now);
  s.bond = cleanBond(r.bond);
  // 오늘의 도전 · 주간 보스 (선택 칸): 날 · 주가 지난 것은 새로 센다. 한 번도 안 한 저장에는 칸을 만들지 않는다
  if (r.dc) s.dc = dcOf(r.dc, dayOf(now)); else delete s.dc;
  if (r.wb) s.wb = wbOf(r.wb, dayOf(now), weekOf(dayOf(now))); else delete s.wb;
  if (r.hp) s.hp = cleanHp(r.hp, dayOf(now)); else delete s.hp;
  if (s.run && s.run.k === 'arena' && !Array.isArray(s.run.foe)) s.run = null;
  return s;
}

// ── 값 읽기 (화면도 쓴다) ──
const n0 = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const int = (v: unknown): number => (Number.isSafeInteger(v) ? (v as number) : no('bad args'));
export const cnt = (s: HsState, k: string): number => n0(s.cnt[k]);
const add = (s: HsState, k: string, n = 1): void => { s.cnt[k] = cnt(s, k) + n; };
export const charOf = (s: HsState, u: number): Char | undefined => s.chars.find((c) => c.u === u);
export const gearOf = (s: HsState, u: number): Gear | undefined => s.gears.find((g) => g.u === u);
export const cleared = (s: HsState): number => s.stars.filter((x) => x > 0).length;
export const totalStars = (s: HsState): number => s.stars.reduce((a, b) => a + b, 0);
export const hardStars = (s: HsState): number => s.hstars.reduce((a, b) => a + b, 0);
export const hardCleared = (s: HsState): number => s.hstars.filter((x) => x > 0).length;
/** 어려움 난이도: 그 지역(0 … 6)의 보통 보스를 깨면 지역째로 열린다 */
export const hardRegionOpen = (s: HsState, region: number): boolean => region >= 0 && region < STAGES / 10 && s.stars[region * 10 + 9] > 0;
/** 열린 어려움 스테이지인가: 지역이 열렸고, 지역 안에서는 앞 스테이지를 어려움으로 깼어야 한다 */
export const hardOpen = (s: HsState, id: number): boolean => id >= 0 && id < STAGES && hardRegionOpen(s, Math.floor(id / 10)) && (id % 10 === 0 || s.hstars[id - 1] > 0);
export const hardSweepMax = (): number => K.hSweepDay;
// ── 지옥 난이도 ──
export const hellStars = (s: HsState): number => s.xstars.reduce((a, b) => a + b, 0);
export const hellCleared = (s: HsState): number => s.xstars.filter((x) => x > 0).length;
/** 지옥 난이도: 그 지역(0 … 9)의 어려움 보스를 깨면 지역째로 열린다 */
export const hellRegionOpen = (s: HsState, region: number): boolean => region >= 0 && region < STAGES / 10 && s.hstars[region * 10 + 9] > 0;
export const hellOpen = (s: HsState, id: number): boolean => id >= 0 && id < STAGES && hellRegionOpen(s, Math.floor(id / 10)) && (id % 10 === 0 || s.xstars[id - 1] > 0);
export const hellSweepMax = (): number => K.xSweepDay;
/** 그 난이도(0 보통 · 1 어려움 · 2 지옥)의 별 기록 · 열렸나 */
export const starsOf = (s: HsState, tier: number): number[] => (tier === 2 ? s.xstars : tier === 1 ? s.hstars : s.stars);
export const tierOpen = (s: HsState, id: number, tier: number): boolean => (tier === 2 ? hellOpen(s, id) : tier === 1 ? hardOpen(s, id) : stageOpen(s, id));
/** 도감 칸 수: 종류 + 진급 (최대 182) */
export const dexCount = (s: HsState): number => Object.keys(s.dex).reduce((a, k) => a + (CHAR[k] ? Math.min(n0(s.dex[k]), maxStage(CHAR[k])) : 0), 0);
export const wornBy = (s: HsState, gu: number): Char | undefined => s.chars.find((c) => c.g.includes(gu));
export function specOf(s: HsState, ch: Char): Spec {
  const gear: [string, number][] = [];
  for (const gu of ch.g) { const g = gu ? gearOf(s, gu) : undefined; if (g) gear.push([g.g, g.p]); }
  return { c: ch.c, st: ch.st, lv: ch.lv, tr: ch.tr, gear, dex: dexCount(s), ...(bondRead(s, ch.c) >= BOND_N ? { bd: 1 } : {}) };
}
export const teamSpecs = (s: HsState): (Spec | null)[] => s.team.map((u) => { const ch = u ? charOf(s, u) : undefined; return ch ? specOf(s, ch) : null; });
export const subOn = (s: HsState, k: 'n' | 'p', now: number): boolean => s.sub[k] > now;
export const sweepMax = (s: HsState, now: number): number =>
  K.sweepDay + s.sweep.bought * K.sweepBuyN + (subOn(s, 'n', now) ? K.subN.sweep : 0) + (subOn(s, 'p', now) ? K.subP.sweep : 0);
export const dgMax = (s: HsState, now: number): number => K.dgDay + (subOn(s, 'p', now) ? K.subP.dg : 0);
/** 주말(이벤트)에는 세 던전이 모두 열린다 */
export const dgOpenToday = (kind: number, day: number): boolean => (DG[kind].days as readonly number[]).includes(dowOf(day)) || isWeekend(day);
export { isWeekend };
/** 열린 스테이지인가: 앞 스테이지를 깼어야 한다 */
export const stageOpen = (s: HsState, id: number): boolean => id === 0 || (id > 0 && id < STAGES && s.stars[id - 1] > 0);
export const towerOpen = (s: HsState): boolean => s.stars[K.towerOpen - 1] > 0;
export const dgOpen = (s: HsState): boolean => s.stars[K.dgOpen - 1] > 0;
export const gearOpen = (s: HsState): boolean => s.stars[K.gearOpen - 1] > 0;
export const passLevel = (s: HsState): number => Math.min(K.passLv, Math.floor(s.pass.xp / K.passXp));
/** 스테이지 (난이도 tier) 를 이기면 출전한 캐릭터 하나가 받는 전투 경험치 */
export const stageXp = (id: number, tier: number): number => (K.winXp > 0 ? Math.max(1, Math.floor((tierLevel(id, tier) * K.winXp) / 100)) : 0);
/** 전투 경험치의 한 줄 (결과 창): 어느 캐릭터가 몇 레벨 · 얼마에서 몇 레벨 · 얼마가 됐나. n0 · n1 = 그때 다음 레벨까지 필요한 양 (0 = 레벨 상한) */
export interface XpGain { u: number; c: string; lv0: number; lv1: number; x0: number; x1: number; n0: number; n1: number }
/**
 * 전투 경험치를 준다: 물약과 같은 단위로 쌓이고, 다음 레벨의 물약 값 (lvCost.exp) 을 채우면 골드 없이 레벨이 오른다.
 * 레벨 상한 (단계마다의 K.lvCap) 은 그대로 — 상한에서는 쌓이지 않는다. 물약으로 올리는 것 ('level') 은 그대로다.
 */
export function gainXp(a: Char, xp: number): XpGain {
  const cap = K.lvCap[a.st - 1];
  const need = (lv: number): number => (lv >= cap ? 0 : lvCost(lv + 1).exp);
  const g: XpGain = { u: a.u, c: a.c, lv0: a.lv, lv1: a.lv, x0: a.x ?? 0, x1: 0, n0: need(a.lv), n1: 0 };
  let x = (a.x ?? 0) + Math.max(0, Math.floor(xp));
  while (a.lv < cap && x >= lvCost(a.lv + 1).exp) { x -= lvCost(a.lv + 1).exp; a.lv++; }
  if (a.lv >= cap) x = 0;
  a.x = x;
  g.lv1 = a.lv; g.x1 = x; g.n1 = need(a.lv);
  return g;
}
/** toLv 레벨이 되는 값. 구간(1 ~ 20 · 21 ~ 40 · 41 ~ 60 · 61 ~ 80 · 81 ~ 100)마다 K.lvBand 배 */
export function lvCost(toLv: number): { gold: number; exp: number } {
  const m = K.lvBand[toLv <= 20 ? 0 : toLv <= 40 ? 1 : toLv <= 60 ? 2 : toLv <= 80 ? 3 : 4];
  return { gold: toLv * K.lvGold * m, exp: toLv * m };
}

// ── 미션 · 출석 · 업적 · 패스 표 ──
export const DAILY = [
  { name: '스테이지 3번 깨기', need: 3 }, { name: '일일 던전 2번 깨기', need: 2 }, { name: '뽑기 1번 하기', need: 1 },
  { name: '캐릭터 레벨업 3번', need: 3 }, { name: '끝없는 탑 1번 도전', need: 1 },
];
export const WEEKLY = [
  { name: '스테이지 30번 깨기', need: 30 }, { name: '일일 던전 10번 깨기', need: 10 }, { name: '캐릭터 진급 1번', need: 1 }, { name: '탑 5층 오르기', need: 5 },
];
export const ATT_TOTAL: { days: number; r: Reward }[] = [
  { days: 7, r: { gold: 5000, exp: 100 } }, { days: 14, r: { gold: 10000, tc: 3 } }, { days: 28, r: { gold: 20000, stone: 10, dia: 20 } },
  { days: 56, r: { gold: 40000, stone: 20, dia: 40 } }, { days: 100, r: { gold: 100000, stone: 40, dia: 100 } },
];
export function attendReward(s: HsState, n: number): Reward {
  const r: Reward = { gold: 1000 + cleared(s) * 100 };
  if (n === 28) r.dia = 30; else if (n % 7 === 0) r.tc = 2;
  return r;
}
export interface AchDef { id: string; name: string; tiers: number[]; val: (s: HsState) => number }
const ownKinds = (s: HsState, f: (id: string) => boolean): number => Object.keys(s.dex).filter((k) => CHAR[k] && f(k)).length;
const stageCount = (s: HsState, st: number): number => Object.keys(s.dex).filter((k) => CHAR[k] && n0(s.dex[k]) >= st).length;
/** 보스 스테이지(지역의 10번째)를 깬 지역 수 */
const bossesDown = (rec: number[]): number => rec.filter((x, i) => i % 10 === 9 && x > 0).length;
export const ACH: AchDef[] = [
  { id: 'region', name: '지역 클리어', tiers: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], val: (s) => bossesDown(s.stars) },
  { id: 'stars', name: '별 모으기', tiers: [30, 100, 210, 300], val: totalStars },
  { id: 'hregion', name: '어려움 지역 클리어', tiers: [1, 3, 5, 7, 10], val: (s) => bossesDown(s.hstars) },
  { id: 'hstars', name: '어려움 별 모으기', tiers: [30, 100, 210, 300], val: hardStars },
  { id: 'xregion', name: '지옥 지역 클리어', tiers: [1, 3, 5, 7, 10], val: (s) => bossesDown(s.xstars) },
  { id: 'xstars', name: '지옥 별 모으기', tiers: [30, 100, 210, 300], val: hellStars },
  { id: 'collect', name: '캐릭터 수집', tiers: [10, 20, 30, 41, 53], val: (s) => ownKinds(s, () => true) },
  { id: 'bosses', name: '보스 수집', tiers: [3, 10, 13], val: (s) => ownKinds(s, (k) => CHAR[k].kind === 'boss') },
  { id: 'st2', name: '2단계 캐릭터', tiers: [1, 10, 25], val: (s) => stageCount(s, 2) },
  { id: 'st3', name: '3단계 캐릭터', tiers: [1, 10, 25], val: (s) => stageCount(s, 3) },
  { id: 'st4', name: '4단계 각성', tiers: [1, 5, 20], val: (s) => stageCount(s, 4) },
  { id: 'trans', name: '초월', tiers: [1, 5, 20], val: (s) => cnt(s, 'trans') },
  { id: 'tower', name: '끝없는 탑', tiers: [10, 20, 40, 60], val: (s) => s.tower.best },
  { id: 'pulls', name: '뽑기', tiers: [100, 500, 1000], val: (s) => cnt(s, 'pulls') },
  { id: 'ults', name: '필살기 사용', tiers: [20, 200, 1000], val: (s) => cnt(s, 'ults') },
  { id: 'mono', name: '같은 속성 4명으로 클리어', tiers: [1, 20], val: (s) => cnt(s, 'mono') },
  { id: 'elems', name: '클리어에 쓴 원소 종류', tiers: [5, 10], val: (s) => { let b = cnt(s, 'elems'), n = 0; while (b) { n += b & 1; b >>= 1; } return n; } },
  { id: 'attend', name: '누적 출석', tiers: [7, 28, 100], val: (s) => s.att.total },
  { id: 'arwin', name: '아레나 승리', tiers: [10, 50, 200, 500], val: (s) => s.ar.w },
];
export const achReward = (tier: number): Reward => ({ dia: [20, 30, 50, 80, 100, 150, 200][Math.min(tier, 6)], gold: 3000 * (tier + 1) });
/** 시즌 패스 보상: track f 무료 · n 일반 · p 프리미엄, lv 1 … 30 */
export function passReward(track: 'f' | 'n' | 'p', lv: number): Reward {
  const five = lv % 5 === 0;
  if (track === 'f') return five ? { dia: 10 } : lv % 2 ? { gold: 3000 + lv * 200 } : { exp: 30 + lv * 4 };
  if (track === 'n') return five ? { tc: 2 } : lv % 2 ? { dia: 20 } : { stone: 5 };
  if (lv === K.passLv) return { hsel: 1 };
  return five ? { tc: 3 } : lv % 2 ? { dia: 30 } : { tg: 1 };
}
/** 신규 7일 미션 */
export interface NewbieDef { goals: { name: string; ok: (s: HsState) => boolean }[]; r: Reward }
const anyChar = (s: HsState, f: (c: Char) => boolean): boolean => s.chars.some(f);
export const NEWBIE: NewbieDef[] = [
  { goals: [{ name: '1-5 깨기', ok: (s) => s.stars[4] > 0 }, { name: '뽑기 10번', ok: (s) => cnt(s, 'pulls') >= 10 }], r: { tc: 3 } },
  { goals: [{ name: '1-10 깨기', ok: (s) => s.stars[9] > 0 }, { name: '장비 3칸 채우기', ok: (s) => anyChar(s, (c) => c.g.every((x) => x > 0)) }], r: { tg: 3 } },
  { goals: [{ name: '캐릭터 하나 20레벨', ok: (s) => anyChar(s, (c) => c.lv >= 20) }, { name: '일일 던전 깨기', ok: (s) => cnt(s, 'dg') >= 1 }], r: { exp: 300 } },
  { goals: [{ name: '캐릭터 진급 1번', ok: (s) => cnt(s, 'fuses') >= 1 }, { name: '2-5 깨기', ok: (s) => s.stars[14] > 0 }], r: { gold: 20000, stone: 10 } },
  { goals: [{ name: '2-10 깨기', ok: (s) => s.stars[19] > 0 }, { name: '탑 5층', ok: (s) => s.tower.best >= 5 }], r: { dia: 50 } },
  { goals: [{ name: '같은 속성 2명으로 깨기', ok: (s) => cnt(s, 'duo') >= 1 }, { name: '장비 강화 3번', ok: (s) => cnt(s, 'enh') >= 3 }], r: { tc: 5 } },
  { goals: [{ name: '3-5 깨기', ok: (s) => s.stars[24] > 0 }, { name: '탑 10층', ok: (s) => s.tower.best >= 10 }], r: { hsel: 1 } },
];
export const newbieDay = (s: HsState, now: number): number => dayOf(now) - dayOf(s.born) + 1;
export const towerWeekDia = (best: number): number => (best >= 60 ? 80 : best >= 40 ? 60 : best >= 20 ? 40 : best >= 10 ? 20 : 0);

// ── 이벤트 (숫자 · 기간은 events.ts) ──
/** 지금 설정의 오픈 출석 진행 (이벤트가 새로 잡혔으면 처음부터) */
export const evOpenSt = (s: HsState): { id: number; n: number; day: number } => (s.ev.open.id === s.evc.open ? s.ev.open : { id: s.evc.open, n: 0, day: 0 });
/** 오늘 오픈 출석을 받을 수 있나 */
export const evOpenReady = (s: HsState, now: number): boolean => {
  const st = evOpenSt(s);
  return !!s.starter && openOn(s.evc, now) && st.n < EV.open.rewards.length && st.day !== dayOf(now);
};
export const evPullsSt = (s: HsState): { id: number; n: number; got: number[] } => (s.ev.pulls.id === s.evc.pulls[0] ? s.ev.pulls : { id: s.evc.pulls[0], n: 0, got: [] });
/** 받을 수 있는 누적 뽑기 단계가 있나 */
export const evPullsReady = (s: HsState, now: number): boolean => {
  const st = evPullsSt(s);
  return pullsClaimOn(s.evc, now) && EV.pulls.steps.some((x, i) => st.n >= x.need && !st.got.includes(i));
};

// ── 상태 바꾸기 ──
function addChar(s: HsState, c: string): boolean {
  if (!CHAR[c]) no('bad char');
  s.chars.push({ u: s.nid++, c, st: 1, lv: 1, tr: 0, lk: 0, g: [0, 0, 0] });
  const fresh = !s.dex[c];
  if (fresh) s.dex[c] = 1;
  return fresh;
}
function addGear(s: HsState, g: string): void {
  if (!GEAR[g]) no('bad gear');
  s.gears.push({ u: s.nid++, g, p: 0, lk: 0 });
  s.gdex[g] = 1;
}
export function give(s: HsState, r: Reward): void {
  s.ess += r.ess ?? 0;
  s.dia += r.dia ?? 0; s.gold += r.gold ?? 0; s.exp += r.exp ?? 0; s.stone += r.stone ?? 0;
  s.tc += r.tc ?? 0; s.tg += r.tg ?? 0; s.hsel += r.hsel ?? 0; s.pickC += r.pick ?? 0;
  for (const g of r.gear ?? []) addGear(s, g);
  for (const c of r.chars ?? []) addChar(s, c);
}
const merge = (a: Reward, b: Reward): Reward => ({
  ...((a.ess ?? 0) + (b.ess ?? 0) ? { ess: (a.ess ?? 0) + (b.ess ?? 0) } : {}),
  dia: (a.dia ?? 0) + (b.dia ?? 0), gold: (a.gold ?? 0) + (b.gold ?? 0), exp: (a.exp ?? 0) + (b.exp ?? 0), stone: (a.stone ?? 0) + (b.stone ?? 0),
  tc: (a.tc ?? 0) + (b.tc ?? 0), tg: (a.tg ?? 0) + (b.tg ?? 0), hsel: (a.hsel ?? 0) + (b.hsel ?? 0), pick: (a.pick ?? 0) + (b.pick ?? 0),
  gear: [...(a.gear ?? []), ...(b.gear ?? [])], chars: [...(a.chars ?? []), ...(b.chars ?? [])],
});
function post(s: HsState, t: string, r: Reward, now: number): void {
  s.mail.push({ i: s.nid++, t, r, at: now });
  if (s.mail.length > 100) s.mail.splice(0, s.mail.length - 100);
}
const dm = (s: HsState, i: number, n = 1): void => { s.dm.p[i] = Math.min(9999, n0(s.dm.p[i]) + n); };
const wm = (s: HsState, i: number, n = 1): void => { s.wm.p[i] = Math.min(9999, n0(s.wm.p[i]) + n); };
const inTeam = (s: HsState, u: number): boolean => s.team.includes(u);
function strip(s: HsState, ch: Char): void { ch.g = [0, 0, 0]; void s; }
function removeChar(s: HsState, u: number): void {
  const ch = charOf(s, u);
  if (ch) strip(s, ch);
  s.chars = s.chars.filter((c) => c.u !== u);
  s.team = s.team.map((x) => (x === u ? 0 : x));
  for (const t of s.teams) t.t = t.t.map((x) => (x === u ? 0 : x));
}

/** 하루 · 주 · 시즌이 바뀌었으면 넘긴다. 모든 동작이 먼저 부른다 */
/** 도우미를 넣은 팀 (준비 창과 start 가 같은 계산을 쓴다) */
export const helpJoin = (s: HsState, x: Helper): ReturnType<typeof hpJoin> => hpJoin(s, x, { specOf, charOf });
export function advance(s: HsState, now: number): void {
  const day = dayOf(now), week = weekOf(day), season = seasonOf(week);
  if (day !== s.day) {
    s.day = day;
    s.sweep = { used: 0, bought: 0, h: 0, x: 0 };
    s.dg.used = [0, 0, 0];
    s.dm = { p: [0, 0, 0, 0, 0], c: [0, 0, 0, 0, 0], all: 0 };
  }
  // 월정액: 켜져 있는 날 접속하면 그날 다이아를 우편으로
  if (subOn(s, 'n', now) && s.sub.nd < day) { s.sub.nd = day; post(s, '일반 월정액 오늘의 다이아', { dia: K.subN.day }, now); }
  if (subOn(s, 'p', now) && s.sub.pd < day) { s.sub.pd = day; post(s, '프리미엄 월정액 오늘의 다이아', { dia: K.subP.day }, now); }
  if (week !== s.week) {
    // 탑 주간 보상: 지난주에 한 번이라도 도전했으면 최고 층 구간에 따라
    const d = s.tower.tried ? towerWeekDia(s.tower.best) : 0;
    if (d > 0) post(s, '끝없는 탑 주간 보상 (' + s.tower.best + '층)', { dia: d }, now);
    s.tower.base = s.tower.best; s.tower.tried = 0;
    s.wm = { p: [0, 0, 0, 0], c: [0, 0, 0, 0], all: 0 };
    s.week = week;
  }
  if (season !== s.season) { s.season = season; s.pass = { xp: 0, f: 0, n: 0, p: 0, bn: 0, bp: 0 }; }
  const old = now - K.mailDays * 86_400_000;
  if (s.mail.some((m) => m.at < old)) s.mail = s.mail.filter((m) => m.at >= old);
  // 복귀 선물: 마지막으로 한 날(s.at, 서버 시각)에서 며칠 넘게 지났으면 우편 한 통. 받은 시각을 적어 한동안은 다시 주지 않는다
  if (s.starter && dayOf(now) - dayOf(s.at) >= EV.back.days && now - s.ev.back >= EV.back.coolDays * 86_400_000) {
    s.ev.back = now;
    post(s, '복귀 선물', { ...EV.back.r }, now);
  }
  if (now > s.at) s.at = now;
}

// ── 뽑기 ──
export interface Pull { c?: string; g?: string; pick?: boolean; fresh?: boolean }
/**
 * 캐릭터 하나를 뽑는다. f = 지금의 픽업 (events.ts featured: 주간 로테이션 또는 운영자 픽업), hero = 10번째의 영웅 이상 확정 칸.
 * 등급 칸(전설 K.rateBoss · 영웅 K.rateKnight · 나머지 일반)은 픽업과 상관없이 같고, 전설 칸 안에서만 픽업 보스가 f.num / f.den 을 차지한다.
 * 이 함수의 숫자를 바꾸면 charRate (확률 창이 쓰는 표) 도 같이 바꾼다 — tests/pickup.test.ts 가 둘을 모든 경우로 견준다.
 */
export function rollChar(rnd: () => number, f: Featured, hero: boolean): string {
  const r = hero ? rnd() % (K.rateBoss + K.rateKnight) : rnd() % 10000;
  if (r < K.rateBoss) {
    if (rnd() % f.den < f.num) return f.c;
    const rest = BOSSES.filter((b) => b !== f.c);
    return rest[rnd() % rest.length];
  }
  if (r < K.rateBoss + K.rateKnight) return KNIGHTS[rnd() % KNIGHTS.length];
  const e = ELEMS[rnd() % ELEMS.length];
  const list = MOBS.filter((m) => CHAR[m].elem === e);
  return list[rnd() % list.length];
}
/** 캐릭터 c 가 한 번에 나올 확률 (%). rollChar 와 같은 숫자 · 같은 갈래로만 계산한다 — 확률 창(app.ts ratesPop)이 이 값을 그대로 적는다 */
export function charRate(c: string, f: Featured, hero = false): number {
  const all = hero ? K.rateBoss + K.rateKnight : 10000;
  if (BOSSES.includes(c)) {
    const slot = (K.rateBoss * 100) / all;
    return c === f.c ? (slot * f.num) / f.den : (slot * (f.den - f.num)) / f.den / BOSSES.filter((b) => b !== f.c).length;
  }
  if (KNIGHTS.includes(c)) return (K.rateKnight * 100) / all / KNIGHTS.length;
  if (MOBS.includes(c)) return (((all - K.rateBoss - K.rateKnight) * 100) / all) / ELEMS.length / MOBS.filter((m) => CHAR[m].elem === CHAR[c].elem).length;
  return 0;
}
/**
 * 화면이 보여 준 픽업 (key = events.ts pickKey) 이 지금 서버의 픽업 f 와 같은가 — 다르면 뽑지 않는다 ('pickup changed'):
 * 적힌 확률과 다른 확률로 뽑히지 않게 (픽업이 바뀌는 순간 · 운영자가 방금 바꾼 때).
 * 표시를 보내지 않는 옛 화면: 주간 픽업은 그 화면도 바르게 보여 주므로 받아 주고, 운영자 픽업 동안에는 받지 않는다 (그 화면은 주간 픽업을 보여 주고 있다).
 */
const samePick = (key: unknown, f: Featured): boolean => (typeof key === 'string' ? key === pickKey(f) : !f.op);
function rollGear(rnd: () => number, rare: boolean): string {
  const r = rare ? rnd() % (K.rateGL + K.rateGR) : rnd() % 10000;
  const grade = r < K.rateGL ? 2 : r < K.rateGL + K.rateGR ? 1 : 0;
  const list = GEARS.filter((g) => g.grade === grade);
  return list[rnd() % list.length].id;
}
function pullChars(s: HsState, n: number, rnd: () => number, f: Featured): Pull[] {
  const out: Pull[] = [];
  for (let i = 0; i < n; i++) {
    if (s.pc + 1 >= K.pityC) { s.pc = 0; s.pickC++; out.push({ pick: true }); continue; }
    const need = n === 10 && i === 9 && !out.some((p) => p.pick || (p.c && CHAR[p.c].grade >= 1));
    const c = rollChar(rnd, f, need);
    if (CHAR[c].grade === 2) s.pc = 0; else s.pc++;
    out.push({ c, fresh: addChar(s, c) });
  }
  add(s, 'pulls', n); dm(s, 2, n);
  return out;
}
function pullGears(s: HsState, n: number, rnd: () => number): Pull[] {
  const out: Pull[] = [];
  for (let i = 0; i < n; i++) {
    if (s.pg + 1 >= K.pityG) { s.pg = 0; s.pickG++; out.push({ pick: true }); continue; }
    const need = n === 10 && i === 9 && !out.some((p) => p.pick || (p.g && GEAR[p.g].grade >= 1));
    const g = rollGear(rnd, need);
    if (GEAR[g].grade === 2) s.pg = 0; else s.pg++;
    out.push({ g, fresh: !s.gdex[g] });
    addGear(s, g);
  }
  add(s, 'pulls', n); dm(s, 2, n);
  return out;
}

// ── 전투 보상 ──
function dropGear(rnd: () => number): string[] { return rnd() % 100 < K.dropPct ? [GEARS.filter((g) => g.grade === 0)[rnd() % 9].id] : []; }
function stageLoot(id: number, rnd: () => number): Reward {
  const lv = stageLevel(id);
  return { gold: lv * 100, exp: lv * 2, gear: dropGear(rnd) };
}
export function dgLoot(kind: number, tier: number, day: number, rnd: () => number): Reward {
  const lv = dgLevel(tier), x = dgMul(day);
  if (kind === 0) return { gold: lv * 100 * 10 * x };
  if (kind === 1) return { exp: lv * 2 * 10 * x };
  const gear: string[] = [];
  for (let i = 0; i < x; i++) { const g = rnd() % 100 < tier * 6 ? 1 : 0; gear.push(GEARS.filter((d) => d.grade === g)[rnd() % 9].id); }
  return { stone: (2 + tier) * x, gear };
}
export const towerLoot = (f: number): Reward => ({ gold: 1000 + f * 200, stone: 1, dia: f % 5 === 0 ? 20 : 0, tc: f % 10 === 0 ? 1 : 0 });
/** 어려움 스테이지의 보상: 골드 · 물약이 보통의 두 배 (적 레벨 기준), 강화석, 희귀 장비가 가끔 */
function hardLoot(id: number, rnd: () => number): Reward {
  const lv = hardLevel(id);
  const gear = rnd() % 100 < K.hDropPct ? [GEARS.filter((g) => g.grade === 1)[rnd() % 9].id] : [];
  return { gold: lv * K.hGold, exp: lv * K.hExp, stone: K.hStone, gear };
}
/** 지옥 스테이지의 보상: 골드 · 물약이 보통의 세 배, 강화석 · 원소 정수, 희귀 장비가 자주 · 전설 장비가 드물게 */
function hellLoot(id: number, rnd: () => number): Reward {
  const lv = hellLevel(id);
  const roll = rnd() % 100;
  const grade = roll < K.xLegPct ? 2 : roll < K.xLegPct + K.xDropPct ? 1 : -1;
  const list = GEARS.filter((g) => g.grade === grade);
  return { gold: lv * K.xGold, exp: lv * K.xExp, stone: K.xStone, ess: K.xRunEss, gear: list.length ? [list[rnd() % list.length].id] : [] };
}
/** 오늘의 도전: id = 스테이지 · tier = 조건의 번호. 주간 보스: id = 주 · tier = 보스의 레벨 */
export function fightOf(run: Run): Fight { return run.k === 'daily' ? dcFight(run.id) : run.k === 'wboss' ? wbFight(run.id, run.tier) : run.k === 'arena' ? arFight(run) : run.k === 'stage' ? stageFight(run.id, run.tier) : run.k === 'tower' ? towerFight(run.id) : dgFight(run.id, run.tier); }
function countStageClear(s: HsState, my: (Spec | null)[], n: number): void {
  add(s, 'clears', n); dm(s, 0, n); wm(s, 0, n);
  const elems = my.filter((x): x is Spec => !!x).map((x) => CHAR[x.c].elem);
  const by = new Map<string, number>();
  for (const e of elems) by.set(e, (by.get(e) ?? 0) + 1);
  if ([...by.values()].some((v) => v >= 2)) add(s, 'duo');
  if (elems.length === 4 && by.size === 1) add(s, 'mono');
  let bits = cnt(s, 'elems');
  for (const e of elems) bits |= 1 << ELEMS.indexOf(e);
  s.cnt.elems = bits;
}
/** 이긴 스테이지의 결과를 받는 가장 이른 때 (ms, 전투를 시작한 때부터). acts = 그 전투에서 양쪽이 한 행동의 수 */
export const fightMinMs = (acts: number): number => K.fightMinBase + K.fightMinAct * acts;
/** 가방에 자리가 있나. 넣으려는 쪽만 본다 — 장비 가방이 가득 찼다고 캐릭터 뽑기나 다이아뿐인 우편까지 막지 않는다 (전투 보상은 자리를 보지 않아 300을 넘을 수 있다) */
const bagRoom = (s: HsState, chars: number, gears: number): void => {
  if ((chars > 0 && s.chars.length + chars > BAG_MAX) || (gears > 0 && s.gears.length + gears > BAG_MAX)) no('bag full');
};

/** 진급 재료로 쓸 수 있나 */
export function canFeed(s: HsState, a: Char, m: Char): boolean {
  if (a.u === m.u || m.lk || inTeam(s, m.u)) return false;
  const ad = CHAR[a.c], md = CHAR[m.c];
  if (m.c === a.c) return true;
  return a.st === 3 && ad.kind !== 'mob' && md.kind === 'mob' && m.st === 3 && md.elem === ad.elem;
}
export const canFuse = (a: Char): boolean => a.st < maxStage(CHAR[a.c]) && a.lv >= K.lvCap[a.st - 1];
export const canTrans = (a: Char): boolean => CHAR[a.c].kind !== 'mob' && a.st === 4 && a.lv >= K.trLv && a.tr < K.maxTr;
function gearScore(g: Gear): number { const d = GEAR[g.g]; return (d.atk + d.hp + d.def + d.spd * 2 + d.crit * 2) * (10 + g.p) + d.grade * 50; }
function autoEquip(s: HsState, ch: Char): number {
  let changed = 0;
  for (let slot = 0; slot < 3; slot++) {
    const mine = ch.g[slot] ? gearOf(s, ch.g[slot]) : undefined;
    let best = mine;
    for (const g of s.gears) if (GEAR[g.g].slot === slot && (g.u === ch.g[slot] || !wornBy(s, g.u)) && (!best || gearScore(g) > gearScore(best))) best = g;
    if (best && best.u !== ch.g[slot]) { ch.g[slot] = best.u; changed++; }
  }
  return changed;
}

export function runAction(state: HsState, action: ActionId, args: unknown[], ctx: Ctx): ActionResult {
  const s = state;
  const now = ctx.now;
  const rnd = ctx.rnd;
  let spend = 0;
  const out: Record<string, unknown> = {};
  const took: number[] = [];
  advance(s, now);
  // 아레나: 하루 · 주 넘기기와 서버가 준 점수 받아 적기. 아레나 전투를 끝내지 않고 나가거나 다른 전투를 시작하면 진 것으로 친다
  const arH: ArH = { no, give, post, teamSpecs, specOf, charOf };
  const arEnv = { now, rnd, ar: ctx.ar };
  let socOp: SocOp | undefined;
  arAdvance(s, arEnv, arH);
  let arOp: ArOp | undefined = action === 'start' || action === 'quit' ? arForfeit(s, out, arH) : undefined;
  if (ctx.ev !== undefined) s.evc = cleanCfg(ctx.ev);
  for (const g of ctx.inbox ?? []) {
    if (!g || !Number.isSafeInteger(g.id)) continue;
    // 쿠폰 등은 reward (아는 칸만 · 상한까지), 탑 순위 보상은 dia
    // 우편함이 가득하면 다음에 받는다 (안 받은 옛 우편을 밀어내지 않게)
    if (s.mail.length >= 100) break;
    let r: Reward = g.reward && typeof g.reward === 'object' ? cleanReward(g.reward) : {};
    if (!Object.keys(r).length && typeof g.dia === 'number' && g.dia > 0) r = { dia: Math.min(100000, Math.floor(g.dia)) };
    // 줄 것이 없는 줄은 받은 것으로 친다 (받을 줄 20개 자리를 계속 차지하지 않게)
    if (!Object.keys(r).length) { took.push(g.id); continue; }
    post(s, cutText(g.title, 40), r, now);
    took.push(g.id);
  }
  const pay = (coin: number): void => { if (ctx.sia !== undefined && ctx.sia < coin) no('no coins'); spend += coin; };
  const needStarted = (): void => { if (!s.starter) no('need starter'); };
  const ch = (v: unknown): Char => charOf(s, int(v)) ?? no('no char');
  const ge = (v: unknown): Gear => gearOf(s, int(v)) ?? no('no gear');

  switch (action) {
    case 'ping': if (ctx.admin) { s.dia = Math.max(s.dia, ADMIN_FILL.dia); s.gold = Math.max(s.gold, ADMIN_FILL.gold); s.exp = Math.max(s.exp, ADMIN_FILL.exp); } break;
    case 'starter': {
      const id = String(args[0]);
      if (s.starter) no('already');
      if (!STARTERS.includes(id)) no('bad char');
      s.starter = id;
      addChar(s, id);
      s.team = [s.chars[0].u, 0, 0, 0];
      break;
    }
    case 'free10': {
      needStarted();
      if (s.free10) no('already');
      const f = featured(s.evc, now);
      // 화면이 아는 픽업 (args[0]) 이 서버의 것과 다르면 뽑지 않는다 — 무료여도 적힌 확률 그대로만 (samePick)
      if (!samePick(args[0], f)) no('pickup changed');
      s.free10 = 1;
      out.pulls = pullChars(s, 10, rnd, f);
      break;
    }
    case 'pull': {
      needStarted();
      const kind = args[0] === 'g' ? 'g' : 'c';
      const n = args[1] === 10 ? 10 : 1;
      const ticket = !!args[2];
      if (kind === 'g' && !gearOpen(s)) no('locked');
      const f = featured(s.evc, now);
      // 캐릭터 뽑기: 화면이 보여 준 픽업 (args[3]) 이 지금 서버의 픽업과 다르면 뽑지 않는다 (samePick). 장비 뽑기는 픽업과 상관없다
      if (kind === 'c' && !samePick(args[3], f)) no('pickup changed');
      bagRoom(s, kind === 'c' ? n : 0, kind === 'g' ? n : 0);
      if (ticket) {
        const key = kind === 'c' ? 'tc' : 'tg';
        if (s[key] < n) no('no ticket');
        s[key] -= n;
      } else {
        const cost = (kind === 'c' ? K.pullC : K.pullG) * n;
        if (s.dia < cost) no('no dia');
        s.dia -= cost;
      }
      out.pulls = kind === 'c' ? pullChars(s, n, rnd, f) : pullGears(s, n, rnd);
      // 누적 뽑기 이벤트: 기간 안에 다이아 · 뽑기권으로 뽑은 횟수 (처음 무료 10번은 세지 않는다)
      if (pullsOn(s.evc, now)) { const st = evPullsSt(s); s.ev.pulls = { id: st.id, n: Math.min(999999, st.n + n), got: st.got.slice() }; }
      break;
    }
    case 'pick': {
      const id = String(args[1]);
      if (args[0] === 'g') {
        if (s.pickG < 1) no('no pick');
        if (!GEAR[id] || GEAR[id].grade !== 2) no('bad gear');
        s.pickG--; addGear(s, id); out.pulls = [{ g: id }];
      } else {
        if (s.pickC < 1) no('no pick');
        if (!BOSSES.includes(id)) no('bad char');
        s.pickC--; out.pulls = [{ c: id, fresh: addChar(s, id) }];
      }
      break;
    }
    case 'hero': {
      const id = String(args[0]);
      if (s.hsel < 1) no('no ticket');
      if (!KNIGHTS.includes(id)) no('bad char');
      s.hsel--; out.pulls = [{ c: id, fresh: addChar(s, id) }];
      break;
    }
    case 'level': {
      const a = ch(args[0]);
      const many = Math.min(Math.max(int(args[1] ?? 1), 1), 100);
      const cap = K.lvCap[a.st - 1];
      let up = 0;
      while (up < many && a.lv < cap) {
        const c = lvCost(a.lv + 1);
        if (s.gold < c.gold || s.exp < c.exp) break;
        s.gold -= c.gold; s.exp -= c.exp; a.lv++; up++;
      }
      if (!up) no(a.lv >= cap ? 'max level' : 'no gold');
      add(s, 'lvups', up); dm(s, 3, up);
      out.up = up;
      break;
    }
    case 'fuse': {
      const a = ch(args[0]), m = ch(args[1]);
      if (!canFuse(a)) no('not ready');
      if (!canFeed(s, a, m)) no('bad material');
      const cost = (a.st + 1) * K.fuseGold;
      if (s.gold < cost) no('no gold');
      s.gold -= cost;
      removeChar(s, m.u);
      a.st++;
      s.dex[a.c] = Math.max(n0(s.dex[a.c]), a.st);
      add(s, 'fuses'); wm(s, 2);
      out.st = a.st;
      break;
    }
    case 'fuseAll': {
      const done: number[] = [];
      for (const a of s.chars.slice()) {
        if (!charOf(s, a.u) || !canFuse(a)) continue;
        // 같은 캐릭터의 1단계 · 1레벨 여벌만 재료로 쓴다 (키운 것을 실수로 쓰지 않게)
        const m = s.chars.find((x) => x.c === a.c && x.st === 1 && x.lv === 1 && canFeed(s, a, x));
        const cost = (a.st + 1) * K.fuseGold;
        if (!m || s.gold < cost) continue;
        s.gold -= cost; removeChar(s, m.u); a.st++;
        s.dex[a.c] = Math.max(n0(s.dex[a.c]), a.st);
        add(s, 'fuses'); wm(s, 2); done.push(a.u);
      }
      if (!done.length) no('no fuse');
      out.done = done;
      break;
    }
    case 'trans': {
      // 재료: 같은 캐릭터의 4단계 한 명, 또는 (둘째 값이 0 이면) 원소 정수 K.trEss 개
      const a = ch(args[0]);
      if (!canTrans(a)) no('not ready');
      if (args[1] === 0) {
        if (s.ess < K.trEss) no('no essence');
        if (s.gold < K.trGold) no('no gold');
        s.ess -= K.trEss;
      } else {
        const m = ch(args[1]);
        if (m.u === a.u || m.lk || inTeam(s, m.u) || m.c !== a.c || m.st !== 4) no('bad material');
        if (s.gold < K.trGold) no('no gold');
        removeChar(s, m.u);
      }
      s.gold -= K.trGold; a.tr++; add(s, 'trans');
      out.tr = a.tr;
      break;
    }
    case 'sell': {
      const list = Array.isArray(args[0]) ? args[0].slice(0, BAG_MAX) : no('bad args');
      let gold = 0, exp = 0, k = 0;
      for (const v of list) {
        const a = charOf(s, Number(v));
        if (!a || a.lk || inTeam(s, a.u)) continue;
        const g = CHAR[a.c].grade;
        gold += K.sellGold[g] * a.st; exp += K.sellExp[g] * a.st; k++;
        removeChar(s, a.u);
      }
      if (!k) no('nothing');
      s.gold += gold; s.exp += exp;
      out.reward = { gold, exp };
      break;
    }
    case 'lock': { const a = ch(args[0]); a.lk = a.lk ? 0 : 1; break; }
    case 'glock': { const g = ge(args[0]); g.lk = g.lk ? 0 : 1; break; }
    case 'equip': {
      const a = ch(args[0]), g = ge(args[1]);
      if (!gearOpen(s)) no('locked');
      const slot = GEAR[g.g].slot;
      const other = wornBy(s, g.u);
      if (other) other.g[slot] = 0;
      a.g[slot] = g.u;
      break;
    }
    case 'unequip': { const a = ch(args[0]); const slot = int(args[1]); if (slot < 0 || slot > 2) no('bad args'); a.g[slot] = 0; break; }
    case 'autoEquip': { if (!gearOpen(s)) no('locked'); out.changed = autoEquip(s, ch(args[0])); break; }
    case 'autoEquipTeam': {
      if (!gearOpen(s)) no('locked');
      let n = 0;
      for (const u of s.team) { const a = u ? charOf(s, u) : undefined; if (a) n += autoEquip(s, a); }
      out.changed = n;
      break;
    }
    case 'enh': {
      const g = ge(args[0]);
      if (g.p >= K.maxPlus) no('max level');
      if (args[1]) {
        const m = ge(args[1]);
        if (m.u === g.u || m.g !== g.g || m.lk || wornBy(s, m.u)) no('bad material');
        s.gears = s.gears.filter((x) => x.u !== m.u);
      } else {
        const stones = g.p + 1, gold = K.stoneGold * (g.p + 1);
        if (s.stone < stones) no('no stone');
        if (s.gold < gold) no('no gold');
        s.stone -= stones; s.gold -= gold;
      }
      g.p++; add(s, 'enh');
      out.p = g.p;
      break;
    }
    case 'enhAll': {
      let n = 0;
      for (const g of s.gears.slice().sort((a, b) => b.p - a.p)) {
        if (!gearOf(s, g.u)) continue;
        while (g.p < K.maxPlus) {
          const m = s.gears.find((x) => x.u !== g.u && x.g === g.g && x.p === 0 && !x.lk && !wornBy(s, x.u));
          // 재료로 쓸 것이 자기보다 좋은 자리에 있으면(누가 끼고 있음) 건너뛴다. 낀 장비 · 잠근 장비 · 강화한 장비는 재료가 되지 않는다
          if (!m || (g.p === 0 && !wornBy(s, g.u) && !g.lk && m.u < g.u)) break;
          s.gears = s.gears.filter((x) => x.u !== m.u);
          g.p++; n++;
        }
      }
      if (!n) no('no enhance');
      add(s, 'enh', n);
      out.done = n;
      break;
    }
    case 'team': {
      const t = Array.isArray(args[0]) ? args[0].map((v) => Number(v) || 0) : no('bad args');
      if (t.length !== K.team) no('bad args');
      const seen = new Set<string>();
      for (const u of t) {
        if (!u) continue;
        const a = charOf(s, u) ?? no('no char');
        if (seen.has(a.c)) no('same char');
        seen.add(a.c);
      }
      if (!seen.size) no('empty team');
      s.team = t;
      break;
    }
    case 'saveTeam': {
      const i = int(args[0]);
      if (i < 0 || i > 4) no('bad args');
      const name = cutText(String(args[1] ?? '').replace(/[<>&"']/g, ''), 8) || '팀 ' + (i + 1);
      while (s.teams.length <= i) s.teams.push({ n: '팀 ' + (s.teams.length + 1), t: [0, 0, 0, 0] });
      s.teams[i] = { n: name, t: s.team.slice() };
      break;
    }
    case 'loadTeam': {
      const t = s.teams[int(args[0])] ?? no('bad args');
      const next = t.t.map((u) => (u && charOf(s, u) ? u : 0));
      if (!next.some(Boolean)) no('empty team');
      s.team = next;
      break;
    }
    case 'start': {
      needStarted();
      // 도우미 (args[3]) 는 스테이지에서만
      const help = args[3] ? int(args[3]) : 0;
      if (help && args[0] !== 'stage') no('bad args');
      if (args[0] === 'arena') { arStart(s, args, arEnv, arH); break; }
      if (args[0] === 'daily' || args[0] === 'wboss') {
        const my = teamSpecs(s);
        if (!my.some(Boolean)) no('empty team');
        const base = { seed: rnd() >>> 0, my, at: now, v: HS_RULES, u: s.team.slice() };
        if (args[0] === 'daily') {
          const d = dailyOf(s.day, s.stars) ?? no('locked');
          s.dc = dcOf(s.dc, s.day);
          if (s.dc.done) no('done');
          if (!dcTeamOk(d.k, my.filter((x): x is Spec => !!x).map((x) => x.c))) no('bad team');
          s.run = { k: 'daily', id: d.stage, tier: DC_KINDS.indexOf(d.k), ...base };
        } else {
          if (!wbOpen(s.stars)) no('locked');
          const w = (s.wb = wbOf(s.wb, s.day, weekOf(s.day)));
          if (w.used >= WB.tries) no('no entry');
          w.used++;
          s.run = { k: 'wboss', id: w.week, tier: wbLevel(my), ...base };
        }
        break;
      }
      const k = args[0] === 'tower' ? 'tower' : args[0] === 'dg' ? 'dg' : 'stage';
      const id = int(args[1]);
      const tier = k === 'dg' ? int(args[2]) : k === 'stage' && args[2] === 2 ? 2 : k === 'stage' && args[2] === 1 ? 1 : 0;
      const my = teamSpecs(s);
      if (!my.some(Boolean)) no('empty team');
      if (k === 'stage') { if (!tierOpen(s, id, tier)) no('locked'); }
      else if (k === 'tower') {
        if (!towerOpen(s) || id !== s.tower.best + 1) no('locked');
        s.tower.tried = 1; dm(s, 4);
      } else {
        if (!dgOpen(s) || id < 0 || id > 2 || !dgOpenToday(id, s.day)) no('locked');
        if (tier < 1 || tier > K.dgTiers || tier > s.dg.best[id] + 1) no('locked');
        if (s.dg.used[id] >= dgMax(s, now)) no('no entry');
      }
      s.run = { k, id, tier, seed: rnd() >>> 0, my, at: now, v: HS_RULES, u: s.team.slice() };
      if (help) {
        // 능력치는 상태에 저장된 후보의 것만 쓴다 (기기는 번호만 보낸다). 도우미의 번호는 0 이라 경험치를 받지 않는다
        const x = hpUse(s, help, arH);
        s.run.my = x.my; s.run.u = x.u; s.run.hp = { n: x.n, at: x.at };
        if (x.lend) socOp = { lend: x.lend };
      }
      break;
    }
    case 'quit': { s.run = null; break; }
    case 'finish': {
      const run = s.run ?? no('no run');
      s.run = null;
      if (run.k === 'arena') { arOp = arFinish(s, run, args[0], out, arH); const rec = out.bad ? undefined : arRec(run, args[0]); if (rec) socOp = { rec }; break; }
      const fight = fightOf(run);
      const res: Result | null = replay(run.my, fight.waves, run.seed, { rule: fight.rule, limit: fight.limit }, args[0]);
      if (!res) { out.bad = true; break; } // 기록이 맞지 않으면 그 판만 버린다 (상태는 저장한다)
      // 스테이지는 횟수 제한 없이 돌 수 있다 — 드는 것은 시간뿐이다. 그래서 시작하자마자 낸 승리는 받지 않는다 (화면 없이 start · finish 만 되풀이해 보상을 끝없이 모으는 것을 막는다).
      // 전투는 그대로 두고 거절만 한다: 조금 뒤에 다시 보내면 받는다. 탑 · 던전 · 아레나는 횟수가 정해져 있어 보지 않는다.
      if (res.win && run.k === 'stage' && now - run.at < fightMinMs(res.acts)) { s.run = run; no('too fast'); }
      add(s, 'ults', res.ults);
      out.win = res.win; out.rounds = res.rounds; out.deaths = res.deaths;
      if (run.k === 'wboss') {
        // 주간 보스: 이기고 지는 것이 없다 — 준 피해가 점수로 쌓이고, 넘은 단계의 보상을 그 자리에서 받는다. 지난주에 시작한 판은 점수가 없다
        const w = (s.wb = wbOf(s.wb, s.day, weekOf(s.day)));
        if (run.id !== w.week) { out.none = true; break; }
        const pts = wbPts(run.id, run.tier, res.dmg);
        w.pts += pts; w.best = Math.max(w.best, pts);
        const r: Reward = {};
        while (w.got < WB.steps.length && w.pts >= WB.steps[w.got]) { const x = WB.rewards[w.got++]; r.dia = (r.dia ?? 0) + (x.dia ?? 0); r.gold = (r.gold ?? 0) + (x.gold ?? 0); r.tc = (r.tc ?? 0) + (x.tc ?? 0); }
        out.pts = pts; out.total = w.pts;
        if (r.dia || r.gold || r.tc) { give(s, r); out.reward = r; }
        break;
      }
      if (!res.win) break;
      if (run.k === 'daily') {
        // 오늘의 도전: 조건을 채워 이기면 하루에 한 번 보상. 스테이지 보상 · 경험치는 없다
        const k = DC_KINDS[run.tier];
        s.dc = dcOf(s.dc, s.day);
        out.ok = !!k && dcResOk(k, res);
        if (out.ok && !s.dc.done) { s.dc.done = 1; const r: Reward = { ...DC.reward }; give(s, r); out.reward = r; }
        break;
      }
      let r: Reward = {};
      if (run.k === 'stage') {
        const stars = 1 + (res.deaths === 0 ? 1 : 0) + (res.rounds <= K.fastRounds ? 1 : 0);
        // 어려움 · 지옥은 별 기록 · 첫 클리어 보상이 따로다 (hstars · xstars)
        const hard = run.tier === 1, hell = run.tier === 2;
        const rec = starsOf(s, run.tier);
        const had = rec[run.id];
        const bossSt = isBossStage(run.id);
        r = hell ? hellLoot(run.id, rnd) : hard ? hardLoot(run.id, rnd) : stageLoot(run.id, rnd);
        if (!had) {
          r.dia = (r.dia ?? 0) + (hell ? (bossSt ? K.xFirstBossDia : K.xFirstDia) : bossSt ? (hard ? K.hFirstBossDia : K.firstBossDia) : hard ? K.hFirstDia : K.firstDia);
          if (hard && bossSt) r.tg = (r.tg ?? 0) + K.hBossTg;
          if (hell) {
            r.ess = (r.ess ?? 0) + (bossSt ? K.xBossEss : K.xEss);
            // 지옥 보스: 뽑기권, 5 · 10지역은 전설 보스 선택권
            if (bossSt) { r.tc = (r.tc ?? 0) + K.xBossTc; if (run.id === 49 || run.id === 99) r.pick = (r.pick ?? 0) + 1; }
          }
          out.first = true;
        }
        if (stars === 3 && had < 3) { r.dia = (r.dia ?? 0) + (hell ? K.xStarDia : hard ? K.hStarDia : K.starDia); if (hell) r.ess = (r.ess ?? 0) + K.xStarEss; out.star3 = true; }
        rec[run.id] = Math.max(had, stars);
        out.stars = stars;
        if (hard) out.hard = true;
        if (hell) out.hell = true;
        countStageClear(s, run.my, 1);
        // 전투 경험치: 출전한 캐릭터 모두 (쓰러졌어도), 처음 깰 때도 다시 돌 때도. 그사이 재료로 쓴 캐릭터는 건너뛴다
        const xp = stageXp(run.id, run.tier);
        if (xp > 0 && Array.isArray(run.u)) {
          const gains: XpGain[] = [];
          for (const u of run.u) { const a = u ? charOf(s, u) : undefined; if (a && !gains.some((g) => g.u === u)) gains.push(gainXp(a, xp)); }
          if (gains.length) { out.xp = gains; out.xpGain = xp; }
        }
      } else if (run.k === 'tower') {
        if (run.id === s.tower.best + 1) {
          s.tower.best = run.id; s.tower.at = now;
          s.tower.team = run.my.filter((x): x is Spec => !!x).map((x) => x.c + ':' + x.st);
          r = towerLoot(run.id); wm(s, 3);
          out.floor = run.id;
        }
      } else {
        // 오늘 횟수를 다 썼거나, 전날 시작해 들고 있다가 그 던전이 닫힌 날에 끝냈으면 보상이 없다 (start 와 같은 조건을 끝낼 때도 본다)
        if (s.dg.used[run.id] >= dgMax(s, now) || !dgOpenToday(run.id, s.day)) { out.none = true; break; }
        s.dg.used[run.id]++;
        s.dg.best[run.id] = Math.max(s.dg.best[run.id], run.tier);
        r = dgLoot(run.id, run.tier, s.day, rnd);
        if (dgMul(s.day) > 1) out.x2 = true;
        add(s, 'dg'); dm(s, 1); wm(s, 1);
      }
      give(s, r);
      out.reward = r;
      break;
    }
    case 'sweep': {
      const id = int(args[0]);
      const n = args[1] === 10 ? 10 : args[1] === 5 ? 5 : args[1] === 3 ? 3 : 1;
      // 어려움 · 지옥 소탕 (args[2] === 1 · 2): 그 난이도의 별 3개인 곳만, 하루 횟수를 따로 센다
      const hard = args[2] === 1, hell = args[2] === 2;
      if (!(id >= 0 && id < STAGES) || starsOf(s, hell ? 2 : hard ? 1 : 0)[id] < 3) no('locked');
      if (hell ? s.sweep.x + n > hellSweepMax() : hard ? s.sweep.h + n > hardSweepMax() : s.sweep.used + n > sweepMax(s, now)) no('no entry');
      bagRoom(s, 0, n); // 소탕 한 번에 장비가 많아야 하나
      if (hell) s.sweep.x += n; else if (hard) s.sweep.h += n; else s.sweep.used += n;
      let r: Reward = {};
      for (let i = 0; i < n; i++) r = merge(r, hell ? hellLoot(id, rnd) : hard ? hardLoot(id, rnd) : stageLoot(id, rnd));
      give(s, r);
      countStageClear(s, teamSpecs(s), n);
      out.reward = r;
      break;
    }
    case 'sweepBuy': {
      if (s.sweep.bought >= K.sweepBuyMax) no('max level');
      if (s.dia < K.sweepBuyDia) no('no dia');
      s.dia -= K.sweepBuyDia; s.sweep.bought++;
      break;
    }
    case 'dgSweep': {
      const kind = int(args[0]), tier = int(args[1]);
      if (!dgOpen(s) || kind < 0 || kind > 2 || !dgOpenToday(kind, s.day) || tier < 1 || tier > s.dg.best[kind]) no('locked');
      if (s.dg.used[kind] >= dgMax(s, now)) no('no entry');
      bagRoom(s, 0, kind === 2 ? 2 : 0); // 장비 던전만 장비를 준다 (주말 두 배면 2개)
      s.dg.used[kind]++;
      const r = dgLoot(kind, tier, s.day, rnd);
      give(s, r); add(s, 'dg'); dm(s, 1); wm(s, 1);
      out.reward = r;
      if (dgMul(s.day) > 1) out.x2 = true;
      break;
    }
    case 'attend': {
      needStarted();
      if (s.att.day === s.day) no('already');
      s.att.day = s.day;
      s.att.n = (s.att.n % 28) + 1;
      s.att.total++;
      const r = attendReward(s, s.att.n);
      give(s, r);
      out.reward = r; out.n = s.att.n;
      break;
    }
    case 'attendTotal': {
      const i = int(args[0]);
      const t = ATT_TOTAL[i] ?? no('bad args');
      if (s.att.got.includes(i)) no('already');
      if (s.att.total < t.days) no('not ready');
      s.att.got.push(i); give(s, t.r); out.reward = t.r;
      break;
    }
    case 'mission':
    case 'missionAll': {
      let r: Reward = {};
      let xp = 0;
      const one = action === 'mission';
      const wantW = args[0] === 'w', idx = one ? int(args[1]) : -2;
      const take = (week: boolean, i: number): void => {
        const m = week ? s.wm : s.dm, defs = week ? WEEKLY : DAILY;
        if (i === -1) {
          if (m.all || !defs.every((_, k) => m.c[k])) return;
          m.all = 1;
          r = merge(r, week ? { tc: K.wmTickets } : { dia: K.dmAll });
        } else {
          if (!defs[i] || m.c[i] || n0(m.p[i]) < defs[i].need) return;
          m.c[i] = 1;
          r = merge(r, { dia: week ? K.wmDia : K.dmDia });
          xp += week ? K.wmXp : K.dmXp;
        }
      };
      if (one) take(wantW, idx);
      else for (const w of [false, true]) { for (let i = 0; i < (w ? WEEKLY : DAILY).length; i++) take(w, i); take(w, -1); }
      if (!(r.dia || r.tc)) no('nothing');
      s.pass.xp = Math.min(K.passXp * K.passLv, s.pass.xp + xp);
      give(s, r); out.reward = r;
      break;
    }
    case 'ach':
    case 'achAll': {
      let r: Reward = {};
      let k = 0;
      for (const a of ACH) {
        if (action === 'ach' && a.id !== args[0]) continue;
        const v = a.val(s);
        while (n0(s.ach[a.id]) < a.tiers.length && v >= a.tiers[n0(s.ach[a.id])]) { r = merge(r, achReward(n0(s.ach[a.id]))); s.ach[a.id] = n0(s.ach[a.id]) + 1; k++; if (action === 'ach') break; }
      }
      if (!k) no('nothing');
      give(s, r); out.reward = r;
      break;
    }
    case 'dex':
    case 'dexAll': {
      let k = 0;
      for (const c of CHARS) {
        if (action === 'dex' && c.id !== args[0]) continue;
        const have = Math.min(n0(s.dex[c.id]), maxStage(c)), got = n0(s.dexGot[c.id]);
        if (have > got) { k += have - got; s.dexGot[c.id] = have; }
      }
      if (!k) no('nothing');
      const r = { dia: k * K.dexDia };
      give(s, r); out.reward = r;
      break;
    }
    case 'mail':
    case 'mailAll': {
      const list = action === 'mail' ? s.mail.filter((m) => m.i === args[0]) : s.mail.slice();
      if (!list.length) no('nothing');
      let r: Reward = {};
      for (const m of list) r = merge(r, m.r);
      bagRoom(s, r.chars?.length ?? 0, r.gear?.length ?? 0);
      const ids = new Set(list.map((m) => m.i));
      s.mail = s.mail.filter((m) => !ids.has(m.i));
      give(s, r); out.reward = r;
      break;
    }
    case 'pass': {
      const lv = passLevel(s);
      let r: Reward = {};
      let k = 0;
      for (const t of ['f', 'n', 'p'] as const) {
        if (t === 'n' && !s.pass.bn) continue;
        if (t === 'p' && !s.pass.bp) continue;
        while (s.pass[t] < lv) { s.pass[t]++; r = merge(r, passReward(t, s.pass[t])); k++; }
      }
      if (!k) no('nothing');
      give(s, r); out.reward = r;
      break;
    }
    case 'passBuy': {
      const p = args[0] === 'p';
      if (p ? s.pass.bp : s.pass.bn) no('already');
      pay(p ? K.passP : K.passN);
      if (p) s.pass.bp = 1; else s.pass.bn = 1;
      break;
    }
    case 'buyDia': {
      const pack = K.diaPacks[int(args[0])] ?? no('bad args');
      pay(pack[0]);
      s.dia += pack[1];
      out.reward = { dia: pack[1] };
      break;
    }
    case 'buySub': {
      const k = args[0] === 'p' ? 'p' : 'n';
      const def = k === 'p' ? K.subP : K.subN;
      const from = Math.max(s.sub[k], now);
      if (from + K.subDays * 86_400_000 > now + K.subMaxDays * 86_400_000) no('sub max');
      pay(def.coin);
      s.sub[k] = from + K.subDays * 86_400_000;
      s.dia += def.now;
      out.reward = { dia: def.now };
      advance(s, now); // 오늘 치 다이아 우편
      break;
    }
    case 'buyPkg': {
      if (s.pkg) no('already');
      pay(K.pkgFirst.coin);
      s.pkg = 1;
      const r = { dia: K.pkgFirst.dia, tc: K.pkgFirst.tc, gold: K.pkgFirst.gold, exp: K.pkgFirst.exp };
      give(s, r); out.reward = r;
      break;
    }
    case 'newbie': {
      const i = int(args[0]);
      const d = NEWBIE[i] ?? no('bad args');
      const day = newbieDay(s, now);
      if (s.nb.includes(i)) no('already');
      if (day > K.newbieDays || day < i + 1) no('locked');
      if (!d.goals.every((g) => g.ok(s))) no('not ready');
      s.nb.push(i); give(s, d.r); out.reward = d.r;
      break;
    }
    case 'story': {
      const i = int(args[0]);
      if (i < 0 || i >= (STAGES / 10) * 3) no('bad args');
      if (!s.story.includes(i)) s.story.push(i);
      break;
    }
    case 'evOpen': {
      needStarted();
      if (!openOn(s.evc, now)) no('ended');
      const st = evOpenSt(s);
      if (st.n >= EV.open.rewards.length || st.day === s.day) no('already');
      s.ev.open = { id: st.id, n: st.n + 1, day: s.day };
      const r = { ...EV.open.rewards[st.n] };
      give(s, r); out.reward = r; out.n = st.n + 1;
      break;
    }
    case 'evPulls': {
      const i = int(args[0]);
      const step = EV.pulls.steps[i] ?? no('bad args');
      if (!pullsClaimOn(s.evc, now)) no('ended');
      const st = evPullsSt(s);
      if (st.got.includes(i)) no('already');
      if (st.n < step.need) no('not ready');
      s.ev.pulls = { id: st.id, n: st.n, got: [...st.got, i] };
      const r = { ...step.r };
      give(s, r); out.reward = r;
      break;
    }
    // 쿠폰: 글자 확인 · 한 번만 쓰기 · 횟수 제한은 서버(SQL hsummon_coupon_redeem)가 하고, 보상은 서버 우편(inbox)으로 온다. 규칙은 그 우편을 받아 넣기만 한다
    case 'coupon': break;
    // 인연: 이야기를 처음 읽었다고 적고 다이아를 준다 (bonds.ts)
    case 'bond': bondAction(s, args, out, arH); break;
    // 주간 보스 순위: 서버(SQL hsummon_wboss_rank)가 만든 것을 그대로 넘긴다. 점수는 저장할 때 SQL 이 상태의 wb 에서 옮겨 적는다
    case 'wbRank': if (!wbOpen(s.stars)) no('locked'); out.rank = ctx.soc?.wbRank ?? null; break;
    case 'hpFind': case 'hpSet': hpAction(s, action, args, { rnd, pool: ctx.soc?.helpers }, arH); break;
    default:
      if (!isArAction(action)) no('bad action');
      arAction(s, action, args, arEnv, out, arH);
  }
  arSync(s, arH);
  hpSync(s, arH);
  return { state: s, spend, out, took, ar: arOp, soc: socOp };
}

/** 받을 것이 있나 (빨간 점) */
export function dots(s: HsState, now: number): Record<string, boolean> {
  const day = dayOf(now);
  const lv = passLevel(s);
  const mission = DAILY.some((d, i) => !s.dm.c[i] && n0(s.dm.p[i]) >= d.need) || WEEKLY.some((d, i) => !s.wm.c[i] && n0(s.wm.p[i]) >= d.need)
    || (!s.dm.all && DAILY.every((_, i) => s.dm.c[i])) || (!s.wm.all && WEEKLY.every((_, i) => s.wm.c[i]));
  const nbDay = newbieDay(s, now);
  return {
    attend: !!s.starter && (s.att.day !== day || ATT_TOTAL.some((t, i) => !s.att.got.includes(i) && s.att.total >= t.days)),
    mission,
    ach: ACH.some((a) => n0(s.ach[a.id]) < a.tiers.length && a.val(s) >= a.tiers[n0(s.ach[a.id])]),
    dex: CHARS.some((c) => Math.min(n0(s.dex[c.id]), maxStage(c)) > n0(s.dexGot[c.id])),
    mail: s.mail.length > 0,
    pass: s.pass.f < lv || (!!s.pass.bn && s.pass.n < lv) || (!!s.pass.bp && s.pass.p < lv),
    newbie: nbDay <= K.newbieDays && NEWBIE.some((d, i) => !s.nb.includes(i) && nbDay >= i + 1 && d.goals.every((g) => g.ok(s))),
    fuse: s.chars.some((a) => canFuse(a) && s.chars.some((m) => canFeed(s, a, m))),
    pick: s.pickC > 0 || s.pickG > 0 || s.hsel > 0,
    event: evOpenReady(s, now) || evPullsReady(s, now),
    arena: arDot(s),
    bond: bondDot(s),
  };
}
export { Battle };
