/**
 * 주간 보스의 점수 눈금 (daily.ts WB.steps) 을 재는 스크립트: 평범한 팀이 한 판에 몇 점을 내는지, 자동과 손 (scripts/hand.ts) 의 차이.
 *   node --experimental-strip-types scripts/sim-wb.ts [판 수 = 20]
 * 한 주 = 하루 WB.tries 판 × 7. 표의 '한 주' 는 자동으로만 돌렸을 때의 주간 점수다.
 */
import { Battle } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { BOSSES, CHAR, K, type Spec } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { WB, wbBoss, wbFight, wbLevel, wbPts } from '../../../supabase/functions/_shared/hsummon/daily.ts';
import { handAi, playWith } from './hand.ts';

const N = Number(process.argv[2]) || 20;
const stOf = (lv: number): number => (lv > 60 ? 4 : lv > 40 ? 3 : lv > 20 ? 2 : 1);
const gearOf = (lv: number): [string, number][] => (lv <= 5 ? [] : lv <= 30 ? [['w_c1', 0], ['a_c1', 0], ['x_c1', 0]] : lv <= 50 ? [['w_r1', 0], ['a_c1', 2], ['x_c1', 2]] : [['w_r1', 3], ['a_r1', 3], ['x_r1', 3]]);
const team = (lv: number): Spec[] => ['k_earth', 'k_fire', 'k_water', 'm_imp'].map((c) => ({ c, st: Math.min(stOf(lv), CHAR[c].kind === 'mob' ? 3 : 4), lv, gear: gearOf(lv) }));
// 보스 13 종이 한 번씩 나오는 주를 찾는다
const weeks: number[] = [];
for (let w = 0; weeks.length < BOSSES.length - WB.skip.length && w < 4000; w++) if (!weeks.some((x) => wbBoss(x) === wbBoss(w))) weeks.push(w);
console.log(`주간 보스 한 판의 점수 (${N}판 평균) — 단계 ${WB.steps.join(' / ')}, 하루 ${WB.tries}판`);
for (const lv of [20, 40, 60]) {
  const my = team(Math.min(lv, K.lvCap[3]));
  let sa = 0, sh = 0, n = 0;
  const rows: string[] = [];
  for (const w of weeks) {
    const f = wbFight(w, wbLevel(my));
    let a = 0, h = 0;
    for (let i = 0; i < N; i++) {
      const b1 = new Battle(my, f.waves, 500 + i * 7919, { rule: f.rule, limit: f.limit }); playWith(b1, (b, u) => b.ai(u)); a += wbPts(w, wbLevel(my), b1.result().dmg);
      const b2 = new Battle(my, f.waves, 500 + i * 7919, { rule: f.rule, limit: f.limit }); playWith(b2, handAi); h += wbPts(w, wbLevel(my), b2.result().dmg);
    }
    sa += a / N; sh += h / N; n++;
    rows.push(`${CHAR[wbBoss(w)].name} ${Math.round(a / N)}/${Math.round(h / N)}`);
  }
  console.log(`Lv${lv}  자동 ${Math.round(sa / n)}점 · 손 ${Math.round(sh / n)}점 · 한 주(자동) ${Math.round((sa / n) * WB.tries * 7)}점`);
  console.log('   ' + rows.join(' · '));
}
