import { describe, expect, it } from 'vitest';
import { PASSIVE_INDEX } from '../src/data/passives';
import { WEAPON_INDEX, WEAPONS } from '../src/data/weapons';
import { TICKS_PER_SEC } from '../src/data/balance';
import { damageShares, damageTotal, dmgText, runBuild, type RunBuild } from '../src/game/build';
import { openChest } from '../src/game/levelup';
import { normalPolicy, simulate } from '../src/game/policy';
import { createRun, makeInput, step, summarize } from '../src/game/sim';
import type { RunConfig } from '../src/game/state';
import { rankGap, type RankRow } from '../src/net/rank';
import { advance, emptyRun, put } from './helpers';

const state = (weapons: [string, number][], passives: [string, number][], dmg: Record<string, number>) => {
  const dmgByWeapon = new Float64Array(WEAPONS.length);
  for (const [id, v] of Object.entries(dmg)) dmgByWeapon[WEAPON_INDEX[id]] = v;
  return {
    weapons: weapons.map(([id, lv]) => ({ def: WEAPON_INDEX[id], lv, cd: 0, a: 0, view: 0 })),
    passives: passives.map(([id, lv]) => ({ def: PASSIVE_INDEX[id], lv })),
    dmgByWeapon,
  };
};

describe('빌드 요약 (runBuild)', () => {
  it('든 무기·패시브를 든 순서대로, 레벨·진화 여부·피해와 함께 적는다', () => {
    const b = runBuild(state([['claw', 3], ['bell', 5]], [['fan', 2]], { claw: 120.4, bell: 300.6 }));
    expect(b.weapons).toEqual([
      { id: 'claw', lv: 3, evolved: false, dmg: 120 },
      { id: 'bell', lv: 5, evolved: false, dmg: 301 },
    ]);
    expect(b.passives).toEqual([{ id: 'fan', lv: 2 }]);
  });

  it('진화 무기에는 진화 전 무기가 준 피해를 합친다', () => {
    const b = runBuild(state([['shurikenEvo', 1], ['bell', 2]], [['fan', 1]], { shuriken: 400, shurikenEvo: 600, bell: 50 }));
    expect(b.weapons[0]).toEqual({ id: 'shurikenEvo', lv: 1, evolved: true, dmg: 1000 });
    expect(b.weapons[1].dmg).toBe(50);
  });

  it('들고 있지 않은 무기의 피해는 넣지 않는다', () => {
    const b = runBuild(state([['bell', 1]], [], { bell: 10, claw: 999 }));
    expect(b.weapons).toEqual([{ id: 'bell', lv: 1, evolved: false, dmg: 10 }]);
  });

  it('실제 판: summarize 가 빌드를 넘기고, 보물상자 진화 뒤에도 피해가 이어진다', () => {
    const s = emptyRun({ char: 'rat' });
    s.weapons[0].def = WEAPON_INDEX.shuriken;
    for (let i = 0; i < 6; i++) put(s, 'club', s.player.x + 60 + i * 8, s.player.y);
    advance(s, 4, { immortal: true });
    const before = summarize(s).build!;
    expect(before.weapons.map((w) => w.id)).toEqual(s.weapons.map((w) => WEAPONS[w.def].id));
    expect(before.weapons[0].dmg).toBeGreaterThan(0);
    // 진화 조건(5레벨 + 부채)을 만들고 상자를 연다: 진화 전에 준 피해가 진화 무기로 넘어간다
    s.weapons[0].lv = 5;
    if (!s.passives.some((p) => p.def === PASSIVE_INDEX.fan)) s.passives.push({ def: PASSIVE_INDEX.fan, lv: 1 });
    openChest(s);
    const after = summarize(s).build!;
    expect(after.weapons[0]).toEqual({ id: 'shurikenEvo', lv: 1, evolved: true, dmg: before.weapons[0].dmg });
  });
});

