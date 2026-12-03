import { describe, expect, it } from 'vitest';
import { regionTier } from '../src/data/economy';
import { mapOf } from '../src/data/maps';
import { mapLevel, type Mode } from '../src/data/regions';
import { tierAtk, type WeaponKind } from '../src/data/weapons';
import { dropCtx, emptyProfile } from '../src/game/progress';
import {
  InputLog,
  REPLAY,
  ReplayError,
  decodeLog,
  newMapRun,
  newTowerFloor,
  packInput,
  replayInto,
  restore,
  snapshot,
  towerNext,
  unpackInput,
  type RunInit,
} from '../../../supabase/functions/_shared/twelve/replay.ts';
import { noInput } from '../src/game/sim';
import { autoplay } from './bot';
import { lo } from './helpers';

const initFor = (map: string, mode: Mode, weapon: WeaponKind = 'sword', seed = 1234): RunInit => {
  const m = mapOf(map)!;
  const p = emptyProfile();
  return {
    v: 1,
    lo: { ...lo('ox', weapon, mapLevel(m.region, m.no, mode) + 4), weaponAtk: tierAtk(regionTier(m.region, mode)) + 6 },
    stock: [
      [3, 1, 1],
      [2, 1, 0],
    ],
    drops: dropCtx(p, map, mode, seed),
  };
};

/** 기기처럼: 봇이 입력을 적으며 판 하나를 논다 */
function playMap(map: string, mode: Mode, seed: number, weapon: WeaponKind = 'sword') {
  const init = initFor(map, mode, weapon, seed);
  const s = newMapRun(mapOf(map)!, mode, seed, init);
  const rec = new InputLog();
  autoplay(s, 1500, { chest: true, rec });
  return { init, s, rec };
}

describe('입력 기록', () => {
  it('입력 ↔ 정수: 눈금(0.01)에 맞춘 입력이 그대로 돌아온다', () => {
    const inp = { mx: 0.4567, my: -1.3, attack: true, skill: [false, true] as [boolean, boolean], unique: true, roll: false, potion: [true, false] as [boolean, boolean] };
    const back = unpackInput(packInput(inp));
    expect(back).toEqual({ ...inp, mx: 0.46, my: -1 });
    expect(unpackInput(packInput(back))).toEqual(back);
    expect(Object.is(unpackInput(packInput({ ...noInput(), mx: -0.001 })).mx, 0)).toBe(true);
  });

  it('같은 입력은 한 줄로, 잘라 보낸 조각을 이으면 전체와 같다', () => {
    const rec = new InputLog();
    for (let i = 0; i < 500; i++) rec.push({ ...noInput(), mx: i < 200 ? 1 : (i % 7) / 7, attack: i % 50 === 0 });
    const all = decodeLog(rec.encode(), 1000);
    expect(all.ticks).toBe(500);
    const parts = [rec.encode(0, 123), rec.encode(123, 400), rec.encode(400, 500)].map((t) => decodeLog(t, 1000));
    expect(parts.reduce((n, p) => n + p.ticks, 0)).toBe(500);
    const flat = (d: ReturnType<typeof decodeLog>) => d.codes.flatMap((c, i) => Array<number>(d.counts[i]).fill(c));
    expect(parts.flatMap(flat)).toEqual(flat(all));
    expect(rec.encode(10, 10)).toBe('');
  });

  it('모양이 틀리거나 너무 긴 기록은 bad log', () => {
    for (const bad of [null, 5, 'xyz!', '1*0', 'zzzzzzz', '1,,2', `1*${(REPLAY.chunkTicks + 1).toString(36)}`]) expect(() => decodeLog(bad)).toThrow(ReplayError);
    expect(decodeLog('').ticks).toBe(0);
  });
});

