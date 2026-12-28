import { describe, expect, it } from 'vitest';
import { canBatch, mergeArgs } from '../src/game/batch';
import { B, RELICS } from '../../../supabase/functions/_shared/idle/balance.ts';
import { newState, runAction, type IdleState } from '../../../supabase/functions/_shared/idle/rules.ts';

const T0 = 1_800_000_000_000;
const copy = (s: IdleState): IdleState => JSON.parse(JSON.stringify(s));

describe('꾹 누른 것을 한 호출로 모으기', () => {
  it('훈련 · 강화 · 수련 · 유물만 모은다', () => {
    expect(['train', 'enhance', 'master', 'relic'].every((a) => canBatch(a as never))).toBe(true);
    expect(['ping', 'feed', 'merge', 'claim', 'boss', 'ult', 'rebirth', 'trade'].some((a) => canBatch(a as never))).toBe(false);
    expect(mergeArgs('feed', [0], [0])).toBeNull();
    expect(mergeArgs('ping', [], [])).toBeNull();
  });
  it('같은 단추끼리만 합치고 횟수를 더한다', () => {
    expect(mergeArgs('train', ['atk', 1], ['atk', 1])).toEqual(['atk', 2]);
    expect(mergeArgs('train', ['atk', 10], ['atk', 10])).toEqual(['atk', 20]);
    expect(mergeArgs('train', ['atk', 1], ['hp', 1])).toBeNull();
    expect(mergeArgs('enhance', [2], [2])).toEqual([2, 2]);
    expect(mergeArgs('enhance', [2, 3], [2])).toEqual([2, 4]);
    expect(mergeArgs('enhance', [2], [3])).toBeNull();
    expect(mergeArgs('master', [1, 2], [1, 2])).toEqual([1, 4]);
    expect(mergeArgs('relic', [4], [4])).toEqual([4, 2]);
  });
  it("훈련의 '최대'(0)는 최대끼리만", () => {
    expect(mergeArgs('train', ['atk', 0], ['atk', 0])).toEqual(['atk', 0]);
    expect(mergeArgs('train', ['atk', 0], ['atk', 1])).toBeNull();
    expect(mergeArgs('train', ['atk', 10], ['atk', 0])).toBeNull();
  });
  it('규칙이 받는 한도를 넘기지 않는다 (넘으면 따로 보낸다)', () => {
    expect(mergeArgs('train', ['atk', 990], ['atk', 10])).toEqual(['atk', 1000]);
    expect(mergeArgs('train', ['atk', 995], ['atk', 10])).toBeNull();
    expect(mergeArgs('enhance', [0, B.enhMax], [0])).toBeNull();
    expect(mergeArgs('master', [0, B.klMax], [0])).toBeNull();
    expect(mergeArgs('relic', [0, Math.max(...RELICS.map((r) => r.max))], [0])).toBeNull();
  });
  it('모아 보낸 한 번은 하나씩 누른 것과 같은 상태가 된다', () => {
    const s = newState(T0, 5);
    s.gold = 1e9;
    s.equip[3] = [3, 1, 2];
    const each = copy(s);
    let args: unknown[] = ['hp', 1];
    runAction(each, 'train', ['hp', 1], T0);
    for (let i = 0; i < 5; i++) { runAction(each, 'train', ['hp', 1], T0); args = mergeArgs('train', args, ['hp', 1])!; }
    let enh: unknown[] = [3];
    runAction(each, 'enhance', [3], T0);
    for (let i = 0; i < 3; i++) { runAction(each, 'enhance', [3], T0); enh = mergeArgs('enhance', enh, [3])!; }
    runAction(s, 'train', args, T0);
    runAction(s, 'enhance', enh, T0);
    expect(args).toEqual(['hp', 6]);
    expect(enh).toEqual([3, 4]);
    expect(s).toEqual(each);
  });
});
