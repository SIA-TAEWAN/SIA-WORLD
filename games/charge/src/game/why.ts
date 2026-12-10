import type { SimEvent } from './sim';

/**
 * 결과 창의 "왜 졌나" (화면 전용, 판 규칙과 무관).
 * 판 이벤트에서 마지막으로 대원을 잃은 까닭과 지나온 파란 문(대원이 는 문) 수를 모은다.
 */

export type LossCause = 'clash' | 'fire' | 'obstacle' | 'bossHit' | 'burn' | 'gate';

export interface LossWhy {
  cause: LossCause | null;
  /** 지나서 대원이 늘어난 문 수 */
  good: number;
}

export function noteLoss(w: LossWhy, e: SimEvent): void {
  switch (e.type) {
    case 'gate':
      if (e.after > e.before) w.good++;
      else if (e.after < e.before) w.cause = 'gate';
      return;
    case 'clash':
    case 'fire':
    case 'obstacle':
    case 'bossHit':
    case 'burn':
      if (e.lost > 0) w.cause = e.type;
      return;
  }
}

const LINES: Record<LossCause, [string, string]> = {
  clash: ['요괴 무리와 부딪혀 모두 쓰러졌어요', '파란 문으로 대원을 먼저 늘리고, 더 많은 무리는 옆으로 피하세요'],
  fire: ['멀리서 쏘는 요괴에게 맞았어요', '빨리 다가가 쓰러뜨리거나 다른 줄로 비키세요'],
  obstacle: ['장애물에 걸렸어요', '통나무 · 칼날 · 구덩이는 옆으로 비켜 가세요'],
  bossHit: ['보스 공격에 맞았어요', '바닥이 빨갛게 깜빡이면 그 자리에서 옆으로 비키세요'],
  burn: ['불길 위에 서 있었어요', '보스가 친 자리에 남은 불길을 피하세요'],
  gate: ['빨간 문을 지나 대원이 사라졌어요', '파란 문(+ ×)을 고르세요. +문 · −문은 쏠수록 숫자가 올라요'],
};

/** 전멸한 판의 [까닭, 다음에 할 일]. 파란 문을 하나도 못 지났으면 그것부터 알려 준다 */
export function lossLine(w: LossWhy): [string, string] | null {
  // 빨간 문(− ÷)으로 전멸했으면 그 까닭이 먼저다 (문을 지나긴 했다)
  if (w.cause === 'gate') return LINES.gate;
  if (w.good === 0) return ['문을 하나도 지나지 않았어요', '화면을 누른 채 좌우로 끌어 파란 문(+ ×)을 지나면 대원이 늘어요'];
  return w.cause ? LINES[w.cause] : null;
}
