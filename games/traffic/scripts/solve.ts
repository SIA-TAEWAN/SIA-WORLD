/**
 * 모든 판을 풀이기로 다시 풀어 levels.ts 에 적힌 조각 수 · 바위 수 · 막힘 사슬 깊이 · 난이도 점수와 같은지,
 * 그 해답이 서버 검증을 통과하는지 본다.  npm run solve [-- <첫 판> <끝 판>]
 * 다르면(또는 못 풀면) 끝 코드 1. 풀이기 · 규칙을 고친 뒤 이미 내보낸 판 숫자가 그대로인지 확인할 때 쓴다.
 */
import { LEVELS, TRAFFIC_LEVELS, TRAFFIC_RULES, parseLevel, verifyRun } from '../src/rules.ts';
import { levelStats } from '../src/bot.ts';

const [from = 1, to = LEVELS.length] = process.argv.slice(2).filter(a => a !== '--').map(Number);
let bad = 0;
const t0 = Date.now();
for (const lv of LEVELS.slice(from - 1, to)) {
  const s = levelStats(parseLevel(lv.map, lv.w, lv.h));
  let ok = !!s && s.pieces === lv.pieces && s.rocks === lv.rocks && s.depth === lv.depth && s.score === lv.score;
  if (s && ok) {
    try { verifyRun(lv.n, { stage: lv.n, log: s.path, rules: TRAFFIC_RULES, levels: TRAFFIC_LEVELS }); } catch (e) { ok = false; console.log(`  검증 실패: ${(e as Error).message}`); }
  }
  if (!ok) bad++;
  console.log(
    `${String(lv.n).padStart(3)}판 ${String(Math.ceil(lv.n / 10)).padStart(2)}장 ${lv.w}×${lv.h} 조각 ${lv.pieces} 바위 ${lv.rocks} ` +
    `깊이 ${lv.depth}${s && s.depth !== lv.depth ? `→${s.depth}` : ''} 점수 ${lv.score}${s && s.score !== lv.score ? `→${s.score}` : ''} ` +
    `처음 나감 ${s?.startFree ?? '-'} 빈칸 ${s ? Math.round(s.emptyRatio * 100) : '-'}% ${ok ? '' : s ? '✗ 다름' : '✗ 못 풂'}`,
  );
}
console.log(`${to - from + 1}판 ${((Date.now() - t0) / 1000).toFixed(1)}초 · ${bad ? `${bad}판 다름` : '모두 같음'}`);
if (bad) process.exit(1);
