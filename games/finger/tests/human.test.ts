import { describe, expect, it } from 'vitest';
import { DECENT_POWERS, NOVICE_SEEDS, aimAt, decent, novice } from '../src/game/human';
import { buildConfig, createRun, playShot } from '../src/sim';
import { cfgOf, foe, hero } from './helpers';

/** 사람 흉내 플레이어 (밸런스 보정 기준 · src/game/human.ts) */
describe('사람 흉내 플레이어', () => {
  const room = () => createRun(cfgOf([hero('rat'), hero('ox')], [[foe(320, 200), foe(100, 300)]]));

  it('aimAt: 0.1° 단위 각도 (위 = 2700, 오른쪽 = 0)', () => {
    const s = room();
    const h = s.heroes[s.cur];
    expect(aimAt(s, { x: h.x, y: h.y - 100 })).toBe(2700);
    expect(aimAt(s, { x: h.x + 100, y: h.y })).toBe(0);
    expect(aimAt(s, { x: h.x - 100, y: h.y })).toBe(1800);
  });

  it('보통 사람: 살아 있는 요괴 하나를 곧게 겨누고, 힘은 60 · 100 중 하나 · 같은 판이면 늘 같은 수', () => {
    const s = room();
    const a = decent(s);
    expect(DECENT_POWERS).toContain(a.p);
    expect(s.foes.filter((f) => f.alive).map((f) => aimAt(s, f))).toContain(a.a);
    expect(decent(room())).toEqual(a);
    // 미리 돌려 보기만 하고 판은 그대로
    expect(s.turn).toBe(room().turn);
  });

  it('초보: 가장 가까운 요괴를 ±6° 안으로 흔들려 겨누고 힘 75 · 씨앗이 같으면 같고 다르면 다르다', () => {
    const s = room();
    const h = s.heroes[s.cur];
    const near = [...s.foes].sort((a, b) => (a.x - h.x) ** 2 + (a.y - h.y) ** 2 - ((b.x - h.x) ** 2 + (b.y - h.y) ** 2))[0];
    const want = aimAt(s, near);
    const shots = NOVICE_SEEDS.map((seed) => novice(seed)(s));
    for (const sh of shots) {
      expect(sh.p).toBe(75);
      const d = Math.abs(((sh.a - want + 5400) % 3600) - 1800);
      expect(d).toBeLessThanOrEqual(60);
    }
    expect(new Set(shots.map((x) => x.a)).size).toBeGreaterThan(1);
    const p1 = novice(NOVICE_SEEDS[0]);
    const p2 = novice(NOVICE_SEEDS[0]);
    expect([p1(s), p1(s)]).toEqual([p2(s), p2(s)]);
  });

  it('보통 사람이 1-1 을 레벨 1로 끝까지 둔다 (40턴 안)', () => {
    const s = createRun(buildConfig({ stage: '1-1', party: ['rat', 'ox', 'tiger'] }));
    while (s.phase === 'aim') playShot(s, decent(s));
    expect(s.phase).toBe('clear');
    expect(s.turn).toBeLessThanOrEqual(40);
  });
});
