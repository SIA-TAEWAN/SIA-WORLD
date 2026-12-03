import { describe, expect, it } from 'vitest';
import {
  BTL, BattleAi, Duel, LogWriter, REGIONS, Solo, WAR_RULES, createBattle, isFort, mixSeed, playBattleLog, playBattleLogs, replaySolo, stepBattle, verifySolo,
  type BattleConfig, type Force, type SoloAct, type Terrain,
} from '../src/rules.ts';
import { autoplay } from './helpers.ts';

const BASE: Force = { inf: 6, cav: 3, art: 1 };
const BIG: Force = { inf: 9, cav: 4, art: 2 };

function run(c: BattleConfig) {
  const b = createBattle(c);
  const a0 = new BattleAi(0, 'hard', mixSeed(c.seed, 5));
  const a1 = new BattleAi(1, 'hard', mixSeed(c.seed, 6));
  const bits: number[] = [];
  const blocks = [0, 0];
  while (!b.result) {
    const x = a0.next(b);
    bits.push(x);
    stepBattle(b, x, a1.next(b));
    for (const e of b.ev) if (e.k === 'block') blocks[e.team]++;
  }
  return { b, bits, blocks };
}

describe('요새 · 수도 방어 (규칙 2)', () => {
  it('규칙 판본은 6 (요새 방어는 2부터, 3 = 포 장전 6초, 4 = 전투 천천히 · 열차 올라타기, 5 = 줄 전투 · 지도 깊게 · 지키기, 6 = 17지역 지도)', () => {
    expect(WAR_RULES).toBe(6);
    expect(BTL.inf.speed).toBe(8);
    expect(BTL.inf.reload).toBe(150);
    expect(BTL.art.reload).toBe(360);
    expect(BTL.fortBlock).toBe(23);
  });

  it('fort 가 없거나 false 면 예전과 같은 전투, true 면 지키는 팀만 흙벽이 막고 지키는 쪽이 더 남는다', () => {
    let attWinNo = 0;
    let attWinFort = 0;
    let defLeftNo = 0;
    let defLeftFort = 0;
    const N = 60; // 규칙 4 (시작 간격 넓힘): 30판으로는 남은 수 차이가 우연에 묻힐 때가 있다
    for (let seed = 1; seed <= N; seed++) {
      const terrain: Terrain = (['field', 'mountain', 'river'] as const)[seed % 3];
      const base: BattleConfig = { seed, terrain, forces: [BIG, BASE], defender: 1 };
      const a = run(base);
      const f0 = run({ ...base, fort: false });
      expect(JSON.stringify(f0.b.soldiers)).toBe(JSON.stringify(a.b.soldiers));
      expect(f0.b.result).toEqual(a.b.result);
      expect(a.blocks).toEqual([0, 0]);
      const f = run({ ...base, fort: true });
      expect(f.blocks[0]).toBe(0); // 공격하는 팀은 막지 않는다
      if (a.b.result!.winner === 0) attWinNo++;
      if (f.b.result!.winner === 0) attWinFort++;
      defLeftNo += a.b.result!.survivors[1].inf + a.b.result!.survivors[1].cav + a.b.result!.survivors[1].art;
      defLeftFort += f.b.result!.survivors[1].inf + f.b.result!.survivors[1].cav + f.b.result!.survivors[1].art;
      // 같은 입력이면 같은 결과 (다시 돌리기)
      const again = createBattle({ ...base, fort: true });
      const ai1 = new BattleAi(1, 'hard', mixSeed(seed, 6));
      for (const x of f.bits) stepBattle(again, x, ai1.next(again));
      expect(again.result).toEqual(f.b.result);
    }
    expect(attWinFort).toBeLessThanOrEqual(attWinNo);
    expect(defLeftFort).toBeGreaterThan(defLeftNo);
  });

  it('혼자 하기: 요새 · 수도 지역 전투 설정에 fort 가 들어가고, 기록으로 다시 돌리면 (war-finish 처럼) 같은 결과', () => {
    let fortBattles = 0;
    for (let seed = 1; seed <= 12 && fortBattles < 2; seed++) {
      const setup = { seed, difficulty: 'hard' as const, side: (seed % 2) as 0 | 1 };
      const { acts, result } = autoplay(setup, { battles: 'play', actions: true });
      // 다시 먹이며 전투마다 설정을 본다
      const g = new Solo(setup);
      for (const a of acts) {
        const p = g.waiting;
        if (p?.k === 'battle') {
          const c = g.battleConfig();
          expect(c.fort).toBe(isFort(p.region));
          if (c.fort) {
            fortBattles++;
            // 그 전투 기록만 따로 돌려도 같다
            const log = (a as SoloAct)[2] as string;
            expect(playBattleLog(c, g.battleAi(), log)).toEqual(playBattleLog(c, g.battleAi(), log));
          }
        }
        g.act(a);
      }
      expect(replaySolo(setup, acts)).toEqual(result);
      expect(verifySolo(setup, { rules: WAR_RULES, log: acts })).toEqual(result);
      expect(() => verifySolo(setup, { rules: 1, log: acts })).toThrow('old rules');
    }
    expect(fortBattles).toBeGreaterThan(0);
  });

  it('예전 [b, 0] (자동 전투) 행동도 그대로 다시 돌린다', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const setup = { seed, difficulty: 'normal' as const, side: 0 as const };
      const { acts, result } = autoplay(setup, { battles: 'auto', actions: false });
      expect(acts.some((a) => a[0] === 'b' && a[1] === 0)).toBe(true);
      expect(replaySolo(setup, acts)).toEqual(result);
    }
  });

  it('1:1: Duel 전투 설정에도 fort, 두 팀 기록으로 다시 돌리면 (war-finish pvp 처럼) 같은 결과', () => {
    const d = new Duel({ seed: 3 });
    const s = d.s;
    // 요새에 있는 홍군 부대를 청군이 친다 (전투 대기 상태를 바로 만든다)
    const att = s.armies.find((a) => a.side === 0)!;
    const def = s.armies.find((a) => a.side === 1 && isFort(a.region))!;
    s.pending = { k: 'battle', side: 0, army: att.id, from: att.region, region: def.region, def: [def.id], terrain: REGIONS[def.region].terrain, seed: 77 };
    const c = d.battleConfig();
    expect(c).toMatchObject({ fort: true, defender: 1 });
    const b = createBattle(c);
    const ai0 = new BattleAi(0, 'hard', 1);
    const ai1 = new BattleAi(1, 'hard', 2);
    const w0 = new LogWriter();
    const w1 = new LogWriter();
    let blocks = 0;
    while (!b.result) {
      const x = ai0.next(b);
      const y = ai1.next(b);
      w0.push(x);
      w1.push(y);
      stepBattle(b, x, y);
      blocks += b.ev.filter((e) => e.k === 'block').length;
    }
    expect(blocks).toBeGreaterThan(0);
    expect(playBattleLogs(c, w0.toString(), w1.toString())).toEqual(b.result);
  });
});
