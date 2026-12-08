/**
 * 모든 판을 풀이기로 다시 풀어 levels.ts 에 적힌 최소 턴과 같은지, 그 풀이를 서버 검증(verifyRun)이 받는지 본다.  npm run solve [-- <첫 판> <끝 판>]
 * 다르면(또는 못 풀면) 끝 코드 1. 규칙 · 요괴 수 고르기를 고친 뒤 이미 내보낸 판이 그대로 풀리는지 확인할 때 쓴다.
 * (큰 판의 최소 턴은 빔 탐색으로 찾은 값이라 '가장 적은 턴의 위쪽 값' — levelgen 과 같은 풀이기라 같은 값이 나와야 한다)
 */
import { HIVE_LEVELS, HIVE_RULES, LEVELS, parseLevel, verifyRun } from '../src/rules.ts';
import { solveAny } from '../src/bot.ts';

const [from = 1, to = LEVELS.length] = process.argv.slice(2).map(Number);
let bad = 0;
const t0 = Date.now();
for (const lv of LEVELS.slice(from - 1, to)) {
  const t = Date.now();
  const s = solveAny(parseLevel(lv.rows, lv.maxTurns));
  const ms = Date.now() - t;
  let ok = !!s && s.turns === lv.minTurns;
  if (s) {
    try { verifyRun(lv.n, { stage: lv.n, log: s.path, rules: HIVE_RULES, levels: HIVE_LEVELS }); } catch (e) { ok = false; console.log(`  검증 실패: ${(e as Error).message}`); }
  }
  if (!ok) bad++;
  console.log(
    `${String(lv.n).padStart(3)}판 ${String(Math.ceil(lv.n / 10)).padStart(2)}장 ` +
    `턴 ${lv.minTurns}${s && s.turns !== lv.minTurns ? `→${s.turns}` : ''}/${lv.maxTurns} ` +
    `상태 ${s?.nodes ?? '-'} ${s?.exact ? '' : '(빔)'} ${ms}ms ${ok ? '' : s ? '✗ 다름' : '✗ 못 풂'}`,
  );
}
console.log(`${to - from + 1}판 ${((Date.now() - t0) / 1000).toFixed(1)}초 · ${bad ? `${bad}판 다름` : '모두 같음'}`);
if (bad) process.exit(1);
