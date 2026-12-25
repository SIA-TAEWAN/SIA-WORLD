/**
 * 준비 창의 '필요한 전투력'(src/need.ts)이 실제 승패와 맞는지 본다. sim-days.ts 가 남긴 싸움 기록에서 '처음 깨려는 판'만 골라
 * (이긴 뒤의 되풀이는 뺀다) 초록(내 전투력 ≥ 필요한 전투력)일 때와 빨강일 때의 실제 승률을 센다. 옛 방식(가장 센 물결의 적 전투력)도 나란히 적는다.
 * 전투 규칙이나 배율을 크게 바꾼 뒤에 돌려 본다.
 *
 *   FLOG=flog.jsonl ONLY=f2p node --experimental-strip-types scripts/sim-days.ts run 12 120
 *   node --experimental-strip-types scripts/need-check.ts [표본 수 = 3000] flog.jsonl [다른 기록 …]
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const RULES = import.meta.dirname + '/../../../supabase/functions/_shared/hsummon';
const D = await import(pathToFileURL(RULES + '/data.ts').href);
const N = await import(pathToFileURL(import.meta.dirname + '/../src/need.ts').href);
const { powerOf, stageFight, towerFight, dgFight } = D;
interface Rec { file: number; seed: number; k: string; id: number; tier: number; win: number; my: any[] }
const args = process.argv.slice(2);
const WANT = /^\d+$/.test(args[0] ?? '') ? Number(args.shift()) : 3000;
const recs: Rec[] = args.flatMap((f, file) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => ({ ...JSON.parse(l), file })));
const sum = (l: number[]): number => l.reduce((a, x) => a + x, 0);
const power = (my: any[]): number => sum(my.map((x) => (x ? powerOf(x) : 0)));
const fightOf = (r: Rec): any => (r.k === 'stage' ? stageFight(r.id, r.tier) : r.k === 'tower' ? towerFight(r.id) : dgFight(r.id, r.tier));
const kindOf = (r: Rec): string => (r.k === 'stage' ? ['보통', '어려움', '지옥'][r.tier] : r.k === 'tower' ? '탑' : '던전');

// 처음 깨려는 판: 그 계정이 그 전투를 이기기 전까지의 판 (이긴 판 포함). 이긴 날의 전투력도 적어 둔다
const wonAt = new Map<string, number>();
const first: (Rec & { key: string })[] = [];
for (const r of recs) {
  const key = r.file + ':' + r.seed + ':' + r.k + ':' + r.id + ':' + r.tier;
  if (wonAt.has(key)) continue;
  if (r.win) wonAt.set(key, power(r.my));
  first.push({ ...r, key });
}
const step = Math.max(1, Math.floor(first.length / WANT));
const rows = first.filter((_, i) => i % step === Math.floor(step / 2)).map((r) => {
  const f = fightOf(r);
  return { r, kind: kindOf(r), mine: power(r.my), old: Math.max(...f.waves.map((w: any[]) => sum(w.map(powerOf)))) as number, nd: N.needOf(r.my, f) };
});
const pc = (a: number, b: number): string => (b ? Math.round((a * 100) / b) + '%' : '-').padStart(4);
const line = (name: string, l: typeof rows, green: (x: (typeof rows)[0]) => boolean): string => {
  const g = l.filter(green), d = l.filter((x) => !green(x));
  return `${name} 초록일 때 실제 승률 ${pc(g.filter((x) => x.r.win).length, g.length)} (${String(g.length).padStart(4)}판) · 빨강일 때 ${pc(d.filter((x) => x.r.win).length, d.length)} (${String(d.length).padStart(4)}판)`;
};
console.log(`기록 ${recs.length}판 중 처음 깨려는 판 ${first.length} · 표본 ${rows.length}`);
for (const k of ['전체', '보통', '어려움', '지옥', '탑', '던전']) {
  const l = rows.filter((x) => k === '전체' || x.kind === k);
  if (!l.length) continue;
  console.log(`${k.padEnd(4)}| ${line('필요한 전투력:', l, (x) => x.mine >= x.nd.need)} | ${line('옛 방식:', l, (x) => x.mine >= x.old)}`);
}
// 목표로서 맞는가: 졌을 때 알려 준 필요한 전투력과, 나중에 실제로 이긴 날의 전투력
const ratio = rows.filter((x) => !x.r.win && wonAt.has(x.r.key) && !x.nd.over).map((x) => wonAt.get(x.r.key)! / x.nd.need).sort((a, z) => a - z);
const q = (p: number): string => (ratio.length ? ratio[Math.floor((ratio.length - 1) * p)].toFixed(2) : '-');
console.log(`졌던 판 ${ratio.length}: 나중에 이긴 날의 전투력 ÷ 그때 알려 준 필요한 전투력 = 10% ${q(0.1)} · 가운데 ${q(0.5)} · 90% ${q(0.9)}  (1 에 가까울수록 목표로 맞다)`);
