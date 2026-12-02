import { describe, expect, it } from 'vitest';
import {
  BTL, BattleAi, DOWN, GO, RETREAT, UP, CAV, ART, INF, FP, aliveCount, createBattle, encodeLog, groundAt, mixSeed, playBattleLog, quitBattle,
  shellLanding, stepBattle, total, type BattleConfig, type Difficulty, type Force, type Terrain,
} from '../src/rules.ts';

const BASE: Force = { inf: 6, cav: 3, art: 1 };
const TERRAINS: Terrain[] = ['field', 'forest', 'mountain', 'river'];
const cfg = (seed: number, terrain: Terrain = 'field', f0: Force = BASE, f1: Force = BASE, defender: 0 | 1 = 1): BattleConfig => ({
  seed, terrain, forces: [f0, f1], defender,
});

/** 두 AI 로 끝까지 (d0 = null 이면 팀 0 은 가만히). 팀 0 입력과 전투 */
function aiBattle(c: BattleConfig, d0: Difficulty | null, d1: Difficulty) {
  const b = createBattle(c);
  const a0 = d0 ? new BattleAi(0, d0, mixSeed(c.seed, 5)) : null;
  const a1 = new BattleAi(1, d1, mixSeed(c.seed, 6));
  const bits: number[] = [];
  while (!b.result) {
    const i0 = a0 ? a0.next(b) : 0;
    bits.push(i0);
    stepBattle(b, i0, a1.next(b));
  }
  return { b, bits };
}

