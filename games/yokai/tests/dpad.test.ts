import { describe, expect, it } from 'vitest';
import { IN_DOWN, IN_LEFT, IN_RIGHT, IN_UP } from '../src/rules.ts';
import { PAD_DEAD, padBits, padSector, stickBits } from '../src/ui/dpad.ts';

describe('8방향 패드', () => {
  const R = 100;
  it('가운데(데드존)는 아무 방향도 아님', () => {
    expect(padBits(0, 0, R)).toBe(0);
    expect(padBits(PAD_DEAD * R - 1, 0, R)).toBe(0);
  });
  it('네 방향', () => {
    expect(padBits(60, 0, R)).toBe(IN_RIGHT);
    expect(padBits(-60, 5, R)).toBe(IN_LEFT);
    expect(padBits(3, -60, R)).toBe(IN_UP);
    expect(padBits(0, 60, R)).toBe(IN_DOWN);
  });
  it('대각선 = 두 비트 (22.5° 경계)', () => {
    expect(padBits(50, -50, R)).toBe(IN_RIGHT | IN_UP);
    expect(padBits(-50, 50, R)).toBe(IN_LEFT | IN_DOWN);
    // 22.5° 보다 얕으면 가로만
    expect(padBits(60, 20, R)).toBe(IN_RIGHT);
    expect(padBits(60, 30, R)).toBe(IN_RIGHT | IN_DOWN);
  });
  it('패드 밖으로 나가도 방향은 계속', () => {
    expect(padBits(400, 0, R)).toBe(IN_RIGHT);
  });
  it('반지름이 0 이면 없음', () => {
    expect(padBits(50, 0, 0)).toBe(0);
  });
  it('칸 번호는 위에서 시계 방향', () => {
    expect(padSector(IN_UP)).toBe(0);
    expect(padSector(IN_UP | IN_RIGHT)).toBe(1);
    expect(padSector(IN_RIGHT)).toBe(2);
    expect(padSector(IN_DOWN | IN_RIGHT)).toBe(3);
    expect(padSector(IN_DOWN)).toBe(4);
    expect(padSector(IN_DOWN | IN_LEFT)).toBe(5);
    expect(padSector(IN_LEFT)).toBe(6);
    expect(padSector(IN_UP | IN_LEFT)).toBe(7);
    expect(padSector(0)).toBe(-1);
  });
  it('게임패드 스틱', () => {
    expect(stickBits(0.1, 0.1)).toBe(0);
    expect(stickBits(1, 0)).toBe(IN_RIGHT);
    expect(stickBits(-0.7, -0.7)).toBe(IN_LEFT | IN_UP);
  });
});
