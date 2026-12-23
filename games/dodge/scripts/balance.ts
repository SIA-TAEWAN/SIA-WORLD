/**
 * 밸런스 확인: AI 끼리 경기를 많이 돌려 본다.
 *   npm run balance -- [판 수=60] [수준=normal]
 * - 같은 팀끼리 (진영 치우침), 선수별 승률 (무작위 4명 팀), 필살슛 쓴 횟수 · 맞힘, 경기 시간 · 끝난 이유.
 */
import { AI_LEVEL, ZODIAC_IDS, type Level } from '../src/game/data.ts';
import { createMatch, step } from '../src/game/sim.ts';
import { pvpSetup } from '../src/game/setup.ts';

const N = Number(process.argv[2] ?? 60);
const LV = (process.argv[3] ?? 'normal') as Level;
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
const pick = () => [...ZODIAC_IDS].sort(() => rnd() - 0.5).slice(0, 4);

function run(a: string[], b: string[], s: number) {
  const setup = pvpSetup(s, { team: a, name: 'A' }, { team: b, name: 'B' }, 'off');
  setup.human = [false, false];
  setup.teams[0].skill = AI_LEVEL[LV];
  setup.teams[1].skill = AI_LEVEL[LV];
  const m = createMatch(setup);
  const ev: Record<string, number> = {};
  while (!m.over && m.tick < 60 * 60 * 6) for (const e of step(m, [null, null])) { ev[e.k] = (ev[e.k] ?? 0) + 1; if (e.k === 'catch' && e.just) ev.just = (ev.just ?? 0) + 1; if (e.k === 'throw' && e.just) ev.counter = (ev.counter ?? 0) + 1; }
  return { m, ev };
}

const side = [0, 0, 0];
const why: Record<string, number> = {};
const win: Record<string, [number, number]> = {};
let secs = 0;
const ev: Record<string, number> = {};
for (let i = 0; i < N; i++) {
  const a = pick(); const b = pick();
  const { m, ev: e } = run(a, b, 1000 + i);
  const w = m.over?.winner ?? -1;
  side[w === -1 ? 2 : w]++;
  why[m.over?.why ?? 'none'] = (why[m.over?.why ?? 'none'] ?? 0) + 1;
  secs += m.tick / 60;
  for (const [k, v] of Object.entries(e)) ev[k] = (ev[k] ?? 0) + v;
  if (w !== -1) for (const [t, ids] of [[0, a], [1, b]] as const) for (const id of ids) {
    const r = (win[id] ??= [0, 0]);
    r[1]++;
    if (t === w) r[0]++;
  }
}
console.log(`${N}판 (${LV}) — 왼쪽 ${side[0]} · 오른쪽 ${side[1]} · 무승부 ${side[2]} · 평균 ${Math.round(secs / N)}초`, why);
console.log('사건 (판당):', Object.fromEntries(Object.entries(ev).map(([k, v]) => [k, +(v / N).toFixed(1)])));
for (const [id, [w, n]] of Object.entries(win).sort((x, y) => y[1][0] / y[1][1] - x[1][0] / x[1][1])) console.log(`${id.padEnd(8)} ${String(Math.round((100 * w) / n)).padStart(3)}% (${n}판)`);
