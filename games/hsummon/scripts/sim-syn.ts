/**
 * 조합 효과 하나하나의 값: 그 효과가 켜지는 팀으로, 효과를 켠 채 · 그 효과만 끈 채 같은 전투를 돌려 승률 차이를 본다.
 * 어느 한 효과가 혼자 승패를 가르지 않는지 (차이가 비슷한 폭 안에 있는지) 확인하려는 것이다. SYN 의 숫자를 바꾸면 다시 돌린다.
 *   node --experimental-strip-types scripts/sim-syn.ts [스테이지마다 판 수 = 30] [레벨 차 = 3 (권장 레벨보다 낮게 — 승률이 갈리는 곳)]
 * 전투: 보통 3 … 8지역의 5 · 8 · 10번째 스테이지. 팀은 그 레벨에 흔한 장비를 낀다 (scripts/sim.ts 와 같다).
 */
import { autoPlay } from '../../../supabase/functions/_shared/hsummon/battle.ts';
import { CHAR, SYN, SYNS, stageFight, stageLevel, synOf, type Spec, type SynK } from '../../../supabase/functions/_shared/hsummon/data.ts';

const N = Number(process.argv[2]) || 30;
const UNDER = process.argv[3] === undefined ? 3 : Number(process.argv[3]);
const stOf = (lv: number): number => (lv > 60 ? 4 : lv > 40 ? 3 : lv > 20 ? 2 : 1);
const gearOf = (lv: number): [string, number][] => (lv <= 5 ? [] : lv <= 30 ? [['w_c1', 0], ['a_c1', 0], ['x_c1', 0]] : lv <= 50 ? [['w_r1', 0], ['a_c1', 2], ['x_c1', 2]] : [['w_r1', 3], ['a_r1', 3], ['x_r1', 3]]);
const team = (ids: string[], lv: number): Spec[] => ids.map((c) => ({ c, st: Math.min(stOf(lv), CHAR[c].kind === 'mob' ? 3 : 4), lv, gear: gearOf(lv) }));
const STAGE_IDS = [2, 3, 4, 5, 6, 7].flatMap((r) => [r * 10 + 4, r * 10 + 7, r * 10 + 9]);
function rate(ids: string[]): number {
  let win = 0, n = 0;
  for (const id of STAGE_IDS) {
    const f = stageFight(id);
    const my = team(ids, Math.max(1, stageLevel(id) - UNDER));
    for (let i = 0; i < N; i++, n++) if (autoPlay(my, f.waves, 3000 + id * 131 + i * 7919, { rule: f.rule }).result.win) win++;
  }
  return (win * 100) / n;
}
/** 그 효과만 끈 채 f 를 돌린다 (표의 값을 잠깐 0 으로) */
function without<T>(k: SynK, f: () => T): T {
  const row = SYN[k] as unknown as { v: number[] };
  const keep = row.v;
  row.v = keep.map(() => 0);
  try { return f(); } finally { row.v = keep; }
}
const TEAMS: [string, string[]][] = [
  ['기사 넷 (불 · 물 · 바람 · 땅)', ['k_earth', 'k_fire', 'k_water', 'k_wind']],
  ['원거리 둘 (번개 · 자연)', ['k_earth', 'k_water', 'k_lightning', 'k_nature']],
  ['빠른 둘 (바람 · 독)', ['k_earth', 'k_water', 'k_wind', 'k_poison']],
  ['몬스터 넷', ['m_slime', 'm_bee', 'm_boar', 'm_bat']],
  ['몬스터 둘 + 기사 둘', ['k_earth', 'k_water', 'm_imp', 'm_boar']],
  ['보스 둘 + 기사 둘', ['b_dragon', 'b_treant', 'k_water', 'k_earth']],
  ['제어 + 근접', ['b_dragon', 'k_fire', 'k_water', 'k_earth']],
];
console.log(`조합 효과의 값 — 보통 3 … 8지역 5 · 8 · 10스테이지, 권장 레벨 −${UNDER}, 스테이지마다 ${N}판 (자동 전투)`);
const gains: Record<string, number[]> = {};
for (const [name, ids] of TEAMS) {
  const on = synOf(ids).on;
  const full = rate(ids);
  const parts: string[] = [];
  for (const k of SYNS) {
    if (!on[k]) continue;
    const off = without(k, () => rate(ids));
    (gains[k] ??= []).push(full - off);
    parts.push(`${SYN[k].n} ${full - off >= 0 ? '+' : ''}${(full - off).toFixed(1)}%p`);
  }
  const allOff = SYNS.reduceRight<() => number>((f, k) => () => without(k, f), () => rate(ids))();
  console.log(`${name.padEnd(22)} 승률 ${full.toFixed(0).padStart(3)}% (효과 모두 끄면 ${allOff.toFixed(0)}%)  ${parts.join(' · ') || '켜진 효과 없음'}`);
}
console.log('효과마다의 평균 (켜졌을 때 오르는 승률):');
for (const k of SYNS) if (gains[k]) console.log('  ' + SYN[k].n.padEnd(8), (gains[k].reduce((a, x) => a + x, 0) / gains[k].length).toFixed(1).padStart(5) + '%p', `(${gains[k].length}팀)`, SYN[k].note);
