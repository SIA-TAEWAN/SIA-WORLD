import { describe, expect, it } from 'vitest';
import { PASSIVES } from '../src/data/passives';
import { UPGRADES } from '../src/data/upgrades';
import { WEAPONS } from '../src/data/weapons';
import { existsSync } from 'node:fs';
import { ICON_FILES, ICON_KEYS, icon } from '../src/ui/icons';

describe('아이콘', () => {
  it('무기 19종 · 패시브 8종 · 강화 9종에 모두 코드로 그린 아이콘이 있다', () => {
    for (const w of WEAPONS) expect(ICON_KEYS, w.id).toContain(`w-${w.id}`);
    for (const p of PASSIVES) expect(ICON_KEYS, p.id).toContain(`p-${p.id}`);
    for (const u of UPGRADES) expect(ICON_KEYS, u.id).toContain(`u-${u.id}`);
  });

  it('그림 파일이 있는 아이콘은 그 그림(public/art)을, 없는 것은 테마 변수만 쓰는 SVG 를 쓴다', () => {
    for (const key of ICON_KEYS) {
      const [kind, id] = [key[0] as 'w', key.slice(2)];
      const html = icon(kind, id);
      expect(html).not.toMatch(/#[0-9a-fA-F]{3,6}/);
      const file = /^<img class="ico" src="[^"]*art\/(icon-[\w-]+)\.png"/.exec(html)?.[1];
      if (file) {
        // ICON_FILES 에 적힌 이름이고, 그 파일이 정말 있다 (없는 이름은 화면마다 404)
        expect(ICON_FILES, key).toContain(file);
        expect(existsSync(new URL(`../public/art/${file}.png`, import.meta.url)), file).toBe(true);
      } else {
        expect(html.startsWith('<svg class="ico"'), key).toBe(true);
        expect(html).toContain('var(--outline)');
      }
    }
    for (const file of ICON_FILES) expect(existsSync(new URL(`../public/art/${file}.png`, import.meta.url)), file).toBe(true);
    // 모르는 이름은 물음표 그림 (SVG)
    expect(icon('w', 'nope')).toBe(icon('x', 'unknown'));
    expect(icon('x', 'unknown').startsWith('<svg class="ico"')).toBe(true);
  });
});
