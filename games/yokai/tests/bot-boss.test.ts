import { describe, expect, it } from 'vitest';
import { BOSSES, SCORE, createRun, step } from '../src/rules.ts';
import { solve } from '../src/bot.ts';
import { yieldBetweenTests } from './bot-yield.ts';

/** 봇 시험 (지금 돌려 봄, 느림 — 한 개에 수십 초) */
describe('봇 · 보스', () => {
  yieldBetweenTests();
  it('보스 방에 들어가면 잠기고 등장 → 쓰러뜨리면 열쇠 → 문 = 깸 (1맵, 보스 방 앞 중간 지점부터)', () => {
    const r = solve(1, 'rat', { god: true, cp: 2, beam: 3, lv: 3 });
    expect(r).not.toBeNull();
    const run = createRun(1, 'rat', 1, { god: true, cp: 2, lv: 3 });
    const types: string[] = [];
    for (const b of r!.bits) types.push(...step(run, b).map(e => e.type));
    expect(run.s.result).toBe('clear');
    const order = ['bossIntro', 'bossHit', 'bossDie', 'key', 'keyGet', 'clear'].map(t => types.indexOf(t));
    expect(order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1]))).toBe(true);
    expect(run.s.score).toBeGreaterThanOrEqual(BOSSES.dokkaebi.score + SCORE.key);
  }, 180_000);

  it('보스 연속 전투 (12맵): 셋을 차례로 쓰러뜨려야 열쇠', () => {
    const r = solve(12, 'horse', { god: true, cp: 2, beam: 3, lv: 3 });
    expect(r).not.toBeNull();
    const run = createRun(12, 'horse', 1, { god: true, cp: 2, lv: 3 });
    const ev = r!.bits.flatMap(b => step(run, b));
    expect(ev.filter(e => e.type === 'bossIntro').map(e => e.type === 'bossIntro' && e.id)).toEqual(['sumunjang', 'saja', 'yeomra']);
    expect(ev.filter(e => e.type === 'key')).toHaveLength(1);
    expect(run.s.result).toBe('clear');
  }, 300_000);
});
