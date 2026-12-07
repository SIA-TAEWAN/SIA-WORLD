/**
 * 사람 같은 AI (ai.ts, TANK_RULES 2): 영점 잡기 · 피하기 · 성격 · 결정성.
 * 서버(tank-finish replayAi)가 AI 를 다시 돌리므로 같은 판 상태 + 같은 난수 상태면 같은 수를 두어야 한다.
 */
import { describe, expect, it } from 'vitest';
import { Match } from '../src/game/match';
import { Rng } from '../src/game/rng';
import type { PlayerSetup } from '../src/game/types';
import { PERSONAS, decideMove, decideShot, inDanger, personaOf, zeroOf } from '../src/ai/ai';

const setups = (): PlayerSetup[] => [
  { name: 'A', tank: 'tiger', team: 0, ai: 'hard', items: [] },
  { name: 'B', tank: 'ox', team: 1, ai: 'hard', items: [] },
];

/** 0번 탱크 차례가 올 때까지 (1번은 그냥 넘긴다) */
function toTurnOf(m: Match, idx: number) {
  for (let i = 0; i < 10; i++) {
    m.startTurn();
    if (m.cur.idx === idx) return;
    m.skipTurn();
  }
  throw new Error('turn');
}

describe('성격', () => {
  it('판 씨앗과 자리로만 정해지고 세 가지가 고루 나온다', () => {
    const n = { careful: 0, bold: 0, tricky: 0 };
    for (let seed = 1; seed <= 300; seed++) n[personaOf({ seed }, 1)]++;
    for (const p of PERSONAS) expect(n[p]).toBeGreaterThan(60);
    expect(personaOf({ seed: 1234 }, 1)).toBe(personaOf({ seed: 1234 }, 1));
    // 음수로 보이는 씨앗도 같은 값 (>>> 0)
    expect(personaOf({ seed: -5 }, 0)).toBe(personaOf({ seed: (-5 >>> 0) }, 0));
  });
});

describe('영점 잡기', () => {
  it('같은 자리에서 두 번째 발은 첫 발보다 대체로 가깝게 떨어진다 (어려움)', () => {
    let first = 0;
    let second = 0;
    let n = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const m = new Match(setups(), 'valley', seed * 7919, { wind: 'slow' });
      const rng = new Rng(seed);
      toTurnOf(m, 0);
      const target = m.tanks[1];
      expect(zeroOf(m, m.cur, target)).toBeNull();
      m.fire(decideShot(m, 'hard', rng));
      if (!target.alive || m.over) continue;
      const a = m.lastShots[0];
      if (!a) continue;
      first += Math.abs(a.ix - a.at[1]);
      toTurnOf(m, 0);
      if (Math.abs(m.tanks[0].x - a.x) > 24 || Math.abs(target.x - a.at[1]) > 24) continue;
      expect(zeroOf(m, m.cur, target)).not.toBeNull();
      m.fire(decideShot(m, 'hard', rng));
      const b = m.lastShots[0];
      if (!b) continue;
      second += Math.abs(b.ix - b.at[1]);
      n++;
    }
    expect(n).toBeGreaterThan(4);
    expect(second).toBeLessThan(first);
  }, 60_000);

  it('나나 상대가 많이 움직였으면 영점을 버린다', () => {
    const m = new Match(setups(), 'valley', 99);
    toTurnOf(m, 0);
    m.fire(decideShot(m, 'hard', new Rng(1)));
    const l = m.lastShots[0]!;
    expect(l).toBeTruthy();
    expect(zeroOf(m, m.tanks[0], m.tanks[1])).not.toBeNull();
    m.tanks[1].x = l.at[1] + 40;
    expect(zeroOf(m, m.tanks[0], m.tanks[1])).toBeNull();
  }, 60_000);

  it('판 상태를 보내고 받아도(snapshot) 마지막 한 발 기억이 남는다', () => {
    const m = new Match(setups(), 'valley', 5);
    toTurnOf(m, 0);
    m.fire(decideShot(m, 'normal', new Rng(2)));
    const back = Match.fromSnapshot(JSON.parse(JSON.stringify(m.snapshot())));
    expect(back.lastShots).toEqual(m.lastShots.map((l) => l ?? null));
  }, 60_000);
});

describe('피하기', () => {
  it('상대의 지난 발이 곁에 떨어졌으면 상대 반대쪽으로 걷는 일이 있다', () => {
    let away = 0;
    let toward = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const m = new Match(setups(), 'valley', seed);
      toTurnOf(m, 0);
      const me = m.cur;
      const enemy = m.tanks[1];
      // 상대가 바로 내 옆에 떨어뜨렸다고 한다
      m.lastShots[1] = { turn: m.turn - 1, x: enemy.x, facing: me.x > enemy.x ? 1 : -1, at: m.tanks.map((t) => t.x), ix: me.x + 10, iy: me.y };
      expect(inDanger(m, me, enemy)).toBe(true);
      const mv = decideMove(m, 'hard', new Rng(seed));
      const dirAway = enemy.x >= me.x ? -1 : 1;
      if (mv * dirAway > 0) away++;
      else if (mv !== 0) toward++;
    }
    expect(away).toBeGreaterThan(5);
    expect(away).toBeGreaterThan(toward);
  }, 120_000);
});

describe('결정성', () => {
  it('같은 판 상태 · 같은 난수 상태면 같은 이동 · 같은 조준', () => {
    const run = () => {
      const m = new Match(setups(), 'sky', 4242);
      const rng = new Rng(77);
      const out: unknown[] = [];
      for (let t = 0; t < 6 && !m.over; t++) {
        m.startTurn();
        if (m.over) break;
        const mv = decideMove(m, m.cur.ai!, rng);
        for (let i = 0; i < Math.abs(mv); i++) if (!m.moveStep(mv > 0 ? 1 : -1)) break;
        if (!m.cur.alive) continue;
        const s = decideShot(m, m.cur.ai!, rng);
        out.push(mv, s);
        m.fire(s);
      }
      return JSON.stringify(out) + rng.state;
    };
    expect(run()).toBe(run());
  }, 120_000);
});
