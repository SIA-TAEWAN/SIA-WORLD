import { describe, expect, it } from 'vitest';
import { GOALS } from '../src/data/goals';
import { goalHint } from '../src/game/goal-hint';
import { build, claimGoal, goalStatus, newVillage, placeError, requestDone, settle, type VillageState } from '../src/game/rules';
import { isProp, type BuildingType } from '../src/data/buildings';

const fmt = (sec: number) => `${Math.ceil(sec / 60)}분`;
let seq = 0;
const put = (s: VillageState, t: BuildingType, now: number) => {
  for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) if (!placeError(s, t, x, y)) return build(s, t, x, y, now, `b${++seq}`);
  throw new Error('no room');
};

describe('마을 목표를 눌렀을 때 갈 곳 (goalHint)', () => {
  it('새 마을: 짓기 목록을 열고 논 줄을 짚는다', () => {
    const s = newVillage(0);
    const h = goalHint(s, goalStatus(s)!.def, 0, fmt);
    expect(h.go).toEqual({ to: 'build', tab: 'main', focus: 'paddy' });
  });

  it('짓는 중이면 기다리라고만 한다', () => {
    const s = newVillage(0);
    put(s, 'paddy', 0);
    const h = goalHint(s, goalStatus(s)!.def, 1000, fmt);
    expect(h.go.to).toBeNull();
    expect(h.tip).toContain('짓는 중');
  });

  it('업그레이드 목표는 그 건물 판을 연다', () => {
    const s = newVillage(0);
    const def = GOALS.find((g) => g.kind === 'upgrade' && g.type === 'hall')!;
    s.profile.level = 2;
    const h = goalHint(s, def, 0, fmt);
    expect(h.go).toEqual({ to: 'building', id: 'hall' });
  });

  it('부탁 칸이 모두 쉬는 중이면 다음 부탁까지의 시간을 말한다', () => {
    const s = newVillage(0);
    put(s, 'house', 0);
    settle(s, 60_000);
    expect(s.residents.length).toBe(1);
    s.profile.resources.rice = 10_000;
    for (const q of [...s.requests]) requestDone(s, q.slot, 60_000, `g${++seq}`);
    const def = GOALS.find((g) => g.kind === 'request')!;
    const h = goalHint(s, def, 120_000, fmt);
    expect(h.go.to).toBe('requests');
    expect(h.tip).toContain('19분');
  });

  it('모든 목표 종류에 도움말이 있다 (새 마을 · 다 자란 마을 어디서든 던지지 않는다)', () => {
    const s = newVillage(0);
    for (const d of GOALS) expect(goalHint(s, d, 0, fmt).tip.length).toBeGreaterThan(0);
    // 목표를 몇 개 해낸 마을
    put(s, 'paddy', 0);
    settle(s, 20_000);
    claimGoal(s, 20_000);
    for (const d of GOALS) expect(goalHint(s, d, 20_000, fmt).tip.length).toBeGreaterThan(0);
  });
  it('업그레이드 중인 것이 끝나도 목표 레벨에 못 닿으면 다른 건물 판을 연다', () => {
    const s = newVillage(0);
    const pa = put(s, 'paddy', 0);
    const pb = put(s, 'paddy', 0);
    settle(s, 3_600_000);
    pa.state = 'upgrading';
    pa.finishAt = 9_999_999;
    const def = { ...GOALS.find((g) => g.kind === 'upgrade')!, type: 'paddy' as BuildingType, n: 3 };
    const h = goalHint(s, def, 3_600_000, fmt);
    expect(h.go).toEqual({ to: 'building', id: pb.id });
    // 끝나면 닿는 목표(Lv2)는 기다리라고만
    const h2 = goalHint(s, { ...def, n: 2 }, 3_600_000, fmt);
    expect(h2.go.to).toBeNull();
  });

  it('장식 목표는 소품이 아닌 가장 싼 장식 줄을 짚는다', () => {
    const s = newVillage(0);
    const def = GOALS.find((g) => g.kind === 'deco')!;
    const h = goalHint(s, def, 0, fmt);
    expect(h.go.to).toBe('build');
    if (h.go.to === 'build' && h.go.focus) expect(isProp(h.go.focus)).toBe(false);
    expect(h.tip).toContain('소품');
  });

  it('자원이 모자라면 모자란 자원을 얻는 곳을 말한다', () => {
    const s = newVillage(0);
    s.profile.resources.rice = 0;
    s.profile.resources.wood = 100_000;
    s.profile.resources.stone = 0;
    s.profile.resources.coin = 100_000;
    const def = { ...GOALS.find((g) => g.kind === 'build')!, type: 'quarry' as BuildingType, n: 1 };
    const tip = goalHint(s, def, 0, fmt).tip;
    expect(tip).toContain('논');
    expect(tip).not.toContain('벌목장');
  });
});
