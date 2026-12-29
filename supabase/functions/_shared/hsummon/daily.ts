/**
 * 매일 · 매주 달라지는 것 (PRD '오늘의 도전 · 주간 보스'). 규칙은 여기 한 곳에 두고 서버 (rules.ts start · finish) 와 화면이 같이 쓴다.
 *
 *   오늘의 도전: 날마다 (새벽 5시에 바뀐다) 조건이 하나 붙은 전투 한 판. 얼마 전에 깬 스테이지를 그 조건으로 다시 깬다.
 *     조건은 날짜로 정해져 모두에게 같다. 하루에 한 번 보상 (DC.reward). 몇 번이든 다시 도전할 수 있다. 스테이지 보상 · 경험치는 없다.
 *   주간 보스: 주마다 (월요일 새벽 5시) 보스가 바뀐다. 쓰러지지 않는 보스를 WB.limit 턴 동안 때려 준 피해를 점수로 쌓는다.
 *     하루 WB.tries 번. 점수 = 준 피해 ÷ 내 레벨의 기준 체력 × 1000 (레벨 · 보스가 달라도 같은 잣대). 단계 (WB.steps) 를 넘으면 그 자리에서 보상.
 *     보스는 기믹을 쓴다 (세기 2) — 자동보다 손으로 하면 점수가 더 나온다.
 *
 * 저장 (HsState 의 선택 칸): dc = { day, done } · wb = { week, pts, day, used, got, best }. 날 · 주가 바뀌면 읽을 때 새로 센다 (dcOf · wbOf).
 * 보상의 크기: 무과금의 하루 다이아 (160 안팎) 의 10 … 15% — 도전 10 + 주간 (10 + 15 + 20 + 뽑기권 1) ÷ 7.
 */
import { BOSSES, CHAR, K, STAGES, gimmicks, stageFight, statsOf, type Fight, type Gm, type Spec } from './data.ts';

export const DC = { open: 10, back: 8, fast: 12, reward: { dia: 10, gold: 3000 } } as const;
export type DcK = 'mobs' | 'trio' | 'fast' | 'alive' | 'prism';
export const DC_INFO: Record<DcK, { n: string; d: string; ic: string; team: boolean }> = {
  mobs: { n: '몬스터와 함께', d: '몬스터를 2명 이상 넣고 이겨요', ic: 'party', team: true },
  trio: { n: '세 명이면 충분', d: '세 명 이하로 이겨요', ic: 'guild', team: true },
  prism: { n: '네 가지 원소', d: '네 명의 속성이 모두 다르게 이겨요', ic: 'reco', team: true },
  fast: { n: '속전속결', d: DC.fast + '턴 안에 이겨요', ic: 'speed', team: false },
  alive: { n: '모두 무사히', d: '한 명도 쓰러지지 않고 이겨요', ic: 'def', team: false },
};
export const DC_KINDS = Object.keys(DC_INFO) as DcK[];
export interface Daily { k: DcK; stage: number }
const mix = (n: number): number => { let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0; x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35) >>> 0; return (x ^ (x >>> 16)) >>> 0; };
/** 오늘의 도전 (아직 안 열렸으면 null). 대상은 가장 멀리 깬 보통 스테이지에서 DC.back 칸 앞 — 막혀 있는 곳 바로 아래가 아니게 */
export function dailyOf(day: number, stars: number[]): Daily | null {
  if (!(stars[DC.open - 1] > 0)) return null;
  let top = 0;
  for (let i = 0; i < STAGES; i++) if (stars[i] > 0) top = i;
  return { k: DC_KINDS[mix(day) % DC_KINDS.length], stage: Math.max(0, top - DC.back) };
}
/** 팀이 조건에 맞나 (전투를 시작하기 전에 본다). 전투 결과로 보는 조건은 늘 true */
export function dcTeamOk(k: DcK, ids: string[]): boolean {
  const l = ids.filter((c) => CHAR[c]);
  if (k === 'mobs') return l.filter((c) => CHAR[c].kind === 'mob').length >= 2;
  if (k === 'trio') return l.length >= 1 && l.length <= 3;
  if (k === 'prism') return l.length === 4 && new Set(l.map((c) => CHAR[c].elem)).size === 4;
  return l.length >= 1;
}
/** 이긴 전투가 조건을 채웠나 */
export const dcResOk = (k: DcK, r: { win: boolean; rounds: number; deaths: number }): boolean => r.win && (k === 'fast' ? r.rounds <= DC.fast : k === 'alive' ? r.deaths === 0 : true);
export interface DcState { day: number; done: number }
export const dcOf = (v: unknown, day: number): DcState => { const x = (v && typeof v === 'object' ? v : {}) as Partial<DcState>; return x.day === day ? { day, done: x.done ? 1 : 0 } : { day, done: 0 }; };

