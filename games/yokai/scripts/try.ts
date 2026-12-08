import { lastProgress, solve } from '../src/bot.ts';
import { verifyRun, YOKAI_RULES } from '../src/rules.ts';
const map = +(process.argv[2] ?? 1);
const char = (process.argv[3] ?? 'rat') as 'rat';
const god = process.argv[4] !== 'nogod';
const t0 = Date.now();
const r = solve(map, char, { god, seed: 1, beam: +(process.argv[5] ?? 6) });
console.log('map', map, char, god ? 'god' : 'real', r ? `ticks ${r.ticks} score ${r.state.score}` : 'FAIL', `${Date.now() - t0}ms`, r ? '' : `stuck col ${Math.floor(lastProgress.x / 32)} row ${Math.floor(lastProgress.y / 32)} t ${lastProgress.t}`);
if (r && !god) console.log(verifyRun({ map, char, seed: 1 }, { log: r.log, rules: YOKAI_RULES }));
