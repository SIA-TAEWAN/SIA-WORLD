/**
 * E2E 가 두는 판(tests/e2eSeeds.ts)을 규칙만으로 둔다 — 그 값이 아직 맞는지 보는 시험(e2eSeeds.test.ts)과 새로 고르는 도구(tools/e2e-seeds.ts)가 쓴다.
 * 판 설정은 빠른 대전 그대로다 (서버 start_game: 아이템 없이 · 랜덤 맵 · 일반 모드 · 바람 보통).
 */
import { Match } from '../src/game/match';
import { replayRoom, roomMap, roomOptions, roomSetups, type SeatIn, type TurnLog } from '../src/game/replay';

export interface Played {
  /** 판이 끝난 턴 (끝나지 않았으면 0) */
  turns: number;
  /** 마지막 턴을 둔 사람이 졌나 */
  lastLost: boolean;
  /** 마지막 턴에 걸은 걸음 */
  steps: number;
}

export interface Play {
  seed: number;
  /** 두 사람의 탱크 */
  tank: string;
  /** 먼저 앉은 사람의 팀. 앉는 순서(차례를 정한다)와 팀(자리를 정한다)은 따로 정해져서, 같은 씨앗이라도 판이 둘이다 */
  firstTeam: 0 | 1;
  /** 번갈아 이만큼 쏘고 (처음 각도 그대로 1번 무기 · 힘 power) */
  shots: number;
  power: number;
  /** 그다음 차례인 사람이 이쪽으로 끝까지 걷는다 */
  dir: 1 | -1;
}

export function play(p: Play): Played {
  const players = [p.firstTeam, 1 - p.firstTeam].map((team, i) => ({ id: `p${i}`, name: 'x', tank: p.tank, team, items: [] })) as unknown as SeatIn[];
  const map = roomMap('random', p.seed);
  const m = new Match(roomSetups(players, p.seed, 'random'), map, p.seed, roomOptions('normal', 'normal', map));
  const log: TurnLog[] = [];
  let steps = 0;
  while (!m.over && log.length <= p.shots) {
    m.startTurn();
    if (m.over) break;
    const t = m.cur;
    const shoot = log.length < p.shots;
    if (!shoot) while (t.alive && m.moveStep(p.dir)) steps++;
    const input = shoot ? { angle: t.angle, facing: t.facing, power: p.power, weapon: 0 as const, itemSlot: null } : null;
    log.push({ turn: m.turn, runs: steps ? [steps * p.dir] : [], input, facing: t.facing, used: [], usedAt: [] });
    if (input) m.fire(input);
    else if (t.alive) m.skipTurn();
    else m.checkWinner();
  }
  if (!m.over) return { turns: 0, lastLost: false, steps };
  // 서버(tank-finish)가 다시 돌린 결과도 같다
  const v = replayRoom({ seed: p.seed, map: 'random', mode: 'normal', wind: 'normal', players }, log);
  if (v.winner !== m.winner) throw new Error(`다시 돌린 결과가 다르다: ${v.winner} ≠ ${m.winner}`);
  return { turns: log.length, lastLost: m.winner === 1 - m.cur.team, steps };
}

/** E2E 가 두는 네 판 (한 번씩 쏘고 걷는다 · 첫 턴에 걷는다 × 앉는 순서 둘) 모두 걷는 사람이 그 턴에 떨어져 지는가 */
export const fits = (seed: number, tank: string, power: number, dir: 1 | -1): boolean =>
  [0, 2].every((shots) =>
    ([0, 1] as const).every((firstTeam) => {
      const r = play({ seed, tank, firstTeam, shots, power, dir });
      // 시작하자마자 떨어지지 않고, 한 턴의 이동 거리 안에 넉넉히 떨어진다
      return r.turns === shots + 1 && r.lastLost && r.steps >= 10 && r.steps <= 90;
    }),
  );
