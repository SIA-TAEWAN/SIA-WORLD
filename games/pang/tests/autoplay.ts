/**
 * 시험용 자동 플레이: 화면처럼 판을 끝까지 두고 기록(성공한 바꾸기)을 남긴다.
 * 판의 무작위(G.R)는 건드리지 않는다 — 수 고르기는 hint(무작위 없음) 또는 따로 둔 pick 무작위로.
 */
import * as E from '../../../supabase/functions/_shared/pang/engine.ts';
import { runUntilInput } from '../../../supabase/functions/_shared/pang/verify.ts';

export interface Played { log: number[][]; won: boolean; score: number; stars: number }

/** randomness = 0 이면 늘 가장 좋은 수, 1 이면 늘 아무 수 */
export function autoplay(L: E.Level, seed: number, randomness = 0, pickSeed = 1): Played {
  const pick = E.rng(pickSeed);
  const G = E.createGame(L, seed);
  const log: number[][] = [];
  let stop = runUntilInput(G);
  while (stop === 'idle') {
    let move: [E.Pos, E.Pos] | null = null;
    if (pick() < randomness) {
      const cand: [E.Pos, E.Pos][] = [];
      for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) for (const [dr, dc] of [[0, 1], [1, 0]]) cand.push([[r, c], [r + dr, c + dc]]);
      while (cand.length && !move) {
        const m = cand.splice(Math.floor(pick() * cand.length), 1)[0];
        if (E.canSwap(G, m[0], m[1]) && E.swap(G, m[0], m[1]).ok) move = m;
      }
    } else {
      const m = E.hint(G);
      if (m && E.swap(G, m[0], m[1]).ok) move = m;
    }
    if (!move) throw new Error('no move');
    log.push([move[0][0], move[0][1], move[1][0], move[1][1]]);
    stop = runUntilInput(G);
  }
  const won = stop === 'done';
  return { log, won, score: G.score, stars: won ? E.stars(G) || 1 : 0 };
}
