/**
 * 밸런스 확인: 권장 레벨의 평범한 팀(기사 3 + 몬스터 1, 그 레벨에 흔히 끼는 장비)이 자동 전투로 스테이지 · 탑 · 던전을 얼마나 깨는지.
 * 장비는 30일 플레이 시뮬레이션에서 그 레벨의 무과금 계정이 끼던 것에 맞췄다 (gearOf). 장비 없는 팀도 보려면 뒤에 nogear 를 붙인다.
 *   node --experimental-strip-types scripts/sim.ts [판 수] [nogear]
 */
import { autoPlay } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { K, STAGES, dgFight, dgLevel, stageFight, stageLevel, stageName, towerFight, towerLevel, type Fight, type Spec } from '../../../supabase/functions/_shared/hsummon/data.ts';

const N = Number(process.argv[2]) || 40;
const stOf = (lv: number): number => (lv > 60 ? 4 : lv > 40 ? 3 : lv > 20 ? 2 : 1);
const NOGEAR = process.argv.includes('nogear');
/** 그 레벨의 팀이 흔히 끼는 장비: 5레벨까지 없음 → 일반 세 칸 → 희귀 무기 + 일반 +2 → 희귀 세 칸 +3 (장비는 5스테이지를 깨면 열린다) */
const gearOf = (lv: number): [string, number][] => (NOGEAR || lv <= 5 ? [] : lv <= 30 ? [['w_c1', 0], ['a_c1', 0], ['x_c1', 0]] : lv <= 50 ? [['w_r1', 0], ['a_c1', 2], ['x_c1', 2]] : [['w_r1', 3], ['a_r1', 3], ['x_r1', 3]]);
function team(lv: number, under = 0): Spec[] {
  const l = Math.max(1, Math.min(K.lvCap[3], lv - under));
  const st = stOf(l);
  const gear = gearOf(l);
  return [{ c: 'k_earth', st, lv: l, gear }, { c: 'k_fire', st, lv: l, gear }, { c: 'k_water', st, lv: l, gear }, { c: 'm_imp', st: Math.min(st, 3), lv: l, gear }];
}
function run(f: Fight, my: Spec[]): string {
  let win = 0, rounds = 0, stars = 0;
  for (let i = 0; i < N; i++) {
    const r = autoPlay(my, f.waves, 1000 + i * 7919, { rule: f.rule }).result;
    if (r.win) { win++; rounds += r.rounds; stars += 1 + (r.deaths === 0 ? 1 : 0) + (r.rounds <= K.fastRounds ? 1 : 0); }
  }
  return String(Math.round((win * 100) / N)).padStart(3) + '%  턴 ' + (win ? (rounds / win).toFixed(1) : '-').padStart(5) + '  별 ' + (win ? (stars / win).toFixed(1) : '-');
}
console.log('스테이지 (권장 레벨 / 5레벨 낮게)' + (NOGEAR ? ' — 장비 없음' : ' — 레벨에 맞는 장비'));
for (let id = 0; id < STAGES; id++) {
  if (![0, 2, 4, 7, 9].includes(id % 10)) continue;
  const lv = stageLevel(id);
  console.log(stageName(id).padEnd(5), 'Lv' + String(lv).padStart(2), run(stageFight(id), team(lv)), ' |', run(stageFight(id), team(lv, 5)));
}
console.log('탑 (층 레벨의 팀, ' + K.lvCap[3] + '레벨 상한)');
for (const f of [1, 5, 10, 15, 20, 25, 30, 32, 35, 40, 50]) console.log(String(f).padStart(3) + '층', 'Lv' + towerLevel(f), run(towerFight(f), team(towerLevel(f))));
console.log('일일 던전');
for (const t of [1, 3, 5, 8, 10]) console.log('단계 ' + t, 'Lv' + dgLevel(t), [0, 1, 2].map((k) => run(dgFight(k, t), team(dgLevel(t)))).join(' | '));
