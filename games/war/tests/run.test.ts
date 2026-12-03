import { describe, expect, it } from 'vitest';
import { LOG_CAP, MAP, Solo, VerifyError, WAR_RULES, replaySolo, verifySolo, type Difficulty, type SoloAct, type SoloSetup } from '../src/rules.ts';
import { autoplay, why } from './helpers.ts';

const DIFFS: Difficulty[] = ['easy', 'normal', 'hard'];

describe('혼자 하기 한 판', () => {
  it('AI 끼리(자동 전투) 한 판은 12턴 안에 끝나고, 기록으로 다시 돌리면 같은 결과', () => {
    for (const difficulty of DIFFS) {
      for (let seed = 1; seed <= 6; seed++) {
        const setup: SoloSetup = { seed, difficulty, side: (seed % 2) as 0 | 1 };
        const { acts, result } = autoplay(setup, { battles: 'auto', actions: false });
        expect(result.turns).toBeLessThanOrEqual(MAP.turns);
        expect(['capital', 'wipe', 'regions']).toContain(result.why);
        expect(replaySolo(setup, JSON.parse(JSON.stringify(acts)))).toEqual(result);
      }
    }
  });

  it('직접 싸운 전투 · 요새 공격 · 열차 습격 기록도 그대로 다시 돌려진다', () => {
    let played = 0;
    let actions = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const setup: SoloSetup = { seed: seed * 101, difficulty: 'hard', side: (seed % 2) as 0 | 1 };
      const { acts, result } = autoplay(setup, { battles: 'mix', actions: true });
      played += result.played;
      actions += acts.filter((a) => a[0] === 'f' || a[0] === 't').length;
      const json = JSON.stringify(acts);
      expect(json.length).toBeLessThan(LOG_CAP.json);
      expect(verifySolo(setup, { rules: WAR_RULES, log: JSON.parse(json) })).toEqual(result);
    }
    expect(played).toBeGreaterThan(0);
    expect(actions).toBeGreaterThan(0);
  });

  it('같은 씨앗 · 같은 결정이면 같은 판 (지도 상태까지)', () => {
    const setup: SoloSetup = { seed: 77, difficulty: 'normal', side: 0 };
    const a = autoplay(setup, { battles: 'mix', actions: true });
    const b = autoplay(setup, { battles: 'mix', actions: true });
    expect(b.acts).toEqual(a.acts);
    expect(JSON.stringify(b.game.s)).toBe(JSON.stringify(a.game.s));
  });

  it('어려움 AI 는 가만히 있는 사람을 이긴다', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const g = new Solo({ seed, difficulty: 'hard', side: (seed % 2) as 0 | 1 });
      while (!g.over) {
        const p = g.waiting!;
        const a: SoloAct = p.k === 'orders' ? ['e'] : p.k === 'battle' ? ['b', 1, ''] : p.k === 'raid' ? ['r', 0] : g.defending ? ['d', ''] : [p.k === 'fort' ? 'f' : 't', ''];
        g.act(a);
      }
      expect(g.result()!.playerWon).toBe(false);
    }
  });

  it('중간에 멈춘 기록 = 항복 (진 것), 끝난 뒤 행동 · 틀린 행동 · 옛 규칙은 거절', () => {
    const setup: SoloSetup = { seed: 5, difficulty: 'normal', side: 0 };
    const { acts } = autoplay(setup, { battles: 'auto', actions: false });
    const half = replaySolo(setup, acts.slice(0, acts.length >> 1));
    expect(half).toMatchObject({ why: 'resign', playerWon: false, winner: 1 });
    expect(replaySolo(setup, [['q']])).toMatchObject({ why: 'resign', turns: 1 });
    expect(why(() => replaySolo(setup, [...acts, ['e']]))).toBe('after end');
    expect(why(() => replaySolo(setup, [['m', 999, 3]]))).toBe('bad act');
    expect(why(() => replaySolo(setup, [['x']]))).toBe('bad act');
    expect(why(() => replaySolo(setup, [['b', 0]]))).toBe('bad act'); // 전투가 없을 때
    expect(why(() => replaySolo(setup, [['e', 1]]))).toBe('bad act');
    expect(why(() => replaySolo(setup, 'nope'))).toBe('bad log');
    expect(why(() => verifySolo(setup, { rules: WAR_RULES + 1, log: acts }))).toBe('old rules');
    expect(why(() => replaySolo({ ...setup, difficulty: 'insane' as Difficulty }, acts))).toBe('bad setup');
    expect(why(() => replaySolo(setup, Array(LOG_CAP.acts + 1).fill(['e'])))).toBe('too long');
    expect(new VerifyError('x')).toBeInstanceOf(Error);
  });

  it('전투 입력 기록이 틀리면 거절', () => {
    const setup: SoloSetup = { seed: 11, difficulty: 'normal', side: 0 };
    const { acts } = autoplay(setup, { battles: 'auto', actions: false });
    const k = acts.findIndex((a) => a[0] === 'b');
    expect(k).toBeGreaterThanOrEqual(0);
    const bad = [...acts.slice(0, k), ['b', 1, 'zz']] as SoloAct[];
    expect(why(() => replaySolo(setup, bad))).toBe('bad log');
  });

  it('전투 설정: 사람은 늘 팀 0, 공격하면 지키는 쪽은 팀 1', () => {
    const setup: SoloSetup = { seed: 11, difficulty: 'normal', side: 1 };
    const { acts } = autoplay(setup, { battles: 'auto', actions: false });
    const g = new Solo(setup);
    for (const a of acts) {
      if (a[0] === 'b') {
        const p = g.s.pending;
        const c = g.battleConfig();
        expect(c.defender).toBe(p.k === 'battle' && p.side === 1 ? 1 : 0);
        break;
      }
      g.act(a);
    }
  });
});
