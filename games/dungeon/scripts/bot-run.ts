/**
 * 자동 플레이로 판 돌려 보기: npm run bot -- [판 수=3] [직업=knight] [2P 직업] [--start=rat] [--god]
 * 판마다 깬 장 · 장마다 틱 · 레벨 · 점수 · 이어하기 · 받은 피해 · 틱당 계산 시간, 그리고 기록을 처음부터 다시 돌린 시간 · 결과가 같은지 찍는다.
 * 지금 있는 장 (1~2장) 을 지나 '아직 없는 장' 갈림길에서 끝난다.
 */
import { botCommands, botInput, newBotMemo } from '../src/bot.ts';
import { LogWriter, createGame, hashState, isOver, replay, resultOf, step, type ClassId, type Command, type GameOptions } from '../src/rules.ts';

const all = process.argv.slice(2).filter((a) => a !== '--');
const flags = all.filter((a) => a.startsWith('--'));
const args = all.filter((a) => !a.startsWith('--'));
const runs = Number(args[0] ?? 3);
const cls = (args[1] ?? 'knight') as ClassId;
const cls2 = args[2] as ClassId | undefined;
const start = flags.find((f) => f.startsWith('--start='))?.slice(8);
const god = flags.includes('--god');
const sum = { clear: 0, ticks: [] as number[][], cont: 0, dmg: [] as number[] };
for (let i = 0; i < runs; i++) {
  const seed = 1000 + i;
  const opts: GameOptions = { seed, players: cls2 ? [{ cls }, { cls: cls2 }] : [{ cls }], start, god };
  const s = createGame(opts);
  const memos = s.players.map(() => newBotMemo());
  const log = new LogWriter();
  const t0 = performance.now();
  const chT: number[] = [];
  let chStart = 0;
  let dmg = 0;
  let phase = s.phase;
  while (!isOver(s) && s.tick < 60 * 60 * 40) {
    const cmds: Command[] = [];
    s.players.forEach((_, pi) => cmds.push(...botCommands(s, pi, memos[pi])));
    const inp = s.players.map((_, pi) => botInput(s, pi, memos[pi]));
    log.push(inp, cmds);
    step(s, inp, cmds);
    for (const e of s.events) if (e.t === 'hurt') dmg += e.dmg;
    if (s.phase === 'clear' && phase !== 'clear') { chT.push(s.tick - chStart); }
    if (s.phase === 'intro' && phase !== 'intro') chStart = s.tick;
    phase = s.phase;
  }
  const ms = performance.now() - t0;
  const text = log.toString();
  const cmdText = log.commandsText();
  const t1 = performance.now();
  const r = replay(opts, text, cmdText);
  const rms = performance.now() - t1;
  const same = hashState(r.state) === hashState(s);
  const res = resultOf(s);
  sum.clear += res.chapters;
  sum.ticks.push(chT);
  sum.cont += s.continuesUsed;
  sum.dmg.push(dmg);
  const ps = s.players.map((p) => `${p.cls} Lv${p.lv} 체력 ${p.hp}/${p.maxHp} 금화 ${p.gold} 처치 ${p.kills}`).join(' · ');
  console.log(
    `시드 ${seed}: ${res.chapters}장 깸 (${res.path.join('→')}) · ${s.phase} · 장별 ${chT.map((t) => `${t}틱`).join(' / ')} · 이어하기 ${s.continuesUsed} · 받은 피해 ${dmg} · 최고 ${s.best}\n` +
    `   ${ps}\n` +
    `   계산 ${(ms / s.tick * 1000).toFixed(1)}µs/틱 · 기록 ${text.length}자 + 명령 ${cmdText.length}자 · 다시 돌리기 ${rms.toFixed(0)}ms (${s.tick}틱) ${same ? '같음' : '다름!'}`,
  );
}
const avg = (a: number[]) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);
const ch1 = sum.ticks.map((t) => t[0]).filter((t) => t !== undefined);
const ch2 = sum.ticks.map((t) => t[1]).filter((t) => t !== undefined);
console.log(`합계 ${cls}${cls2 ? `+${cls2}` : ''}: 판당 깬 장 ${(sum.clear / runs).toFixed(2)} · 1장 평균 ${avg(ch1)}틱 (${ch1.length}/${runs}) · 2장 평균 ${avg(ch2)}틱 (${ch2.length}/${runs}) · 이어하기 ${sum.cont} · 받은 피해 평균 ${avg(sum.dmg)}`);
