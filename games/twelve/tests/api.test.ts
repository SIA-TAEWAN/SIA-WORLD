import { describe, expect, it } from 'vitest';
import { EXP_PENALTY, GROWTH_TARGETS, MAX_LEVEL, expNeed, expPenaltyPct } from '../src/data/growth';
import { mapLevel } from '../src/data/regions';
import { LIMITS, emptyProfile, type RunReport } from '../src/game/progress';
import { ApiError, createSupabaseApi, normalize, type RunSubmit, type Store } from '../src/net/api';
import { InputLog, REPLAY, TWELVE_REPLAY, decodeLog } from '../src/game/replay';
import { noInput } from '../src/game/sim';
import { fnFake as fake } from './helpers';

const memStore = (): Store => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
const report = (over: Partial<RunReport> = {}): RunReport => ({ run: 'run-1', map: '1-1', mode: 'normal', hero: 'rat', time: 100.9, cleared: true, kills: { imp: 30 }, elites: 0, boss: false, chest: true, deaths: 0, potions: [[1, 0, 0], [0, 0, 0]], ...over });
/** 입력 기록 (n 간격 — 몇 번씩 방향을 바꾼다) */
const logOf = (n: number) => {
  const rec = new InputLog();
  for (let i = 0; i < n; i++) rec.push({ ...noInput(), mx: Math.floor(i / 97) % 2 ? 1 : -0.5, attack: i % 13 === 0 });
  return rec;
};
const LOG = logOf(300).encode();
/** 화면이 보내는 판: 입력 기록 + 같은 결과(화면용) */
const submit = (over: Partial<RunReport> = {}, log = LOG, from = 0): RunSubmit => {
  const r = report(over);
  return { run: r.run, v: TWELVE_REPLAY, from, log, deaths: r.deaths, report: r };
};
/** 서버가 주는 기록 모양 (장비 id 는 글자) */
const serverState = (over: Record<string, unknown> = {}) => ({ ...emptyProfile(), ...over });

describe('성장 곡선', () => {
  it('레벨 1~99 경험치 표: 늘 오르고 99에서 끝난다', () => {
    for (let l = 1; l < MAX_LEVEL; l++) expect(expNeed(l)).toBeGreaterThan(0);
    expect(expNeed(MAX_LEVEL)).toBe(0);
  });

  it('맵 레벨 차이 보정: 10 이상 높으면 크게 줄고, 정수 %로 계산한다', () => {
    expect(expPenaltyPct(9, 1)).toBe(100);
    expect(expPenaltyPct(11, 1)).toBe(25);
    expect(expPenaltyPct(21, 1)).toBe(5);
    expect([...EXP_PENALTY].sort((a, b) => b.gap - a.gap)).toEqual([...EXP_PENALTY]);
  });

  it('목표 곡선(PRD 성장 표)의 도착 레벨이 그 구간 마지막 맵의 권장 레벨과 맞는다', () => {
    expect(GROWTH_TARGETS.map((t) => t.level)).toEqual([25, 45, 65, 82, 99]);
    expect(mapLevel(12, 8, 'normal')).toBe(65);
    expect(mapLevel(12, 8, 'hard')).toBe(99);
    expect(LIMITS.coinMinTime).toBe(60);
    expect(LIMITS.coinLevelGap).toBe(15);
  });
});

