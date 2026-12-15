/** 판을 다시 풀어 기록된 기준 움직임(par)과 견준다: npm run solve [-- <첫 판> <끝 판>] */
import { LEVELS, parseLevel, parseMoves, replay } from '../src/rules.ts';
import { naiveRun, solve } from '../src/bot.ts';

const [a = 1, b = LEVELS.length] = process.argv.slice(2).filter(v => v !== '--').map(Number);
let bad = 0;
for (const l of LEVELS.slice(a - 1, b)) {
  const st = parseLevel(l), s = solve(st, { beam: 80 });
  const ok = !!s && !!replay(st, parseMoves(s.log)!)?.solved;
  let t = 0;
  for (let i = 0; i < 20; i++) t += naiveRun(st, Math.random);
  if (!ok) bad++;
  console.log(`${l.n}판 par ${l.par} · 풀이 ${s?.moves.length ?? '없음'} · 서툰 사람 ${(t / 20).toFixed(1)}${ok ? '' : ' ← 못 풂'}`);
}
if (bad) process.exit(1);