/** open = 이 스테이지를 깨면 열린다 (3-10) · hpX = 보통 보스 체력의 몇 배 (쓰러지지 않게) · steps = 주간 누적 점수 · rewards = 그 단계의 보상 */
export const WB = {
  open: 30, tries: 2, limit: 12, hpX: 400, gm: 2,
  /** 보스의 레벨은 가장 높은 캐릭터보다 이만큼까지만 낮아진다 (레벨이 아주 낮은 캐릭터를 섞어 잣대만 낮추지 못하게) */
  lvGap: 20,
  steps: [5000, 15000, 30000, 50000],
  /** 주간 보스로 나오지 않는 보스 (같은 팀으로 재면 점수가 다른 보스의 1/5 — scripts/sim-wb.ts) */
  skip: ['b_slime', 'b_guardian'] as string[],
  rewards: [{ dia: 10 }, { dia: 15, gold: 5000 }, { dia: 20, gold: 10000 }, { tc: 1, gold: 20000 }] as { dia?: number; gold?: number; tc?: number }[],
  /** 주간 순위 보상 (다이아): 1 · 2 · 3위, 4 … 10위. 단계 보상 (45) 의 절반을 넘지 않게. SQL _hsummon_wboss_prize 와 같다 (scripts/pg-hsummon.ts 가 견준다) */
  rankDia: [20, 15, 10], rank10: 5,
} as const;
const WB_POOL = BOSSES.filter((c) => !WB.skip.includes(c));
export const wbBoss = (week: number): string => WB_POOL[mix(week) % WB_POOL.length];
/** 내 팀의 평균 레벨 (보스의 레벨). 가장 높은 캐릭터의 레벨 − WB.lvGap 아래로는 내려가지 않는다 */
export const wbLevel = (my: (Spec | null)[]): number => { const l = my.filter((x): x is Spec => !!x); return l.length ? Math.max(1, Math.round(l.reduce((a, x) => a + x.lv, 0) / l.length), Math.max(...l.map((x) => x.lv)) - WB.lvGap) : 1; };
/** 주간 보스의 기믹: 쓰러지지 않는 보스라 '체력이 절반 아래' 에서 켜지는 졸개 소환은 뺀다 */
export const wbGm = (c: string): Gm[] => gimmicks(c, WB.gm).filter((g) => g.k !== 'summon');
const wbSpec = (week: number, lv: number, hpX: number): Spec => {
  const c = wbBoss(week);
  return { c, st: 1, lv, hpM: Math.floor((K.eHp * K.bossHp * hpX) / 100), atkM: Math.floor((K.eAtk * K.bossAtk) / 100), boss: true, pas: true, gm: wbGm(c), ...(hpX > 1 ? { raid: hpX } : {}) };
};
export const wbFight = (week: number, lv: number): Fight => ({ boss: true, rule: '', limit: WB.limit, waves: [[wbSpec(week, lv, WB.hpX)]] });
/** 점수의 잣대: 어느 보스든 같다 (보스마다 체력이 달라도 같은 피해면 같은 점수) — 그 레벨의 불의 기사 체력에 보스 배율을 곱한 것 */
const wbRef = (lv: number): number => Math.max(1, statsOf({ c: 'k_fire', st: 1, lv, hpM: Math.floor((K.eHp * K.bossHp) / 100) }).hp);
export const wbPts = (_week: number, lv: number, dmg: number): number => Math.max(0, Math.floor((dmg * 1000) / wbRef(lv)));
export interface WbState { week: number; pts: number; day: number; used: number; got: number; best: number }
export function wbOf(v: unknown, day: number, week: number): WbState {
  const x = (v && typeof v === 'object' ? v : {}) as Partial<WbState>;
  const n = (k: keyof WbState): number => { const t = Math.floor(Number(x[k])); return Number.isFinite(t) && t > 0 ? t : 0; };
  if (x.week !== week) return { week, pts: 0, day, used: 0, got: 0, best: 0 };
  return { week, pts: n('pts'), day, used: x.day === day ? Math.min(n('used'), WB.tries) : 0, got: Math.min(n('got'), WB.steps.length), best: n('best') };
}
/** 주간 순위 보상 (다이아, 11위부터 0) */
export const wbPrize = (place: number): number => (place >= 1 && place <= 3 ? WB.rankDia[place - 1] : place >= 4 && place <= 10 ? WB.rank10 : 0);
/** 순위 창에 보여 줄 것: 서버 (hsummon_wboss_rank) 가 만든 이번 주 · 지난주. 테스트 모드는 화면 쪽 (net/api.ts) 이 가짜로 만든다 */
export interface WbRankRow { place: number; n: string; p: number; me: boolean }
export interface WbRankWeek { week: number; rows: WbRankRow[]; me: { place: number; p: number } | null; total: number }
export interface WbRank { now: WbRankWeek; last: WbRankWeek }
export const wbOpen = (stars: number[]): boolean => stars[WB.open - 1] > 0;
/** 오늘의 도전이 쓰는 전투 (보통 난이도의 그 스테이지 그대로) */
export const dcFight = (stage: number): Fight => stageFight(stage, 0);
