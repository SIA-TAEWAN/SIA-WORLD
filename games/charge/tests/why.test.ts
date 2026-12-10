import { describe, expect, it } from 'vitest';
import { stageOf } from '../src/data/stages';
import { createRun } from '../src/game/sim';
import { isOver, tick } from '../src/game/replay';
import { lossLine, noteLoss, type LossWhy } from '../src/game/why';

/** 결과 창의 "왜 졌나": 판 이벤트에서 까닭을 모은다 */
function runWith(aim: number): { why: LossWhy; troops: number } {
  const s = createRun(stageOf('1-1')!, 'rat');
  const why: LossWhy = { cause: null, good: 0 };
  for (let i = 0; i < 60 * 300 && !isOver(s); i++) {
    tick(s, aim);
    for (const e of s.events) noteLoss(why, e);
    s.events.length = 0;
  }
  return { why, troops: s.troops };
}

describe('why', () => {
  it('손을 대지 않으면 두 문 사이로 지나가 전멸하고, 문을 못 지났다고 알려 준다', () => {
    const r = runWith(0);
    expect(r.troops).toBe(0);
    expect(r.why.good).toBe(0);
    expect(lossLine(r.why)?.[0]).toContain('문을 하나도');
  });

  it('파란 문을 지난 뒤 잃은 까닭은 마지막 것', () => {
    const w: LossWhy = { cause: null, good: 1 };
    noteLoss(w, { type: 'clash', lost: 3 } as never);
    expect(lossLine(w)?.[0]).toContain('무리');
    noteLoss(w, { type: 'bossHit', lost: 0 } as never);
    expect(w.cause).toBe('clash');
    noteLoss(w, { type: 'bossHit', lost: 2 } as never);
    expect(lossLine(w)?.[0]).toContain('보스');
  });
});
