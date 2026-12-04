import { describe, expect, it } from 'vitest';
import { LICK_POSES, POSE_IMAGE, lickPose } from '../src/ui/catart';

describe('츄르 핥기 칸', () => {
  it('누른 때보다 이른 프레임 시각(음수) · NaN 에도 있는 자세만 준다', () => {
    for (const ms of [-16.7, -0.01, 0, 124, 125, 999, 1000, 123456.7, NaN]) expect(lickPose(ms) in POSE_IMAGE).toBe(true);
    expect(lickPose(-5)).toBe(LICK_POSES[0]);
    expect(lickPose(130)).toBe(LICK_POSES[1]);
    expect(lickPose(125 * 8)).toBe(LICK_POSES[0]);
  });
});
