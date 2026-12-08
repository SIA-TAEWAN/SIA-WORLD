import { describe, expect, it } from 'vitest';
import { MAPS, YOKAI_RULES, createRun, step, decodeLog, verifyRun } from '../src/rules.ts';
import { FIX } from './fixtures.ts';

describe('봇 기록 다시 돌리기 (모든 맵을 깰 수 있다)', () => {
  it('기록이 지금 규칙 판본으로 만들어졌다', () => {
    for (const f of FIX) expect(f.rules).toBe(YOKAI_RULES);
  });
  for (const def of MAPS) {
    it(`${def.id}맵 ${def.name}: 요괴에 맞지 않는 봇(지형은 진짜)이 노데스로 깬다`, () => {
      const f = FIX.find(x => x.map === def.id && x.god);
      expect(f, '기록 없음 — scripts/bot-fixtures.ts').toBeTruthy();
      const run = createRun(def.id, f!.char, f!.seed, { god: true });
      for (const [b, n] of decodeLog(f!.log)) for (let i = 0; i < n; i++) step(run, b, null);
      expect(run.s.result).toBe('clear');
      expect(run.s.deaths).toBe(0);
      expect([run.s.t, run.s.score]).toEqual([f!.ticks, f!.score]);
      expect(run.s.t).toBeLessThan(def.limit * 60);
    });
  }
  for (const f of FIX.filter(x => !x.god)) {
    it(`${f.map}맵: 쥐가 god 없이 깬다 (서버 검증 그대로)`, () => {
      const r = verifyRun({ map: f.map, char: f.char, seed: f.seed }, { log: f.log, rules: YOKAI_RULES });
      expect(r).toMatchObject({ result: 'clear', why: 'clear', ticks: f.ticks, score: f.score });
    });
  }
});
