/** 차후 개발에서 넣은 그림 · 소리 (ASSETS.md 마지막 묶음) 가 빠짐없이 있는지. 없어도 게임은 돌지만 (전의 그림 · 소리로) 조용히 빠지지 않게 지킨다. */
import { existsSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHAR } from '../../../supabase/functions/_shared/hsummon/data.ts';

const at = (p: string): URL => new URL(p, import.meta.url);
describe('덧그림 · 덧소리', () => {
  it('캐릭터마다 스킬 소리가 하나씩 있고 (듀얼과 같은 20종은 듀얼 폴더에만) 가볍다', () => {
    for (const id of Object.keys(CHAR)) {
      const files = [`../public/sfx/sk_${id}.mp3`, `../../hduel/public/sfx/sk_${id}.mp3`].filter((f) => existsSync(at(f)));
      expect(files, id).toHaveLength(1);
      expect(statSync(at(files[0])).size, id).toBeLessThan(12_000);
    }
  });
  it('처음 고르는 기사 넷의 목소리 다섯 줄 · 지역 열 곳의 풍경 · 수호 거신 3단계', () => {
    for (const k of ['fire', 'water', 'wind', 'earth']) for (const l of ['hello', 'friends', 'go', 'ult', 'bye']) expect(existsSync(at(`../public/voice/${k}_${l}.mp3`)), k + l).toBe(true);
    for (let r = 1; r <= 10; r++) expect(existsSync(at(`../public/art/ui/map_${r}.webp`)), String(r)).toBe(true);
    expect(existsSync(at('../public/art/units/b_guardian_3.webp'))).toBe(true);
  });
});
