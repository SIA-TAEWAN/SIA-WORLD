/**
 * 초보 봇으로 난이도 재기: npm run novice -- [판 수=3] [직업,…=모두] [--each] [--pro] [--seed=]
 * 초보 = src/bot.ts 의 novice (가까운 요괴로 걸어가 ⚔️ 만, 체력 30% 아래 포션, 상점은 포션만).
 * 기본: 본길로 처음부터 끝까지 (이어하기 혼자 수 그대로) — 장마다 받은 피해 · 쓰러짐 · 깼는지 · 걸린 분.
 * --each: 장마다 따로 시작 (그 장 목표 레벨 · 장비, 이어하기 새로) — 앞 장에서 막혀도 뒤 장을 잰다.
 * --pro: 보통 봇으로 같은 것을 잰다 (비교용).
 */
import { MAIN_PATH, botCommands, botInput, newBotMemo } from '../src/bot.ts';
import { CLASS_IDS, createGame, isOver, step, type ClassId, type Command, type GameState } from '../src/rules.ts';

const all = process.argv.slice(2).filter((a) => a !== '--');
const flags = all.filter((a) => a.startsWith('--'));
const args = all.filter((a) => !a.startsWith('--'));
const runs = Number(args[0] ?? 3);
const classes = (args[1] ? args[1].split(',') : [...CLASS_IDS]) as ClassId[];
const each = flags.includes('--each');
const pro = flags.includes('--pro');
const seed0 = Number(flags.find((f) => f.startsWith('--seed='))?.slice(7) ?? 1000);

interface Cell { n: number; dmg: number; deaths: number; clears: number; ticks: number }
const cell = (): Cell => ({ n: 0, dmg: 0, deaths: 0, clears: 0, ticks: 0 });

/** 한 판: 시작 지역부터, 장마다 기록. only = 그 장만 (깨거나 끝나면 멈춤) */
function play(cls: ClassId, seed: number, start: string | undefined, only: boolean, out: Map<number, Cell>) {
  const s: GameState = createGame({ seed, players: [{ cls }], start, plan: MAIN_PATH });
  const memo = newBotMemo(!pro);
  let cur: Cell | null = null;
  let t0 = 0, phase = '', chNo = -1;
  while (!isOver(s) && s.tick < 60 * 60 * 120) {
    if (s.chapter !== chNo && (s.phase === 'intro' || s.phase === 'play')) {
      chNo = s.chapter;
      const no = s.chapter;
      cur = out.get(no) ?? cell();
      out.set(no, cur);
      cur.n++;
      t0 = s.tick;
    }
    const cmds: Command[] = botCommands(s, 0, memo);
    step(s, [botInput(s, 0, memo)], cmds);
    for (const e of s.events) {
      if (!cur) continue;
      if (e.t === 'hurt' && e.p === 0) cur.dmg += e.dmg;
      if (e.t === 'die' && e.p === 0) cur.deaths++;
    }
    if (s.phase === 'clear' && phase !== 'clear' && cur) {
      cur.clears++;
      cur.ticks += s.tick - t0;
      if (only) return;
    }
    phase = s.phase;
  }
}

const pad = (v: string, n: number) => v + ' '.repeat(Math.max(0, n - [...v].length));
console.log(`${pro ? '보통 봇' : '초보 봇'} · ${each ? '장마다 따로' : '처음부터 끝까지 (본길)'} · ${runs}판씩 · 칸 = 평균 받은 피해 / 쓰러짐 합 / 깬 판 / 깬 판 평균 분`);
console.log(pad('class', 8) + [1, 2, 3, 4, 5, 6, 7, 8].map((n) => pad(`${n}장`, 22)).join(''));
for (const cls of classes) {
  const out = new Map<number, Cell>();
  for (let i = 0; i < runs; i++) {
    if (each) MAIN_PATH.forEach((id) => play(cls, seed0 + i, id, true, out));
    else play(cls, seed0 + i, undefined, false, out);
  }
  const line = [1, 2, 3, 4, 5, 6, 7, 8].map((no) => {
    const c = out.get(no);
    if (!c) return pad('-', 22);
    return pad(`${Math.round(c.dmg / c.n)}/${c.deaths}/${c.clears}of${c.n}/${c.clears ? (c.ticks / c.clears / 3600).toFixed(1) : '-'}`, 22);
  }).join('');
  console.log(pad(cls, 8) + line);
}
