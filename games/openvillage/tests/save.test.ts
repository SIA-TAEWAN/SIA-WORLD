import { describe, expect, it } from 'vitest';
import { HOUR, MIN } from '../../../supabase/functions/_shared/openvillage/data.ts';
import { finishJobs, newProfile, newWorld, type GameState, type Profile, type World } from '../../../supabase/functions/_shared/openvillage/rules.ts';
import { runAction, type ActionCtx } from '../../../supabase/functions/_shared/openvillage/action.ts';
import { createSupabaseApi } from '../src/net/api.ts';

/** 2026-12-07 (월) 10:00 KST */
const T0 = Date.UTC(2026, 11, 7, 1, 0, 0);
let seq = 0;
const ctx = (): ActionCtx => ({ newId: () => `id${++seq}` });
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** 서버처럼: 땅 한 줄 + 사람별 Profile. worldChanged 일 때만 땅을 저장한다 */
function server() {
  let world: World = newWorld();
  let version = 0;
  const profiles: Record<string, Profile> = {};
  return {
    get world() {
      return world;
    },
    get version() {
      return version;
    },
    act(me: string, action: string, args: unknown[], t: number) {
      const s: GameState = { me, profile: copy(profiles[me] ?? newProfile(t)), world: copy(world) };
      const r = runAction(s, action, args, t, ctx());
      profiles[me] = r.state.profile;
      if (r.worldChanged) {
        world = copy(r.state.world);
        version++;
      }
      return r;
    },
    rich(me: string, t: number) {
      const p = profiles[me] ?? newProfile(t);
      Object.assign(p, { money: 1e7, wood: 1e5, stone: 1e5 });
      profiles[me] = p;
    },
  };
}

describe('끝난 공사만 바뀐 땅은 저장하지 않는다', () => {
  it('남의 공사가 끝난 것 + 내 접속 시각(1시간 안)뿐이면 worldChanged = false, 답의 땅에는 끝난 모습', () => {
    const sv = server();
    sv.rich('a', T0);
    sv.act('b', 'state', [], T0);
    const id = sv.act('a', 'build', ['paddy', 0, 0], T0).out.id as string;
    const v = sv.version;
    const r = sv.act('b', 'state', [], T0 + 20 * MIN);
    expect(r.worldChanged).toBe(false);
    expect(sv.version).toBe(v);
    // 저장된 땅에는 아직 공사 중, 답의 땅에는 다 지어진 모습
    expect(sv.world.items[id].job?.k).toBe('build');
    expect(r.state.world.items[id].job).toBeUndefined();
    // 저장하지 않으니 답의 내 접속 시각도 저장된 것과 같다
    expect(r.state.world.seen.b).toBe(T0);
  });

  it('입력 상태는 바꾸지 않는다 (비교하며 잠깐 바꿔 끼운 것을 되돌린다)', () => {
    const sv = server();
    sv.rich('a', T0);
    sv.act('b', 'state', [], T0);
    sv.act('a', 'build', ['paddy', 0, 0], T0);
    const s0: GameState = { me: 'b', profile: newProfile(T0), world: copy(sv.world) };
    const before = JSON.stringify(s0);
    runAction(s0, 'state', [], T0 + 20 * MIN, ctx());
    expect(JSON.stringify(s0)).toBe(before);
  });

  it('끝난 건물을 동작이 더 바꾸면 저장한다 (주인의 수확)', () => {
    const sv = server();
    sv.rich('a', T0);
    const id = sv.act('a', 'build', ['paddy', 0, 0], T0).out.id as string;
    sv.act('a', 'state', [], T0 + 5 * MIN);
    const r = sv.act('a', 'collect', [[id]], T0 + 40 * MIN);
    expect(r.worldChanged).toBe(true);
    expect(sv.world.items[id].job).toBeUndefined();
  });

  it('끝난 공사 + 다른 변화가 있으면 저장한다 (다른 칸에 짓기)', () => {
    const sv = server();
    sv.rich('a', T0);
    sv.rich('b', T0);
    const id = sv.act('a', 'build', ['paddy', 0, 0], T0).out.id as string;
    const r = sv.act('b', 'build', ['paddy', 6, 6], T0 + 20 * MIN);
    expect(r.worldChanged).toBe(true);
    expect(sv.world.items[id].job).toBeUndefined();
  });

  it('접속 시각이 1시간 넘게 낡았으면 끝난 공사와 함께 저장한다', () => {
    const sv = server();
    sv.rich('a', T0);
    sv.act('b', 'state', [], T0);
    const id = sv.act('a', 'build', ['paddy', 0, 0], T0).out.id as string;
    const r = sv.act('b', 'state', [], T0 + 2 * HOUR);
    expect(r.worldChanged).toBe(true);
    expect(sv.world.items[id].job).toBeUndefined();
    expect(sv.world.seen.b).toBe(T0 + 2 * HOUR);
  });

  it('마무리는 시각만으로 정해진다: 저장하지 않고 나중에 다시 계산해도 같은 결과 (강화의 acc · 발전도 포함)', () => {
    const run = (skipMiddle: boolean) => {
      const sv = server();
      sv.rich('a', T0);
      sv.rich('b', T0);
      const h = sv.act('a', 'build', ['house', 0, 0], T0).out.id as string;
      const pub = sv.act('a', 'build', ['well', 4, 0], T0).out.id as string;
      sv.act('a', 'upgrade', [h], T0 + 5 * HOUR);
      const end = sv.world.items[h].job!.end;
      sv.act('b', 'state', [], end - 10 * MIN);
      // 중간에 b 가 읽으며 마무리(저장 안 됨) 하거나 / 안 하거나
      if (!skipMiddle) expect(sv.act('b', 'state', [], end + MIN).worldChanged).toBe(false);
      // 그 뒤 c 가 땅을 바꾸어 저장 → 그때 같은 마무리가 적힌다
      sv.rich('c', T0);
      sv.act('c', 'build', ['paddy', 10, 10], end + 30 * MIN);
      const { id: _h, ...hs } = sv.world.items[h];
      const { id: _p, ...ps } = sv.world.items[pub];
      return { h: hs, pub: ps, done: !sv.world.items[h].job && !sv.world.items[pub].job };
    };
    expect(run(false)).toEqual(run(true));
  });

  it('finishJobs 는 건물 말고는 아무것도 바꾸지 않는다 (우편 · 접속 · 땅 크기 · 기기 표시)', () => {
    const sv = server();
    sv.rich('a', T0);
    sv.act('a', 'build', ['paddy', 0, 0], T0);
    sv.act('a', 'build', ['house', 4, 0], T0);
    const w = copy(sv.world);
    const { items: _i, ...rest } = w;
    const done = finishJobs(w, T0 + 10 * HOUR);
    expect(done.length).toBe(2);
    const { items: _j, ...after } = w;
    expect(after).toEqual(rest);
  });
});

