/**
 * 시아벽바둑 하루 미션 표 (틀은 ../missions.ts, SQL 은 _mission_const('wall')).
 * 판 통계는 서버가 둔 판(wall_games.state — 수마다 서버 규칙이 확인한 판)으로 만든다 (gameStats). server.ts 가 기록(wall_record)을 부를 때
 * 끝까지 남은 사람마다 통계를 넘기고, SQL wall_record 가 기록하는 판(20초 넘김 · 무승부 아님 · AI 쉬움 아님 · AI 하루 30판 안)에서
 * 해피코인을 받는 사람(나가거나 시간을 3번 넘겨 진 사람 빼고)에게만 _mission_add('wall') 한다.
 * Deno 규칙: 상대 경로 + .ts 확장자.
 */
import { makeTable } from '../missions.ts';
import type { Seat, State } from './rules.ts';

/**
 * games 끝낸 판 · wins 이긴 판 · cells 차지한 칸 합 · walls 세운 벽 · breaks 벽 부수기 ·
 * hard 어려움 AI 이긴 판 · best 한 판에 차지한 칸 (가장 큰 것)
 */
export const STAT_KEYS = ['games', 'wins', 'cells', 'walls', 'breaks', 'hard', 'best'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type MissionStats = Record<StatKey, number>;

const fmt = (n: number) => n.toLocaleString('ko-KR');

// 7×7 = 49칸. 한 판에 한 사람이 세우는 벽 ≈ 10~15, 이긴 사람이 차지하는 칸 ≈ 25 안팎
export const MISSIONS = makeTable<StatKey>('wall', STAT_KEYS, ['best'], [
  ['games2', 0, 'games', 2],
  ['wins1', 0, 'wins', 1],
  ['cells30', 0, 'cells', 30],
  ['walls20', 0, 'walls', 20],
  ['breaks1', 0, 'breaks', 1],
  ['games5', 1, 'games', 5],
  ['wins3', 1, 'wins', 3],
  ['cells80', 1, 'cells', 80],
  ['walls50', 1, 'walls', 50],
  ['best25', 1, 'best', 25],
  ['games10', 2, 'games', 10],
  ['wins6', 2, 'wins', 6],
  ['cells180', 2, 'cells', 180],
  ['best30', 2, 'best', 30],
  ['hard2', 2, 'hard', 2],
], m => {
  const n = m.need;
  switch (m.stat) {
    case 'games': return `판 ${fmt(n)}번 끝내기`;
    case 'wins': return `${fmt(n)}번 이기기`;
    case 'cells': return `땅 ${fmt(n)}칸 차지하기`;
    case 'walls': return `벽 ${fmt(n)}개 세우기`;
    case 'breaks': return `벽 부수기 ${fmt(n)}번`;
    case 'hard': return `어려움 AI ${fmt(n)}번 이기기`;
    case 'best': return `한 판에 땅 ${fmt(n)}칸 차지하기`;
  }
});

/** 끝난 판에서 한 자리의 미션 통계 (서버 · 테스트 모드 같은 셈). 끝나지 않은 판은 null */
export function gameStats(g: { kind: 'pvp' | 'ai'; level: string | null; state: State | null }, seat: Seat): MissionStats | null {
  const s = g.state;
  const res = s?.result;
  if (!s || s.phase !== 'end' || !res) return null;
  const win = res.winner === seat;
  let walls = 0;
  let breaks = 0;
  for (const p of s.log) {
    if (p.s !== seat) continue;
    const m = p.m.k === 'timeout' ? p.auto : p.m;
    if (m?.k !== 'move') continue;
    walls++;
    if (typeof m.b === 'number') breaks++;
  }
  const cells = Math.max(0, Math.floor(Number(res.score?.[seat]) || 0));
  return { games: 1, wins: win ? 1 : 0, cells, walls, breaks, hard: win && g.kind === 'ai' && g.level === 'hard' ? 1 : 0, best: cells };
}

/**
 * 기록할 때 넘길 통계: { 사람 id: 통계 }. 끝까지 남은 사람만 (나가거나 시간을 3번 넘겨 진 사람 · AI 자리 빼고).
 * SQL wall_record 가 기록 조건(짧은 판 · 무승부 · AI 쉬움 · 하루 30판)을 다시 본다.
 */
export function recordStats(g: { kind: 'pvp' | 'ai'; level: string | null; host: string; guest: string | null; state: State | null }): Record<string, MissionStats> {
  const out: Record<string, MissionStats> = {};
  const res = g.state?.result;
  if (!res) return out;
  const users = g.kind === 'ai' ? [g.host] : [g.host, g.guest];
  users.forEach((u, i) => {
    if (!u) return;
    const seat = i as Seat;
    if ((res.reason === 'leave' || res.reason === 'timeout') && res.winner !== seat) return;
    const st = gameStats(g, seat);
    if (st) out[u] = st;
  });
  return out;
}
