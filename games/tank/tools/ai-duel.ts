/**
 * AI 끼리 1:1 (난이도 비교). 판마다 맵(뒷동산 · 하늘섬 · 스핑크스) · 두 탱크(12지신)를 씨앗으로 고르고, 서든데스(30턴)를 켠다.
 * 자리(먼저 · 나중)는 판마다 바꾼다. A 의 승률 · 한 발 평균 피해 · 빗나간 발(피해 0) 비율을 낸다.
 *
 *   npm run duel -- hard normal 60          # 지금 AI 어려움 vs 보통, 60판
 *   OLD=tools/_ai_old.ts npm run duel -- hard old:hard 60   # 예전 AI 파일과 비교 (old: 접두어)
 *   SHARD=0/4 JSON=1 …                      # 나눠서 돌리기 (balance 와 같은 방식)
 */
import { Match } from '../src/game/match';
import { Rng } from '../src/game/rng';
import { RANDOM_TANK_IDS } from '../src/game/data';
import { RANDOM_MAP_IDS } from '../src/data/maps';
import type { Difficulty, PlayerSetup, TurnInput } from '../src/game/types';
import * as cur from '../src/ai/ai';

interface Brain {
  decideMove(m: Match, d: Difficulty, r: Rng): number;
  decideShot(m: Match, d: Difficulty, r: Rng): TurnInput;
  aiItems(d: Difficulty, r: Rng): string[];
}

async function brainOf(spec: string): Promise<{ brain: Brain; diff: Difficulty; label: string }> {
  const old = spec.startsWith('old:');
  const diff = (old ? spec.slice(4) : spec) as Difficulty;
  if (!['easy', 'normal', 'hard'].includes(diff)) throw new Error(`난이도: ${spec}`);
  if (!old) return { brain: cur as unknown as Brain, diff, label: spec };
  if (!process.env.OLD) throw new Error('old: 는 OLD=<예전 ai.ts 경로> 가 있어야 한다');
  const { pathToFileURL } = await import('node:url');
  const { resolve } = await import('node:path');
  return { brain: (await import(pathToFileURL(resolve(process.env.OLD)).href)) as Brain, diff, label: spec };
}

const [sa = 'hard', sb = 'normal', sn = '40'] = process.argv.slice(2);
const games = Number(sn);
const A = await brainOf(sa);
const B = await brainOf(sb);
const [si, sh] = (process.env.SHARD ?? '0/1').split('/').map(Number);

let winA = 0, winB = 0, draws = 0, turns = 0, n = 0;
const shot = [{ dmg: 0, n: 0, miss: 0 }, { dmg: 0, n: 0, miss: 0 }];
for (let g = 0; g < games; g++) {
  if (g % sh !== si) continue;
  const seed = (Math.imul(g + 1, 0x9e3779b1) ^ 0x2545f491) >>> 0;
  const pick = new Rng(seed ^ 0x1234567);
  const map = pick.pick(RANDOM_MAP_IDS);
  const tanks = [pick.pick(RANDOM_TANK_IDS), pick.pick(RANDOM_TANK_IDS)];
  const aFirst = g % 2 === 0;
  const sides = aFirst ? [A, B] : [B, A];
  const rngs = [new Rng(seed ^ 0x5bd1e995), new Rng(seed ^ 0x27d4eb2f)];
  const setups: PlayerSetup[] = sides.map((s, i) => ({ name: s.label, tank: tanks[i], team: i as 0 | 1, ai: s.diff, items: s.brain.aiItems(s.diff, rngs[i]) as PlayerSetup['items'] }));
  const m = new Match(setups, map, seed, { sudden: 30 });
  let t = 0;
  while (!m.over && t < 200) {
    m.startTurn();
    if (m.over) break;
    t++;
    const me = m.cur;
    const s = sides[me.idx];
    const r = rngs[me.idx];
    const mv = s.brain.decideMove(m, s.diff, r);
    for (let i = 0; i < Math.abs(mv); i++) if (!m.moveStep(mv > 0 ? 1 : -1)) break;
    if (!me.alive) { m.checkWinner(); continue; }
    if (m.over) break;
    const before = me.damageDealt;
    const input = s.brain.decideShot(m, s.diff, r);
    me.facing = input.facing;
    m.fire(input);
    const st = shot[(me.idx === 0) === aFirst ? 0 : 1];
    const d = me.damageDealt - before;
    st.dmg += d; st.n++; if (d === 0) st.miss++;
  }
  n++;
  turns += t;
  const w = m.winner;
  if (w === null || w === -1) draws++;
  else if ((w === 0) === aFirst) winA++;
  else winB++;
}
const out = { a: sa, b: sb, n, winA, winB, draws, turns, shot };
if (process.env.JSON) console.log(JSON.stringify(out));
else {
  const pct = (x: number) => ((100 * x) / Math.max(1, n)).toFixed(1);
  const sd = (s: (typeof shot)[number]) => `한 발 ${(s.dmg / Math.max(1, s.n)).toFixed(1)} · 빗나감 ${((100 * s.miss) / Math.max(1, s.n)).toFixed(0)}%`;
  console.log(`${sa} vs ${sb}: ${n}판, ${sa} 승 ${pct(winA)}% · ${sb} 승 ${pct(winB)}% · 무 ${pct(draws)}% · 평균 ${(turns / Math.max(1, n)).toFixed(1)}턴`);
  console.log(`  ${sa}: ${sd(shot[0])}   ${sb}: ${sd(shot[1])}`);
}
