/**
 * 멈춤(소프트락) 지킴이 — 작은 묶음. 큰 묶음은 `npm run soak -- <판 수>`.
 * 봇이 돌리는 동안 화면 · 처치 · 단계 · 보스 체력에 60초(게임 시간) 동안 아무 진척이 없으면 실패 (src/soak.ts).
 */
import { describe, expect, it } from 'vitest';
import { soakRun } from '../src/soak.ts';
import { allPaths } from '../src/rules.ts';

const PATHS = allPaths();

describe('멈춤 지킴이', () => {
  it('둘이 하기: 용궁 석상 칸 (예전에 봇 둘이 석상 사이에 끼던 판) 을 지나 끝까지', () => {
    const r = soakRun({ seed: 7014, classes: ['thief', 'elf'], path: PATHS[(14 * 7) % 16] });
    expect(r.stall).toBeNull();
    expect(r.chapters).toBe(8);
  });

  it('혼자 · 엉뚱한 입력 섞기: 마법사 다른 길 끝까지 (안 죽음)', () => {
    const r = soakRun({ seed: 31, classes: ['mage'], path: PATHS[11], noise: 8, god: true });
    expect(r.stall).toBeNull();
    expect(r.chapters).toBe(8);
  });

  // 장치가 있는 장 하나씩 (승강대 · 석상 · 지붕 추격 · 낮은 중력 · 연전) — 그 장부터 시작해 한 장만
  const one: [string, number][] = [['snake', 2], ['sheep', 4], ['monkey', 5], ['rooster', 5], ['rabbit', 2], ['pig', 7]];
  for (const [id, n] of one) {
    it(`${id} 한 장 (둘이 · 잡음)`, () => {
      const path = PATHS.find((q) => q[n] === id)!;
      const r = soakRun({ seed: 100 + n, classes: ['cleric', 'knight'], path, start: id, chapters: 1, noise: 6, god: true });
      expect(r.stall).toBeNull();
      expect(r.chapters).toBe(1);
    });
  }
});
