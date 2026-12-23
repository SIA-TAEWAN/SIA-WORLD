/**
 * 연승전 길이 재기: 내 팀을 AI(동료 실력 AI_MATE = 꽤 하는 사람)가 몰아 질 때까지 돌린다.
 *   npm run streak -- [n=200]
 * 규칙은 화면(ui/app.ts startStreak)과 같다: 상대는 리그 요괴 팀 무작위, 1~2번째 쉬움 · 3~5번째 보통 · 6번째부터 어려움,
 * 탈락한 선수는 다음 경기에 빠진 채 시작하고 이길 때마다 가장 오래 빠져 있던 한 명이 돌아온다.
 */
import { AI_MATE, streakLevel } from '../src/game/data.ts';
import { streakSetup } from '../src/game/setup.ts';
import { createMatch, step } from '../src/game/sim.ts';

const n = Number(process.argv.slice(2).filter((a) => a !== '--')[0] ?? 200);
const team = ['rat', 'ox', 'tiger', 'rabbit'];
let seed = 12345;
const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
const hist: number[] = [];
let sec = 0; let games = 0;
for (let k = 0; k < n; k++) {
  let wins = 0;
  let out: string[] = [];
  for (;;) {
    const s = streakSetup(streakLevel(wins + 1), 1 + Math.floor(rnd() * 8), { seed: Math.floor(rnd() * 2 ** 31), myTeam: team, out, cutin: 'off' });
    s.human = [false, false];
    s.teams[0].skill = AI_MATE;
    const m = createMatch(s);
    for (let i = 0; i < 40000 && !m.over; i++) step(m, [null, null]);
    sec += m.tick / 60; games++;
    if (m.over?.winner !== 0) break;
    wins++;
    const mine = m.p.filter((q) => q.team === 0);
    const hit = [...mine.filter((q) => q.slot === 3 && q.i % 4 !== 3), ...mine.filter((q) => q.slot < 3 && q.st === 'out' && !out.includes(q.id)).sort((a, b) => b.outT - a.outT)].map((q) => q.id);
    out = [...out, ...hit].slice(1, 3);
    if (wins >= 60) break;
  }
  hist.push(wins);
}
hist.sort((a, b) => a - b);
const avg = hist.reduce((a, b) => a + b, 0) / n;
const pct = (x: number) => Math.round((hist.filter((w) => w >= x).length / n) * 100);
console.log(`연승전 ${n}번 (AI_MATE): 평균 ${avg.toFixed(1)}연승 · 중앙 ${hist[Math.floor(n / 2)]} · 최고 ${hist[n - 1]} · 1승 이상 ${pct(1)}% · 3연승 이상 ${pct(3)}% · 5연승 이상 ${pct(5)}% · 7연승 이상 ${pct(7)}% · 경기당 ${Math.round(sec / games)}초`);
