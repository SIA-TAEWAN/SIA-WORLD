import {
  AI_FINISH_MAX, AI_FINISH_MIN, AI_PERFECT, AI_REACT_MAX, AI_REACT_MIN, AI_SUCCESS, DT, END_AFTER_GO, JUMP_TIME, LOG_SPEED, PERFECT_TIME, SLIDE_TIME,
} from './constants';
import { makeRng, type Rng } from './rng';
import { logPos, newRunner, stepRunner, type Press, type Runner } from './sim';
import type { Obstacle } from './track';

/** AI 한 명의 계획: 출발 반응 시간과, 방해물마다 뛸지 말지 */
export interface AiPlan {
  /** GO 뒤 출발까지 (0.2~0.5초) */
  react: number;
  /** 방해물 id → 제때 점프하는가 (낮은 막대는 제때 슬라이딩하는가. 부스트 발판은 뛰면 놓친다) */
  jump: Record<number, boolean>;
  /** 방해물 id → 잘 넘을 때 바로 앞(퍼펙트 거리의 절반)에서 넘는가 (규칙 2: 속도 단계 +1). 없으면 가운데에서 넘는다 */
  perfect?: Record<number, boolean>;
  /** 이 AI 가 노린 도착 시간 (초, 기록에는 쓰지 않는다) */
  target?: number;
}

/** 퍼펙트로 넘는 방해물 (점프: 허들 · 바나나 · 통나무, 슬라이딩: 낮은 막대) */
export const canPerfect = (o: Obstacle) => o.kind === 'hurdle' || o.kind === 'banana' || o.kind === 'log' || o.kind === 'bar';

/** 이 방해물에서 '잘한 것'이 점프(낮은 막대는 슬라이딩)인가 (부스트 발판만 반대: 밟아야 이득) */
export const goodIsJump = (o: Obstacle) => o.kind !== 'boost';

/** AI가 지금 누를 버튼 (출발·점프는 true, 슬라이딩은 'slide', 안 누르면 false) */
export function aiPress(r: Runner, obs: readonly Obstacle[], plan: AiPlan): Press {
  if (r.state === 'wait') return r.t >= plan.react;
  if (r.state !== 'run') return false;
  const half = (r.v * JUMP_TIME) / 2;
  for (const o of obs) {
    if (!plan.jump[o.id]) continue;
    const perfect = !!plan.perfect?.[o.id] && canPerfect(o);
    if (o.kind === 'log') {
      const lx = logPos(r, o);
      if (lx === null || lx < r.x) continue;
      const closing = r.v + (r.logX[o.id] === undefined ? 0 : LOG_SPEED);
      if (perfect) {
        if (lx - r.x <= (PERFECT_TIME / 2) * closing) return true;
        continue;
      }
      // 공중 한가운데에서 통나무와 엇갈리게
      if (lx - r.x <= ((r.v + LOG_SPEED) * JUMP_TIME) / 2 + 0.2) return true;
      continue;
    }
    if (r.x > o.x) continue;
    if (perfect) {
      // 퍼펙트: 남은 거리가 퍼펙트 거리(0.15초 × 속도)의 절반이 되면
      if (o.x - r.x <= (PERFECT_TIME / 2) * r.v) return o.kind === 'bar' ? 'slide' : true;
      continue;
    }
    if (o.kind === 'bar') {
      // 막대가 슬라이딩 한가운데에 오게 몸을 낮춘다
      if (r.x >= o.x + o.len / 2 - (r.v * SLIDE_TIME) / 2) return 'slide';
      continue;
    }
    // 긴 진흙은 가장자리에서 뛰어 3m를 건너뛴다. 나머지는 방해물 가운데가 점프 한가운데에 오게
    const takeoff = o.kind === 'mudLong' ? o.x - 0.15 : o.x + o.len / 2 - half;
    if (r.x >= takeoff) return true;
  }
  return false;
}

