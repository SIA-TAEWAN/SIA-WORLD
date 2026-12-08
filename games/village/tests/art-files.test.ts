import { describe, expect, it } from 'vitest';
import { ART_FILES, ART_SET, BASE_ART, artKeysFor, ripeKey, texKey } from '../src/scenes/art-files';

// 그림 나눠 받기: 장면을 띄우기 전에는 땅 · 자연물 · 지금 마을의 건물 그림만 받는다
describe('art-files', () => {
  it('처음 받는 기본 그림에는 건물 그림이 숲 무늬용 b-tree-1 밖에 없다', () => {
    expect(BASE_ART.filter((k) => k.startsWith('b-'))).toEqual([texKey('tree', 1)]);
    for (const k of ['tile-meadow', 'tile-yard', 'site-1', 'site-2', 'w-post', 'n-pine', 'bubble-rice', 'fx-hammer']) expect(BASE_ART).toContain(k);
    for (const k of BASE_ART) expect(ART_SET.has(k)).toBe(true);
    expect(BASE_ART.length).toBeLessThan(ART_FILES.length / 2);
  });

  it('마을에 서 있는 건물의 지금 모습만 더한다 (보관함 빼고, 수박밭은 익은 모습도)', () => {
    const keys = artKeysFor([
      { type: 'paddy', level: 5, state: 'done' },
      { type: 'house', level: 1, state: 'building' },
      { type: 'melon', level: 9, state: 'done' },
      { type: 'pavilion', level: 1, state: 'stored' },
    ]);
    expect(keys).toContain(texKey('paddy', 2));
    expect(keys).not.toContain(texKey('paddy', 1));
    expect(keys).toContain(texKey('house', 1));
    expect(keys).toContain(texKey('melon', 3));
    expect(keys).toContain(ripeKey('melon', 3));
    expect(keys).not.toContain(texKey('pavilion', 1));
    for (const k of BASE_ART) expect(keys).toContain(k);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