describe('판 다시 돌려 보기 (서버가 기기의 입력으로 같은 전투를 돌린다)', () => {
  const cases: [string, Mode, WeaponKind][] = [
    ['1-1', 'normal', 'sword'],
    ['2-5', 'normal', 'bow'],
    ['4-8', 'normal', 'spear'],
    ['7-3', 'normal', 'fan'],
    ['9-6', 'normal', 'sword'],
    ['11-8', 'normal', 'bow'],
    ['12-7', 'normal', 'sword'],
    ['final', 'normal', 'spear'],
    ['3-4', 'hard', 'sword'],
  ];
  it.each(cases)('%s (%s · %s): 한 번에 · 조각으로 다시 돌린 상태가 기기와 같다', { timeout: 60000 }, (map, mode, weapon) => {
    const { init, s, rec } = playMap(map, mode, 777, weapon);
    expect(rec.ticks).toBeGreaterThan(600);
    const want = snapshot(s);
    // 한 번에
    const a = newMapRun(mapOf(map)!, mode, 777, init);
    replayInto(a, decodeLog(rec.encode(), REPLAY.maxTicks));
    expect(snapshot(a)).toBe(want);
    // 조각마다 상태를 글자로 저장했다가 다시 열어서
    let text = snapshot(newMapRun(mapOf(map)!, mode, 777, init));
    const cut = 2777;
    for (let from = 0; from < rec.ticks; from += cut) {
      const b = restore(mapOf(map)!, text);
      replayInto(b, decodeLog(rec.encode(from, Math.min(rec.ticks, from + cut))));
      text = snapshot(b);
    }
    expect(text).toBe(want);
    expect(restore(mapOf(map)!, text).phase).toBe(s.phase);
  });

  it('다른 씨앗 · 다른 장비로는 같은 기록이 같은 결과를 내지 않는다', () => {
    const { init, s, rec } = playMap('1-3', 'normal', 99);
    expect(s.phase).toBe('clear');
    const other = newMapRun(mapOf('1-3')!, 'normal', 100, init);
    let a: string;
    try {
      replayInto(other, decodeLog(rec.encode(), REPLAY.maxTicks));
      a = snapshot(other);
    } catch {
      a = 'bad log';
    }
    expect(a).not.toBe(snapshot(s));
    const weak = newMapRun(mapOf('1-3')!, 'normal', 99, { ...init, lo: { ...init.lo, level: 1, weaponAtk: 0 } });
    let b: string;
    try {
      replayInto(weak, decodeLog(rec.encode(), REPLAY.maxTicks));
      b = snapshot(weak);
    } catch {
      b = 'bad log';
    }
    expect(b).not.toBe(snapshot(s));
  });

  it('끝난 판 뒤에 입력이 더 있으면 bad log', () => {
    const { init, rec, s } = playMap('1-1', 'normal', 5);
    expect(s.phase).toBe('clear');
    const extra = new InputLog();
    const log = decodeLog(rec.encode(), REPLAY.maxTicks);
    log.codes.push(packInput(noInput()));
    log.counts.push(1);
    log.ticks++;
    expect(() => replayInto(newMapRun(mapOf('1-1')!, 'normal', 5, init), log)).toThrow('bad log');
    expect(extra.ticks).toBe(0);
  });

  it('끝없는 탑: 층마다 다시 돌리고, 다음 층은 이어 간 체력 · 물약으로 (기기와 같다)', { timeout: 60000 }, () => {
    const init: RunInit = { v: 1, lo: { ...lo('rat', 'sword', 20), weaponAtk: tierAtk(3) }, stock: [[2, 0, 0], [1, 0, 0]] };
    let stock = init.stock;
    let carry: { hp: number; mp: number } | null = null;
    for (let f = 1; f <= 4; f++) {
      const s = newTowerFloor(f, 4242, init, stock, carry);
      const rec = new InputLog();
      autoplay(s, 600, { rec });
      expect(s.phase).toBe('clear');
      const r = newTowerFloor(f, 4242, init, stock, carry);
      replayInto(r, decodeLog(rec.encode(), REPLAY.maxTicks));
      expect(snapshot(r)).toBe(snapshot(s));
      ({ stock, carry } = towerNext(r, f));
    }
  });
});
