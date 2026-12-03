import { describe, expect, it } from 'vitest';
import { IN_LEFT, IN_RIGHT } from '../src/rules.ts';
import { JOY_DEAD, joyBits, joyFollow, joyKnob, joyStart } from '../src/ui/joystick.ts';

describe('가상 조이스틱', () => {
  it('가로로 반지름의 5 % 넘게 밀면 ← / →, 위아래는 무시', () => {
    const R = 60;
    expect(JOY_DEAD).toBe(0.05);
    expect(joyBits(0, 0, R)).toBe(0);
    expect(joyBits(R * JOY_DEAD, 0, R)).toBe(0);
    expect(joyBits(-R * JOY_DEAD, 0, R)).toBe(0);
    expect(joyBits(R * JOY_DEAD + 1, 0, R)).toBe(IN_RIGHT);
    expect(joyBits(-R * JOY_DEAD - 1, 0, R)).toBe(IN_LEFT);
    expect(joyBits(2, -R, R)).toBe(0); // 위로 밀어도 걷지 않는다 (점프도 없다)
    expect(joyBits(200, 50, R)).toBe(IN_RIGHT);
    expect(joyBits(10, 0, 0)).toBe(0);
  });
  it('손잡이는 반지름 안, 엄지가 멀리 가면 받침이 따라온다', () => {
    expect(joyKnob(30, 40, 100)).toEqual({ x: 30, y: 40 });
    expect(joyKnob(300, 400, 100)).toEqual({ x: 60, y: 80 });
    expect(joyFollow(0, 0, 50, 0, 60)).toEqual({ x: 0, y: 0 });
    expect(joyFollow(0, 0, 100, 0, 60)).toEqual({ x: 40, y: 0 });
  });
  it('가장자리에 댄 엄지: 받침은 데드존 안에서만 당겨져 닿자마자 걷지 않는다', () => {
    const R = 66;
    for (const t of [0, 5, 20, 50, 300, 320]) {
      const b = joyStart(t, R + 4, 320 - R - 4, R);
      expect(joyBits(t - b, 0, R)).toBe(0);
    }
    expect(joyStart(150, R + 4, 320 - R - 4, R)).toBe(150);
  });
});