describe('무기별 피해 비율 (damageShares)', () => {
  const build = (ws: [string, number][]): RunBuild => ({ weapons: ws.map(([id, dmg]) => ({ id, lv: 1, evolved: false, dmg })), passives: [] });

  it('많이 준 순으로, 비율과 막대 길이(1등 = 100)를 낸다', () => {
    const out = damageShares(build([['bell', 100], ['claw', 300], ['mist', 600]]));
    expect(out.map((w) => w.id)).toEqual(['mist', 'claw', 'bell']);
    expect(out.map((w) => w.pct)).toEqual([60, 30, 10]);
    expect(out.map((w) => w.bar)).toEqual([100, 50, 17]);
    expect(out[0].name).toBe(WEAPONS[WEAPON_INDEX.mist].name);
  });

  it('피해가 같으면 든 순서, 피해가 하나도 없으면 모두 0', () => {
    expect(damageShares(build([['bell', 5], ['claw', 5]])).map((w) => w.id)).toEqual(['bell', 'claw']);
    expect(damageShares(build([['bell', 0], ['claw', 0]])).map((w) => [w.pct, w.bar])).toEqual([[0, 0], [0, 0]]);
    expect(damageShares(build([]))).toEqual([]);
  });

  it('모르는 무기 id·이상한 값은 건너뛰거나 0으로 본다', () => {
    const out = damageShares(build([['nope', 50], ['bell', Number.NaN], ['claw', 10]]));
    expect(out.map((w) => [w.id, w.pct])).toEqual([['claw', 100], ['bell', 0]]);
  });
});

describe('무기별 피해 집계 (dmgByWeapon · dmgDealt)', () => {
  const sum = (a: ArrayLike<number>) => Array.from(a).reduce((x, y) => x + y, 0);

  it('허수아비가 잃은 체력 = 전체 피해 = 무기별 피해의 합', () => {
    const s = emptyRun({ char: 'rat' });
    const dummies = Array.from({ length: 8 }, (_, i) => put(s, 'club', s.player.x + 50 + i * 10, s.player.y + (i % 2) * 20));
    for (const e of dummies) {
      e.hp = e.maxHp = 1e9;
      e.speed = 0;
      e.dmg = 0;
    }
    advance(s, 6, { immortal: true });
    const lost = dummies.reduce((a, e) => a + (1e9 - e.hp), 0);
    expect(lost).toBeGreaterThan(0);
    expect(s.dmgDealt).toBeCloseTo(lost, 3);
    expect(sum(s.dmgByWeapon)).toBeCloseTo(s.dmgDealt, 6);
    const b = summarize(s).build!;
    expect(b.total).toBe(Math.round(s.dmgDealt));
    expect(Math.abs(sum(b.weapons.map((w) => w.dmg)) - s.dmgDealt)).toBeLessThanOrEqual(b.weapons.length * 0.5 + 0.5);
  });

  it('실제 판(고정 시드): 표의 무기별 피해를 더하면 그 판에 준 피해 전체다 (진화로 사라진 무기의 몫도 빠지지 않는다)', () => {
    for (const cfg of [
      { seed: 777, char: 'tiger', map: 'field' },
      { seed: 4242, char: 'rat', map: 'bamboo' },
    ] as RunConfig[]) {
      const r = simulate(cfg, normalPolicy(5), 240);
      const s = r.state;
      expect(s.dmgDealt).toBeGreaterThan(1000);
      expect(sum(s.dmgByWeapon) / s.dmgDealt).toBeCloseTo(1, 9);
      const b = r.build!;
      const shown = sum(b.weapons.map((w) => w.dmg));
      expect(Math.abs(shown - s.dmgDealt)).toBeLessThanOrEqual(b.weapons.length * 0.5 + 0.5);
      expect(Math.abs(damageTotal(b) - shown)).toBeLessThanOrEqual(b.weapons.length * 0.5 + 0.5);
      const shares = damageShares(b);
      expect(shares.map((w) => w.dmg)).toEqual([...shares.map((w) => w.dmg)].sort((x, y) => y - x));
      expect(Math.abs(sum(shares.map((w) => w.pct)) - 100)).toBeLessThanOrEqual(shares.length);
    }
  });

  it('집계는 판에 영향을 주지 않는다: 집계 칸을 못 쓰게 망가뜨려도 같은 시드의 결과가 그대로다', () => {
    const cfg: RunConfig = { seed: 777, char: 'tiger', map: 'field' };
    const policySeed = 5;
    const sec = 100;
    const base = simulate(cfg, normalPolicy(policySeed), sec);
    // simulate 와 같은 걸음을, 집계 칸만 망가뜨린 채로 (길이 0 배열에는 쓰이지 않고, NaN 은 계속 NaN 이다)
    const s = createRun({ numbers: false, ...cfg });
    s.dmgByWeapon = new Float64Array(0);
    s.dmgDealt = Number.NaN;
    const policy = normalPolicy(policySeed);
    const input = makeInput();
    const limit = sec * TICKS_PER_SEC;
    let guard = limit * 2;
    while ((s.phase === 'play' || s.phase === 'levelup') && s.tick < limit && guard-- > 0) {
      policy(s, input);
      step(s, input);
    }
    const key = (st: typeof s) => [st.tick, st.time, st.kills, st.level, st.coins, st.rng, st.player.x, st.player.y, st.player.hp, st.phase, st.enemies.n, st.xp, st.dmgTaken];
    expect(key(s)).toEqual(key(base.state));
    expect(s.weapons.map((w) => [w.def, w.lv])).toEqual(base.state.weapons.map((w) => [w.def, w.lv]));
    expect(base.state.dmgDealt).toBeGreaterThan(0);
    expect(Number.isNaN(s.dmgDealt)).toBe(true);
    // 망가진 집계로도 요약은 만들어진다 (피해 0)
    expect(summarize(s).build!.weapons.every((w) => w.dmg === 0)).toBe(true);
  });
});

