/**
 * 서툰 사람 봇으로 첫 지역(1-1 ~ 1-5)의 클리어율을 잰다 (첫 3분 검토, npm run novice).
 * 자동 조종(autopilot.ts)은 모든 문의 결과를 계산해 고르고 무리·장애물을 피한다 — 사람보다 잘한다.
 * 여기의 봇은 사람 흉내: 판을 바꾸지 않고 손가락 x 목표만 정한다 (화면 · 서버 규칙에는 쓰지 않는다).
 *  · idle (손 안 댐): 화면을 누르지 않는다 = 길 가운데 그대로
 *  · novice (초보): 0.6초마다 한 번 본다. 문 줄이 3초 거리 안에 보이면 60% 확률로 가장 좋은 문, 아니면 아무 문.
 *    겨눔이 ±70px 흔들린다. 요괴 무리·긴 + 줄은 모른다. 장애물은 절반만 피한다. 보스 예고는 0.5초 늦게 보고 70%만 피한다.
 *  · casual (보통): 늘 가장 좋은 문, ±30px, 장애물·보스 예고는 다 피한다. 무리는 모른다.
 */
import { stageOf, stagesOf } from '../src/data/stages';
const REGION1_IDS = stagesOf(1).map((s) => s.id);
import { modsOf } from '../src/data/growth';
import { createRun, applyOp, type RunState } from '../src/game/sim';
import { tick, isOver } from '../src/game/replay';
import { OBSTACLES, RUN_SPEED } from '../src/data/balance';
import { logX } from '../src/game/sim';

type Kind = 'idle' | 'novice' | 'casual';

function mkRnd(seed: number) {
  let r = seed >>> 0;
  return () => (r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function play(stageId: string, kind: Kind, seed: number) {
  const st = stageOf(stageId)!;
  const s: RunState = createRun(st, 'rat', modsOf(JSON.parse(process.env.UP ?? '{}')));
  const rnd = mkRnd(seed);
  const p = kind === 'novice' ? { look: 36, best: 0.6, noise: 70, obs: 0.5, bossLag: 30, boss: 0.7 } : { look: 18, best: 1, noise: 30, obs: 1, bossLag: 12, boss: 1 };
  let aim = 0;
  let rowPicked = -1;
  let bandSeen = -1;
  let ticks = 0;
  let last = '';
  while (!isOver(s) && ticks < 60 * 300) {
    if (kind !== 'idle' && ticks % p.look === 0) {
      if (s.phase === 'boss') {
        if (s.boss.bands.length) {
          if (bandSeen < 0) bandSeen = ticks;
          if (ticks - bandSeen >= p.bossLag && rnd() < p.boss) {
            const [a, b] = s.boss.bands[0];
            aim = s.x > 0 ? (a - 160 < -260 ? b + 160 : a - 160) : b + 160 > 260 ? a - 160 : b + 160;
          }
        } else bandSeen = -1;
      } else {
        const obs = s.obstacles.find((o) => !o.done && o.z > s.z && o.z - s.z < 400);
        if (obs && rnd() < p.obs) {
          const x = obs.kind === 'log' ? logX(s.t + (obs.z - s.z) / RUN_SPEED, obs.id) : obs.x;
          const h = OBSTACLES[obs.kind].half;
          aim = x > 0 ? x - h - 90 : x + h + 90;
        } else {
          const next = s.gates.filter((g) => !g.used && !g.rail && g.z > s.z && g.z - s.z < 900).sort((a, b) => a.z - b.z)[0];
          if (next && next.row !== rowPicked) {
            rowPicked = next.row;
            const row = s.gates.filter((g) => g.row === next.row);
            const val = (g: (typeof row)[number]) => applyOp(s.troops, g.op, g.v, s.leader.timesMul);
            const g = rnd() < p.best ? row.reduce((a, b) => (val(b) > val(a) ? b : a)) : row[Math.floor(rnd() * row.length)];
            aim = Math.round((g.x0 + g.x1) / 2 + (rnd() * 2 - 1) * p.noise);
          }
        }
      }
    }
    tick(s, Math.round(aim));
    for (const e of s.events) {
      const l = e.type === 'gate' ? e.before - e.after : 'lost' in e ? (e as { lost: number }).lost : 0;
      if (l > 0) last = e.type === 'gate' ? 'gate' : e.type;
    }
    s.events.length = 0;
    ticks++;
  }
  return { last, phase: s.boss.hp < s.boss.max ? 'boss' : 'run', clear: s.phase === 'clear', troops: s.troops, sec: ticks / 60, prog: s.z / (st.bossZ - 200) };
}

const N = 200;
for (const kind of ['idle', 'novice', 'casual'] as Kind[]) {
  const line: string[] = [];
  for (const id of REGION1_IDS) {
    let c = 0;
    let sec = 0;
    const why: Record<string, number> = {};
    for (let i = 0; i < (kind === 'idle' ? 1 : N); i++) {
      const r = play(id, kind, 1000 + i * 7919);
      if (r.clear) c++;
      else if (kind === 'novice') why[`${r.last}@${r.phase}`] = (why[`${r.last}@${r.phase}`] ?? 0) + 1;
      sec += r.sec;
    }
    const n = kind === 'idle' ? 1 : N;
    line.push(`${id} ${Math.round((c / n) * 100)}% (${Math.round(sec / n)}s)`);
    if (process.env.WHY && kind === 'novice') console.log(id, JSON.stringify(why));
  }
  console.log(kind.padEnd(7), line.join(' | '));
}