describe('읽기: 땅 버전이 그대로면 땅을 받지 않는다 (createSupabaseApi)', () => {
  /** 가짜 Edge Function: 받은 body 를 적어 두고, 정해 둔 답을 차례로 돌려준다 */
  function fake(replies: Record<string, unknown>[]) {
    const bodies: Record<string, unknown>[] = [];
    const sb = {
      functions: {
        invoke: async (_name: string, opts: { body: unknown }) => {
          bodies.push(opts.body as Record<string, unknown>);
          return { data: replies.shift() ?? null, error: null };
        },
      },
    };
    return { api: createSupabaseApi(sb), bodies };
  }
  const base = (t: number, extra: Record<string, unknown>) => ({ now: t, me: 'b', profile: newProfile(T0), names: {}, plays: {}, coins: 7, nickname: 'b', admin: false, ...extra });

  it('처음엔 버전 없이 묻고, 받은 버전을 다음 요청에 보낸다. world: null 이면 가진 땅에 끝난 공사만 마무리해서 쓴다', async () => {
    const sv = server();
    sv.rich('a', T0);
    const id = sv.act('a', 'build', ['paddy', 0, 0], T0).out.id as string;
    const w = copy(sv.world);
    const { api, bodies } = fake([
      base(T0 + MIN, { world: w, worldVersion: 5 }),
      base(T0 + 20 * MIN, { world: null, worldVersion: 5, coins: 9 }),
    ]);
    const s1 = await api.act('state');
    expect(bodies[0].worldVersion).toBeUndefined();
    expect(s1.world.items[id].job?.k).toBe('build');
    const s2 = await api.act('state');
    expect(bodies[1].worldVersion).toBe(5);
    expect(s2.world).toBe(s1.world);
    expect(s2.world.items[id].job).toBeUndefined();
    // 내 것(Profile · 해피코인)은 늘 새로 받는다
    expect(s2.coins).toBe(9);
  });

  it('새 땅이 오면 그 버전으로 바꾼다', async () => {
    const w = newWorld();
    const w2 = newWorld();
    w2.r = w.r + 1;
    const { api, bodies } = fake([base(T0, { world: w, worldVersion: 1 }), base(T0, { world: w2, worldVersion: 2 }), base(T0, { world: null, worldVersion: 2 })]);
    await api.act('state');
    const s2 = await api.act('build', ['paddy', 0, 0]);
    expect(s2.world.r).toBe(w.r + 1);
    const s3 = await api.act('state');
    expect(bodies[2].worldVersion).toBe(2);
    expect(s3.world.r).toBe(w.r + 1);
  });

  it('world: null 인데 버전이 어긋나면 땅을 다시 받는다 (동작을 되풀이하지 않고 state 로)', async () => {
    const w = newWorld();
    const w3 = newWorld();
    w3.r = w.r + 2;
    const { api, bodies } = fake([
      base(T0, { world: w, worldVersion: 1 }),
      base(T0, { world: null, worldVersion: 3, got: 5 }),
      base(T0, { world: w3, worldVersion: 3 }),
    ]);
    await api.act('state');
    const s = await api.act('collect', [['x']]);
    expect(bodies.map((b) => b.action)).toEqual(['state', 'collect', 'state']);
    expect(bodies[2].worldVersion).toBeUndefined();
    expect(s.world.r).toBe(w.r + 2);
    expect(s.out.got).toBe(5);
  });

  it('버전을 모르는 서버(옛 함수)면 버전을 보내지 않는다', async () => {
    const { api, bodies } = fake([base(T0, { world: newWorld() }), base(T0, { world: newWorld() })]);
    await api.act('state');
    await api.act('state');
    expect(bodies[1].worldVersion).toBeUndefined();
  });
});
