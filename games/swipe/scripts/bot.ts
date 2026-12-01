/**
 * 손맛 맞추기: 자동 플레이로 점수 · 민 횟수 · 가장 큰 타일 분포를 본다.  npm run bot -- [판 수] [noise]
 * (사람은 자동 플레이보다 못하거나 더 잘할 수 있다 — Threes 고수는 768 · 1536 도 만든다)
 */
import { botGame } from '../src/bot.ts';

const runs = Number(process.argv[2] ?? 100), noise = Number(process.argv[3] ?? 0);
const rows: { score: number; moves: number; maxTile: number; bonuses: number }[] = [];
const t0 = Date.now();
for (let i = 1; i <= runs; i++) rows.push(botGame(i * 7919, noise).state);
const q = (k: keyof (typeof rows)[0], p: number) => { const a = rows.map(r => r[k]).sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(a.length * p))]; };
for (const k of ['score', 'moves', 'maxTile', 'bonuses'] as const) {
  console.log(k.padEnd(8), '10%', q(k, 0.1), ' 50%', q(k, 0.5), ' 90%', q(k, 0.9), ' max', q(k, 0.999));
}
const tiles = new Map<number, number>();
for (const r of rows) tiles.set(r.maxTile, (tiles.get(r.maxTile) ?? 0) + 1);
console.log('가장 큰 타일:', [...tiles].sort((a, b) => a[0] - b[0]).map(([v, n]) => `${v}×${n}`).join('  '));
console.log(`${runs}판 (noise ${noise}) ${((Date.now() - t0) / 1000).toFixed(1)}초`);
