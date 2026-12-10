import { describe, expect, it } from 'vitest';
import { EXPECT_LEVEL, NOVICE_MIN_WINS, TURN_GOAL, expectLevel, partyFor } from '../src/data/balance';
import { noviceWins, parOf, passes, playAt, playWith } from '../src/data/calibrate';
import { levelCost, rewardOf } from '../src/data/growth';
import { decent } from '../src/game/human';
import { HEROES, buildConfig, createRun, stageOf, stagesOf, type StageDef } from '../src/sim';
import { choose } from '../src/game/autopilot';

/**
 * 밸런스 곡선 (PRD "밸런스 목표"). 60스테이지 전체는 npm run calib 이 돌리고 표를 찍는다 (수십 초).
 * 보정 기준은 '보통 사람' 흉내(game/human.ts decent)를 예상 레벨에 둔 것:
 *  · 일반 판 TURN_GOAL.normal(20)턴 · 보스 판 TURN_GOAL.boss(25)턴 안에, 쓰러진 대원 1명 이하로 깬다
 *  · 초보 씨앗 셋 중 둘 이상이 40턴 안에 깬다 (1지역은 셋 모두)
 *  · 자동 조종은 그보다 빨리 깨고, 별 기준 턴(par)은 보통 사람 턴 근처 (parOf)
 *  · 늦은 지역은 레벨 1로는 못 깬다 (레벨을 올려야 하는 곡선)
 * 여기서는 지역마다 대표 스테이지 두 개(앞쪽 하나 + 보스)와 1지역 다섯 판을 본다.
 */
const pick = (r: number): StageDef[] => (r === 1 ? stagesOf(1) : [stageOf(`${r}-${(r % 4) + 1}`)!, stageOf(`${r}-5`)!]);
const cases = Array.from({ length: 12 }, (_, i) => i + 1).flatMap((r) => pick(r).map((st) => [st.id, st] as const));

describe('밸런스: 지역 대표 스테이지 (사람 기준)', () => {
  it.each(cases)('%s', (_, st) => {
    const boss = st.no === 5;
    const d = playAt(st, 'decent');
    expect(passes(d, boss), `보통 사람 ${d.cleared ? d.turns : '실패'}턴 쓰러짐 ${d.fallen}`).toBe(true);
    const a = playAt(st, 'auto');
    expect(a.cleared).toBe(true);
    expect(a.turns).toBeLessThanOrEqual(d.turns);
    // 별 기준 턴: 보정 식 그대로 · 자동 조종은 별 기준 안
    expect(st.par).toBe(parOf(d.turns, a.turns));
    expect(a.turns).toBeLessThanOrEqual(st.par);
    expect(noviceWins(st), '초보 씨앗 셋 중 깬 수').toBeGreaterThanOrEqual(st.region === 1 ? 3 : NOVICE_MIN_WINS);
  }, 60_000);

  it('보통 사람: 일반 판 20턴 · 보스 판 25턴이 보정 목표', () => {
    expect(TURN_GOAL).toEqual({ normal: 20, boss: 25 });
  });

  it('늦은 지역 보스는 레벨 1로 못 깬다', () => {
    for (const id of ['11-5', '12-5']) expect(playWith(stageOf(id)!, 1, partyFor(12), decent).cleared, id).toBe(false);
  }, 60_000);
});

describe('밸런스 곡선 데이터', () => {
  it('파티는 그 지역을 할 때 합류해 있는 대원 4명 (1지역은 처음 3명)', () => {
    expect(partyFor(1)).toEqual(['rat', 'ox', 'tiger']);
    for (let r = 2; r <= 12; r++) {
      expect(partyFor(r).length).toBe(4);
      for (const id of partyFor(r)) expect(HEROES[id].unlockRegion).toBeLessThan(r);
    }
  });

  it('예상 레벨은 오르기만 하고, 1~5지역은 초반 레벨', () => {
    for (let r = 2; r <= 12; r++) expect(expectLevel(r)).toBeGreaterThan(expectLevel(r - 1));
    expect(EXPECT_LEVEL.slice(0, 5).every((l) => l <= 5)).toBe(true);
    expect(expectLevel(12)).toBeLessThanOrEqual(30);
  });

  it('예상 레벨은 그 지역까지 첫 클리어(별 2개)로 모은 엽전 + 다시하기 몇 판으로 닿는다', () => {
    // 4명을 예상 레벨까지 올리는 값 − 앞 지역들을 별 2개로 처음 깬 엽전 = 다시하기로 모을 몫
    const firstClear = (r: number) => [1, 2, 3, 4, 5].reduce((a, n) => {
      const rw = rewardOf(r, n);
      return a + rw.clear + rw.star * 2 + rw.first;
    }, 0);
    let earned = 0;
    for (let r = 1; r <= 12; r++) {
      let cost = 0;
      for (let lv = 1; lv < expectLevel(r); lv++) cost += levelCost(lv) * 4;
      const replays = Math.max(0, cost - earned) / (rewardOf(Math.max(1, r - 1), 5).clear + 16);
      if (r <= 7) expect(replays, `지역 ${r}`).toBeLessThanOrEqual(5);
      expect(replays, `지역 ${r}`).toBeLessThan(90);
      earned += firstClear(r);
    }
  });

  it('자동 플레이어 한 수는 수백 ms 안 (늦은 보스 스테이지)', () => {
    const s = createRun(buildConfig({ stage: '12-5', party: partyFor(12), levels: Object.fromEntries(partyFor(12).map((id) => [id, 20])) }));
    const t0 = performance.now();
    choose(s);
    expect(performance.now() - t0).toBeLessThan(400);
  });
});
