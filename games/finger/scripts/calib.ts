/**
 * 밸런스 보정: npm run calib [지역 ...]   (예: npm run calib -- 6 7)
 *  1) 60스테이지 판 모양(1지역 손 · 2~12지역 src/data/stagegen.ts)마다 보통 사람 흉내(src/game/human.ts decent)를 지역 예상 레벨로 두고,
 *     목표 턴(balance.ts TURN_GOAL) 안에 깨는 가장 큰 요괴 체력 배율 · 공격 배율 · 별 기준 턴을 찾는다 (src/data/calibrate.ts)
 *  2) src/data/calib.ts 에 쓰고, _shared/finger/stages-gen.ts 를 다시 만든다 (npm run gen 과 같은 내용)
 *  3) 새 데이터로 60스테이지를 자동 조종 · 보통 사람 · 초보 셋 · 레벨 1 보통 사람으로 두어 표를 찍는다
 * npm run calib -- --report 는 3)만. 작업은 프로세스 9개로 나눠 돌린다.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NOVICE_MIN_WINS, expectLevel } from '../src/data/balance';
import { CALIB } from '../src/data/calib';
import { calibrate, report } from '../src/data/calibrate';
import { calibLayouts, generatedSource, guessCalib, layoutById, type Calib } from '../src/data/stagegen';
import { STAGES } from '../src/sim';

const WORKERS = 9;
const args = process.argv.slice(2);

function runWorkers(mode: string, ids: string[]): Promise<string[]> {
  const chunks: string[][] = Array.from({ length: Math.min(WORKERS, ids.length) }, () => []);
  ids.forEach((id, i) => chunks[i % chunks.length].push(id));
  const viteNode = fileURLToPath(new URL('../node_modules/vite-node/vite-node.mjs', import.meta.url));
  const script = fileURLToPath(import.meta.url);
  return Promise.all(
    chunks.map(
      (c) =>
        new Promise<string[]>((res, rej) => {
          const p = spawn(process.execPath, [viteNode, script, mode, c.join(',')], { cwd: fileURLToPath(new URL('..', import.meta.url)) });
          let out = '';
          p.stdout.on('data', (d) => (out += d));
          p.stderr.on('data', (d) => process.stderr.write(d));
          p.on('close', (code) => (code === 0 ? res(out.split('\n').filter((l) => l.startsWith('{'))) : rej(new Error(`worker ${code}`))));
        }),
    ),
  ).then((a) => a.flat());
}

async function main() {
  if (args[0] === '--calib-worker') {
    for (const id of args[1].split(',')) {
      const c = calibrate(layoutById(id), CALIB[id] ?? guessCalib(Number(id.split('-')[0])));
      console.log(JSON.stringify({ id, ...c }));
    }
    return;
  }
  if (args[0] === '--report-worker') {
    for (const id of args[1].split(',')) console.log(JSON.stringify(report(id)));
    return;
  }
  if (args[0] !== '--report') {
    const regions = args.map(Number).filter((n) => n >= 1 && n <= 12);
    const todo = calibLayouts().filter((l) => !regions.length || regions.includes(l.region)).map((l) => l.id);
    const t0 = Date.now();
    const rows = (await runWorkers('--calib-worker', todo)).map((l) => JSON.parse(l) as Calib & { id: string; turnsDecent: number; turnsAuto: number; evals: number });
    const next: Record<string, Calib> = { ...CALIB };
    for (const r of rows) next[r.id] = r.atk !== undefined ? { hp: r.hp, par: r.par, atk: r.atk } : { hp: r.hp, par: r.par };
    const ordered = calibLayouts().filter((l) => next[l.id]);
    const body = ordered.map((l) => `  '${l.id}': { hp: ${next[l.id].hp}, par: ${next[l.id].par}${next[l.id].atk !== undefined ? `, atk: ${next[l.id].atk}` : ''} },`).join('\n');
    writeFileSync(
      new URL('../src/data/calib.ts', import.meta.url),
      `// npm run calib 로 만든 파일 (손으로 고치지 않는다). 스테이지 → 요괴 체력 배율 · 별 기준 턴\nimport type { Calib } from './stagegen';\n\nexport const CALIB: Record<string, Calib> = {\n${body}\n};\n`,
    );
    writeFileSync(new URL('../../../supabase/functions/_shared/finger/stages-gen.ts', import.meta.url), generatedSource(next));
    console.log(`${rows.length}개 스테이지 보정 (${Math.round((Date.now() - t0) / 1000)}초, 시험 ${rows.reduce((a, r) => a + r.evals, 0)}판)`);
    // 새 데이터로 표를 찍으려면 새 프로세스가 stages-gen.ts 를 다시 읽어야 한다
  }
  const ids = STAGES.map((s) => s.id);
  const rep = (await runWorkers('--report-worker', ids)).map((l) => JSON.parse(l) as ReturnType<typeof report>);
  const byId = new Map(rep.map((r) => [r.id, r]));
  type R = ReturnType<typeof report>;
  type One = R['auto'];
  const cell = (r: One) => (r.cleared ? `${r.turns}${r.fallen ? `(${r.fallen})` : ''}` : 'X');
  const wins = (r: R) => r.novice.filter((n) => n.cleared).length;
  console.log('\n| 스테이지 | Lv | par | 자동 | 보통 사람 | 초보 1·2·3 | Lv1 보통 |');
  console.log('|---|---|---|---|---|---|---|');
  for (const id of ids) {
    const r = byId.get(id)!;
    console.log(`| ${id} | ${expectLevel(Number(id.split('-')[0]))} | ${r.par} | ${cell(r.auto)} | ${cell(r.decent)} ★${r.decent.stars} | ${r.novice.map(cell).join(' · ')} | ${cell(r.one)} |`);
  }
  console.log('\n| 지역 | 자동 평균 | 보통 클리어 | 보통 평균(최대) | 초보 클리어 | 초보 2/3 이상 판 | 평균 par |');
  console.log('|---|---|---|---|---|---|---|');
  const avg = (v: number[]) => (v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : '-');
  const all = ids.map((id) => byId.get(id)!);
  const line = (label: string, rs: R[]) => {
    const dt = rs.filter((r) => r.decent.cleared).map((r) => r.decent.turns);
    const nv = rs.flatMap((r) => r.novice);
    console.log(
      `| ${label} | ${avg(rs.filter((r) => r.auto.cleared).map((r) => r.auto.turns))} | ${dt.length}/${rs.length} | ${avg(dt)} (${dt.length ? Math.max(...dt) : '-'}) | ${nv.filter((n) => n.cleared).length}/${nv.length} | ${rs.filter((r) => wins(r) >= NOVICE_MIN_WINS).length}/${rs.length} | ${avg(rs.map((r) => r.par))} |`,
    );
  };
  for (let region = 1; region <= 12; region++) line(String(region), all.filter((r) => r.id.startsWith(`${region}-`)));
  line('일반 판', all.filter((r) => !r.id.endsWith('-5')));
  line('보스 판', all.filter((r) => r.id.endsWith('-5')));
}

void main();
