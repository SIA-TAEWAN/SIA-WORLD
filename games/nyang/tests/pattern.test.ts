import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { POSE_ART } from '../src/data/poses.gen';
import { PATTERN_IDS, POSE_IMAGE, isPattern, patternName, patternPose, type Pose } from '../src/ui/catart';

/** WebP 그림 크기 (VP8X 머리: 알파가 있는 손실 압축 WebP) */
function webpSize(file: URL): [number, number] {
  const b = readFileSync(file);
  expect(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 16)).toBe('RIFFWEBPVP8X');
  return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
}
const file = (pattern: string, art: string) => new URL(`../public/art/cat/${pattern}/${art}.webp`, import.meta.url);

describe('고양이 무늬 그림 (턱시도 · 삼색)', () => {
  it('무늬 id · 이름', () => {
    expect(PATTERN_IDS).toEqual(['tuxedo', 'calico']);
    expect(patternName('tuxedo')).toBe('턱시도');
    expect(patternName('calico')).toBe('삼색');
    expect(patternName(null)).toBe('');
    expect(isPattern('stripe')).toBe(false);
    expect(isPattern('toString')).toBe(false);
  });

  it('무늬가 없으면 자세 · 그림은 그대로', () => {
    for (const pose of Object.keys(POSE_IMAGE) as Pose[]) {
      expect(patternPose(null, pose)).toEqual({ pose, file: POSE_IMAGE[pose] });
      expect(patternPose('stripe', pose)).toEqual({ pose, file: POSE_IMAGE[pose] });
    }
  });

  it('걷기 8칸은 4칸으로, 핥기는 조르기로', () => {
    const walk = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => patternPose('tuxedo', `walkA${i}` as Pose).file);
    expect(walk).toEqual(['walk-1', 'walk-1', 'walk-2', 'walk-2', 'walk-4', 'walk-4', 'walk-3', 'walk-3']);
    // walk-3 · walk-4 는 walk-2 의 크기 · 기준점으로 그린다
    expect(patternPose('calico', 'walkA5').pose).toBe('walk2');
    expect(patternPose('calico', 'walkA0').pose).toBe('walk1');
    for (let i = 0; i < 8; i++) expect(patternPose('calico', `lick${i}` as Pose)).toEqual({ pose: 'beg', file: 'beg' });
  });

  it('모든 자세에 무늬 그림이 있고, 크기가 흰 고양이 자세와 같다 (자세 · 무늬를 바꿔도 튀지 않게)', () => {
    for (const p of PATTERN_IDS) {
      for (const pose of Object.keys(POSE_IMAGE) as Pose[]) {
        const r = patternPose(p, pose);
        expect(existsSync(file(p, r.file)), `${p}/${r.file}`).toBe(true);
        const meta = POSE_ART[POSE_IMAGE[r.pose]];
        expect(webpSize(file(p, r.file)), `${p}/${r.file}`).toEqual([meta.w, meta.h]);
      }
    }
  });
});
