import { readdirSync, statSync } from 'node:fs';
import { expect, it } from 'vitest';

/** Scenario 로 만들어 넣은 그림 · 소리 (scripts/make-extra.py): 코드가 찾는 이름이 다 있고, 첫 화면을 무겁게 하지 않을 크기인가 */
const dir = (d: string) => new URL(`../public/${d}/`, import.meta.url);
const kb = (d: string, f: string) => statSync(new URL(f, dir(d))).size / 1024;

it('연출 그림 8장이 있고 한 장이 60KB 를 넘지 않는다', () => {
  const want = ['guide', 'hand', 'pet_grow', 'rebirth', 'st_burn', 'st_slow', 'st_stun', 'st_taunt'].map((n) => `${n}.webp`);
  expect(readdirSync(dir('art/show')).sort()).toEqual(want);
  for (const f of want) expect(kb('art/show', f), f).toBeLessThan(60);
});

it('이 게임만 쓰는 효과음 4개가 있고 하나가 12KB 를 넘지 않는다', () => {
  const want = ['bag_full', 'drop', 'drop_rare', 'merge'].map((n) => `${n}.mp3`);
  expect(readdirSync(dir('sfx/idle')).sort()).toEqual(want);
  for (const f of want) expect(kb('sfx/idle', f), f).toBeLessThan(12);
});

it('지역 보스 · 던전 배경음이 있고 한 곡이 800KB 를 넘지 않는다', () => {
  for (const n of ['region', 'dungeon']) expect(kb(`bgm/${n}`, 'main.mp3'), n).toBeLessThan(800);
});
