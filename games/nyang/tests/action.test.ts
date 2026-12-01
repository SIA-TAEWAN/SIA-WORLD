import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ACTIONS, checkState, runAction } from '../../../supabase/functions/_shared/nyang/action.ts';
import { cleanState } from '../../../supabase/functions/_shared/nyang/state-json.ts';
import { CHURU_IDS, COLOR_IDS, PERSONALITY_IDS } from '../src/data/balance';
import { RuleError, adopt, feed, newState, place, visit, type NyangState } from '../src/game/rules';

const T = 1767193200 + 330 * 86400 + 9 * 3600;
const withCat = (): NyangState => adopt(visit(newState(), true, T).state, COLOR_IDS[0], PERSONALITY_IDS[0], '나비', T).state;
const rejects = (f: () => unknown, msg: string) => {
  try {
    f();
  } catch (e) {
    expect(e).toBeInstanceOf(RuleError);
    expect((e as Error).message).toBe(msg);
    return;
  }
  throw new Error(`거절되지 않았어요 (${msg})`);
};

describe('nyang-action 동작 (규칙 한 벌)', () => {
  it('화면이 부르는 동작이 모두 있고, 이웃 구경 · 칭찬(SQL 읽기)은 없다', () => {
    const api = readFileSync(new URL('../src/net/api.ts', import.meta.url), 'utf8');
    const used = [...api.matchAll(/act\('(\w+)'/g)].map((m) => m[1]).sort();
    expect(used).toEqual(Object.keys(ACTIONS).sort());
    expect(Object.keys(ACTIONS)).not.toContain('visit');
    expect(api).not.toMatch(/rpc\('nyang_(state|feed|buy|place|adopt)'/);
  });

  it('규칙 함수를 그대로 부른 것과 같다 (state · 결과)', () => {
    const s0 = withCat();
    const r = runAction(s0, 'feed', [1, 'basic'], T + 5000);
    const { state, ...rest } = feed(s0, 1, 'basic', T + 5000);
    expect(r.state).toEqual(state);
    expect(r.out).toEqual(rest);
    expect(r.spend).toBe(0);
    expect(runAction(s0, 'state', [true], T + 9000).out).toEqual({ away: 9000 });
  });

  it('거절은 규칙의 글자 그대로, 인자 모양이 틀리면 bad input, 모르는 동작은 bad action', () => {
    const s0 = withCat();
    rejects(() => runAction(s0, 'feed', [9, 'basic'], T), 'no cat');
    rejects(() => runAction(s0, 'feed', ['1', 'basic'], T), 'bad input');
    rejects(() => runAction(s0, 'play', [1, 2.5], T), 'bad input');
    rejects(() => runAction(s0, 'adopt', [1, PERSONALITY_IDS[0], '나비'], T), 'bad input');
    rejects(() => runAction(s0, 'nope', [], T), 'bad action');
    rejects(() => runAction(s0, 'toString', [], T), 'bad action');
  });

  it('시아코인으로 산 만큼 spend (지갑은 SQL 이 줄인다)', () => {
    const s0 = withCat();
    s0.profile.sia = 100;
    const r = runAction(s0, 'buy', [`churu:${CHURU_IDS[0]}`, 2], T);
    expect(r.spend).toBe(10);
    expect(r.state.profile.buySeq).toBe(s0.profile.buySeq + 1);
    rejects(() => runAction({ ...s0, profile: { ...s0.profile, sia: 3 } }, 'buy', [`churu:${CHURU_IDS[0]}`, 1], T), 'not enough coin');
  });

  it('숫자가 정수가 아닌 상태는 저장하지 않는다', () => {
    const s = withCat();
    s.cats[0].love = Number.NaN;
    expect(() => checkState(s)).toThrow(/love/);
    s.cats[0].love = 1.5;
    expect(() => checkState(s)).toThrow();
  });
});

describe('서버 JSON → 상태 (state-json, 화면 · 서버가 같이 쓴다)', () => {
  it('규칙이 만든 상태를 JSON 으로 보냈다가 읽으면 그대로 (flip 포함)', () => {
    let s = withCat();
    s.profile.furniture.push('desk');
    s = place(s, { items: [{ id: 'desk', x: 6, y: 0, flip: true }] }, T).state;
    expect(s.profile.layout.items?.[0]).toMatchObject({ id: 'desk', flip: true });
    const back = cleanState(JSON.parse(JSON.stringify(s)));
    expect(back).toEqual(s);
  });
});