describe('전투', () => {
  it('처음 배치: 병력 수 그대로, 왼쪽 · 오른쪽 거울', () => {
    const b = createBattle(cfg(1));
    expect(aliveCount(b, 0)).toEqual(BASE);
    expect(aliveCount(b, 1)).toEqual(BASE);
    const l = b.soldiers.filter((s) => s.team === 0).map((s) => s.x);
    const r = b.soldiers.filter((s) => s.team === 1).map((s) => BTL.fieldW * FP - s.x);
    expect(l).toEqual(r);
  });

  it('같은 씨앗 · 같은 입력이면 같은 결과, 기록으로 다시 돌려도 같다, 입력이 다르면 달라진다', () => {
    for (const t of TERRAINS) {
      const x = aiBattle(cfg(3, t), 'normal', 'hard');
      const y = aiBattle(cfg(3, t), 'normal', 'hard');
      expect(y.b.result).toEqual(x.b.result);
      expect(y.bits).toEqual(x.bits);
      expect(playBattleLog(cfg(3, t), new BattleAi(1, 'hard', mixSeed(3, 6)), encodeLog(x.bits))).toEqual(x.b.result);
    }
    const a = aiBattle(cfg(3), 'normal', 'hard').b.result!;
    const c = aiBattle(cfg(3), 'easy', 'hard').b.result!;
    expect(JSON.stringify(a) === JSON.stringify(c)).toBe(false);
  });

  it('후퇴: 누른 팀이 지고 남은 병력은 그대로, 기록이 먼저 끝나면 사람(팀 0) 후퇴', () => {
    const b = createBattle(cfg(2));
    stepBattle(b, RETREAT, 0);
    expect(b.result).toMatchObject({ winner: 1, why: 'retreat', survivors: [BASE, BASE], ticks: 0 });
    const q = createBattle(cfg(2));
    quitBattle(q, 0);
    expect(q.result?.winner).toBe(1);
    expect(playBattleLog(cfg(2), new BattleAi(1, 'easy', 1), '')).toMatchObject({ winner: 1, why: 'retreat', ticks: 0 });
  });

  it('끝난 뒤에도 입력이 있으면 거절', () => {
    expect(() => playBattleLog(cfg(2), new BattleAi(1, 'easy', 1), '1y.1,0.1')).toThrow('after end');
  });

  it('시간이 다 되면 지키는 쪽이 이긴다', () => {
    // 양쪽 포병만, 각도를 낮춰 서로 못 맞히게
    const f: Force = { inf: 0, cav: 0, art: 1 };
    const b = createBattle(cfg(4, 'field', f, f, 0));
    while (!b.result) stepBattle(b, ART | DOWN, ART | DOWN);
    expect(b.result).toMatchObject({ winner: 0, why: 'time', ticks: BTL.maxTicks });
  });

  it('보병은 GO 로 전진 · 기병은 돌진 중에 방향을 못 바꾼다', () => {
    const b = createBattle(cfg(5));
    const inf0 = b.soldiers.find((s) => s.team === 0 && s.type === INF)!;
    const x0 = inf0.x;
    for (let i = 0; i < 30; i++) stepBattle(b, INF | GO, 0);
    expect(inf0.x).toBeGreaterThan(x0);
    const cav = b.soldiers.find((s) => s.team === 0 && s.type === CAV)!;
    stepBattle(b, CAV | GO, 0);
    expect(cav.st).toBe(3);
    const cx = cav.x;
    for (let i = 0; i < 10; i++) stepBattle(b, INF, 0);
    expect(cav.x).toBeGreaterThan(cx);
  });

  it('포병: 각도를 바꾸면 떨어지는 곳이 달라지고, 산 언덕은 낮은 포탄을 막는다', () => {
    const b = createBattle(cfg(6));
    for (let i = 0; i < 30; i++) stepBattle(b, ART | UP, 0);
    expect(b.angle[0]).toBe(BTL.art.angStart + 10);
    const near = shellLanding('field', 0, 60 * FP, 15);
    const far = shellLanding('field', 0, 60 * FP, 45);
    expect(far).toBeGreaterThan(near);
    expect(shellLanding('mountain', 0, 60 * FP, 15)).toBeLessThan(near);
    expect(groundAt('mountain', BTL.hill.cx * FP)).toBe(BTL.hill.h * FP);
    expect(groundAt('field', 480 * FP)).toBe(0);
  });

  it('강: 다리가 포탄 3발에 무너지면 다리 위 병사는 빠지고 건너지 못한다', () => {
    const b = createBattle(cfg(7, 'river', { inf: 4, cav: 0, art: 3 }, { inf: 4, cav: 0, art: 0 }, 1));
    const art = b.soldiers.find((s) => s.team === 0 && s.type === ART)!;
    let ang = 0;
    for (let a = BTL.art.angMin; a <= BTL.art.angMax && !ang; a++) {
      const x = shellLanding('river', 0, art.x, a) / FP;
      if (x > BTL.bridge.x0 + 10 && x < BTL.bridge.x1 - 10) ang = a;
    }
    expect(ang).toBeGreaterThan(0);
    while (b.angle[0] !== ang) stepBattle(b, ART | (b.angle[0] < ang ? UP : DOWN), 0);
    let broke = false;
    for (let i = 0; i < 2000 && !b.result && !broke; i++) {
      stepBattle(b, ART | GO, 0);
      broke = b.bridge === 0;
    }
    expect(broke).toBe(true);
    expect(b.soldiers.some((s) => s.alive && s.x > BTL.bridge.x0 * FP && s.x < BTL.bridge.x1 * FP)).toBe(false);
    for (let i = 0; i < 900 && !b.result; i++) stepBattle(b, INF | GO, INF | GO);
    for (const s of b.soldiers) {
      if (!s.alive) continue;
      if (s.team === 0) expect(s.x).toBeLessThanOrEqual(BTL.bridge.x0 * FP);
      else expect(s.x).toBeGreaterThanOrEqual(BTL.bridge.x1 * FP);
    }
  });

  it('어려움 AI 는 가만히 있는 사람을 지형마다 이긴다', () => {
    for (const t of TERRAINS) {
      for (let seed = 1; seed <= 5; seed++) {
        const { b } = aiBattle(cfg(seed, t, BASE, BASE, 0), null, 'hard');
        expect(b.result!.winner, `${t} ${seed}`).toBe(1);
      }
    }
  });

  it('병종마다 쓸모가 있다: 하나를 빼면 기본 부대에 대체로 진다', () => {
    const variants: Force[] = [{ inf: 0, cav: 3, art: 1 }, { inf: 6, cav: 0, art: 1 }, { inf: 6, cav: 3, art: 0 }];
    for (const f of variants) {
      let w = 0;
      for (let seed = 1; seed <= 20; seed++) if (aiBattle(cfg(seed, 'field', f, BASE, 1), 'normal', 'normal').b.result!.winner === 0) w++;
      // 20판 중 절반 미만 (규칙 3: 포 장전 6초로 기병 없는 부대가 8판까지 이김)
      expect(w, JSON.stringify(f)).toBeLessThanOrEqual(8);
    }
  });

  it('난이도: 어려움이 쉬움을 대체로 이긴다', () => {
    let w = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const swap = seed % 2 === 0;
      const r = swap ? aiBattle(cfg(seed, 'field', BASE, BASE, 0), 'easy', 'hard').b.result! : aiBattle(cfg(seed), 'hard', 'easy').b.result!;
      if (r.winner === (swap ? 1 : 0)) w++;
    }
    expect(w).toBeGreaterThanOrEqual(13);
  });

  it('살아남은 수는 처음 병력을 넘지 않고, 이긴 쪽은 누군가 남는다', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const r = aiBattle(cfg(seed, TERRAINS[seed % 4]), 'easy', 'hard').b.result!;
      for (const t of [0, 1] as const) {
        expect(r.survivors[t].inf).toBeLessThanOrEqual(BASE.inf);
        expect(r.survivors[t].cav).toBeLessThanOrEqual(BASE.cav);
        expect(r.survivors[t].art).toBeLessThanOrEqual(BASE.art);
      }
      expect(total(r.survivors[r.winner])).toBeGreaterThan(0);
    }
  });
});