describe('서버 저장 (createSupabaseApi)', () => {
  it('내 상태 읽기 · 판 시작 · 판 끝', async () => {
    const { sb, calls } = fake({
      state: () => serverState({ level: 7, coins: 120 }),
      start: () => ({ run: 'run-1', seed: 4242 }),
      finish: () => ({
        state: serverState({ level: 8 }),
        result: { exp: 50, coins: 30, ups: 1, level: 8, stars: 7, newStars: 7, first: true, joined: 'rabbit', siaCoin: true, items: [{ id: 9, base: 'r-n1-1', box: true }], stones: 3, potions: [[1, 0, 0], [0, 0, 0]], key: true, starItem: null },
      }),
    });
    const api = createSupabaseApi(sb, 'u1', memStore());
    expect((await api.loadProfile()).level).toBe(7);
    expect(await api.start('1-1', 'normal', 'rat')).toEqual({ run: 'run-1', seed: 4242 });
    expect(calls[1]).toEqual(['start', ['1-1', 'normal', 'rat']]);
    const out = await api.finish(submit());
    // 화면은 입력 기록 · 쓰러진 횟수만 보낸다 (처치 수 · 시간 · 경험치 · 엽전 · 드랍은 서버가 다시 돌려 센다)
    expect(calls[2]).toEqual(['finish', ['run-1', { v: TWELVE_REPLAY, from: 0, log: LOG, deaths: 0 }]]);
    expect(out!.profile.level).toBe(8);
    expect(out!.result).toMatchObject({ exp: 50, joined: 'rabbit', siaCoin: true, key: true, stones: 3, items: [{ id: '9', base: 'r-n1-1', plus: 0, lock: false, box: true }] });
  });

  it('서버가 거절하면 ApiError(까닭), 통신 실패면 기록되지 않는 판', async () => {
    const { sb } = fake({
      start: (a) => {
        throw new Error(a[0] === '1-2' ? 'map locked' : 'fetch failed');
      },
      buy: () => {
        throw new Error('not enough coins');
      },
      equip: () => {
        throw new Error('bad item');
      },
    });
    const api = createSupabaseApi(sb, 'u1', memStore());
    await expect(api.start('1-2', 'normal', 'rat')).rejects.toThrow('map locked');
    const st = await api.start('1-1', 'normal', 'rat');
    expect(st.run).toBe('');
    expect(await api.finish(submit({ run: '' }))).toBeNull();
    await expect(api.buy('bag')).rejects.toBeInstanceOf(ApiError);
    await expect(api.buy('bag')).rejects.toThrow('not enough coins');
    await expect(api.equip('3')).rejects.toThrow('bad item');
  });

  it('못 보낸 결과는 보관했다가 다시 보낸다. 거절된 결과는 버린다', async () => {
    const store = memStore();
    let down = true;
    const { sb, calls } = fake({
      finish: (a) => {
        if (down) throw new Error('fetch failed');
        if (a[0] === 'run-2') throw new Error('already finished');
        return { state: serverState(), result: { exp: 1 } };
      },
      start: () => ({ run: 'run-9', seed: 1 }),
    });
    const api = createSupabaseApi(sb, 'u1', store);
    expect(await api.finish(submit())).toBeNull();
    expect(await api.finish(submit({ run: 'run-2' }))).toBeNull();
    expect(JSON.parse(store.getItem('siatwelve:pending:u1')!).length).toBe(2);
    down = false;
    // 새 판을 시작하기 전에 먼저 보낸다
    await api.start('1-1', 'normal', 'rat');
    expect(calls.filter((c) => c[0] === 'finish').length).toBe(4);
    expect(store.getItem('siatwelve:pending:u1')).toBeNull();
    expect(await api.resend()).toBe(0);
  });

  it('시작 전에 못 보낸 결과를 보냈으면 새 프로필을 함께 돌려준다 (없으면 돌려주지 않는다)', async () => {
    const store = memStore();
    let down = true;
    const { sb } = fake({
      finish: () => {
        if (down) throw new Error('fetch failed');
        return { state: serverState({ level: 9, maps: { normal: { '1-1': { stars: 3, clears: 1, best: 90 } }, hard: {} } }), result: { exp: 1 } };
      },
      start: () => ({ run: 'run-9', seed: 1 }),
    });
    const api = createSupabaseApi(sb, 'u1', store);
    expect(await api.finish(submit())).toBeNull();
    down = false;
    const st = await api.start('1-2', 'normal', 'rat');
    expect(st.run).toBe('run-9');
    expect(st.profile?.level).toBe(9);
    expect(st.profile?.maps.normal['1-1']?.clears).toBe(1);
    // 보관된 결과가 없으면 프로필은 없다
    expect((await api.start('1-2', 'normal', 'rat')).profile).toBeUndefined();
  });

  it('다시 보낸 판을 서버가 이미 받아 두었으면(already finished) 시작할 때 기록을 새로 읽어 돌려준다', async () => {
    const store = memStore();
    let down = true;
    const { sb, calls } = fake({
      finish: () => {
        // 지난번에 서버에는 들어갔지만 답만 못 받았다
        throw new Error(down ? 'fetch failed' : 'already finished');
      },
      state: () => serverState({ level: 11 }),
      start: () => ({ run: 'run-9', seed: 1 }),
    });
    const api = createSupabaseApi(sb, 'u1', store);
    expect(await api.finish(submit())).toBeNull();
    expect(api.pending()).toBe(1);
    down = false;
    const st = await api.start('1-2', 'normal', 'rat');
    expect(api.pending()).toBe(0);
    expect(calls.filter((c) => c[0] === 'state').length).toBe(1);
    expect(st.profile?.level).toBe(11);
    // 한 번 읽었으면 다음 시작에는 다시 읽지 않는다
    expect((await api.start('1-2', 'normal', 'rat')).profile).toBeUndefined();
    expect(calls.filter((c) => c[0] === 'state').length).toBe(1);
  });

  it('resend 가 이미 받은 판을 만나고 화면의 기록 읽기가 실패했으면, 다음 시작에서 다시 읽어 돌려준다', async () => {
    const store = memStore();
    let down = true;
    let stateDown = true;
    const { sb, calls } = fake({
      finish: () => {
        throw new Error(down ? 'fetch failed' : 'already finished');
      },
      state: () => {
        if (stateDown) throw new Error('fetch failed');
        return serverState({ level: 13 });
      },
      start: () => ({ run: 'run-9', seed: 1 }),
    });
    const api = createSupabaseApi(sb, 'u1', store);
    expect(await api.finish(submit())).toBeNull();
    down = false;
    // 화면이 먼저 다시 보낸다 → 이미 받은 판 (기록을 새로 읽어야 한다)
    expect(await api.resend()).toBe(1);
    expect(api.pending()).toBe(0);
    // 그런데 기록 읽기가 실패했다
    await expect(api.loadProfile()).rejects.toThrow();
    stateDown = false;
    // 시작할 때는 보낼 것이 없지만(sent 0) 기록을 다시 읽어 돌려준다
    const st = await api.start('1-2', 'normal', 'rat');
    expect(st.run).toBe('run-9');
    expect(st.profile?.level).toBe(13);
    expect(calls.filter((c) => c[0] === 'state').length).toBe(2);
    // 한 번 읽었으면 다음 시작에는 다시 읽지 않는다
    expect((await api.start('1-2', 'normal', 'rat')).profile).toBeUndefined();
  });

  it('resend 는 이미 받은 판도 센다 (화면이 기록을 다시 읽게)', async () => {
    const store = memStore();
    let down = true;
    const { sb } = fake({
      finish: () => {
        throw new Error(down ? 'fetch failed' : 'already finished');
      },
    });
    const api = createSupabaseApi(sb, 'u1', store);
    expect(await api.finish(submit())).toBeNull();
    down = false;
    expect(await api.resend()).toBe(1);
    expect(api.pending()).toBe(0);
  });

  it('최종보스맵 열쇠가 모자라면 need keys 로 거절한다', async () => {
    const { sb } = fake({
      start: () => {
        throw new Error('need keys');
      },
    });
    const api = createSupabaseApi(sb, 'u1', memStore());
    await expect(api.start('final', 'normal', 'rat')).rejects.toThrow('need keys');
    await expect(api.start('final', 'normal', 'rat')).rejects.toBeInstanceOf(ApiError);
  });

  it('상점·대장간·가방은 장비 번호를 숫자로 보낸다', async () => {
    const { sb, calls } = fake({});
    const api = createSupabaseApi(sb, 'u1', memStore());
    await api.sell(['3', '4']);
    await api.scrap(['5']);
    await api.enhance('6');
    await api.equip('7');
    await api.unequip('acc');
    await api.lock('8', true);
    await api.claim();
    await api.buy('potion:0:1', 5);
    await api.setHero('ox');
    expect(calls).toEqual([
      ['sell', [[3, 4]]],
      ['scrap', [[5]]],
      ['enhance', [6]],
      ['equip', [7]],
      ['unequip', ['acc']],
      ['lock', [8, true]],
      ['claim', [[]]],
      ['buy', ['potion:0:1', 5]],
      ['set_hero', ['ox']],
    ]);
  });

  it('서버 기록을 프로필 모양으로: 보관함 장비는 착용에서 빠지고, 무기는 꼭 하나 든다', () => {
    const p = normalize({ items: [{ id: 11, base: 'w-bow-0', plus: 2, lock: true, box: false }, { id: 12, base: 'a-0', box: true }, { id: 13, base: 'zzz' }], eq: { weapon: null, armor: '12', acc: null }, bag: 48, potions: [[1, 2, 3], [4, 5, 99]], keys: { normal: [3, 1, 1, 99] }, pity: { normal: { 1: { elite: 5 }, 2: {} } }, codex: ['r-n1-1', 'nope'] });
    expect(p.items).toEqual([{ id: '11', base: 'w-bow-0', plus: 2, lock: true, box: false }, { id: '12', base: 'a-0', plus: 0, lock: false, box: true }]);
    expect(p.eq).toEqual({ weapon: '11', armor: null, acc: null });
    expect([p.bag, p.potions, p.keys.normal, p.pity.normal, p.codex]).toEqual([48, [[1, 2, 3], [4, 5, 20]], [1, 3], { 1: { elite: 5, boss: 0, key: 0 } }, ['r-n1-1']]);
  });

  it('시작 답의 init(전투를 만드는 데 쓸 것)을 그대로 넘긴다', async () => {
    const init = { v: TWELVE_REPLAY, lo: { hero: 'rat', level: 3, weapon: 'sword', weaponAtk: 2, armorHp: 0, armorDef: 0 }, stock: [[5, 0, 0], [3, 0, 0]] };
    const { sb } = fake({ start: () => ({ run: 'run-1', seed: 7, init }), tower_start: () => ({ run: 'tw', seed: 8, base: 0, init }) });
    const api = createSupabaseApi(sb, 'u1', memStore());
    expect((await api.start('1-1', 'normal', 'rat')).init).toEqual(init);
    expect((await api.towerStart(1, 'rat')).init).toEqual(init);
  });

  it('입력이 한 번에 받는 만큼보다 길면 조각(run_chunk)으로 먼저 보내고 끝을 보낸다 — 보관한 것도 그만큼 줄인다', async () => {
    const store = memStore();
    const long = logOf(REPLAY.chunkTicks * 3 + 500);
    let ticks = 1000;
    let fail = true;
    const { sb, calls } = fake({
      run_chunk: (a) => {
        const n = decodeLog(a[2]).ticks;
        if (a[1] !== ticks) throw new Error('bad tick');
        ticks += n;
        // 두 번째 조각을 보낼 때 한 번 끊긴다
        if (ticks > 1000 + REPLAY.chunkTicks && fail) {
          fail = false;
          throw new Error('fetch failed');
        }
        return { ticks };
      },
      finish: () => ({ state: serverState(), result: { exp: 1 } }),
    });
    const api = createSupabaseApi(sb, 'u1', store);
    // 서버는 앞서 1000 간격을 받았다
    expect(await api.finish(submit({}, long.encode(1000), 1000))).toBeNull();
    const kept = JSON.parse(store.getItem('siatwelve:pending:u1')!)[0];
    expect(kept.from).toBe(1000 + REPLAY.chunkTicks);
    expect(decodeLog(kept.log, REPLAY.maxTicks).ticks).toBe(long.ticks - 1000 - REPLAY.chunkTicks);
    expect(kept.report).toBeUndefined();
    // 다시 보내기: 끊겼던 조각은 서버에 들어가 있다 (from 이 앞서 있다) — 서버가 받은 간격 수로 이어 간다
    const fixed = fake({
      run_chunk: (a) => {
        const n = decodeLog(a[2]).ticks;
        // 같은 조각을 다시 받으면 이미 돌렸다고 답한다 (action.ts 의 run_chunk)
        if ((a[1] as number) + n === ticks) return { ticks };
        if (a[1] !== ticks) throw new Error('bad tick');
        ticks += n;
        return { ticks };
      },
      finish: (a) => {
        const o = a[1] as { from: number; log: string };
        expect(o.from + decodeLog(o.log).ticks).toBe(long.ticks);
        return { state: serverState(), result: { exp: 1 } };
      },
    });
    const again = createSupabaseApi(fixed.sb, 'u1', store);
    expect(await again.resend()).toBe(1);
    expect(fixed.calls.map((c) => c[0])).toEqual(['run_chunk', 'finish']);
    expect(store.getItem('siatwelve:pending:u1')).toBeNull();
    expect(calls.filter((c) => c[0] === 'run_chunk').length).toBe(2);
  });

  it('184 전에 보관된 결과(예전 보고 모양)는 예전 모양 그대로 보낸다', async () => {
    const store = memStore();
    store.setItem('siatwelve:pending:u1', JSON.stringify([report({ run: 'old-run' })]));
    const { sb, calls } = fake({ finish: () => ({ state: serverState(), result: { exp: 1 } }) });
    const api = createSupabaseApi(sb, 'u1', store);
    expect(await api.resend()).toBe(1);
    expect(calls[0]).toEqual(['finish', ['old-run', { time: 100, cleared: true, kills: { imp: 30 }, elites: 0, boss: false, chest: true, deaths: 0, potions: [[1, 0, 0], [0, 0, 0]] }]]);
  });

  it('탑: 층 · 끝은 그 층의 입력을 보낸다', async () => {
    const { sb, calls } = fake({
      tower_floor: () => ({ state: serverState(), result: { floor: 1, coins: 5, stones: 0, items: [], siaCoin: false, time: 20, best: true } }),
      tower_end: () => serverState(),
    });
    const api = createSupabaseApi(sb, 'u1', memStore());
    await api.towerFloor('tw', 1, 20, [[0, 0, 0], [0, 0, 0]], LOG);
    await api.towerEnd('tw', [[1, 0, 0], [0, 0, 0]], '');
    expect(calls).toEqual([
      ['tower_floor', ['tw', 1, { v: TWELVE_REPLAY, log: LOG }]],
      ['tower_end', ['tw', { v: TWELVE_REPLAY, log: '' }]],
    ]);
  });
});
