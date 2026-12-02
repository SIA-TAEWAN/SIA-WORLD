/**
 * 자동 플레이로 몇 판 돌려 보기: npm run bot -- [판 수=5] [시작 지역=1] [사람 수=1]
 * 판마다 도달 라운드 · 점수 · 틱 · 기록 길이, 그리고 기록을 처음부터 다시 돌린 결과가 같은지 찍는다.
 */
import { botInput, newBotMemo } from '../src/bot.ts';
import { LogWriter, createGame, hashState, replay, step } from '../src/rules.ts';

const [runs = 5, region = 1, players = 1] = process.argv.slice(2).filter((a) => a !== '--').map(Number);
for (let i = 0; i < runs; i++) {
  const seed = 1000 + i;
  const chars = players === 2 ? ['rat', 'ox'] : ['rat'];
  const s = createGame({ seed, startRegion: region, players: chars.map((character) => ({ character })) });
  const memos = chars.map(() => newBotMemo());
  const log = new LogWriter();
  const t0 = performance.now();
  while (s.phase !== 'over' && s.phase !== 'ending' && s.tick < 60 * 60 * 30) {
    const inp = chars.map((_, p) => botInput(s, p, memos[p]));
    log.push(inp);
    step(s, inp);
  }
  const ms = performance.now() - t0;
  const text = log.toString();
  const t1 = performance.now();
  const r = replay(seed, region, chars, text);
  const rms = performance.now() - t1;
  console.log(`시드 ${seed}: 라운드 ${s.round} ${s.phase} 점수 ${s.players.map((p) => p.score).join('+')} 틱 ${s.tick} 기록 ${text.length}자 ` +
    `(${(ms / s.tick * 1000).toFixed(1)}µs/틱, 다시 돌리기 ${rms.toFixed(0)}ms ${r.round === s.round && r.total === s.players.reduce((a, p) => a + p.score, 0) ? '같음' : '다름!'}) ${hashState(s)}`);
}
