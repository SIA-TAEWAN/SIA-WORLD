// 서툰 사람 봇으로 아케이드 스테이지 1 성공률을 잰다 (첫 3분 검토, 2026-12-10).
//   npm run novice -- [판 수] [ship]   (판마다 몇 초 — 3단계 × 16판이면 몇 분)
//   STAGE=1,5,12 = 다른 스테이지도 (각 스테이지를 처음부터, 파워 1 · 목숨 3 — 패턴을 바꾼 뒤 난이도가 갑자기 오르지 않았는지 비교)
// 봇 3단계 (사람 흉내): 몇 스텝마다 한 번만 판단(반응 느림) · 짧게만 내다봄 · 가끔 엉뚱한 방향 · 폭탄은 늦게/가끔.
// 손가락을 계속 대고 있는 것으로 친다 (차지샷은 거의 안 씀). 기체 = 청룡호(처음 열린 기체), 난이도 보통.
import { NO_INPUT, Sim, type Input, type SimSnap } from '../src/game/sim';
import { STAGES } from '../src/data/stages';
import type { ShipId } from '../src/data/ships';

interface Level { name: string; every: number; look: number; err: number; bomb: number }
const LEVELS: Level[] = [
  { name: 'decent', every: 8, look: 30, err: 0.08, bomb: 0.8 },
  { name: 'novice', every: 14, look: 22, err: 0.2, bomb: 0.4 },
  { name: 'clumsy', every: 20, look: 16, err: 0.3, bomb: 0.2 },
];
const KEYS: [number, number][] = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export interface NoviceResult { missAt: number[]; body: number; clear: boolean; sec: number; firstMiss: number; misses: number; bossAt: number; deathInBoss: boolean }

export function playStage1(lv: Level, seed: number, ship: ShipId = 'dragon', maxSec = 400, cont = false, stage = 1): NoviceResult {
  const opt = { seed, ship, waves: STAGES[stage - 1], stage, difficulty: 'normal' as const };
  const sim = new Sim(opt);
  const r = mulberry(seed ^ 0x5bd1e995);
  let firstMiss = -1, bossAt = -1, body = 0;
  const missAt: number[] = [];
  for (;;) {
    // 이어하기 (아케이드 1회 — 사람도 첫 판에 대개 누른다): CONT=1 일 때만
    if (sim.state === 'over' && cont && !sim.continued) sim.continueRun();
    if (!(sim.state === 'play' && sim.frame < maxSec * 60)) break;
    const snap: SimSnap = sim.snapshot();
    let best: Input = NO_INPUT, bestScore = -Infinity, bestHurt = true;
    for (const [kx, ky] of KEYS) {
      const c = Sim.restore(opt, snap);
      const m0 = c.misses;
      const inp: Input = { ...NO_INPUT, kx, ky, charge: true };
      for (let k = 0; k < lv.look && c.state === 'play'; k++) c.step(k < lv.every ? inp : { ...NO_INPUT, charge: true });
      const hurt = c.misses > m0 || c.state === 'over';
      const tg = c.target(c.px, c.py);
      let score = -Math.abs(c.py - 1040) * 0.5 - (tg ? Math.abs(c.px - tg.x) : Math.abs(c.px - 360) * 0.3);
      if (hurt) score -= 1e6;
      if (score > bestScore) { bestScore = score; best = inp; bestHurt = hurt; }
    }
    // 사람의 실수: 가끔 엉뚱한 쪽으로
    if (r() < lv.err) { const [kx, ky] = KEYS[Math.floor(r() * KEYS.length)]; best = { ...NO_INPUT, kx, ky, charge: true }; }
    const bomb = bestHurt && sim.bombs > 0 && r() < lv.bomb;
    for (let k = 0; k < lv.every && sim.state === 'play'; k++) {
      const m0 = sim.misses;
      sim.step({ ...best, bomb: bomb && k === 0 });
      if (sim.misses > m0) {
        if (firstMiss < 0) firstMiss = sim.frame / 60;
        missAt.push(sim.frame / 60);
        if (sim.en.some(e => e.alive && e.kind !== 'ground' && Math.hypot(e.x - sim.px, e.y - sim.py) < e.r * 0.7 + 12)) body++;
      }
      if (bossAt < 0 && sim.boss && sim.boss.def.kind === 'stage') bossAt = sim.frame / 60;
    }
  }
  return { missAt, body, clear: sim.state === 'clear', sec: sim.frame / 60, firstMiss, misses: sim.misses, bossAt, deathInBoss: sim.state === 'over' && !!sim.boss };
}

const hist = (a: number[]) => { const h: Record<number, number> = {}; for (const v of a) { const k = Math.floor(v / 10) * 10; h[k] = (h[k] ?? 0) + 1; } return h; };
if (!process.env.VITEST) {
  // 시험용: S1_BS = 스테이지 1 탄 속도 배율을 바꿔 본다 · LV = 이 봇만 (쉼표) · CONT=1 = 게임오버 뒤 이어하기 1회
  const st1 = STAGES[0] as { bulletSpeed?: number };
  if (process.env.S1_BS) st1.bulletSpeed = Number(process.env.S1_BS);
  console.log(`${process.env.CONT === '1' ? '이어하기 1회 · ' : ''}스테이지 1: 탄 속도 ×${st1.bulletSpeed ?? 1}`);
  const n = Number(process.argv.slice(2).find(a => /^\d+$/.test(a))) || 30;
  const ship = (process.argv.slice(2).find(a => /^[a-z]+$/.test(a)) || 'dragon') as ShipId;
  for (const stage of (process.env.STAGE ?? '1').split(',').map(Number)) for (const lv of LEVELS.filter(l => !process.env.LV || process.env.LV.split(',').includes(l.name))) {
    const rs = Array.from({ length: n }, (_, i) => playStage1(lv, 1000 + i * 7919, ship, 400, process.env.CONT === '1', stage));
    const clr = rs.filter(x => x.clear).length;
    const fm = rs.map(x => x.firstMiss).filter(x => x >= 0).sort((a, b) => a - b);
    const deaths = rs.filter(x => !x.clear);
    const avg = (a: number[]) => (a.length ? (a.reduce((s, v) => s + v, 0) / a.length).toFixed(0) : '-');
    console.log(`${lv.name.padEnd(7)} 스테이지${stage} 클리어 ${clr}/${n} (${Math.round(clr / n * 100)}%) · 첫 피격 중앙값 ${fm.length ? fm[Math.floor(fm.length / 2)].toFixed(0) : '-'}초 · 평균 피격 ${avg(rs.map(x => x.misses))}회`
      + ` · 몸통 충돌 ${rs.reduce((a, x) => a + x.body, 0)}/${rs.reduce((a, x) => a + x.misses, 0)}`
      + ` · 피격 시각(10초 단위) ${JSON.stringify(hist(rs.flatMap(x => x.missAt)))}`
      + ` · 진 판 평균 ${avg(deaths.map(x => x.sec))}초 (보스전에서 ${deaths.filter(x => x.deathInBoss).length}/${deaths.length}) · 1분 안 피격 ${rs.filter(x => x.firstMiss >= 0 && x.firstMiss < 60).length}/${n}`);
  }
}
