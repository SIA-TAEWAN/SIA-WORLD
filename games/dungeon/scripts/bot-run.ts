/**
 * 자동 플레이로 1장 돌려 보기: npm run bot -- [판 수=3] [직업=knight]
 * 판마다 클리어 여부 · 틱 · 레벨 · 점수 · 틱당 계산 시간, 그리고 기록을 처음부터 다시 돌린 시간 · 결과가 같은지 찍는다
 * (PRD: 서버 다시 돌려 보기가 Edge Function CPU 제한 안에 드는지 M1에서 먼저 잰다).
 */
import { botInput, newBotMemo } from '../src/bot.ts';
import { LogWriter, createGame, hashState, replay, step, type ClassId, type Command } from '../src/rules.ts';

const args = process.argv.slice(2).filter((a) => a !== '--');
const runs = Number(args[0] ?? 3);
const cls = (args[1] ?? 'knight') as ClassId;
for (let i = 0; i < runs; i++) {
  const seed = 1000 + i;
  const opts = { seed, players: [{ cls }] };
  const s = createGame(opts);
  const memo = newBotMemo();
  const log = new LogWriter();
  const t0 = performance.now();
  let deaths = 0;
  while (s.phase !== 'over' && s.phase !== 'clear' && s.tick < 60 * 60 * 20) {
    const cmds: Command[] = [];
    if (s.phase === 'dead') { cmds.push({ tick: s.tick, p: 0, kind: 'continue', value: 1 }); deaths++; }
    const inp = [botInput(s, 0, memo)];
    log.push(inp, cmds);
    step(s, inp, cmds);
  }
  const ms = performance.now() - t0;
  const text = log.toString();
  const cmdText = log.commandsText();
  const t1 = performance.now();
  const r = replay(opts, text, cmdText);
  const rms = performance.now() - t1;
  const same = hashState(r.state) === hashState(s);
  const p = s.players[0];
  console.log(
    `시드 ${seed} ${cls}: ${s.phase === 'clear' ? '클리어' : s.phase === 'over' ? '게임오버' : '시간 초과'} · ${s.tick}틱 (${(s.tick / 60).toFixed(0)}초) · ` +
    `레벨 ${p.lv} · 체력 ${p.hp}/${p.maxHp} · 점수 ${p.score} (최고 ${s.best}) · 금화 ${p.gold} · 이어하기 ${s.continuesUsed} · 처치 ${p.kills}\n` +
    `   계산 ${(ms / s.tick * 1000).toFixed(1)}µs/틱 · 기록 ${text.length}자 + 명령 ${cmdText.length}자 · 다시 돌리기 ${rms.toFixed(0)}ms (${(rms / s.tick * 1000).toFixed(1)}µs/틱) ${same ? '같음' : '다름!'} ${hashState(s)}`,
  );
  void deaths;
}
