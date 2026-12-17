// 판 바닥 40가지 (PRD 12-1) · 가져다 쓰는 그림이 원래 게임 폴더에 다 있는지
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FLOOR_ORDER, FLOORS, floorOf, TOWER_FLOOR_INDEX, TOWER_TILE, urlOfFile } from '../src/ui/floors.ts';
import { heroUrl } from '../src/ui/art.ts';
import { PACK_PARTS, packUrl, VILLAGE_ART, villageUrl } from '../src/ui/themes.ts';
import { THEME_IDS } from '../src/ui/theme-data.ts';
import { BIG_FRIENDS, SMALL_FRIENDS } from '../src/rules.ts';

const ROOT = resolve(__dirname, '../../..');

describe('바닥', () => {
  it('40가지, 번호는 1~40 차례로', () => {
    expect(FLOORS.length).toBe(40);
    FLOORS.forEach((f, i) => expect(f.id).toBe(i + 1));
  });
  it('모든 바닥 그림 파일이 원래 게임 폴더에 있고 빌드 주소가 잡힌다', () => {
    for (const f of FLOORS) {
      expect(existsSync(resolve(ROOT, f.file)), f.file).toBe(true);
      expect(urlOfFile(f.file), f.file).toBeTruthy();
    }
  });
  it('같은 파일을 두 번 쓰지 않는다', () => {
    expect(new Set(FLOORS.map(f => f.file)).size).toBe(FLOORS.length);
  });
  it('FLOOR_ORDER 는 1~40 을 한 번씩 다 쓴다', () => {
    expect(FLOOR_ORDER.length).toBe(40);
    expect([...FLOOR_ORDER].sort((a, b) => a - b)).toEqual(FLOORS.map(f => f.id));
  });
  it('판 번호로 돌아간다 (1판 = 1번, 41판 = 다시 1번, 200판까지 바닥마다 5번)', () => {
    expect(floorOf(1).id).toBe(1);
    expect(floorOf(2).id).toBe(31);
    expect(floorOf(41).id).toBe(1);
    const n = new Map<number, number>();
    for (let s = 1; s <= 200; s++) n.set(floorOf(s).id, (n.get(floorOf(s).id) ?? 0) + 1);
    expect([...n.values()].every(v => v === 5)).toBe(true);
  });
  it('탑 도트 바닥은 16px 타일 줄이라 칸 1번(FLOOR)이 있다', () => {
    for (const f of FLOORS.filter(f => f.pixel)) {
      const png = readFileSync(resolve(ROOT, f.file));
      const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
      expect(h, f.file).toBe(TOWER_TILE);
      expect(w, f.file).toBeGreaterThanOrEqual((TOWER_FLOOR_INDEX + 1) * TOWER_TILE);
    }
  });
});

describe('가져다 쓰는 그림', () => {
  it('판 위 십이지 친구 열두 마리의 열두길 대원 시트', () => {
    for (const id of [...BIG_FRIENDS, ...SMALL_FRIENDS]) {
      expect(existsSync(resolve(ROOT, `games/twelve/public/art/hero-${id}.png`)), id).toBe(true);
      expect(heroUrl(id), id).toBeTruthy();
      expect(existsSync(resolve(ROOT, `shared/images/zodiac/face/${id}.png`)), id).toBe(true);
    }
  });
  it('기본 테마 마을 마당의 시아마을 그림', () => {
    for (const n of VILLAGE_ART) {
      expect(existsSync(resolve(ROOT, `games/village/public/art/${n}.png`)), n).toBe(true);
      expect(villageUrl(n), n).toBeTruthy();
    }
  });
});

describe('파는 테마 그림', () => {
  it('테마 5종마다 길 · 바위 2 · 장식 4 그림 파일이 있고 빌드 주소가 잡힌다', () => {
    for (const id of THEME_IDS) for (const part of PACK_PARTS) {
      expect(existsSync(resolve(__dirname, `../src/art/themes/${id}-${part}.webp`)), `${id}-${part}`).toBe(true);
      expect(packUrl(id, part), `${id}-${part}`).toBeTruthy();
    }
  });
});
