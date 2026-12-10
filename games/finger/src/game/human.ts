import { scoreShot } from './autopilot';
import { canSpecial, cloneRun, playShot, type RunState, type ShotInput } from '../sim';

/**
 * 사람 흉내 플레이어 (밸런스 보정 npm run calib · tests/balance.test.ts · scripts/human.ts).
 * 자동 조종(autopilot.ts)은 모든 각도를 끝까지 미리 돌려 보므로 사람보다 훨씬 강하다 — 그 기준으로 맞춘 판은
 * 실제 사람이 1.5~2배 턴이 걸렸다. 그래서 보정은 '보통 사람'을 기준으로 한다.
 *  · decent (보통 사람): 살아 있는 요괴마다 곧게 겨눈 수(힘 60 · 100) 중 결과가 가장 좋은 것. 벽 튕기기 계산은 못 한다.
 *  · novice (초보): 가장 가까운 요괴를 힘 75 로, 각도가 ±6° 흔들린다 (씨앗 고정 난수라 같은 씨앗이면 늘 같다).
 * 필살기는 둘 다 되는 대로 쓴다. 화면·서버 규칙에는 쓰지 않는다 (Math.atan2 를 써도 된다).
 */

type Pilot = (s: RunState) => ShotInput;

/** 지금 쏠 대원에서 점 f 를 곧게 겨눈 각도 (0.1° 단위) */
export function aimAt(s: RunState, f: { x: number; y: number }): number {
  const h = s.heroes[s.cur];
  return Math.round((Math.atan2(f.y - h.y, f.x - h.x) * 1800) / Math.PI + 3600) % 3600;
}

const aliveFoes = (s: RunState) => s.foes.filter((f) => f.alive);

/** 보통 사람이 고를 힘 */
export const DECENT_POWERS = [60, 100];

/** 보통 사람: 요괴마다 곧게 겨눈 수 중 가장 좋은 것 */
export const decent: Pilot = (s) => {
  const sp: 0 | 1 = canSpecial(s) ? 1 : 0;
  let best: ShotInput = { a: 2700, p: 75, s: sp };
  let bestSc = -Infinity;
  for (const f of aliveFoes(s))
    for (const p of DECENT_POWERS) {
      const inp: ShotInput = { a: aimAt(s, f), p, s: sp };
      const c = cloneRun(s);
      const sc = scoreShot(s, c, playShot(c, inp));
      if (sc > bestSc) {
        bestSc = sc;
        best = inp;
      }
    }
  return best;
};

/** 초보: 가장 가까운 요괴를 겨누고 힘 75, 각도 ±6° 흔들림 */
export function novice(seed: number): Pilot {
  let r = seed >>> 0;
  const rnd = () => (r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296;
  return (s) => {
    const h = s.heroes[s.cur];
    const d = (f: { x: number; y: number }) => (f.x - h.x) ** 2 + (f.y - h.y) ** 2;
    const fs = aliveFoes(s).sort((a, b) => d(a) - d(b));
    const a = fs.length ? aimAt(s, fs[0]) : 2700;
    return { a: (a + Math.round((rnd() * 2 - 1) * 60) + 3600) % 3600, p: 75, s: canSpecial(s) ? 1 : 0 };
  };
}

/** 초보 측정에 쓰는 씨앗 셋 */
export const NOVICE_SEEDS = [7919, 15838, 23757];
