/**
 * 봇 기록 만들기: 맵마다 봇(src/bot.ts)이 깬 입력 기록을 tests/fixtures/bot.json 에 넣는다 (tests/fixtures.test.ts 가 다시 돌려 확인).
 *   node --experimental-strip-types scripts/bot-fixtures.ts            12맵 모두
 *   node --experimental-strip-types scripts/bot-fixtures.ts 3 5        그 맵만 (나머지 기록은 그대로)
 * god = 요괴에 맞지 않는 봇 (지형은 진짜) — 모든 맵. 1~3맵은 쥐로 god 없이도.
 * 맵을 고치면 (YOKAI_RULES 를 올리고) 다시 만든다. 한 맵에 1~3분.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { solveHard } from '../src/bot.ts';
import { MAPS, YOKAI_RULES, createRun, step } from '../src/rules.ts';

export interface Fixture { map: number; char: string; god: boolean; seed: number; rules: number; ticks: number; score: number; log: string }

const file = new URL('../tests/fixtures/bot.json', import.meta.url);
let old: Fixture[] = [];
try { old = JSON.parse(readFileSync(file, 'utf8')); } catch { /* 처음 */ }
const want = process.argv.slice(2).map(Number).filter(Boolean);
const maps = want.length ? want : MAPS.map(m => m.id);
const out = old.filter(f => !maps.includes(f.map) && f.rules === YOKAI_RULES);
for (const map of maps) {
  const jobs: { god: boolean }[] = [{ god: true }];
  if (map <= 3) jobs.push({ god: false });
  for (const { god } of jobs) {
    const t0 = Date.now();
    const r = solveHard(map, 'rat', { god, seed: 1 });
    if (!r) { console.log(`map ${map} ${god ? 'god' : 'real'}: 못 깸`); continue; }
    // 다시 돌려 확인
    const run = createRun(map, 'rat', 1, { god });
    for (const b of r.bits) step(run, b, null);
    if (run.s.result !== 'clear') throw new Error(`map ${map}: replay ${run.s.result}`);
    out.push({ map, char: 'rat', god, seed: 1, rules: YOKAI_RULES, ticks: r.ticks, score: run.s.score, log: r.log });
    console.log(`map ${map} ${god ? 'god' : 'real'}: ${r.ticks} ticks (${(r.ticks / 60).toFixed(1)} s), score ${run.s.score}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    // 매번 저장 (중간에 멈춰도 남게)
    const cur: Fixture[] = JSON.parse(JSON.stringify(out));
    let base: Fixture[] = [];
    try { base = JSON.parse(readFileSync(file, 'utf8')); } catch { /* 없음 */ }
    const merged = [...base.filter(f => !cur.some(c => c.map === f.map && c.god === f.god)), ...cur].sort((a, b) => a.map - b.map || Number(b.god) - Number(a.god));
    writeFileSync(file, '[\n' + merged.map(f => JSON.stringify(f)).join(',\n') + '\n]\n');
  }
}
