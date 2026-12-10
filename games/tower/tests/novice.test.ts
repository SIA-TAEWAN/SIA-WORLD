/**
 * 서툰 사람(초보 봇 — BotOptions.novice: 다가가 공격만 연타, 피하지 않는다)이 1구역을 오른다 (2026-12-10 난이도 완화).
 * 숫자를 보려면: npm run zones -- 4 1000 1   (구역마다 · 완화 전과 비교: 끝에 old)
 */
import { describe, expect, it } from 'vitest';
import { newData } from '../src/game/progress';
import { botTower } from './bot';

const SEEDS = [1000, 1001, 1002];
const logs = SEEDS.map((seed) => ({ seed, log: botTower(newData(seed), 10, 6, { novice: true }) }));
const tries = (log: (typeof logs)[number]['log'], floor: number) => log.floors.filter((f) => f.floor === floor);

describe('초보 봇: 1층 → 10층 골렘', () => {
  it('1층: 봇 30~55초 (사람 1분 안팎), 깨면 Lv2 · 2층도 3층보다 짧다', () => {
    for (const { seed, log } of logs) {
      const f1 = tries(log, 1)[0];
      expect(f1.result, `씨앗 ${seed}`).toBe('clear');
      expect(f1.time, `씨앗 ${seed}`).toBeGreaterThanOrEqual(30);
      expect(f1.time, `씨앗 ${seed}`).toBeLessThanOrEqual(55);
      expect(f1.level, `씨앗 ${seed}`).toBe(2);
    }
    const avg = (f: number) => logs.reduce((a, l) => a + tries(l.log, f)[0].time, 0) / logs.length;
    expect(avg(2)).toBeLessThan(avg(3));
  });

  it('초반 5층은 한 번도 쓰러지지 않고, 1~9층 쓰러짐은 층마다 평균 0.3 아래', () => {
    for (const { seed, log } of logs) {
      for (let f = 1; f <= 5; f++) expect(tries(log, f).filter((r) => r.result === 'dead').length, `씨앗 ${seed} ${f}층`).toBe(0);
    }
    const deaths = logs.flatMap(({ log }) => log.floors.filter((r) => r.floor < 10 && r.result === 'dead')).length;
    expect(deaths / (logs.length * 9)).toBeLessThanOrEqual(0.3);
  });

  it('골렘: 두 번 안에 다시 도전해 깬다 (쓰러짐 2번 이하), 피해는 0 이 아니다', () => {
    for (const { seed, log } of logs) {
      const t = tries(log, 10);
      expect(t.some((r) => r.result === 'clear'), `씨앗 ${seed}`).toBe(true);
      expect(t.filter((r) => r.result === 'dead').length, `씨앗 ${seed}`).toBeLessThanOrEqual(2);
      expect(t[0].dmg).toBeGreaterThan(0);
    }
  });
});
