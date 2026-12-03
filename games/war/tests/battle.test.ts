import { describe, expect, it } from 'vitest';
import {
  AUTO_BIT, BTL, BattleAi, DOWN, FACTION_BATTLE, FORM, GO, RETREAT, UP, VOLLEY, CAV, ART, INF, FP, aliveCount, createBattle, encodeLog, formBits, groundAt,
  mixSeed, playBattleLog, quitBattle, shellLanding, stepBattle, tlaneBits, total, type Battle, type BattleConfig, type Difficulty, type Force, type Terrain,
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

describe('줄 · 대형 · 일제 사격 · 진영 특성 · 자동 벌칙 (규칙 5)', () => {
  const mine = (b: Battle, team: 0 | 1, type: number) => b.soldiers.filter((s) => s.team === team && s.type === type && s.alive);

  it('보병 · 기병은 ↑↓ 를 누른 순간 한 줄씩 옮기고 (0.4초), 옮기는 동안 쏘지 않는다 · 누르고 있어도 한 번만', () => {
    const b = createBattle(cfg(1, 'field', { inf: 4, cav: 2, art: 0 }, { inf: 4, cav: 0, art: 0 }));
    expect(mine(b, 0, INF).map((s) => s.lane)).toEqual([0, 1, 2, 3]);
    stepBattle(b, INF | DOWN, 0);
    expect(b.off[0][INF]).toBe(1);
    expect(b.lm[0][INF]).toBe(BTL.lane.move - 1);
    for (let i = 0; i < BTL.lane.move + 5; i++) {
      stepBattle(b, INF | DOWN, 0); // 누르고 있어도 더 안 옮긴다
      if (b.lm[0][INF] > 0) expect(b.ev.some((e) => e.k === 'shot' && e.team === 0)).toBe(false);
    }
    expect(b.off[0][INF]).toBe(1);
    expect(mine(b, 0, INF).map((s) => s.lane)).toEqual([1, 2, 3, 3]);
    stepBattle(b, INF, 0);
    stepBattle(b, INF | UP, 0);
    for (let i = 0; i < BTL.lane.move; i++) stepBattle(b, INF, 0);
    expect(mine(b, 0, INF).map((s) => s.lane)).toEqual([0, 1, 2, 3]); // 되돌리면 처음 그대로
    // 기병: 위로 세 번 = 모두 줄 0
    for (let k = 0; k < 3; k++) {
      stepBattle(b, CAV | UP, 0);
      for (let i = 0; i < BTL.lane.move; i++) stepBattle(b, CAV, 0);
    }
    expect(mine(b, 0, CAV).map((s) => s.lane)).toEqual([0, 0]);
    // 포병을 고르면 ↑↓ 는 각도
    stepBattle(b, ART | UP, 0);
    expect(b.off[0]).toEqual([0, -3]);
  });

  it('포탄: 정한 줄 100% · 옆 줄 40% · 두 줄 넘게 떨어진 줄은 안 맞는다', () => {
    const dead = [0, 0, 0, 0];
    const N = 300;
    for (let seed = 1; seed <= N; seed++) {
      const b = createBattle(cfg(seed, 'field', { inf: 0, cav: 0, art: 1 }, { inf: 4, cav: 0, art: 0 }));
      const foes = mine(b, 1, INF);
      for (const f of foes) f.x = 600 * FP;
      b.shells.push({ team: 0, x: 600 * FP, y: 0, vx: 0, vy: 0, x0: 300 * FP, lane: 1 });
      stepBattle(b, 0, 0);
      expect(b.ev.some((e) => e.k === 'boom' && e.lane === 1)).toBe(true);
      foes.forEach((f) => { if (!f.alive) dead[f.lane]++; });
    }
    expect(dead[3]).toBe(0);
    expect(dead[1]).toBeGreaterThan(N * 0.5); // 60%
    expect(dead[0]).toBeGreaterThan(N * 0.15); // 24%
    expect(dead[0]).toBeLessThan(N * 0.35);
    expect(dead[2]).toBeLessThan(N * 0.35);
  });

  it('포탄 줄은 TLANE 칸으로 정하고 쏜 포탄이 그 줄로 간다', () => {
    const b = createBattle(cfg(2, 'field', { inf: 0, cav: 0, art: 1 }, BASE));
    expect(b.tgt[0]).toBe(BTL.art.lane);
    mine(b, 0, ART)[0].cd = 0;
    stepBattle(b, ART | GO | tlaneBits(3), 0);
    expect(b.tgt[0]).toBe(3);
    expect(b.shells[0].lane).toBe(3);
    stepBattle(b, ART, 0); // 0 = 그대로
    expect(b.tgt[0]).toBe(3);
  });

  it('대형: 모여 = 보병 2줄 (포탄 130%) · 흩어져 = 4줄 (포탄 50%), 대형 칸이 0 이면 그대로', () => {
    const rate = (form: number) => {
      let d = 0;
      for (let seed = 1; seed <= 300; seed++) {
        const b = createBattle(cfg(seed, 'field', { inf: 0, cav: 0, art: 1 }, { inf: 4, cav: 0, art: 0 }));
        stepBattle(b, 0, formBits(form));
        for (let i = 0; i < 30; i++) stepBattle(b, 0, 0);
        for (const f of mine(b, 1, INF)) f.x = 600 * FP;
        b.shells.push({ team: 0, x: 600 * FP, y: 0, vx: 0, vy: 0, x0: 300 * FP, lane: 1 });
        stepBattle(b, 0, 0);
        d += 4 - mine(b, 1, INF).length;
      }
      return d;
    };
    const b = createBattle(cfg(1));
    stepBattle(b, formBits(FORM.closed), 0);
    for (let i = 0; i < BTL.lane.move; i++) stepBattle(b, 0, 0);
    expect(b.form[0]).toBe(FORM.closed);
    expect([...new Set(mine(b, 0, INF).map((s) => s.lane))].sort()).toEqual([1, 2]);
    const [closed, normal, open] = [rate(FORM.closed), rate(FORM.normal), rate(FORM.open)];
    expect(closed).toBeGreaterThan(normal);
    expect(normal).toBeGreaterThan(open);
    expect(open * 100).toBeLessThan(normal * 70);
  });

  it('보병은 같은 줄 적을 먼저 쏘고, 줄이 다를수록 덜 맞는다', () => {
    const hits = (laneDiff: number) => {
      let h = 0;
      let n = 0;
      for (let seed = 1; seed <= 200; seed++) {
        const b = createBattle(cfg(seed, 'field', { inf: 1, cav: 0, art: 0 }, { inf: 1, cav: 0, art: 0 }));
        const [s] = mine(b, 0, INF);
        const [o] = mine(b, 1, INF);
        s.cd = 0;
        o.cd = 999;
        s.x = 300 * FP;
        o.x = 400 * FP;
        s.lane = s.to = 0;
        o.lane = o.to = laneDiff;
        stepBattle(b, 0, 0);
        const e = b.ev.find((x) => x.k === 'shot');
        if (e && e.k === 'shot') { n++; if (e.hit) h++; }
      }
      return [h, n];
    };
    const [h0, n0] = hits(0);
    const [h3, n3] = hits(3);
    expect(n0).toBe(200);
    expect(n3).toBe(200);
    expect(h3).toBeLessThan(h0 / 3);
    // 같은 줄 적 · 다른 줄 적이 같은 거리면 같은 줄을 쏜다
    const b = createBattle(cfg(3, 'field', { inf: 1, cav: 0, art: 0 }, { inf: 2, cav: 0, art: 0 }));
    const [s] = mine(b, 0, INF);
    const [o1, o2] = mine(b, 1, INF);
    s.cd = 0; o1.cd = o2.cd = 999;
    s.x = 300 * FP; o1.x = o2.x = 420 * FP;
    s.lane = s.to = 2; o1.lane = o1.to = 0; o2.lane = o2.to = 2;
    stepBattle(b, 0, 0);
    expect(b.ev.find((x) => x.k === 'shot')).toMatchObject({ tl: 2 });
  });

  it('일제 사격: 누른 순간 장전된 보병이 걷는 중에도 모두 쏘고, 그 장전은 1.5배', () => {
    const b = createBattle(cfg(4, 'field', { inf: 4, cav: 0, art: 0 }, { inf: 4, cav: 0, art: 0 }));
    for (const s of b.soldiers) { s.cd = s.team === 0 ? 0 : 999; s.x = s.team === 0 ? 400 * FP : 560 * FP; }
    stepBattle(b, INF | GO, 0);
    expect(b.ev.filter((e) => e.k === 'shot').length).toBe(0); // 걷는 보병은 그냥은 안 쏜다
    stepBattle(b, INF | GO | VOLLEY, 0);
    expect(b.ev.filter((e) => e.k === 'shot' && e.team === 0).length).toBe(4);
    expect(b.ev.some((e) => e.k === 'volley')).toBe(true);
    for (const s of mine(b, 0, INF)) expect(s.cd).toBeGreaterThanOrEqual(Math.trunc((BTL.inf.reload * BTL.volley.reloadPct) / 100));
    stepBattle(b, INF | GO | VOLLEY, 0); // 누르고 있어도 다시는 안 쏜다
    expect(b.ev.filter((e) => e.k === 'shot').length).toBe(0);
  });

  it('기병 돌진: 같은 줄 적 보병에 막히고, 적 보병이 없는 줄로 달리면 뒤의 포까지 간다', () => {
    const run = (cavLaneOff: number) => {
      const b = createBattle(cfg(5, 'field', { inf: 0, cav: 1, art: 0 }, { inf: 4, cav: 0, art: 1 }));
      stepBattle(b, 0, formBits(FORM.closed)); // 적 보병 줄 1 · 2
      for (let i = 0; i < BTL.lane.move; i++) stepBattle(b, 0, 0);
      for (const s of b.soldiers) if (s.team === 1) s.cd = 9999;
      b.off[0][CAV] = cavLaneOff;
      const [c] = mine(b, 0, CAV);
      c.lane = c.to = cavLaneOff;
      stepBattle(b, CAV | GO, 0);
      let minX = Infinity;
      const infX = Math.min(...mine(b, 1, INF).map((s) => s.x));
      let gunHit = false;
      for (let i = 0; i < 400 && !b.result; i++) {
        stepBattle(b, CAV, 0);
        if (b.ev.some((e) => e.k === 'slash') && !mine(b, 1, ART).length) gunHit = true;
        minX = Math.min(minX, c.x);
        if (c.st === 3) expect(c.x <= infX - BTL.gap * FP || cavLaneOff === 0 || cavLaneOff === 3).toBe(true);
      }
      return { gunDead: !mine(b, 1, ART).length || gunHit, maxX: c.x };
    };
    expect(run(1).gunDead).toBe(false); // 줄 1 = 적 보병에 막힘
    expect(run(0).gunDead).toBe(true); // 줄 0 = 빈 줄 → 포까지
  });

  it('진영 특성 (cfg.sides): 청군 포 장전 85% · 기병 90%, 홍군 기병 110%. sides 가 없으면 특성 없음', () => {
    const b = createBattle({ ...cfg(6), sides: [0, 1] });
    for (const s of b.soldiers) if (s.type === ART) s.cd = 0;
    stepBattle(b, ART | GO, ART | GO);
    expect(mine(b, 0, ART)[0].cd).toBe(Math.trunc((BTL.art.reload * FACTION_BATTLE[0].artReloadPct) / 100) - 1);
    expect(mine(b, 1, ART)[0].cd).toBe(BTL.art.reload - 1);
    const c = createBattle({ ...cfg(6), sides: [0, 1] });
    const [c0] = mine(c, 0, CAV);
    const [c1] = mine(c, 1, CAV);
    const x0 = c0.x;
    const x1 = c1.x;
    stepBattle(c, CAV | GO, CAV | GO);
    expect(c0.x - x0).toBe(Math.trunc((BTL.cav.charge * 90) / 100));
    expect(x1 - c1.x).toBe(Math.trunc((BTL.cav.charge * 110) / 100));
    const n = createBattle(cfg(6));
    const [n0] = mine(n, 0, CAV);
    const nx = n0.x;
    stepBattle(n, CAV | GO, 0);
    expect(n0.x - nx).toBe(BTL.cav.charge);
  });

  it('🤖 자동 벌칙: AUTO 비트를 켠 팀만 사격 · 장전 · 칼질 간격 ×100/90, 기록으로 다시 돌려도 같다', () => {
    const b = createBattle(cfg(7));
    for (const s of b.soldiers) if (s.type === ART) s.cd = 0;
    stepBattle(b, ART | GO | AUTO_BIT, ART | GO);
    expect(b.auto).toEqual([true, false]);
    expect(mine(b, 0, ART)[0].cd).toBe(Math.trunc((BTL.art.reload * 100) / 90) - 1);
    expect(mine(b, 1, ART)[0].cd).toBe(BTL.art.reload - 1);
    // 기록: 자동 비트가 섞인 입력도 그대로 다시 돌려진다, 비트를 빼면 결과가 달라진다
    const c = cfg(8);
    const run = (auto: boolean) => {
      const x = createBattle(c);
      const ai = new BattleAi(0, 'hard', 3);
      const foe = new BattleAi(1, 'hard', 4);
      const bits: number[] = [];
      while (!x.result) {
        const v = ai.next(x) | (auto ? AUTO_BIT : 0);
        bits.push(v);
        stepBattle(x, v, foe.next(x));
      }
      return { r: x.result, bits };
    };
    const a = run(true);
    expect(playBattleLog(c, new BattleAi(1, 'hard', 4), encodeLog(a.bits))).toEqual(a.r);
    expect(JSON.stringify(run(false).r)).not.toBe(JSON.stringify(a.r));
  });
});

describe('적 전투 AI 의 줄 쓰기', () => {
  it('보통 · 어려움은 포탄 줄을 적이 가장 많이 모인 줄로 보내고, 쉬움은 보내지 않는다', () => {
    for (const d of ['easy', 'normal', 'hard'] as Difficulty[]) {
      const b = createBattle(cfg(1));
      // 팀 0 보병을 모두 줄 3 으로
      for (const s of b.soldiers) if (s.team === 0 && s.type === INF) s.lane = s.to = 3;
      const ai = new BattleAi(1, d, 5);
      let lane = -1;
      for (let i = 0; i < 1200 && !b.result; i++) {
        const v = ai.next(b);
        const tv = (v >> 11) & 7;
        if (tv) lane = tv - 1;
        stepBattle(b, 0, v);
      }
      if (d === 'easy') expect(lane).toBe(-1);
      else expect(lane).toBe(3);
    }
  });

  it('어려움은 내 보병에 떨어질 포탄을 보고 줄을 옮겨 피한다', () => {
    const b = createBattle(cfg(2, 'field', { inf: 0, cav: 0, art: 1 }, { inf: 4, cav: 0, art: 0 }));
    stepBattle(b, 0, formBits(FORM.closed));
    for (let i = 0; i < BTL.lane.move; i++) stepBattle(b, 0, 0);
    const foes = mine2(b, 1);
    const gx = b.soldiers.find((s) => s.team === 0 && s.type === ART)!.x;
    let ang = 0;
    for (let a = BTL.art.angMin; a <= BTL.art.angMax && !ang; a++) if (Math.abs(shellLanding('field', 0, gx, a) - foes[0].x) < 8 * FP) ang = a;
    expect(ang).toBeGreaterThan(0);
    b.angle[0] = ang;
    b.soldiers.find((s) => s.team === 0 && s.type === ART)!.cd = 0;
    stepBattle(b, ART | GO | tlaneBits(1), 0);
    const ai = new BattleAi(1, 'hard', 1);
    const before = b.off[1][INF];
    for (let i = 0; i < 70; i++) stepBattle(b, 0, ai.next(b));
    expect(b.off[1][INF]).not.toBe(before);
  });

  it('어려움은 적 보병이 없는 줄로 기병을 옮겨 돌진한다', () => {
    const b = createBattle(cfg(3, 'field', { inf: 6, cav: 0, art: 1 }, { inf: 0, cav: 2, art: 0 }));
    stepBattle(b, formBits(FORM.closed), 0); // 내(팀 0) 보병 줄 1 · 2 → 줄 0 · 3 이 빔
    const ai = new BattleAi(1, 'hard', 2);
    let charged = false;
    for (let i = 0; i < 900 && !b.result && !charged; i++) {
      stepBattle(b, formBits(FORM.closed), ai.next(b));
      charged = b.soldiers.some((s) => s.team === 1 && s.type === CAV && s.st === 3);
    }
    expect(charged).toBe(true);
    const lanes = b.soldiers.filter((s) => s.team === 1 && s.type === CAV).map((s) => s.lane);
    expect(lanes.every((l) => l === 0 || l === 3)).toBe(true);
  });
});

function mine2(b: Battle, team: 0 | 1) {
  return b.soldiers.filter((s) => s.team === team && s.type === INF && s.alive);
}
