// 이름 붙은 탄막 패턴. 스테이지 데이터(waves)는 이 이름만 적는다.
// 기본 함수(aimed · nway · ring · spiral · laser)를 조합해 이름 붙은 패턴을 만든다.
// 속도는 "보통" 기준이고, 실제 속도는 Sim.addBullet 이 난이도 배율(speedMul)을 곱한다.
import type { Sim } from './sim.ts';
import { PI, atan2, cos, sin } from './dmath.ts';

// ---------------- 기본 함수 ----------------
/** 조준탄: 기체를 향해 한 발 */
export function aimed(sim: Sim, x: number, y: number, speed: number, big = false) {
  const a = atan2(sim.py - y, sim.px - x);
  sim.addBullet(x, y, cos(a) * speed, sin(a) * speed, big);
}

/** n-way: 기준 각도(없으면 기체 방향)를 가운데로 부채꼴 n발 */
export function nway(sim: Sim, x: number, y: number, speed: number, n: number, spread: number, angle?: number, big = false) {
  const base = angle ?? atan2(sim.py - y, sim.px - x);
  for (let i = 0; i < n; i++) {
    const a = n === 1 ? base : base - spread / 2 + (spread * i) / (n - 1);
    sim.addBullet(x, y, cos(a) * speed, sin(a) * speed, big);
  }
}

/** 원형: 360도로 n발 */
export function ring(sim: Sim, x: number, y: number, speed: number, n: number, offset = 0, big = false, turn = 0) {
  for (let i = 0; i < n; i++) {
    const a = offset + (PI * 2 * i) / n;
    sim.addBullet(x, y, cos(a) * speed, sin(a) * speed, big, turn);
  }
}

/** 나선: 시간(t)에 따라 돌아가는 팔 arms 개 */
export function spiral(sim: Sim, x: number, y: number, speed: number, arms: number, t: number, turn = 0.18) {
  ring(sim, x, y, speed, arms, t * turn);
}

/** 레이저 (임시): 기체 방향으로 촘촘한 탄 한 줄. M2 에서 예고선 + 판정 띠로 바꾼다 */
export function laser(sim: Sim, x: number, y: number, speed: number, len = 10) {
  const a = atan2(sim.py - y, sim.px - x);
  for (let i = 0; i < len; i++) {
    const s = speed + i * 0.35;
    sim.addBullet(x, y, cos(a) * s, sin(a) * s);
  }
}

