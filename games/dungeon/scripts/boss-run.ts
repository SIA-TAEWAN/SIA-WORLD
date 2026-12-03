/**
 * 보스만 돌려 보기 (난이도 맞추기): npm run boss -- <지역 id> [판 수=4] [직업=knight] [2P 직업] [--god]
 * 그 장 목표 레벨 · 장비로 보스방에 바로 들어가 봇이 싸운다. 걸린 틱 · 받은 피해 (보스 동작별) · 쓰러진 수를 찍는다.
 */
import { botCommands, botInput, newBotMemo } from '../src/bot.ts';
import { BOSSES, createGame, step, type ClassId, type Command } from '../src/rules.ts';
import { enterBoss } from '../../../supabase/functions/_shared/dungeon/stage.ts';

const all = process.argv.slice(2).filter((a) => a !== '--');
const flags = all.filter((a) => a.startsWith('--'));
const args = all.filter((a) => !a.startsWith('--'));
const region = args[0] ?? 'rat';
const runs = Number(args[1] ?? 4);
const cls = (args[2] ?? 'knight') as ClassId;
const cls2 = args[3] as ClassId | undefined;
const god = flags.includes('--god');
let totT = 0, totDie = 0, wins = 0;
const bySt: Record<string, number> = {};
for (let i = 0; i < runs; i++) {
  const s = createGame({ seed: 500 + i, players: cls2 ? [{ cls }, { cls: cls2 }] : [{ cls }], start: region, god });
  s.phase = 'play';
  enterBoss(s);
  const memos = s.players.map(() => newBotMemo());
  let dies = 0;
  const t0 = s.tick;
  while ((s.phase as string) !== 'clear' && (s.phase as string) !== 'over' && s.tick - t0 < 60 * 60 * 6) {
    const cmds: Command[] = [];
    s.players.forEach((_, pi) => cmds.push(...botCommands(s, pi, memos[pi])));
    const inp = s.players.map((_, pi) => botInput(s, pi, memos[pi]));
    step(s, inp, cmds);
    const boss = s.enemies.find((e) => BOSSES[e.kind]);
    for (const e of s.events) {
      if (e.t === 'hurt') { const k = (boss?.st ?? '-') + (s.shots.some((o) => o.owner < 0) ? '+탄' : '') + (s.hazards.length ? '+장치' : ''); bySt[k] = (bySt[k] ?? 0) + e.dmg; }
      if (e.t === 'die') dies++;
    }
    if ((s.phase as string) === 'dead' || (s.phase as string) === 'over') { if (s.continues <= 0) break; }
  }
  const t = s.tick - t0;
  totT += t; totDie += dies;
  if ((s.phase as string) === 'clear') wins++;
  console.log(`시드 ${500 + i}: ${s.phase} ${t}틱 (${(t / 60).toFixed(0)}초) 쓰러짐 ${dies} · ${s.players.map((p) => `${p.cls} Lv${p.lv} ${p.hp}/${p.maxHp}`).join(' · ')}`);
}
console.log(`${region} ${cls}${cls2 ? '+' + cls2 : ''}: 깸 ${wins}/${runs} · 평균 ${(totT / runs / 60).toFixed(0)}초 · 쓰러짐 ${totDie}`);
console.log('받은 피해 (보스 동작별):', Object.entries(bySt).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · '));
