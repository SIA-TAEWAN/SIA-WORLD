/**
 * 밸런스 확인: 권장 레벨의 평범한 팀(기사 3 + 몬스터 1, 장비 없음)이 자동 전투로 스테이지 · 탑 · 던전을 얼마나 깨는지.
 *   node --experimental-strip-types scripts/sim.ts [판 수]
 */
import { autoPlay } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { K, STAGES, dgFight, dgLevel, stageFight, stageLevel, stageName, towerFight, towerLevel, type Fight, type Spec } from '../../../supabase/functions/_shared/hsummon/data.ts';

const N = Number(process.argv[2]) || 40;
const stOf = (lv: number): number => (lv > 60 ? 4 : lv > 40 ? 3 : lv > 20 ? 2 : 1);
function team(lv: number, under = 0): Spec[] {
  const l = Math.max(1, Math.min(80, lv - under));
  const st = stOf(l);
  return [{ c: 'k_earth', st, lv: l }, { c: 'k_fire', st, lv: l }, { c: 'k_water', st, lv: l }, { c: 'm_imp', st: Math.min(st, 3), lv: l }];
}
function run(f: Fight, my: Spec[]): string {
  let win = 0, rounds = 0, stars = 0;
  for (let i = 0; i < N; i++) {
    const r = autoPlay(my, f.waves, 1000 + i * 7919, { rule: f.rule }).result;
    if (r.win) { win++; rounds += r.rounds; stars += 1 + (r.deaths === 0 ? 1 : 0) + (r.rounds <= K.fastRounds ? 1 : 0); }
  }
  return String(Math.round((win * 100) / N)).padStart(3) + '%  턴 ' + (win ? (rounds / win).toFixed(1) : '-').padStart(5) + '  별 ' + (win ? (stars / win).toFixed(1) : '-');
}
console.log('스테이지 (권장 레벨 / 5레벨 낮게)');
for (let id = 0; id < STAGES; id++) {
  if (![0, 2, 4, 7, 9].includes(id % 10)) continue;
  const lv = stageLevel(id);
  console.log(stageName(id).padEnd(5), 'Lv' + String(lv).padStart(2), run(stageFight(id), team(lv)), ' |', run(stageFight(id), team(lv, 5)));
}
console.log('탑 (층 레벨의 팀, 80레벨 상한)');
for (const f of [1, 5, 10, 15, 20, 25, 30, 32, 35, 40, 50]) console.log(String(f).padStart(3) + '층', 'Lv' + towerLevel(f), run(towerFight(f), team(towerLevel(f))));
console.log('일일 던전');
for (const t of [1, 3, 5, 8, 10]) console.log('단계 ' + t, 'Lv' + dgLevel(t), [0, 1, 2].map((k) => run(dgFight(k, t), team(dgLevel(t)))).join(' | '));
