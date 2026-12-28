/**
 * 아레나 밸런스 확인: 연습 상대끼리 (같은 점수 · 80점 위 · 80점 아래) 자동 전투로 붙였을 때 공격 쪽 승률과 걸린 턴, 공격 배율(AR.atk)별로.
 *   node --experimental-strip-types scripts/arena-sim.ts [판 수]
 */
import { autoPlay } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import type { Spec } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { AR, botLevel, botTeam, refPower } from '../../../supabase/functions/_shared/hsummon/arena.ts';

const N = Number(process.argv[2]) || 60;
const side = (t: Spec[], hp: number, foe: boolean): Spec[] => t.map((x) => ({ ...x, atkM: hp, ...(foe ? { pas: true } : {}) }));
function run(my: number, opp: number, hp: number): string {
  let win = 0, rounds = 0, time = 0;
  for (let i = 0; i < N; i++) {
    const r = autoPlay(side(botTeam(1000 + i, my), hp, false), [side(botTeam(5000 + i * 3, opp), hp, true)], 77 + i * 7919, { duel: true }).result;
    if (r.win) win++; else if (r.rounds >= 30) time++;
    rounds += r.rounds;
  }
  return `${String(Math.round((win * 100) / N)).padStart(3)}% 턴 ${(rounds / N).toFixed(1).padStart(4)} 시간패 ${String(Math.round((time * 100) / N)).padStart(2)}%`;
}
for (const hp of [100, 150, AR.atk, 350]) {
  console.log(`\n공격 ×${hp / 100}   (공격 쪽 승률 · 평균 턴 · 30턴 넘겨 진 비율)   같은 점수 | 상대 +50 | 상대 −50`);
  for (const r of [900, 1000, 1100, 1300, 1500, 1700, 1900, 2100]) console.log(String(r).padStart(5), 'Lv' + String(botLevel(r)).padStart(2), '전투력', String(refPower(r)).padStart(6), ' ', run(r, r, hp), '|', run(r, r + 50, hp), '|', run(r, r - 50, hp));
}
