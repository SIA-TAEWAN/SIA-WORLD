/**
 * 시아블록 하루 미션 (화면 · block-finish · SQL 이 같은 표를 쓴다).
 * 매일(한국 날짜) 쉬움 · 보통 · 어려움에서 하나씩, 날짜 문자열의 FNV-1a 로 고른다 → 모든 기기 · 서버가 같은 3개.
 * SQL(_block_mission_const · _block_missions_of)에 같은 표와 같은 고르기가 있다 — 바꾸면 둘 다 (tests/missions.test.ts · scripts/pg-check.ts 가 확인).
 * 진행도는 서버가 다시 돌려 확인한 판의 통계(runStats)만 그날 줄에 더한다. 규칙(점수)에는 영향 없음 → BLOCK_RULES 와 상관없다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import type { BlockState, PlaceEvent } from './engine.ts';
import { SHAPES } from './shapes.ts';

/** 미션 하나 깨면 · 3개 다 깨면 더 (시아코인) */
export const MISSION_REWARD = 10;
export const MISSION_BONUS = 20;

/** 판 통계 키. 하루 합계로 더하는 것 + 하루 중 가장 큰 값을 남기는 것(MAX_STATS) */
export const STAT_KEYS = ['runs', 'lines', 'cells', 'multi2', 'multi3', 'sq3', 'perfects', 'score', 'maxCombo', 'runLines'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export const MAX_STATS: readonly StatKey[] = ['score', 'maxCombo', 'runLines'];
export type MissionStats = Record<StatKey, number>;

/** 0 쉬움 · 1 보통 · 2 어려움 */
export type Tier = 0 | 1 | 2;
export interface Mission { id: string; tier: Tier; stat: StatKey; need: number }

/** 미션 표 [id, 단계, 통계, 목표]. 단계마다 이 순서에서 고른다 */
export const MISSION_POOL: readonly Mission[] = ([
  ['runs3', 0, 'runs', 3],
  ['lines20', 0, 'lines', 20],
  ['score2k', 0, 'score', 2000],
  ['cells200', 0, 'cells', 200],
  ['multi2x2', 0, 'multi2', 2],
  ['score6k', 1, 'score', 6000],
  ['lines60', 1, 'lines', 60],
  ['combo6', 1, 'maxCombo', 6],
  ['multi2x8', 1, 'multi2', 8],
  ['sq3x5', 1, 'sq3', 5],
  ['score15k', 2, 'score', 15000],
  ['multi3x3', 2, 'multi3', 3],
  ['perfect1', 2, 'perfects', 1],
  ['combo12', 2, 'maxCombo', 12],
  ['runLines40', 2, 'runLines', 40],
] as const).map(([id, tier, stat, need]) => ({ id, tier, stat, need }));

export const TIER_NAMES = ['쉬움', '보통', '어려움'] as const;

const fmt = (n: number) => n.toLocaleString('ko-KR');
/** 화면 글 */
export function missionText(m: Pick<Mission, 'stat' | 'need'>): string {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `판 ${fmt(n)}번 끝내기`;
    case 'lines': return `줄 ${fmt(n)}개 지우기`;
    case 'cells': return `블록 ${fmt(n)}칸 놓기`;
    case 'multi2': return `한 번에 2줄 이상 ${fmt(n)}번 지우기`;
    case 'multi3': return `한 번에 3줄 이상 ${fmt(n)}번 지우기`;
    case 'sq3': return `3×3 네모 조각 ${fmt(n)}개 놓기`;
    case 'perfects': return `판 비우기 ${fmt(n)}번`;
    case 'score': return `한 판 ${fmt(n)}점`;
    case 'maxCombo': return `${fmt(n)} 콤보 만들기`;
    case 'runLines': return `한 판에 줄 ${fmt(n)}개 지우기`;
  }
}

/** FNV-1a 32비트 (ASCII 글자) — SQL _block_fnv 와 같다 */
export function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) & 0xff; h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/** 그날('YYYY-MM-DD')의 미션 3개 (쉬움 · 보통 · 어려움) */
export function missionsOf(day: string): Mission[] {
  return ([0, 1, 2] as Tier[]).map(t => {
    const list = MISSION_POOL.filter(m => m.tier === t);
    return list[fnv(`block-mission:${day}:${t}`) % list.length];
  });
}

export const emptyStats = (): MissionStats => Object.fromEntries(STAT_KEYS.map(k => [k, 0])) as MissionStats;

const SQ3 = SHAPES.findIndex(s => s.id === 'sq3');

/** 놓기 한 번을 판 통계에 더한다 (판 중 화면 · 서버 다시 돌리기 모두) */
export function addPlace(s: MissionStats, ev: PlaceEvent): void {
  s.cells += ev.cells.length;
  const n = ev.rows.length + ev.cols.length;
  if (n >= 2) s.multi2++;
  if (n >= 3) s.multi3++;
  if (ev.shape === SQ3) s.sq3++;
  if (ev.perfect) s.perfects++;
}

/** 판 상태에서 오는 값 (점수 · 줄 · 콤보). over = 끝난 판이면 runs 1 */
export function withState(s: MissionStats, st: Pick<BlockState, 'score' | 'lines' | 'maxCombo' | 'over'>): MissionStats {
  return { ...s, score: st.score, lines: st.lines, runLines: st.lines, maxCombo: st.maxCombo, runs: st.over ? 1 : 0 };
}

/** 그날 통계 + 판 통계 */
export function mergeStats(day: Partial<MissionStats>, run: Partial<MissionStats>): MissionStats {
  const out = emptyStats();
  for (const k of STAT_KEYS) {
    const a = Math.max(0, Math.floor(Number(day[k]) || 0)), b = Math.max(0, Math.floor(Number(run[k]) || 0));
    out[k] = MAX_STATS.includes(k) ? Math.max(a, b) : a + b;
  }
  return out;
}

/** SQL _block_mission_const() 와 같아야 하는 값 */
export const missionConst = () => ({
  reward: MISSION_REWARD,
  bonus: MISSION_BONUS,
  stats: [...STAT_KEYS],
  max: [...MAX_STATS],
  pool: MISSION_POOL.map(m => [m.id, m.tier, m.stat, m.need]),
});
