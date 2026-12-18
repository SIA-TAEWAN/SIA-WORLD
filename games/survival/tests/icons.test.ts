import { describe, expect, it } from 'vitest';
import { PASSIVES } from '../src/data/passives';
import { UPGRADES } from '../src/data/upgrades';
import { WEAPONS } from '../src/data/weapons';
import { existsSync } from 'node:fs';
import { ICON_FILES, ICON_KEYS, icon, iconSvg, swapBroken } from '../src/ui/icons';

describe('아이콘 그림을 못 불러오면 코드 그림으로', () => {
  it('그림 파일 아이콘에는 대신 그릴 열쇠(data-ico)가 있고, 그 열쇠의 SVG 가 있다', () => {
    for (const key of ICON_KEYS) {
      const html = icon(key[0] as 'w', key.slice(2));
      const k = /data-ico="([\w-]+)"/.exec(html)?.[1];
      if (html.startsWith('<img')) {
        expect(k, key).toBe(key);
        expect(iconSvg(key).startsWith('<svg class="ico"'), key).toBe(true);
        expect(iconSvg(key), key).not.toBe(iconSvg('x-unknown'));
      }
    }
    // 같은 그림 파일을 쓰는 아이콘도 제 열쇠의 SVG 로 (획득 범위 강화 = 자석)
    expect(icon('u', 'pickup')).toContain('data-ico="u-pickup"');
  });

  it('error 가 온 img.ico 만 같은 자리의 SVG 로 바꾼다', () => {
    const img = (tag: string, cls: string, ico?: string) => ({ tagName: tag, classList: { contains: (c: string) => c === cls }, dataset: { ico }, parentNode: {}, outerHTML: '<img>' });
    const ok = img('IMG', 'ico', 'w-bell');
    expect(swapBroken(ok as unknown as EventTarget)).toBe(true);
    expect(ok.outerHTML).toBe(iconSvg('w-bell'));
    for (const other of [img('IMG', 'avatar', 'w-bell'), img('IMG', 'ico'), img('SCRIPT', 'ico', 'w-bell')]) {
      expect(swapBroken(other as unknown as EventTarget)).toBe(false);
      expect(other.outerHTML).toBe('<img>');
    }
    expect(swapBroken(null)).toBe(false);
  });
});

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
