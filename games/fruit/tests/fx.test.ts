// 연출(src/ui/fx.ts): 알갱이 · 고리 수는 상한을 넘지 않고, 다 끝나면 busy 가 꺼진다 (멈춤 · 결과 화면이 다시 그리기를 멈추는 조건)
import { describe, expect, it } from 'vitest';
import { createFx, MAX_PARTS, MAX_RINGS } from '../src/ui/fx.ts';

/** 아무것도 그리지 않는 캔버스 */
const ctx = () => new Proxy({}, { get: () => () => {}, set: () => true }) as unknown as CanvasRenderingContext2D;

describe('fx', () => {
  it('한꺼번에 많이 터져도 알갱이 · 고리가 상한을 넘지 않는다', () => {
    const fx = createFx(), x = ctx();
    for (let i = 0; i < 80; i++) {
      fx.burst('255,80,80', 100 + i, 300, 60, 11);
      fx.sparkle(200, 300, 60);
      fx.confetti(200, 500, 30);
      fx.ring(200, 300, 10, 200, '255,255,255');
      if (i % 5 === 0) fx.draw(x, 1);
      expect(fx.count).toBeLessThanOrEqual(MAX_PARTS);
      expect(fx.ringCount).toBeLessThanOrEqual(MAX_RINGS);
    }
    expect(fx.count).toBe(MAX_PARTS);
  });

  it('연출이 다 끝나면 busy 가 꺼진다 (나중에 이어지는 연출 포함)', () => {
    const fx = createFx(), x = ctx();
    let ran = 0;
    fx.burst('255,200,0', 200, 300, 40, 6);
    fx.flash('255,255,255', 0.5); fx.glow('255,211,77', 1);
    fx.text('3 연쇄!', 200, 200, 40, '#fff', 'combo', 1, { rainbow: true, wob: true });
    fx.after(10, () => { ran++; fx.sparkle(200, 300, 20); });
    expect(fx.busy()).toBe(true);
    for (let i = 0; i < 9; i++) fx.draw(x, 1);
    expect(ran).toBe(0);
    for (let i = 0; i < 600 && fx.busy(); i++) fx.draw(x, 1);
    expect(ran).toBe(1);
    expect(fx.busy()).toBe(false);
    expect(fx.count).toBe(0);
    expect(fx.ringCount).toBe(0);
  });

  it('clear 는 예약된 연출까지 지운다', () => {
    const fx = createFx(), x = ctx();
    let ran = 0;
    fx.after(3, () => ran++);
    fx.sparkle(10, 10, 10);
    fx.clear();
    expect(fx.busy()).toBe(false);
    for (let i = 0; i < 10; i++) fx.draw(x, 1);
    expect(ran).toBe(0);
  });
});
