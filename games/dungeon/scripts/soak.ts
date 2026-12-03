/**
 * 멈춤 찾기 판 돌리기: npm run soak -- [판 수=40] [--noise=<‰>] [--seed=<첫 시드>] [--god] [--stall=<초>]
 * 판마다 직업 · 길 (16가지) · 혼자 / 둘이 를 바꿔 가며 봇이 끝까지 돌린다 (src/soak.ts).
 * 진척 없이 60초(게임 시간)가 지나면 멈춤 — 그 때의 모습을 찍고 끝에 실패 수로 끝난다 (exit 1).
 * 짝수 번째 판은 봇 입력을 가끔 엉뚱하게 바꾼다 (--noise, 기본 8‰ = 1초에 약 0.5번).
 */
import { soakRun } from '../src/soak.ts';
import { CLASS_IDS, allPaths, type ClassId } from '../src/rules.ts';

const all = process.argv.slice(2).filter((a) => a !== '--');
const flags = all.filter((a) => a.startsWith('--'));
const args = all.filter((a) => !a.startsWith('--'));
const runs = Number(args[0] ?? 40);
const flag = (k: string) => flags.find((f) => f.startsWith(`--${k}=`))?.slice(k.length + 3);
const noise = Number(flag('noise') ?? 8);
const seed0 = Number(flag('seed') ?? 7000);
const stallSec = Number(flag('stall') ?? 60);
const god = flags.includes('--god');
const paths = allPaths();

let fails = 0, clears = 0, conts = 0;
const t0 = performance.now();
for (let i = 0; i < runs; i++) {
  const seed = seed0 + i;
  const cls = CLASS_IDS[i % CLASS_IDS.length];
  // 셋에 하나는 둘이 하기 (다른 직업)
  const duo = i % 3 === 2;
  let j = (i + 1 + Math.floor(i / 5)) % CLASS_IDS.length;
  if (CLASS_IDS[j] === cls) j = (j + 1) % CLASS_IDS.length;
  const classes: ClassId[] = duo ? [cls, CLASS_IDS[j]] : [cls];
  const path = paths[(i * 7) % paths.length];
  const r = soakRun({ seed, classes, path, noise: i % 2 ? noise : 0, god, stallTicks: stallSec * 60 });
  clears += r.chapters;
  conts += r.continues;
  const tag = `#${i} 시드 ${seed} ${classes.join('+')} ${path.join('→')}${i % 2 ? ` 잡음${noise}` : ''}`;
  if (!r.ok) { fails++; console.log(`멈춤 ${tag}\n   ${r.stall}`); }
  else console.log(`${tag}: ${r.chapters}장 · ${r.phase} · 이어하기 ${r.continues} · ${(r.ticks / 3600).toFixed(1)}분`);
}
console.log(`합계 ${runs}판 · 멈춤 ${fails} · 판당 깬 장 ${(clears / runs).toFixed(2)} · 이어하기 합 ${conts} · ${((performance.now() - t0) / 1000).toFixed(0)}초`);
if (fails) process.exit(1);
