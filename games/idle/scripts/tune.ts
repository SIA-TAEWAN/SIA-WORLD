/** 숫자 맞추기: node scripts/tune.ts '[{"dexRate":0.005}, …]' — 씨앗 5개로 돌려 가운데 값을 본다 (환생 시점에 따라 결과가 크게 흔들린다) */
import { B } from '../../../supabase/functions/_shared/idle/balance.ts';
import { simulate } from './pace.ts';
const M = B as unknown as Record<string, any>;
const sets: Record<string, any>[] = JSON.parse(process.argv[2]);
const mid = (a: number[]) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
for (const set of sets) {
  const keep: Record<string, any> = {};
  for (const k of Object.keys(set)) if (k !== 'opt') { keep[k] = M[k]; M[k] = set[k]; }
  const runs = [11, 222, 3333, 44444, 12345].map((seed) => simulate({ ...(set.opt ?? {}), seed }));
  const d = [40, 60, 80, 100, 120].map((n) => mid(runs.map((r) => r.first[n] ?? 999))).join('/');
  const lv = [50, 80, 99].map((n) => mid(runs.map((r) => { const i = r.levels.findIndex((x) => x >= n); return i < 0 ? 999 : i + 1; }))).join('/');
  const all120 = runs.map((r) => r.first[120] ?? 999).sort((a, b) => a - b).join(',');
  console.log(JSON.stringify(set) + ' => ' + d + ' | 환생 ' + mid(runs.map((r) => r.births.length)) + ' | Lv ' + lv + ' | 90일 ' + mid(runs.map((r) => r.state.best)) + ' | 120: ' + all120);
  for (const k of Object.keys(keep)) M[k] = keep[k];
}
