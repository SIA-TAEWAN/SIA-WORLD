import { FUN_ACTIONS } from '../src/net/api';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ACTIONS, checkState, isEntry, runAction, unchanged, type ActionCtx } from '../../../supabase/functions/_shared/village/action.ts';
import { cleanState, cleanStats } from '../../../supabase/functions/_shared/village/state-json.ts';
import { noStats } from '../src/data/monuments';
import { makeShowcase } from '../src/data/showcase';
import { CONST, kstDay } from '../src/data/balance';
import { RuleError, build, cloneState, harvest, newVillage, refresh, settle, type VillageState } from '../src/game/rules';

const T = Date.UTC(2026, 11, 1, 3);
const H = 3600_000;
const ids = () => {
  let n = 0;
  return () => `00000000-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}`;
};
const ctx = (stats = noStats()): ActionCtx => ({ newId: ids(), stats });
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
/** 논 둘 · 집 하나를 지어 하루 지난 마을 (주민 · 부탁 · 오늘의 할 일 · 쌓인 쌀) */
function grown(): VillageState {
  const s = newVillage(T, 'hall-0');
  s.profile.resources = { rice: 500, wood: 500, stone: 100, cake: 0, coin: 500, special: 0, fruit: 0, fish: 0, jam: 0, charcoal: 0, gulbi: 0, makgeolli: 0, pottery: 0, yakgwa: 0 };
  build(s, 'paddy', 6, 6, T, 'p1');
  build(s, 'paddy', 7, 6, T, 'p2');
  build(s, 'house', 8, 6, T + 60_000, 'h1');
  settle(s, T + 13 * H);
  harvest(s, ['p1'], T + 13 * H);
  refresh(s, T + 13 * H);
  return s;
}

