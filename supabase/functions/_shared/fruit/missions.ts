/**
 * 시아과일 하루 미션 + 수박 팡 보너스 (화면 · 테스트 모드 · SQL 이 같은 표를 쓴다). 틀은 시아블록 하루 미션(_shared/block/missions.ts)과 같다.
 * 매일(한국 날짜) 쉬움 · 보통 · 어려움에서 하나씩, 'fruit-mission:<날짜>:<단계>' 의 FNV-1a 로 고른다 → 모든 기기 · 서버가 같은 3개.
 * SQL(_fruit_mission_const · _fruit_missions_of, 20261207055342_fruit_melon_missions.sql)에 같은 표와 같은 고르기가 있다 — 바꾸면 둘 다
 *   (games/fruit/tests/missions.test.ts · scripts/pg-check.ts 가 확인).
 * 물리는 서버가 다시 돌리지 않으므로 진행도는 상식 검사(verify.ts)를 통과한 판의 결과(점수 · 합친 횟수 · 최대 연쇄 · 최고 과일 · 수박 팡)로만 센다.
 * 규칙(점수 · 과일 순서)에는 영향 없음 → FRUIT_RULES 와 상관없다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { FRUITS, TOP } from './config.ts';

/** 미션 하나 깨면 · 3개 다 깨면 더 (시아코인) */
export const MISSION_REWARD = 10;
export const MISSION_BONUS = 20;
/** 수박 팡(수박 + 수박) 한 번에 시아코인 · 하루(한국 날짜)에 이만큼까지 */
export const MELON_COIN = 10;
export const MELON_MAX = 3;

/** 판 통계 키. 하루 합계로 더하는 것 + 하루 중 가장 큰 값을 남기는 것(MAX_STATS) */
export const STAT_KEYS = ['runs', 'total', 'merges', 'melons', 'score', 'runMerges', 'maxChain', 'top'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export const MAX_STATS: readonly StatKey[] = ['score', 'runMerges', 'maxChain', 'top'];
export type MissionStats = Record<StatKey, number>;

/** 0 쉬움 · 1 보통 · 2 어려움 */
export type Tier = 0 | 1 | 2;
export interface Mission { id: string; tier: Tier; stat: StatKey; need: number }

/**
 * 미션 표 [id, 단계, 통계, 목표]. 단계마다 이 순서에서 고른다.
 * 목표는 12-07 운영 기록(확인된 판 20개: 점수 중앙 ~3,700 · 90% ~4,700, 합치기 중앙 ~260, 최대 연쇄 중앙 7 · 90% 10, 최고 과일 중앙 파인애플 · 30% 수박)을 보고 정했다.
 */
export const MISSION_POOL: readonly Mission[] = ([
  ['runs2', 0, 'runs', 2],
  ['score2k', 0, 'score', 2000],
  ['merges150', 0, 'merges', 150],
  ['melon', 0, 'top', 9],
  ['chain5', 0, 'maxChain', 5],
  ['score3500', 1, 'score', 3500],
  ['total8k', 1, 'total', 4000], // 12-07 8,000 → 4,000 (id 는 그대로: 오늘 이미 깬 사람의 done 기록 키라 바꾸면 또 받는다)
  ['pineapple', 1, 'top', 10],
  ['chain8', 1, 'maxChain', 8],
  ['runMerges250', 1, 'runMerges', 250],
  ['watermelon', 2, 'top', 11],
  ['score4500', 2, 'score', 4500],
  ['total15k', 2, 'total', 15000],
  ['chain10', 2, 'maxChain', 10],
  ['pop1', 2, 'melons', 1],
] as const).map(([id, tier, stat, need]) => ({ id, tier, stat, need }));

export const TIER_NAMES = ['쉬움', '보통', '어려움'] as const;

const fmt = (n: number) => n.toLocaleString('ko-KR');
/** 과일 단계 이름 (0 = 없음) */
export const fruitName = (lv: number) => (lv >= 1 && lv <= TOP ? FRUITS[lv - 1].name : '없음');
/** 화면 글 */
export function missionText(m: Pick<Mission, 'stat' | 'need'>): string {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `판 ${fmt(n)}번 끝내기`;
    case 'total': return `하루 합계 ${fmt(n)}점`;
    case 'merges': return `과일 ${fmt(n)}번 합치기`;
    case 'melons': return `수박 팡 ${fmt(n)}번 (수박 + 수박)`;
    case 'score': return `한 판 ${fmt(n)}점`;
    case 'runMerges': return `한 판에 과일 ${fmt(n)}번 합치기`;
    case 'maxChain': return `${fmt(n)} 연쇄 만들기`;
    case 'top': return `${fruitName(n)} 만들기`;
  }
}
/** 진행 글 (과일 만들기는 지금까지 만든 과일 이름) */
export function progressText(m: Pick<Mission, 'stat' | 'need'>, have: number): string {
  if (m.stat === 'top') return `${fruitName(Math.min(have, m.need))} / ${fruitName(m.need)}`;
  return `${fmt(Math.min(have, m.need))} / ${fmt(m.need)}`;
}

/** FNV-1a 32비트 (ASCII 글자) — SQL _block_fnv 와 같다 (시아블록 것을 같이 쓴다) */
export function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) & 0xff; h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/** 그날('YYYY-MM-DD')의 미션 3개 (쉬움 · 보통 · 어려움) */
export function missionsOf(day: string): Mission[] {
  return ([0, 1, 2] as Tier[]).map(t => {
    const list = MISSION_POOL.filter(m => m.tier === t);
    return list[fnv(`fruit-mission:${day}:${t}`) % list.length];
  });
}

export const emptyStats = (): MissionStats => Object.fromEntries(STAT_KEYS.map(k => [k, 0])) as MissionStats;

/** 판 하나의 통계 (판 중 화면: over false · 서버/테스트 모드: 끝난 판 over true). SQL fruit_finish_verified 가 같은 값을 만든다 */
export function runStats(r: { score: number; merges: number; maxChain: number; topFruit: number; melons: number }, over: boolean): MissionStats {
  return {
    runs: over ? 1 : 0, total: r.score, merges: r.merges, melons: r.melons,
    score: r.score, runMerges: r.merges, maxChain: r.maxChain, top: r.topFruit,
  };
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

/** 이 판의 수박 팡 중 보너스를 받는 수 (오늘 이미 받은 수 paid) */
export const melonPay = (paid: number, pops: number) => Math.max(0, Math.min(pops, MELON_MAX - Math.max(0, paid)));

/** SQL _fruit_mission_const() 와 같아야 하는 값 */
export const missionConst = () => ({
  reward: MISSION_REWARD,
  bonus: MISSION_BONUS,
  melonCoin: MELON_COIN,
  melonMax: MELON_MAX,
  stats: [...STAT_KEYS],
  max: [...MAX_STATS],
  pool: MISSION_POOL.map(m => [m.id, m.tier, m.stat, m.need]),
});
