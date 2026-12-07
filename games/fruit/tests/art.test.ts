// 과일 그림(src/ui/art.ts): 바닥 그림자 지우기는 반투명 그림자(알파 ≤ 134)만 없애고 몸통(255)은 그대로 둔다
import { describe, expect, it } from 'vitest';
import { ART, SHADOW_ALPHA, unshadowAlpha } from '../src/ui/art.ts';

describe('과일 그림', () => {
  it('그림자 알파는 0, 몸통은 255, 그 사이는 줄어들며 이어진다', () => {
    for (const a of [0, 16, 90, 134, SHADOW_ALPHA]) expect(unshadowAlpha(a)).toBe(0);
    expect(unshadowAlpha(255)).toBe(255);
    let prev = 0;
    for (let a = SHADOW_ALPHA; a <= 255; a++) { const v = unshadowAlpha(a); expect(v).toBeGreaterThanOrEqual(prev); prev = v; }
  });
  it('몸통을 둥글게 맞추는 배율은 감에만, 넓이는 그대로 (가로 ÷√round · 세로 ×√round)', () => {
    expect(ART.filter(a => a.round).length).toBe(1);
    expect(ART[5].round).toBeGreaterThan(1);
    expect(ART[5].round).toBeLessThan(1.2);
  });
});