// ---------------- 이름 붙은 패턴 ----------------
export const PATTERNS = {
  /** 소형기: 느린 조준탄 한 발 */
  aim1: (sim: Sim, x: number, y: number) => aimed(sim, x, y, 4.2),
  /** 중형기: 조준 3-way */
  aim3: (sim: Sim, x: number, y: number) => nway(sim, x, y, 4.6, 3, 0.5),
  /** 중형기: 원형 16발 (번갈아 반 칸 비켜 쏜다) */
  ring16: (sim: Sim, x: number, y: number, t: number) => ring(sim, x, y, 3.6, 16, (Math.floor(t / 90) % 2) * (PI / 16), true),
  /** 중형기: 조준 3-way 와 원형을 번갈아 */
  medMix: (sim: Sim, x: number, y: number, t: number) => {
    if (Math.floor(t / 10) % 2) ring(sim, x, y, 3.4, 14, t * 0.1, true);
    else nway(sim, x, y, 5, 5, 0.7);
  },
  spiral4: (sim: Sim, x: number, y: number, t: number) => spiral(sim, x, y, 3.4, 4, t),
  laser: (sim: Sim, x: number, y: number) => laser(sim, x, y, 7),
  /** 2 바다: 물속에서 솟아 쏘는 원형 8발 */
  rise8: (sim: Sim, x: number, y: number, t: number) => ring(sim, x, y, 3.2, 8, t * 0.3),
  /** 큰 조준탄 한 발 */
  bigAim: (sim: Sim, x: number, y: number) => aimed(sim, x, y, 4.4, true),
  /** 아래로 퍼지는 넓은 부채 9발 */
  fan9: (sim: Sim, x: number, y: number) => nway(sim, x, y, 3.6, 9, 1.6, PI / 2),
  /** 4 벚꽃: 휘어 도는 꽃잎 탄 (좌우 번갈아 돈다) */
  petal: (sim: Sim, x: number, y: number, t: number) => ring(sim, x, y, 2.8, 10, t * 0.05, false, (Math.floor(t / 30) % 2 ? 1 : -1) * 0.012),
  /** 4 벚꽃: 꽃잎 부채 (곡선) */
  petalFan: (sim: Sim, x: number, y: number, t: number) => {
    const turn = (Math.floor(t / 40) % 2 ? 1 : -1) * 0.009;
    for (let i = 0; i < 6; i++) { const a = PI / 2 - 0.9 + i * 0.36; sim.addBullet(x, y, cos(a) * 3.4, sin(a) * 3.4, false, turn); }
  },
  /** 5 구름 위: 기체 자리에 번개 예고 */
  thunder: (sim: Sim) => sim.addBolt(sim.px, 80),
  /** 5 구름 위: 번개 두 줄 (기체 양옆) */
  thunder2: (sim: Sim) => { sim.addBolt(sim.px - 170, 70); sim.addBolt(sim.px + 170, 70); },
  /** 11 화산: 기체 자리에 아래에서 솟는 불기둥 */
  pillar: (sim: Sim) => sim.addBolt(sim.px, 70, true),
  pillar2: (sim: Sim) => { sim.addBolt(sim.px - 180, 60, true); sim.addBolt(sim.px + 180, 60, true); },
  /** 6 늪: 느린 큰 탄 원형 */
  slowRing: (sim: Sim, x: number, y: number, t: number) => ring(sim, x, y, 2.4, 12, t * 0.07, true),
  /** 빠른 조준 5-way */
  aim5: (sim: Sim, x: number, y: number) => nway(sim, x, y, 5.2, 5, 0.6),
  /** 이무기: 몸을 따라 흩뿌리는 나선 2팔 */
  serpent: (sim: Sim, x: number, y: number, t: number) => spiral(sim, x, y, 3.6, 2, t, 0.23),
  /** 게 집게: 아래로 넓게 퍼지는 7-way */
  clawFan: (sim: Sim, x: number, y: number) => nway(sim, x, y, 3.8, 7, 1.3, PI / 2),

  // ---- 2026-12-13 패턴 늘림 (규칙 4) — 잡몹이 모두 조준 1발만 쏘던 것을 섞는다. 탄 수는 비슷하게 (fireEvery 를 탄 수만큼 늘려 쓴다) ----
  /** 소형기: 기체 쪽으로 빠르기가 다른 2발 (한 줄로 날아온다) */
  aimLine: (sim: Sim, x: number, y: number) => { aimed(sim, x, y, 3.6); aimed(sim, x, y, 4.6); },
  /** 소형기: 곧장 아래로 살짝 벌어진 2발 (조준하지 않는다 — 옆으로 비키면 된다) */
  down2: (sim: Sim, x: number, y: number) => nway(sim, x, y, 4, 2, 0.32, PI / 2),
  /** 중형기: 도는 3팔 나선 */
  spin3: (sim: Sim, x: number, y: number, t: number) => spiral(sim, x, y, 3.2, 3, t, 0.21),
  /** 중형기: 아래로 5-way, 가운데가 좌우로 흔들린다 */
  swingFan: (sim: Sim, x: number, y: number, t: number) => nway(sim, x, y, 3.8, 5, 0.9, PI / 2 + sin(t / 45) * 0.7),
  /** 중형기: 큰 탄 십자 4발이 조금씩 돌고, 사이에 조준 1발 */
  cross4: (sim: Sim, x: number, y: number, t: number) => { ring(sim, x, y, 3.4, 4, t * 0.035, true); aimed(sim, x, y, 4.4); },
  /** 중형기: 원형 8발 + 조준 3-way (번갈아 반 칸 비켜) */
  aimRing: (sim: Sim, x: number, y: number, t: number) => {
    ring(sim, x, y, 3, 8, (Math.floor(t / 60) % 2) * (PI / 8));
    nway(sim, x, y, 4.4, 3, 0.36);
  },
  /** 중형기 · 보스: 좌우로 휘어 도는 원형 6발 두 겹 (한 겹은 시계, 한 겹은 반시계) */
  twist: (sim: Sim, x: number, y: number, t: number) => {
    ring(sim, x, y, 2.9, 6, t * 0.04, false, 0.01);
    ring(sim, x, y, 2.9, 6, t * 0.04 + PI / 6, false, -0.01);
  },
} satisfies Record<string, (sim: Sim, x: number, y: number, t: number) => void>;

export type PatternName = keyof typeof PATTERNS;
