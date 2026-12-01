/**
 * 모든 판을 풀이기로 다시 풀어 levels.ts 에 적힌 최소 밀기 · 최소 걸음과 같은지 본다.  npm run solve [-- <첫 판> <끝 판>]
 * 다르면(또는 못 풀면) 끝 코드 1. 풀이기 · 규칙을 고친 뒤 이미 내보낸 판 숫자가 그대로인지 확인할 때 쓴다.
 */
import { LEVELS, parseLevel, verifyRun, BOX_LEVELS, BOX_RULES } from '../src/rules.ts';
import { levelStats } from '../src/bot.ts';

const [from = 1, to = LEVELS.length] = process.argv.slice(2).map(Number);
let bad = 0;
const t0 = Date.now();
for (const lv of LEVELS.slice(from - 1, to)) {
  const t = Date.now();
  const s = levelStats(parseLevel(lv.rows));
  const ms = Date.now() - t;
  let ok = !!s && s.minPushes === lv.minPushes && s.minSteps === lv.minSteps;
  if (s && ok) {
    try { verifyRun(lv.n, { stage: lv.n, log: s.path, rules: BOX_RULES, levels: BOX_LEVELS }); } catch (e) { ok = false; console.log(`  검증 실패: ${(e as Error).message}`); }
  }
  if (!ok) bad++;
  console.log(
    `${String(lv.n).padStart(3)}판 ${String(Math.ceil(lv.n / 10)).padStart(2)}장 상자 ${lv.boxes} ` +
    `밀기 ${lv.minPushes}${s && s.minPushes !== lv.minPushes ? `→${s.minPushes}` : ''} ` +
    `걸음 ${lv.minSteps}${s && s.minSteps !== lv.minSteps ? `→${s.minSteps}` : ''} ` +
    `상태 ${s?.nodes ?? '-'} ${ms}ms ${ok ? '' : s ? '✗ 다름' : '✗ 못 풂'}`,
  );
}
console.log(`${to - from + 1}판 ${((Date.now() - t0) / 1000).toFixed(1)}초 · ${bad ? `${bad}판 다름` : '모두 같음'}`);
if (bad) process.exit(1);
