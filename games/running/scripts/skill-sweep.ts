/**
 * 실력별 기록 차이 재기 (밸런스 점검용, 규칙과 무관).
 * 사람처럼 누르는 봇 네 단계(고수 · 잘함 · 보통 · 초보)가 여러 날의 오늘의 도전 트랙을 달린 평균 · 최저 · 최고 기록을 찍는다.
 * 봇은 방해물에 닿기까지 남은 시간(ttc)이 '노리는 값 + 손 떨림'이 되는 걸음에 누른다 (손 떨림은 판마다 시드로 같게).
 *   node --experimental-strip-types scripts/skill-sweep.ts [날 수=30]
 */
import { DT, END_AFTER_GO, LOG_SPEED } from '../../../supabase/functions/_shared/race/constants.ts';
import { dailyTrack } from '../../../supabase/functions/_shared/race/daily.ts';
import { makeRng } from '../../../supabase/functions/_shared/race/rng.ts';
import { logPos, newRunner, stepRunner, type Press } from '../../../supabase/functions/_shared/race/sim.ts';
import type { Obstacle } from '../../../supabase/functions/_shared/race/track.ts';

interface Skill {
  name: string;
  /** 출발 반응 (초): 평균 · 흔들림 */
  react: number;
  reactSd: number;
  /** 방해물 앞 몇 초에 누르나 (ttc 목표) · 손 떨림 표준편차 */
  aim: number;
  sd: number;
  /** 진흙을 뛰어넘으려 하는가 (확률) */
  mud: number;
  /** 아무것도 없는데 누르는 헛점프 (초당 확률) */
  waste: number;
}

export const SKILLS: Skill[] = [
  { name: '고수', react: 0.12, reactSd: 0.03, aim: 0.07, sd: 0.025, mud: 1, waste: 0 },
  { name: '잘함', react: 0.22, reactSd: 0.05, aim: 0.12, sd: 0.045, mud: 1, waste: 0 },
  { name: '보통', react: 0.32, reactSd: 0.08, aim: 0.2, sd: 0.07, mud: 0.5, waste: 0.05 },
  { name: '초보', react: 0.5, reactSd: 0.15, aim: 0.22, sd: 0.12, mud: 0, waste: 0.25 },
];

function gauss(rng: () => number): number {
  const u = Math.max(1e-9, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** 한 판: 기록(ms, 못 오면 null) · 넘어짐 수 */
export function runBot(obs: readonly Obstacle[], s: Skill, seed: number): { ms: number | null; falls: number; perfects: number } {
  const rng = makeRng(seed);
  const react = Math.max(0.01, s.react + gauss(rng) * s.reactSd);
  // 방해물마다 이번 판의 누르는 시점 (ttc), 진흙을 뛸지
  const aim: Record<number, number> = {};
  const tryMud: Record<number, boolean> = {};
  for (const o of obs) {
    aim[o.id] = s.aim + gauss(rng) * s.sd;
    tryMud[o.id] = rng() < s.mud;
  }
  const done = new Set<number>();
  const r = newRunner();
  let falls = 0;
  let perfects = 0;
  for (let i = 0; i < Math.ceil(END_AFTER_GO / DT); i++) {
    let press: Press = false;
    if (r.state === 'wait') press = r.t >= react;
    else if (r.state === 'run') {
      const v = Math.max(r.v, 1);
      for (const o of obs) {
        if (done.has(o.id)) continue;
        if (o.kind === 'boost') continue;
        const mud = o.kind === 'mudShort' || o.kind === 'mudLong';
        if (mud && !tryMud[o.id]) continue;
        let start = o.x;
        let closing = v;
        if (o.kind === 'log') {
          const lx = logPos(r, o);
          if (lx === null) continue;
          start = lx;
          closing = v + (r.logX[o.id] === undefined ? 0 : LOG_SPEED);
        }
        if (start + o.len < r.x) {
          done.add(o.id);
          continue;
        }
        if (start < r.x) continue;
        const ttc = (start - r.x) / closing;
        const want = mud ? Math.max(0.005, s.sd * 0.5 + 0.01) : aim[o.id];
        if (ttc <= want) {
          press = o.kind === 'bar' ? 'slide' : 'jump';
          done.add(o.id);
        }
        break;
      }
      if (!press && s.waste > 0 && rng() < s.waste * DT) press = 'jump';
    }
    stepRunner(r, obs, press);
    for (const ev of r.events) {
      if (ev === 'hurdle' || ev === 'banana' || ev === 'log' || ev === 'bar') falls++;
      if ((ev as string) === 'perfect') perfects++;
    }
    r.events.length = 0;
    if (r.finishMs !== null) break;
  }
  return { ms: r.finishMs, falls, perfects };
}

function day(i: number): string {
  const t = new Date(Date.UTC(2026, 11, 1) + i * 86400000);
  return t.toISOString().slice(0, 10);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const days = Number(process.argv[2] ?? 30);
  console.log(`날 ${days}개 × 판 5개씩`);
  for (const s of SKILLS) {
    const times: number[] = [];
    let falls = 0;
    let perfects = 0;
    let dnf = 0;
    for (let d = 0; d < days; d++) {
      const obs = dailyTrack(day(d));
      for (let k = 0; k < 5; k++) {
        const res = runBot(obs, s, d * 100 + k + 1);
        if (res.ms === null) dnf++;
        else times.push(res.ms);
        falls += res.falls;
        perfects += res.perfects;
      }
    }
    times.sort((a, b) => a - b);
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    const n = days * 5;
    console.log(
      `${s.name}: 평균 ${(avg / 1000).toFixed(2)}초 · 최저 ${(times[0] / 1000).toFixed(2)} · 최고 ${(times[times.length - 1] / 1000).toFixed(2)}` +
        ` · 판당 넘어짐 ${(falls / n).toFixed(2)} · 퍼펙트 ${(perfects / n).toFixed(1)}${dnf ? ` · 미완주 ${dnf}` : ''}`,
    );
  }
}
