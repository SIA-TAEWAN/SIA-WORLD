// 서툰 사람 봇으로 한 판 길이 · 점수를 잰다 (첫 3분 검토용, 규칙은 건드리지 않음).
// node --experimental-strip-types scripts/novice.ts [판 수]
import { World, clampX } from '../src/game/world.ts';
import { BOX_W, TICKS } from '../src/rules.ts';

type Bot = 'novice' | 'decent';
function rnd(s: { v: number }) { s.v = (s.v * 1103515245 + 12345) >>> 0; return s.v / 2 ** 32; }

function play(seed: number, bot: Bot) {
  const w = new World(seed);
  const r = { v: seed * 7 + 1 };
  let waitUntil = 0, firstMerge = -1;
  const maxT = TICKS * 60 * 30;
  while (!w.over && w.tick < maxT) {
    if (w.canDrop() && w.tick >= waitUntil) {
      let x: number;
      if (bot === 'novice') x = 20 + rnd(r) * (BOX_W - 40);
      else {
        // 같은 단계 과일 중 가장 위에 있는 것 위로, 없으면 왼쪽 · 오른쪽 번갈아 (조준 ±25px)
        let best: { x: number; y: number } | null = null;
        for (const f of w.fruits.values()) if (f.level === w.cur && (!best || f.body.position.y < best.y)) best = { x: f.body.position.x, y: f.body.position.y };
        x = best ? best.x : (w.log.length % 2 ? 60 : BOX_W - 60);
        x += (rnd(r) - 0.5) * 50;
      }
      w.drop(clampX(x, w.cur));
      // 사람의 다음 손: 서툰 사람 0.8~2.5초, 보통 0.6~1.5초
      waitUntil = w.tick + Math.round(TICKS * (bot === 'novice' ? 0.8 + rnd(r) * 1.7 : 0.6 + rnd(r) * 0.9));
    }
    const ev = w.step();
    if (ev.length && firstMerge < 0) firstMerge = w.tick / TICKS;
  }
  const out = { sec: w.tick / TICKS, drops: w.log.length, score: w.score, top: w.topFruit, firstMerge };
  w.destroy();
  return out;
}

const n = Number(process.argv[2] ?? 20);
for (const bot of ['novice', 'decent'] as Bot[]) {
  const rs = Array.from({ length: n }, (_, i) => play(1000 + i, bot));
  const avg = (k: keyof (typeof rs)[0]) => (rs.reduce((a, b) => a + b[k], 0) / rs.length).toFixed(1);
  const sorted = rs.map(x => x.sec).sort((a, b) => a - b);
  const tops: Record<number, number> = {};
  for (const x of rs) tops[x.top] = (tops[x.top] ?? 0) + 1;
  console.log(bot, { n, sec: avg('sec'), secMin: sorted[0].toFixed(0), secMed: sorted[n >> 1].toFixed(0), secMax: sorted[n - 1].toFixed(0), drops: avg('drops'), score: avg('score'), firstMerge: avg('firstMerge'), tops });
}
