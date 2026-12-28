/**
 * 보스 기믹의 값: 같은 팀 · 같은 씨앗으로 (1) 기믹 없이 자동 (2) 기믹 있고 자동 (3) 기믹 있고 손 (scripts/hand.ts) 의 승률.
 * '자동으로 돌리면 지고 손으로 하면 이기는' 폭이 얼마나 되는지, 초반 지역이 막히지 않는지 본다. GM · GIMMICK · pick 의 숫자를 바꾸면 다시 돌린다.
 *   node --experimental-strip-types scripts/sim-gm.ts [판 수 = 60] [레벨 차 = 0 (권장 레벨에서 그만큼 낮게)]
 */
import { Battle } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { K, REGIONS, hardLevel, stageFight, stageLevel, stageName, towerBoss, towerFight, towerLevel, CHAR, type Fight, type Spec } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { handAi, playWith } from './hand.ts';

const N = Number(process.argv[2]) || 60;
const UNDER = Number(process.argv[3]) || 0;
const stOf = (lv: number): number => (lv > 60 ? 4 : lv > 40 ? 3 : lv > 20 ? 2 : 1);
const gearOf = (lv: number): [string, number][] => (lv <= 5 ? [] : lv <= 30 ? [['w_c1', 0], ['a_c1', 0], ['x_c1', 0]] : lv <= 50 ? [['w_r1', 0], ['a_c1', 2], ['x_c1', 2]] : [['w_r1', 3], ['a_r1', 3], ['x_r1', 3]]);
/** 평범한 팀 (scripts/sim.ts 와 같다): 기사 셋 + 몬스터 하나 */
function team(lv: number, ids = ['k_earth', 'k_fire', 'k_water', 'm_imp']): Spec[] {
  const l = Math.max(1, Math.min(K.lvCap[3], lv - UNDER));
  return ids.map((c) => ({ c, st: Math.min(stOf(l), CHAR[c].kind === 'mob' ? 3 : 4), lv: l, gear: gearOf(l) }));
}
const noGm = (f: Fight): Fight => ({ ...f, waves: f.waves.map((w) => w.map((s) => { const { gm: _gm, ...x } = s; return x; })) });
function rate(f: Fight, my: Spec[], hand: boolean): string {
  let win = 0, rounds = 0, late = 0;
  for (let i = 0; i < N; i++) {
    const b = new Battle(my, f.waves, 1000 + i * 7919, { rule: f.rule });
    const r = playWith(b, hand ? handAi : (x, u) => x.ai(u));
    if (r.win) win++; else if (b.alive(0).length) late++;
    rounds += r.rounds;
  }
  return String(Math.round((win * 100) / N)).padStart(3) + '% ' + (rounds / N).toFixed(0).padStart(2) + '턴' + (late ? ' (시간 ' + Math.round((late * 100) / N) + '%)' : '');
}
const line = (name: string, boss: string, f: Fight, my: Spec[]): void => {
  console.log(name.padEnd(12), CHAR[boss].name.padEnd(12), (f.waves.flat().find((s) => s.gm)?.gm ?? []).map((g) => g.k).join('+').padEnd(16), '기믹 없이', rate(noGm(f), my, false), '| 자동', rate(f, my, false), '| 손', rate(f, my, true));
};
console.log(`보스 스테이지 — 평범한 팀, 권장 레벨${UNDER ? ' −' + UNDER : ''}, ${N}판`);
for (let r = 0; r < 10; r++) if (!process.env.SKIPN) line('보통 ' + stageName(r * 10 + 9), REGIONS[r].boss, stageFight(r * 10 + 9), team(stageLevel(r * 10 + 9)));
for (let r = 0; r < 10; r++) line('어려움 ' + stageName(r * 10 + 9), REGIONS[r].boss, stageFight(r * 10 + 9, 1), team(hardLevel(r * 10 + 9) + 12));
for (const fl of [5, 10, 15, 20, 25, 30, 35, 40, 45, 50]) line('탑 ' + fl + '층', towerBoss(fl), towerFight(fl), team(towerLevel(fl)));