describe('피해 표의 숫자 (damageTotal · dmgText)', () => {
  const build = (ws: number[], total?: number): RunBuild => ({ weapons: ws.map((dmg, i) => ({ id: ['bell', 'claw', 'mist'][i], lv: 1, evolved: false, dmg })), passives: [], total });

  it('전체 피해: 판이 센 값이 있으면 그것, 없거나 이상하면 무기별 합', () => {
    expect(damageTotal(build([100, 300]))).toBe(400);
    expect(damageTotal(build([100, 300], 401))).toBe(401);
    expect(damageTotal(build([100, 300], 10))).toBe(400);
    expect(damageTotal(build([100, 300], Number.NaN))).toBe(400);
    expect(damageTotal(build([]))).toBe(0);
  });

  it('짧게 적기: 만 · 억 (내림)', () => {
    expect([0, 987, 9999, 10000, 12345, 999999, 1000000, 12345678, 99999999].map(dmgText)).toEqual(['0', '987', '9,999', '1만', '1.2만', '99.9만', '100만', '1,234만', '9,999만']);
    expect([100000000, 123456789, 12345678901].map(dmgText)).toEqual(['1억', '1.2억', '123억']);
    expect(dmgText(Number.NaN)).toBe('0');
    expect(dmgText(-5)).toBe('0');
  });
});

describe('내 위 한 명과의 차이 (rankGap)', () => {
  const row = (place: number, time: number, kills = 100, key = `u${place}`, cleared = false): RankRow => ({ key, nickname: `닉${place}`, time, kills, cleared, place });

  it('1등이면 first', () => {
    const me = row(1, 240);
    expect(rankGap([me, row(2, 200)], me)).toEqual({ kind: 'first', place: 1 });
  });

  it('바로 위 사람과의 생존 시간 차이', () => {
    const me = row(3, 188);
    expect(rankGap([row(1, 240), row(2, 200), me, row(4, 100)], me)).toEqual({ kind: 'time', place: 3, name: '닉2', amount: 12, above: 2, out: false });
  });

  it('생존 시간이 같으면 처치 수 차이, 그것도 같으면 tie', () => {
    const me = row(2, 240, 500);
    expect(rankGap([row(1, 240, 534), me], me)).toEqual({ kind: 'kills', place: 2, name: '닉1', amount: 34, above: 1, out: false });
    expect(rankGap([row(1, 240, 500), me], me)).toEqual({ kind: 'tie', place: 2, name: '닉1', above: 1, out: false });
  });

  it('생존 시간이 같고 위 사람만 클리어했으면 clear (처치 수로는 못 넘는다). 둘 다 클리어면 처치 수 차이', () => {
    const me = row(2, 240, 900);
    expect(rankGap([row(1, 240, 534, 'u1', true), me], me)).toEqual({ kind: 'clear', place: 2, name: '닉1', above: 1, out: false });
    expect(rankGap([row(1, 240, 950, 'u1', true), me], me)).toEqual({ kind: 'clear', place: 2, name: '닉1', above: 1, out: false });
    const done = row(2, 240, 500, 'u2', true);
    expect(rankGap([row(1, 240, 534, 'u1', true), done], done)).toEqual({ kind: 'kills', place: 2, name: '닉1', amount: 34, above: 1, out: false });
  });

  it('내가 목록 밖이면 목록의 마지막 사람까지', () => {
    const rows = Array.from({ length: 100 }, (_, i) => row(i + 1, 240 - i));
    expect(rankGap(rows, row(150, 100, 10, 'me'))).toEqual({ kind: 'time', place: 150, name: '닉100', amount: 41, above: 100, out: true });
  });

  it('내 기록이 없거나 위 사람을 알 수 없으면 null', () => {
    expect(rankGap([row(1, 240)], null)).toBeNull();
    expect(rankGap([], row(5, 100))).toBeNull();
  });
});