describe('village-action 동작 (규칙 한 벌)', () => {
  it('화면이 부르는 동작이 모두 있고(빠진 것 · 남는 것 없음), 구경 · 받은 칭찬 · 고양이 사기(SQL)는 없다', () => {
    const api = readFileSync(new URL('../src/net/api.ts', import.meta.url), 'utf8');
    const used = [...api.matchAll(/act\('(\w+)'/g)].map((m) => m[1]);
    expect([...new Set([...used, ...FUN_ACTIONS])].sort()).toEqual(Object.keys(ACTIONS).sort());
    for (const sqlOnly of ['visit', 'praise_inbox', 'praise_seen', 'buy_character']) expect(Object.keys(ACTIONS)).not.toContain(sqlOnly);
    // 상태를 바꾸는 예전 RPC 는 148 에서 지웠다 — 화면이 부르는 SQL RPC 는 읽기 · 내 표시 · 고양이 사기뿐
    const rpcs = [...api.matchAll(/call\('(\w+)'/g)].map((m) => m[1]);
    expect([...new Set(rpcs)].sort()).toEqual(['buy_character', 'village_praise_inbox', 'village_praise_seen', 'village_visit']);
  });

  it('규칙 함수를 그대로 부른 것과 같다 (상태 · 덧붙인 칸) · 넘긴 상태는 그대로 둔다', () => {
    const s0 = grown();
    s0.profile.level = 10;
    const before = JSON.stringify(s0);
    const t = T + 20 * H;
    const r = runAction(s0, 'harvest', [['p1', 'p2']], t, ctx());
    const s1 = cloneState(s0);
    const h = harvest(s1, ['p1', 'p2'], t);
    refresh(s1, t);
    expect(r.state).toEqual(s1);
    expect(r.out).toEqual({ harvest: h });
    expect(r.spend).toBeNull();
    expect(JSON.stringify(s0)).toBe(before);
    // 새 건물 id 는 ctx.newId 로
    const b = runAction(s0, 'build', ['house', 9, 6], t, ctx());
    expect(b.out).toEqual({ id: '00000000-0000-4000-8000-000000000001' });
    expect(b.state.buildings.at(-1)).toMatchObject({ id: b.out.id, type: 'house', x: 9, y: 6 });
  });

  it('거절은 규칙의 글자 그대로, 인자 모양이 틀리면 bad input, 모르는 동작은 bad action', () => {
    const s0 = grown();
    s0.profile.level = 10;
    rejects(() => runAction(s0, 'sell', ['rice', 10], T + 20 * H, ctx()), 'no market');
    rejects(() => runAction(s0, 'upgrade', ['nope'], T, ctx()), 'no building');
    rejects(() => runAction(s0, 'build', ['paddy', 6, 6], T + 20 * H, ctx()), 'occupied');
    rejects(() => runAction(s0, 'build', ['paddy', 1.5, 6], T, ctx()), 'bad input');
    rejects(() => runAction(s0, 'build', ['paddy', '6', 6], T, ctx()), 'bad input');
    rejects(() => runAction(s0, 'craft', ['p1', 2.5], T, ctx()), 'bad input');
    rejects(() => runAction(s0, 'harvest', ['p1'], T, ctx()), 'bad input');
    rejects(() => runAction(s0, 'harvest', [[1]], T, ctx()), 'bad input');
    rejects(() => runAction(s0, 'assign', ['rat', 5], T, ctx()), 'bad input');
    rejects(() => runAction(s0, 'admin_set_state', [makeShowcase(T)], T, ctx()), 'not admin');
    rejects(() => runAction(s0, 'nope', [], T, ctx()), 'bad action');
    rejects(() => runAction(s0, 'toString', [], T, ctx()), 'bad action');
    rejects(() => runAction(s0, 'constructor', [], T, ctx()), 'bad action');
  });

  it('해피코인: 특별 건물 special:<종류> · 땅 land:<새 단계> (예전 RPC 와 같은 기록 번호), 관리자는 쓰지 않는다', () => {
    const s0 = grown();
    s0.sia = 100;
    s0.profile.level = 30;
    s0.profile.resources = { rice: 9000, wood: 9000, stone: 9000, cake: 0, coin: 9000, special: 0, fruit: 0, fish: 0, jam: 0, charcoal: 0, gulbi: 0, makgeolli: 0, pottery: 0, yakgwa: 0 };
    s0.buildings.find((b) => b.type === 'hall')!.level = 10;
    const land = runAction(s0, 'expand', [], T, ctx());
    expect(land.spend).toEqual({ n: 8, ref: 'land:1' });
    expect(land.state.sia).toBe(92);
    const sp = runAction(land.state, 'build', ['jisin', 11, 10], T, ctx());
    expect(sp.spend).toEqual({ n: 40, ref: 'special:jisin' });
    rejects(() => runAction({ ...land.state, sia: 39 }, 'build', ['jisin', 11, 10], T, ctx()), 'not enough coin');
    const adm = { ...cloneState(s0), admin: true };
    expect(runAction(adm, 'expand', [], T, ctx()).spend).toBeNull();
  });

  it('state: 기념물 조건은 ctx.stats 로 (들어올 때 표시 isEntry) · monuments 는 기록을 함께 돌려준다', () => {
    const s0 = grown();
    const stats = { ...noStats(), tank_wins: 1 };
    const r = runAction(s0, 'state', [true], T + 20 * H, ctx(stats));
    expect(r.state.monuments).toEqual(['mon_tank1']);
    expect(r.state.buildings.at(-1)).toMatchObject({ type: 'mon_tank1', state: 'stored' });
    expect(isEntry('state', [true])).toBe(true);
    expect(isEntry('state', [false])).toBe(false);
    expect(isEntry('state', ['yes'])).toBe(false);
    expect(runAction(s0, 'monuments', [], T + 20 * H, ctx(stats)).out).toEqual({ stats });
    // 관리자는 모든 기념물 · 최고 레벨
    const adm = runAction({ ...cloneState(s0), admin: true }, 'state', [false], T + 20 * H, ctx());
    expect(adm.state.profile.level).toBe(30);
    expect(adm.state.monuments.length).toBeGreaterThan(20);
  });

  it('claim_goal 은 받은 목표 번호(claimed)를 돌려준다 (예전 RPC 와 같다)', () => {
    const s0 = grown();
    const g = s0.profile.goal;
    const r = runAction(s0, 'claim_goal', [], T + 13 * H, ctx());
    expect(r.out).toEqual({ claimed: g });
    expect(r.state.profile.goal).toBe(g + 1);
  });

  it('praise (148): 내 마을만 바꾼다 (마무리 · 엽전 + · 오늘 칭찬한 마을), 거절 글자는 예전 village_praise 와 같다', () => {
    const me = '00000000-0000-4000-8000-0000000000a1';
    const you = '00000000-0000-4000-8000-0000000000b1';
    const s0 = grown();
    const t = T + 20 * H;
    const r = runAction(s0, 'praise', [you], t, { ...ctx(), me });
    const s1 = cloneState(s0);
    settle(s1, t);
    s1.profile.resources.coin += CONST.praise_coin;
    s1.profile.praisedDay = kstDay(t);
    s1.profile.praised = [you];
    refresh(s1, t);
    expect(r.state).toEqual(s1);
    expect(r.out).toEqual({});
    expect(r.spend).toBeNull();
    // 받는 쪽은 바꾸지 않는다 (SQL village_praise_commit 이 칭찬 수 · 번영도 · version)
    expect(r.state.profile.praiseCount).toBe(s0.profile.praiseCount);
    rejects(() => runAction(s0, 'praise', [me], t, { ...ctx(), me }), 'self');
    rejects(() => runAction(r.state, 'praise', [you], t + 1000, { ...ctx(), me }), 'already praised');
    for (const bad of [null, 5, 'B', '']) rejects(() => runAction(s0, 'praise', [bad], t, { ...ctx(), me }), 'no village');
    // 하루 다섯 번 · 다음 날은 다시
    let s = s0;
    for (let i = 0; i < CONST.praise_per_day; i++) s = runAction(s, 'praise', [`00000000-0000-4000-8000-00000000000${i}`], t, { ...ctx(), me }).state;
    rejects(() => runAction(s, 'praise', [you], t, { ...ctx(), me }), 'praise limit');
    expect(runAction(s, 'praise', [you], t + 24 * H, { ...ctx(), me }).state.profile.praised).toEqual([you]);
    // 내 id 를 모르면 (서버가 넘기지 않음) bad input
    rejects(() => runAction(s0, 'praise', [you], t, ctx()), 'bad input');
  });

  it('숫자가 정수가 아닌 상태는 저장하지 않는다', () => {
    const s = grown();
    s.profile.resources.rice = Number.NaN;
    expect(() => checkState(s)).toThrow(/rice/);
    s.profile.resources.rice = 1.5;
    expect(() => checkState(s)).toThrow();
  });
});

describe('서버 JSON → 상태 (state-json, 화면 · 서버가 같이 쓴다)', () => {
  it('규칙이 만든 상태를 JSON 으로 보냈다가 읽으면 그대로 (돌담 방향 · 보관함 · 적어 둔 양 · 전시 마을)', () => {
    let s = grown();
    const c = { newId: ids(), stats: noStats() };
    s.profile.level = 20;
    s.profile.resources = { rice: 9000, wood: 9000, stone: 9000, cake: 300, coin: 9000, special: 0, fruit: 0, fish: 0, jam: 0, charcoal: 0, gulbi: 0, makgeolli: 0, pottery: 0, yakgwa: 0 };
    s.buildings.find((b) => b.type === 'hall')!.level = 10;
    // 짓기는 관리자처럼 한꺼번에 (건설 슬롯 · 해금 없이), 그 뒤는 일반 사용자
    s.admin = true;
    for (const [op, args] of [
      ['build', ['stonewall', 10, 6]], ['build', ['flower', 11, 6]], ['build', ['pavilion', 6, 8]], ['build', ['market', 12, 6]], ['build', ['mill', 12, 8]], ['build', ['feast', 12, 10]],
    ] as const) s = runAction(s, op, [...args], T + 14 * H, c).state;
    s.admin = false;
    let t = T + 20 * H;
    const wall = s.buildings.find((b) => b.type === 'stonewall')!.id;
    s = runAction(s, 'turn', [wall, 2], t, c).state;
    // 다른 장식은 좌우만 (0 · 1), 장식이 아니면 돌릴 수 없다
    const flower = s.buildings.find((b) => b.type === 'flower')!.id;
    s = runAction(s, 'turn', [flower, 1], t, c).state;
    expect(s.buildings.find((b) => b.id === flower)!.dir).toBe(1);
    rejects(() => runAction(s, 'turn', [flower, 2], t, c), 'bad dir');
    rejects(() => runAction(s, 'turn', [s.buildings.find((b) => b.type === 'market')!.id, 1], t, c), 'cannot turn');
    s = runAction(s, 'store', ['p2'], t, c).state;
    t += 3 * H;
    s = runAction(s, 'feast', [], t, c).state;
    s = runAction(s, 'craft', [s.buildings.find((b) => b.type === 'mill')!.id, 2], t, c).state;
    s = runAction(s, 'move', [s.buildings.find((b) => b.type === 'pavilion')!.id, 6, 9], t + 60_000, c).state;
    expect(s.buildings.find((b) => b.type === 'stonewall')!.dir).toBe(2);
    expect(s.buildings.some((b) => b.banked > 0)).toBe(true);
    expect(s.buildings.find((b) => b.id === 'p2')).toMatchObject({ state: 'stored', x: 0, y: 0 });
    expect(cleanState(JSON.parse(JSON.stringify(s)))).toEqual(s);
    const show = runAction({ ...s, admin: true }, 'admin_set_state', [makeShowcase(t)], t, c).state;
    expect(cleanState(JSON.parse(JSON.stringify(show)))).toEqual(show);
  });

  it('게임 기록 (cleanStats): 모르는 값은 0', () => {
    expect(cleanStats({ tank_wins: '3', bogus: 9, race_plays: -2 })).toEqual({ ...noStats(), tank_wins: 3 });
  });

  it('낚시 기력이 가득일 때 1분 뒤 그냥 읽기(state)는 저장하지 않는다 (fishAt 만 옮긴 것은 바뀐 것이 아님)', () => {
    const saved = runAction(grown(), 'state', [], T + 14 * H, ctx()).state;
    expect(saved.profile.fishN).toBe(CONST.fish_energy);
    const r = runAction(saved, 'state', [], T + 14 * H + 60_000, ctx());
    expect(r.state.profile.fishAt).not.toBe(saved.profile.fishAt);
    expect(unchanged(r.state, saved)).toBe(true);
    // 다른 칸이 바뀌면 저장한다
    const moved = cloneState(r.state);
    moved.profile.resources.rice += 1;
    expect(unchanged(moved, saved)).toBe(false);
  });

  it('낚시 기력이 차는 중이면 1이 찬 읽기는 저장한다', () => {
    const s = grown();
    s.profile.fishN = 3;
    s.profile.fishAt = T + 14 * H;
    const saved = runAction(s, 'state', [], T + 14 * H + 60_000, ctx()).state;
    expect(unchanged(runAction(saved, 'state', [], T + 14 * H + 120_000, ctx()).state, saved)).toBe(true);
    const r = runAction(saved, 'state', [], T + 14 * H + CONST.fish_regen_sec * 1000, ctx());
    expect(r.state.profile.fishN).toBe(4);
    expect(unchanged(r.state, saved)).toBe(false);
  });
});
