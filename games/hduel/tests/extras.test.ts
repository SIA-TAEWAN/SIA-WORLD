/** 유닛마다의 기술 그림 · 소리, 안내 목소리, 상대마다의 전장 (ASSETS.md). 없어도 판은 돌지만 조용히 빠지지 않게 지킨다. */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { UNIT } from '../../../supabase/functions/_shared/hduel/data.ts';
import { fieldOf } from '../src/board/looks.ts';

const at = (p: string): URL => new URL(p, import.meta.url);
const ULT = new Set(['k_fire', 'k_water', 'k_wind', 'k_earth']); // 각성 그림이 키우기의 ult_* 인 넷
describe('덧그림 · 덧소리', () => {
  it('유닛 20종: 기본 · 각성 기술 그림과 기술 소리', () => {
    expect(Object.keys(UNIT)).toHaveLength(20);
    for (const id of Object.keys(UNIT)) {
      expect(existsSync(at(`../public/art/skill/${id}.webp`)), id).toBe(true);
      if (!ULT.has(id)) expect(existsSync(at(`../public/art/skill/${id}_4.webp`)), id).toBe(true);
      expect(statSync(at(`../public/sfx/sk_${id}.mp3`)).size, id).toBeLessThan(12_000);
    }
  });
  it('연습 판에서 부르는 목소리는 모두 파일이 있다', () => {
    const src = readFileSync(at('../src/ui/app.ts'), 'utf8');
    const names = new Set([...src.matchAll(/voice: ([^\n]*?), (?:finger|next|top)/g)].flatMap((m) => [...m[1].matchAll(/'(\w+)'/g)].map((x) => x[1])));
    expect(names.size).toBeGreaterThanOrEqual(10);
    for (const n of [...names, 'end', 'end_win']) expect(existsSync(at(`../public/voice/${n}.mp3`)), n).toBe(true);
  });
  it('전장: 쉬움 · 어려움 · 도전장이 다르고, 탑은 세 단계마다 바뀐다', () => {
    expect([fieldOf('easy'), fieldOf('normal'), fieldOf('hard'), fieldOf('saved')]).toEqual(['meadow', '', 'dusk', 'arena']);
    expect([0, 1, 3, 4, 6, 7, 9, 10, 12, 13, 15, 16, 99].map((n) => fieldOf('tower', n)))
      .toEqual(['tower', 'tower', 'tower', 'tower_2', 'tower_2', 'bg_8', 'bg_8', 'bg_9', 'bg_9', 'tower_3', 'tower_3', 'bg_10', 'bg_10']);
  });
});
