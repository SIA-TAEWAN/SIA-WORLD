/**
 * 판본 1 → 2: 새 설정 칸(skills · bans · endless · daily)이 없는 판은 같은 입력에 같은 결과를 낸다
 * (SIEGE_RULES_COMPAT — 배포 순간 진행 중이던 옛 판을 siege-finish 가 받아 주는 근거).
 * fixtures/rules1.json = 판본 1 코드로 만든 기준값 (scripts/golden.ts). 옛 숫자를 일부러 바꾸면 이 시험이 깨진다 →
 * SIEGE_RULES_COMPAT 를 비우고 기준값을 다시 만든다.
 * 판본 3 (9~12지역 판 세기 변경)에서 목록을 비웠다 → 아래 두 대조는 건너뛴다. 판본 3 과 같은 결과를 내는 판본을 만들 때 기준값을 다시 만든다.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SIEGE_RULES, SIEGE_RULES_COMPAT, replay, type Input, type MatchConfig } from '../src/rules.ts';

interface Gold { cfg: MatchConfig; inputs: Input[]; hash: number; winner: number; ticks: number; castle: number[][]; stars: number }
const gold: Gold[] = JSON.parse(readFileSync(new URL('./fixtures/rules1.json', import.meta.url), 'utf8'));

describe('판본 1 기준값', () => {
  it('SIEGE_RULES_COMPAT 는 지금 판본보다 낮은 판본만', () => {
    for (const r of SIEGE_RULES_COMPAT) expect(r).toBeLessThan(SIEGE_RULES);
  });
  it.runIf(SIEGE_RULES_COMPAT.includes(1))('옛 판 7개가 같은 해시 · 결과', () => {
    expect(gold.length).toBe(7);
    for (const g of gold) {
      const out = replay(g.cfg, g.inputs);
      expect([out.hash, out.winner, out.ticks, out.castle, out.stars]).toEqual([g.hash, g.winner, g.ticks, g.castle, g.stars]);
    }
  });
  it.runIf(SIEGE_RULES_COMPAT.includes(1))("skills: ['drum','drum'] · bans: [-1,-1] 을 적어도 같다", () => {
    for (const g of gold) {
      const cfg: MatchConfig = g.cfg.mode === 'pvp' ? { ...g.cfg, skills: ['drum', 'drum'], bans: [-1, -1] } : { ...g.cfg, skills: ['drum'] };
      expect(replay(cfg, g.inputs).hash).toBe(g.hash);
    }
  });
});
