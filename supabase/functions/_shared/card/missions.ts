/**
 * 시아카드배틀 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('card')).
 * 판 통계는 card-finish 가 다시 돌리며 센다 (verify.ts → countRun). 규칙 결과에는 영향 없음 → RULES_VERSION 과 상관없다.
 *
 * 카드배틀은 한 판을 막마다 여러 번 올린다: 통계는 '기록한 곳까지의 판 전체' 누계(MissionStats)이고,
 * SQL card_finish_verified 가 지난번 누계(card_runs.mission_stats)를 빼서 늘어난 만큼만 _mission_add 에 넘긴다 (max 통계는 그대로).
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import type { RunState, SimEvent } from './state.ts';

/**
 * 판 통계 키: runs 끝낸 판 · floors 지도 칸 오르기 · wins 이긴 전투(정예 · 보스 포함) · elites 정예 · bosses 보스 ·
 * kills 쓰러뜨린 요괴 · cards 쓴 카드 · damage 요괴에게 준 피해 합 · turn 한 턴에 준 피해(가장 큰 것)
 */
export const STAT_KEYS = ['runs', 'floors', 'wins', 'elites', 'bosses', 'kills', 'cards', 'damage', 'turn'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 목표: 쉬움 ≈ 한 판 (일찍 쓰러져도) · 보통 ≈ 잘한 한 판 · 어려움 ≈ 두세 판 (봇 측정: 간단한 봇 한 판 중앙값 13칸 · 전투 7 · 카드 112 · 피해 611 ·
// 한 턴 40, 사람 닮은 봇 30칸 · 전투 14 · 정예 1 · 보스 2 · 요괴 23 · 피해 1690 · 한 턴 98)

export const MISSIONS = makeTable<StatKey>('card', STAT_KEYS, ['turn'], [
  ['runs1', 0, 'runs', 1],
  ['floors10', 0, 'floors', 10],
  ['wins5', 0, 'wins', 5],
  ['cards60', 0, 'cards', 60],
  ['damage400', 0, 'damage', 400],
  ['floors25', 1, 'floors', 25],
  ['elites2', 1, 'elites', 2],
  ['bosses1', 1, 'bosses', 1],
  ['kills20', 1, 'kills', 20],
  ['turn50', 1, 'turn', 50],
  ['floors60', 2, 'floors', 60],
  ['elites4', 2, 'elites', 4],
  ['bosses3', 2, 'bosses', 3],
  ['damage3000', 2, 'damage', 3000],
  ['turn100', 2, 'turn', 100],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'runs': return `판 ${fmt(n)}번 끝내기`;
    case 'floors': return `지도 ${fmt(n)}칸 오르기`;
    case 'wins': return `전투 ${fmt(n)}번 이기기`;
    case 'elites': return `정예 요괴 ${fmt(n)}번 이기기`;
    case 'bosses': return `보스 ${fmt(n)}번 쓰러뜨리기`;
    case 'kills': return `요괴 ${fmt(n)}마리 쓰러뜨리기`;
    case 'cards': return `카드 ${fmt(n)}장 쓰기`;
    case 'damage': return `피해 ${fmt(n)} 주기`;
    case 'turn': return `한 턴에 피해 ${fmt(n)} 주기`;
  }
});

export function emptyRunStats(): MissionStats {
  return { runs: 0, floors: 0, wins: 0, elites: 0, bosses: 0, kills: 0, cards: 0, damage: 0, turn: 0 };
}

/**
 * 판 통계를 세는 것: 받아들인 입력 하나마다 add(입력, 그 사건들)를 부르고, 마지막에 of(판 상태).
 * 판 상태에서 오는 값(칸 · 전투 · 정예 · 보스 · 판 끝)은 run.stats 그대로, 사건에서 오는 값(카드 · 피해 · 쓰러뜨림)은 여기서 센다.
 */
export function createCounter(start?: MissionStats) {
  const s = { ...emptyRunStats(), ...start };
  /** 이번 영웅 턴에 준 피해 */
  let turnDmg = 0;
  return {
    add(input: { t: string }, ev: readonly SimEvent[]) {
      if (input.t === 'play') s.cards++;
      for (const e of ev) {
        if (e.e === 'turn' && e.who === 'hero') turnDmg = 0;
        else if (e.e === 'hit' && typeof e.to === 'number' && e.n > 0) {
          s.damage += e.n;
          turnDmg += e.n;
          if (turnDmg > s.turn) s.turn = turnDmg;
        } else if (e.e === 'die') s.kills++;
      }
    },
    /** 판 통계 (지금까지) */
    of(run: Pick<RunState, 'stats' | 'phase'>): MissionStats {
      return withRun(s, run);
    },
  };
}

/** 판 상태에서 오는 값 */
export function withRun(s: MissionStats, run: Pick<RunState, 'stats' | 'phase'>): MissionStats {
  const over = run.phase === 'dead' || run.phase === 'won';
  return {
    ...s,
    floors: run.stats.floors,
    wins: run.stats.battles + run.stats.bosses,
    elites: run.stats.elites,
    bosses: run.stats.bosses,
    runs: over ? 1 : 0,
  };
}

/** 늘어난 만큼: 합 통계는 now - sent, max 통계는 now 그대로 (SQL card_finish_verified 의 셈과 같다) */
export function since(now: MissionStats, sent: MissionStats | null | undefined): MissionStats {
  const out = emptyRunStats();
  for (const k of STAT_KEYS) out[k] = MISSIONS.max.includes(k) ? now[k] : Math.max(0, now[k] - (sent?.[k] ?? 0));
  return out;
}
