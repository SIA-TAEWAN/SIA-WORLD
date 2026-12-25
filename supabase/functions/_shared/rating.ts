/**
 * 빠른 대전 실력 점수 — 시아벽바둑 · 시아대전 · 시아탱크가 같이 쓴다.
 * (시아공성전 · 시아피구는 예전부터 자기 표가 있다. 등급 이름 · 기준은 공성전과 같게 맞췄다.)
 *
 * 점수를 바꾸는 것은 SQL 뿐이다: _rating_const · _rating_gain · _rating_tier (…_wall_quick.sql).
 * 여기는 화면에 보이는 값(등급 이름) · 짝 고르기(기다린 시간에 따라 넓어지는 점수 차) · 테스트 모드의 흉내만 한다.
 * 숫자를 바꾸면 새 마이그레이션으로 _rating_const · _rating_gain 도 같이 바꾼다 (games/wall/scripts/pg-check.ts 가 두 쪽을 견준다).
 * 짝 고르기 숫자(PAIR_WINDOW · PAIR_WIDEN_MS)는 SQL _quick_const 에도 있다 (…_war_quick.sql — games/war/scripts/pg-check.ts 가 견준다).
 */

/** 처음 점수 */
export const RATING_START = 1000;
/** 한 판에 움직이는 가장 큰 점수 (실력이 같으면 절반) */
export const RATING_K = 32;
/** 같은 두 사람의 빠른 대전은 하루(한국 시간) 이만큼까지만 점수에 들어간다 (둘이 짜고 점수를 주고받지 못하게) */
export const RATED_PAIR_DAY = 10;

export interface Tier {
  id: string;
  name: string;
  /** 이 점수부터 (맨 아래 등급은 null) */
  min: number | null;
}
export const RATING_TIERS: Tier[] = [
  { id: 'wood', name: '나무', min: null },
  { id: 'stone', name: '돌', min: 900 },
  { id: 'bronze', name: '청동', min: 1000 },
  { id: 'silver', name: '은', min: 1100 },
  { id: 'gold', name: '금', min: 1200 },
  { id: 'jade', name: '옥', min: 1300 },
  { id: 'dragon', name: '용', min: 1450 },
];
/** 등급 그림 글자 (화면용) */
export const TIER_ICON: Record<string, string> = { wood: '🪵', stone: '🪨', bronze: '🥉', silver: '🥈', gold: '🥇', jade: '💎', dragon: '🐉' };

const int = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);

/** 점수의 등급 (숫자가 아니면 처음 점수로 본다) */
export function tierOf(rating: unknown): Tier {
  const r = int(rating, RATING_START);
  let out = RATING_TIERS[0];
  for (const t of RATING_TIERS) if (t.min !== null && r >= t.min) out = t;
  return out;
}
/** 등급 글자 한 줄: '🥉 청동 1016' */
export const tierText = (rating: unknown) => {
  const t = tierOf(rating);
  return `${TIER_ICON[t.id] ?? ''} ${t.name} ${int(rating, RATING_START)}`.trim();
};

/**
 * 이긴 사람이 얻는 점수 (진 사람은 그만큼 잃는다, 0점 아래로는 안 내려간다). 무승부는 점수가 없다.
 * SQL _rating_gain 과 같은 식: 1 이상, K × (1 − 내가 이길 것으로 본 비율).
 */
export function ratingGain(winner: number, loser: number): number {
  const expect = 1 / (1 + Math.pow(10, (loser - winner) / 400));
  return Math.max(1, Math.round(RATING_K * (1 - expect)));
}
/** 한 판 뒤의 두 점수: [이긴 사람, 진 사람] */
export function ratedAfter(winner: number, loser: number): [number, number] {
  const g = ratingGain(winner, loser);
  return [winner + g, Math.max(0, loser - g)];
}

/** 기다린 시간에 따라 넓어지는 점수 차: 처음 150 → 30초 뒤 400 → 50초 뒤 누구나 */
export const PAIR_WINDOW = [150, 400, Infinity];
export const PAIR_WIDEN_MS = [30_000, 50_000];
/** 넓히기 단계 0 · 1 · 2 */
export const pairStage = (waitedMs: number) => (waitedMs >= PAIR_WIDEN_MS[1] ? 2 : waitedMs >= PAIR_WIDEN_MS[0] ? 1 : 0);
/** 그만큼 기다린 사람이 받아들이는 점수 차 */
export const pairWindow = (waitedMs: number) => PAIR_WINDOW[pairStage(waitedMs)];
/** 두 사람이 짝이 될 수 있나: 둘 중 더 오래 기다린 쪽의 점수 차를 쓴다 */
export function pairFits(ratingA: number, waitedA: number, ratingB: number, waitedB: number): boolean {
  return Math.abs(int(ratingA, RATING_START) - int(ratingB, RATING_START)) <= Math.max(pairWindow(waitedA), pairWindow(waitedB));
}