/** 계획대로 혼자 달렸을 때의 도착 시간 (초). 90초 안에 못 오면 Infinity */
export function simulatePlan(obs: readonly Obstacle[], plan: AiPlan): number {
  const r = newRunner();
  const steps = Math.ceil(END_AFTER_GO / DT);
  for (let i = 0; i < steps; i++) {
    stepRunner(r, obs, aiPress(r, obs, plan));
    r.events.length = 0;
    if (r.finishMs !== null) return r.finishMs / 1000;
  }
  return Infinity;
}

function pick<T>(list: T[], rng: Rng): T {
  return list[Math.floor(rng() * list.length)];
}

/**
 * AI 계획 만들기. 방해물마다 75% 확률로 잘 넘고(낮은 막대는 같은 확률로 슬라이딩), 잘 넘는 것의 AI_PERFECT 만큼은 퍼펙트로.
 * tune=true 면 자리마다 AI_FINISH_MIN~MAX 안에서 고른 목표 시간(±0.4초)에 들도록 하나씩 바꿔 맞춘다:
 * 너무 느리면 실수 → 성공 또는 성공 → 퍼펙트, 너무 빠르면 그 반대. 끝내 목표에 못 맞추면 범위 안에만 들게.
 * 같은 시드·자리면 늘 같은 계획 (오늘의 도전은 트랙 시드가 그날 하나라 AI 도 그날 같은 계획).
 */
export function makeAiPlan(seed: number, slot: number, obs: readonly Obstacle[], tune = true): AiPlan {
  const rng = makeRng((seed ^ Math.imul(slot + 1, 0x9e3779b9)) >>> 0);
  const plan: AiPlan = { react: AI_REACT_MIN + rng() * (AI_REACT_MAX - AI_REACT_MIN), jump: {}, perfect: {} };
  const perfect = plan.perfect!;
  for (const o of obs) {
    const good = rng() < AI_SUCCESS;
    plan.jump[o.id] = goodIsJump(o) ? good : !good;
    perfect[o.id] = good && canPerfect(o) && rng() < AI_PERFECT;
  }
  if (!tune) return plan;
  const target = AI_FINISH_MIN + rng() * (AI_FINISH_MAX - AI_FINISH_MIN);
  plan.target = target;
  const ok = (o: Obstacle) => plan.jump[o.id] === goodIsJump(o);
  for (let i = 0; i < 60; i++) {
    const t = simulatePlan(obs, plan);
    const lo = Math.max(AI_FINISH_MIN, target - 0.4);
    const hi = Math.min(AI_FINISH_MAX, target + 0.4);
    if (t >= lo && t <= hi) break;
    // 목표에 못 맞춘 채 끝나도 범위 안이면 된다 (마지막 몇 번은 범위만 본다)
    if (i >= 45 && t >= AI_FINISH_MIN && t <= AI_FINISH_MAX) break;
    const tooFast = t < lo;
    // 너무 느리면: 실수 하나를 성공으로, 실수가 없으면 성공 하나를 퍼펙트로. 너무 빠르면: 퍼펙트 하나를 보통으로, 없으면 성공 하나를 실수로
    const fails = obs.filter((o) => !ok(o));
    const plain = obs.filter((o) => ok(o) && canPerfect(o) && !perfect[o.id]);
    const perf = obs.filter((o) => ok(o) && perfect[o.id]);
    const goods = obs.filter((o) => ok(o) && !perfect[o.id]);
    if (!tooFast) {
      const cand = fails.length && rng() < 0.5 ? fails : plain.length ? plain : fails;
      if (!cand.length) break;
      const o = pick(cand, rng);
      if (ok(o)) perfect[o.id] = true;
      else plan.jump[o.id] = !plan.jump[o.id];
    } else {
      const cand = perf.length && rng() < 0.6 ? perf : goods.length ? goods : perf;
      if (!cand.length) break;
      const o = pick(cand, rng);
      if (perfect[o.id]) perfect[o.id] = false;
      else plan.jump[o.id] = !plan.jump[o.id];
    }
  }
  return plan;
}
