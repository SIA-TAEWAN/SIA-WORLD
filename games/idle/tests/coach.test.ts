import { describe, expect, it } from 'vitest';
import { LESSONS, hasBetter, nextLesson, progressed, replaySteps, type Lesson } from '../src/ui/coach';
import { newState, runAction, type IdleState } from '../../../supabase/functions/_shared/idle/rules.ts';

const T0 = 1_800_000_000_000;
const fresh = (): IdleState => newState(T0, 7);
const none = new Set<Lesson>();
const sels = (s: IdleState, done: Set<Lesson>, skip: Lesson[] = []) => nextLesson(s, done, true, skip)?.map((x) => x.sel) ?? null;

describe('첫 안내', () => {
  it('처음 온 사람: 훈련 올리기를 직접 누르고 → 방치 보상 설명', () => {
    const s = fresh();
    const steps = nextLesson(s, none, true)!;
    expect(steps.map((x) => [x.sel, x.press])).toEqual([['#panel [data-train="atk"]', true], ['#rewardBtn', false]]);
    expect(steps[1].learn).toBe('train');
    expect(steps[1].html).toContain('12시간');
    // 올리기를 누르면 그 단계가 끝난다
    const base = JSON.parse(JSON.stringify(s)) as IdleState;
    expect(steps[0].done!(s, base)).toBe(false);
    runAction(s, 'train', ['atk', 1], T0);
    expect(steps[0].done!(s, base)).toBe(true);
  });
  it('골드가 없어 못 누르면 읽고 넘어간다', () => {
    expect(nextLesson(fresh(), none, false)![0].press).toBe(false);
  });
  it('장비: 첫 장비가 떨어졌고 아무것도 안 꼈을 때만', () => {
    const s = fresh();
    const done = new Set<Lesson>(['train']);
    expect(sels(s, done)).toBeNull();
    s.bag.push([0, 0, 1]);
    expect(hasBetter(s)).toBe(true);
    expect(sels(s, done)).toEqual(['#tabGear', '#panel [data-best]']);
    const steps = nextLesson(s, done, true)!;
    runAction(s, 'equipBest', [], T0);
    expect(steps[1].done!(s, s)).toBe(true);
    expect(steps[1].learn).toBe('gear');
    // 이미 껴 본 사람: 더 좋은 것이 떨어져도 가르치지 않고 배운 것으로 친다
    s.bag.push([0, 2, 1]);
    const skip: Lesson[] = [];
    expect(sels(s, done, skip)).toBeNull();
    expect(skip).toEqual(['gear']);
  });
  it('보스: 처음 보스 스테이지에 닿았을 때만, 싸워 본 사람은 건너뛴다', () => {
    const s = fresh();
    const done = new Set<Lesson>(['train', 'gear']);
    s.stage = 9;
    expect(sels(s, done)).toBeNull();
    s.stage = 10; s.best = 10;
    expect(sels(s, done)).toEqual(['#bossBtn']);
    const step = nextLesson(s, done, true)![0];
    expect(step.done!(s, s)).toBe(false);
    runAction(s, 'boss', [], T0);
    expect(step.done!(s, s)).toBe(true);
    const old = fresh();
    old.stage = 20; old.best = 20; old.cnt.boss = 1;
    const skip: Lesson[] = [];
    expect(sels(old, done, skip)).toBeNull();
    expect(skip).toEqual(['boss']);
  });
  it('다 배웠으면 아무것도 안 뜬다', () => {
    const s = fresh();
    s.bag.push([0, 0, 1]); s.stage = 10;
    expect(sels(s, new Set(LESSONS))).toBeNull();
  });
  it('이미 진행한 계정은 처음 온 사람이 아니다', () => {
    const s = fresh();
    expect(progressed(s)).toBe(false);
    runAction(s, 'train', ['atk', 1], T0);
    expect(progressed(s)).toBe(false);
    for (const change of [(x: IdleState) => { x.best = 6; }, (x: IdleState) => { x.stones = 1; }, (x: IdleState) => { x.cnt.train = 3; }, (x: IdleState) => { x.equip[0] = [0, 0, 1]; }, (x: IdleState) => { x.cnt.boss = 1; }]) {
      const x = fresh();
      change(x);
      expect(progressed(x)).toBe(true);
    }
  });
  it("'안내 다시 보기': 훈련 → 장비 → 보스 → 방치 보상을 차례로, 지금 못 하는 것은 읽고 넘어간다", () => {
    const s = fresh();
    s.stage = 57; s.best = 57;
    const talk = replaySteps(s, false);
    expect(talk.map((x) => [x.sel, x.press])).toEqual([['#panel [data-train="atk"]', false], ['#tabGear', false], ['#bossBtn', false], ['#rewardBtn', false]]);
    expect(talk[talk.length - 1].last).toBe('알겠어요');
    s.bag.push([1, 0, 6]);
    s.stage = 60; s.best = 60;
    expect(replaySteps(s, true).map((x) => [x.sel, x.press])).toEqual([['#panel [data-train="atk"]', true], ['#tabGear', true], ['#panel [data-best]', true], ['#bossBtn', true], ['#rewardBtn', false]]);
  });
});
