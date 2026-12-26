import { readdirSync } from 'node:fs';
import { expect, it, vi } from 'vitest';

vi.stubGlobal('document', { baseURI: 'http://x/' });
const { WARM } = await import('../src/util/warm');

it('미리 받는 그림 목록이 그림 폴더와 같다', () => {
  const dir = (d: string) => readdirSync(new URL(`../public/art/${d}`, import.meta.url)).filter((f) => f.endsWith('.webp')).map((f) => `${d}/${f}`);
  const want = [...dir('icons'), ...dir('items'), ...dir('knights'), ...dir('skills'), ...dir('pets').filter((f) => f.endsWith('_1.webp'))];
  expect([...WARM].sort()).toEqual(want.sort());
});
