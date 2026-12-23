/**
 * 맞추기: AI 끼리(내 편도 같은 방식의 봇) 수천 판을 돌려 유닛별 승률 · 판 길이 · ★4 빈도를 본다.
 *   node --experimental-strip-types scripts/sim.ts [판 수=3000]
 * 완료 기준 (PRD): 어떤 유닛도 승률 60% 를 넘지 않음 · ★4 가 서너 판에 한 번.
 */
import { UNIT, UNIT_IDS } from '../../../supabase/functions/_shared/hduel/data.ts';
import { botInputs, newMatch } from '../../../supabase/functions/_shared/hduel/match.ts';
import { Rng } from '../../../supabase/functions/_shared/hduel/rng.ts';

const N = Number(process.argv[2]) || 3000;
const win: Record<string, number> = {}; const games: Record<string, number> = {};
let star4 = 0; let rounds = 0; let me = 0; let draw = 0; let ticks = 0; let battles = 0;
for (let i = 0; i < N; i++) {
  const seed = (i * 2654435761) >>> 0;
  const r = new Rng(seed ^ 0xabcdef);
  const a = r.shuffle(UNIT_IDS).slice(0, 5);
  const b = r.shuffle(UNIT_IDS).slice(0, 5);
  const m = newMatch(seed, a, b, 'saved');
  for (let g = 0; g < 40 && m.phase !== 'over'; g++) botInputs(m, r);
  rounds += m.round; star4 += m.stats.star4 > 0 ? 1 : 0;
  if (m.winner === 0) me++; else if (m.winner === -1) draw++;
  for (const u of a) { games[u] = (games[u] ?? 0) + 1; if (m.winner === 0) win[u] = (win[u] ?? 0) + 1; }
  for (const u of b) { games[u] = (games[u] ?? 0) + 1; if (m.winner === 1) win[u] = (win[u] ?? 0) + 1; }
  void ticks; void battles;
}
console.log(`판 ${N} · 내 편 승률 ${(me / N * 100).toFixed(1)}% · 비김 ${(draw / N * 100).toFixed(1)}% · 평균 라운드 ${(rounds / N).toFixed(2)} · ★4 나온 판 ${(star4 / N * 100).toFixed(1)}%`);
for (const u of UNIT_IDS.slice().sort((x, y) => (win[y] ?? 0) / games[y] - (win[x] ?? 0) / games[x]))
  console.log(`${((win[u] ?? 0) / games[u] * 100).toFixed(1).padStart(5)}%  ${UNIT[u].name} (${UNIT[u].role})`);
