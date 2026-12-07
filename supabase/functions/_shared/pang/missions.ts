/**
 * 시아팡팡 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('pang')).
 * 판 통계: 판 수 · 깬 판 · 별 · 별 3개 · 새로 깬 스테이지는 SQL(pang_finish_verified)이 자기 값으로 정하고,
 *   강화 정령 · 정령왕 구슬 · 장애물 · 콤보는 pang-finish 가 다시 돌리며 센 값(verify.ts VerifiedRun.stats)을 쓴다.
 * 판 중 셈(playStats)은 목표 달성 전 놀이(G.state 'play')만 — 보너스 타임은 빼고 센다. 점수 · 규칙에는 영향 없음 → PANG_RULES 와 상관없다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import type { ClearEvent, Game } from './engine.ts';

/** runs 끝낸 판 · clears 깬 판 · stars 깬 판의 별 합 · star3 별 3개로 깬 판 · fresh 처음 깬 스테이지 ·
 *  specials 강화 정령 만들기 · orbs 정령왕 구슬 만들기 · breaks 장애물 부수기 · combo 한 판 가장 긴 콤보 */
export const STAT_KEYS = ['runs', 'clears', 'stars', 'star3', 'fresh', 'specials', 'orbs', 'breaks', 'combo'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

export const MISSIONS = makeTable<StatKey>('pang', STAT_KEYS, ['combo'], [
  ['runs3', 0, 'runs', 3],
  ['clears3', 0, 'clears', 3],
  ['stars6', 0, 'stars', 6],
  ['specials10', 0, 'specials', 10],
  ['breaks30', 0, 'breaks', 30],
  ['clears6', 1, 'clears', 6],
  ['star3x3', 1, 'star3', 3],
  ['combo6', 1, 'combo', 6],
  ['orbs1', 1, 'orbs', 1],
  ['specials25', 1, 'specials', 25],
  ['clears12', 2, 'clears', 12],
  ['star3x7', 2, 'star3', 7],
  ['combo9', 2, 'combo', 9],
  ['fresh4', 2, 'fresh', 4],
  ['orbs4', 2, 'orbs', 4],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `판 ${fmt(n)}번 하기`;
    case 'clears': return `스테이지 ${fmt(n)}번 깨기`;
    case 'stars': return `별 ${fmt(n)}개 모으기`;
    case 'star3': return `별 3개로 ${fmt(n)}번 깨기`;
    case 'fresh': return `새 스테이지 ${fmt(n)}개 깨기`;
    case 'specials': return `강화 정령 ${fmt(n)}개 만들기`;
    case 'orbs': return `정령왕 구슬 ${fmt(n)}개 만들기`;
    case 'breaks': return `장애물 ${fmt(n)}번 부수기`;
    case 'combo': return `${fmt(n)} 콤보 만들기`;
  }
});

/** 다시 돌리며 세는 값 */
export interface PlayStats { specials: number; orbs: number; breaks: number; combo: number }
export const emptyPlay = (): PlayStats => ({ specials: 0, orbs: 0, breaks: 0, combo: 0 });

/** 터뜨리기 한 번(stepClear 결과)을 더한다. 목표 달성 뒤 보너스 타임(G.state 'bonus')은 세지 않는다 */
export function addClear(s: PlayStats, ev: ClearEvent, G: Pick<Game, 'state'>): void {
  if (G.state !== 'play') return;
  s.specials += ev.created.length;
  s.orbs += ev.created.filter(c => c.sp === 'orb').length;
  s.breaks += ev.boxHits.length + ev.iceHits.length + ev.vines.length + (ev.locks?.length ?? 0) + (ev.fogs?.length ?? 0)
    + (ev.nuts?.length ?? 0) + (ev.bombs?.length ?? 0);
  s.combo = Math.max(s.combo, ev.combo);
}

/** 판 하나의 미션 통계. stars = 이 판 별 (지면 0), fresh = 처음 깬 스테이지인가 (SQL 과 같은 셈) */
export function runStats(p: PlayStats, r: { stars: number; fresh: boolean }, over = true): MissionStats {
  const won = r.stars > 0;
  return {
    runs: over ? 1 : 0, clears: won ? 1 : 0, stars: r.stars, star3: r.stars >= 3 ? 1 : 0, fresh: won && r.fresh ? 1 : 0,
    specials: p.specials, orbs: p.orbs, breaks: p.breaks, combo: p.combo,
  };
}
