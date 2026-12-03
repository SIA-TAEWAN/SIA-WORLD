import { describe, expect, it } from 'vitest';
import {
  ACT, A_DUCK, A_JUMP, A_LEFT, A_PUNCH, A_RIGHT, DEF, FP, LOG_CAP, MAP, MapAi, Solo, WAR_RULES, actionBot, actionLimit, createAction, defenseBot,
  encodeLog, enemyDucks, mixSeed, playActionLog, replaySolo, stepAction, verifySolo,
  type ActionConfig, type ActionKind, type ActionSim, type Difficulty, type SoloAct, type SoloSetup,
} from '../src/rules.ts';
import { autoplay, why } from './helpers.ts';

const DIFFS: Difficulty[] = ['easy', 'normal', 'hard'];

function run(cfg: ActionConfig, bot: (a: ActionSim) => number = defenseBot) {
  const a = createAction(cfg);
  const bits: number[] = [];
  while (!a.result) {
    const b = bot(a);
    bits.push(b);
    stepAction(a, b);
  }
  return { a, bits };
}

function rate(kind: ActionKind, difficulty: Difficulty, n: number, capital = false, bot: (a: ActionSim) => number = defenseBot): number {
  let w = 0;
  for (let i = 1; i <= n; i++) if (run({ kind, seed: i * 7919, difficulty, capital }, bot).a.result === 'win') w++;
  return (w * 100) / n;
}

/** 적 · 겨눔이 나오지 않게 (한 가지씩 시험) — 끝나지 않게 먼 뒤에 하나 남긴다 */
function quiet(a: ActionSim): void {
  a.spawns = [[a.limit + 999, 0, 0]];
  a.spawnI = 0;
  a.obs = [];
}

describe('요새 지키기 · 열차 지키기 (막기)', () => {
  for (const kind of ['fortdef', 'traindef'] as const) {
    it(`${kind}: 같은 씨앗 · 같은 입력이면 같은 결과, 기록으로 다시 돌려도 같다`, () => {
      for (const difficulty of DIFFS) {
        const cfg: ActionConfig = { kind, seed: 31, difficulty };
        const x = run(cfg);
        const y = run(cfg);
        expect(y.bits).toEqual(x.bits);
        expect(JSON.stringify(y.a)).toBe(JSON.stringify(x.a));
        expect(x.a.t).toBeLessThanOrEqual(actionLimit(cfg));
        expect(playActionLog(cfg, encodeLog(x.bits))).toBe(x.a.result === 'win');
        // 끝난 뒤 입력: 시간 상한에서 끝났으면 기록이 상한을 넘는다
        expect(() => playActionLog(cfg, encodeLog([...x.bits, 0]))).toThrow(x.a.t < actionLimit(cfg) ? 'after end' : 'too long');
      }
    });

    it(`${kind}: 가만히 있으면 실패 (시간보다 먼저 뚫린다), 기록이 먼저 끝나면 실패`, () => {
      for (const difficulty of DIFFS) {
        const cfg: ActionConfig = { kind, seed: 3, difficulty };
        const idle = run(cfg, () => 0);
        expect(idle.a.result).toBe('fail');
        expect(idle.a.t).toBeLessThan(actionLimit(cfg));
        expect(idle.a.ev.some((e) => e.k === 'breach')).toBe(true);
        expect(playActionLog(cfg, '')).toBe(false);
        const x = run(cfg);
        if (x.a.result === 'win') expect(playActionLog(cfg, encodeLog(x.bits.slice(0, 600)))).toBe(false);
      }
    });

    it(`${kind}: 봇은 보통에서 대부분 지키고, 어려움은 더 어렵다`, () => {
      const normal = rate(kind, 'normal', 40);
      const hard = rate(kind, 'hard', 40);
      expect(rate(kind, 'easy', 20)).toBeGreaterThanOrEqual(90);
      expect(normal).toBeGreaterThanOrEqual(70);
      expect(normal).toBeLessThan(100);
      expect(hard).toBeLessThan(normal);
    });
  }

  it('요새 지키기: 수도는 사다리가 하나 더 · 봇이 더 자주 진다', () => {
    const c = createAction({ kind: 'fortdef', seed: 5, difficulty: 'normal', capital: true });
    const n = createAction({ kind: 'fortdef', seed: 5, difficulty: 'normal' });
    expect(c.ladders.length).toBe(n.ladders.length + 1);
    expect(rate('fortdef', 'normal', 40, true)).toBeLessThan(rate('fortdef', 'normal', 40));
  });

  it('요새 지키기: 꼭대기 가까이 온 적만 주먹으로 떨어뜨린다 (보는 쪽으로)', () => {
    const a = createAction({ kind: 'fortdef', seed: 1, difficulty: 'normal' });
    quiet(a);
    const L = a.ladders[0];
    a.x = L;
    a.obs.push({ id: 900, k: 'climber', x: L, on: true, t: 0, alive: true, h: 40 * FP, lad: 0 });
    stepAction(a, A_PUNCH);
    for (let i = 0; i < ACT.punch.total; i++) stepAction(a, 0);
    expect(a.obs.find((o) => o.id === 900)!.alive).toBe(true); // 아직 낮다
    const hi = { id: 901, k: 'climber' as const, x: L + 30 * FP, on: true, t: 0, alive: true, h: (DEF.fortdef.climb - 30) * FP, lad: 0 };
    a.obs.push(hi);
    a.face = -1; // 반대쪽을 보면 안 닿는다
    stepAction(a, A_PUNCH);
    for (let i = 0; i < 4; i++) stepAction(a, 0);
    expect(hi.alive).toBe(true);
    for (let i = 0; i < ACT.punch.total; i++) stepAction(a, 0);
    hi.h = (DEF.fortdef.climb - 40) * FP;
    stepAction(a, A_RIGHT); // 오른쪽을 본다
    stepAction(a, A_PUNCH);
    for (let i = 0; i < 4; i++) stepAction(a, 0);
    expect(hi.alive).toBe(false);
  });

  it('요새 지키기: 통은 사다리 옆에서만 굴러가고, 그 사다리의 적을 모두 떨어뜨린다', () => {
    const a = createAction({ kind: 'fortdef', seed: 2, difficulty: 'normal' });
    quiet(a);
    const n0 = a.barrels;
    // 사다리에서 먼 곳: 굴릴 수 없다
    a.x = Math.trunc((a.ladders[0] + a.ladders[1]) / 2);
    stepAction(a, A_JUMP);
    expect(a.barrels).toBe(n0);
    stepAction(a, 0);
    a.x = a.ladders[1] + 10 * FP;
    for (const h of [30, 90, 150]) a.obs.push({ id: 800 + h, k: 'climber', x: a.ladders[1], on: true, t: 0, alive: true, h: h * FP, lad: 1 });
    a.obs.push({ id: 799, k: 'climber', x: a.ladders[0], on: true, t: 0, alive: true, h: 30 * FP, lad: 0 });
    stepAction(a, A_JUMP);
    expect(a.barrels).toBe(n0 - 1);
    expect(a.ev.some((e) => e.k === 'drop')).toBe(true);
    for (let i = 0; i < 60; i++) stepAction(a, 0);
    expect(a.obs.filter((o) => o.k === 'climber' && o.lad === 1 && o.alive)).toHaveLength(0);
    expect(a.obs.find((o) => o.id === 799)!.alive).toBe(true);
    // 바로 다시는 못 굴리고, 다 쓰면 끝
    a.barrels = 1;
    a.barrelCd = 0;
    stepAction(a, A_JUMP);
    stepAction(a, 0);
    stepAction(a, A_JUMP);
    expect(a.barrels).toBe(0);
  });

  it('요새 지키기: 겨눈 곳에 서 있으면 맞고 (밀리고 멈춤), 엎드리면 안 맞는다', () => {
    for (const duck of [false, true]) {
      const a = createAction({ kind: 'fortdef', seed: 4, difficulty: 'normal' });
      quiet(a);
      a.x = 400 * FP;
      a.obs.push({ id: 700, k: 'aim', x: a.x, on: true, t: 10, alive: true });
      let hit = false;
      for (let i = 0; i < 12; i++) {
        stepAction(a, duck ? A_DUCK : 0);
        hit ||= a.ev.some((e) => e.k === 'hit');
      }
      expect(hit).toBe(!duck);
      if (!duck) {
        expect(a.stunT).toBeGreaterThan(0);
        expect(a.x).not.toBe(400 * FP);
      }
    }
  });

  it('요새 지키기: need 명 넘어오면 실패, 버티면 성공', () => {
    const a = createAction({ kind: 'fortdef', seed: 6, difficulty: 'hard' });
    quiet(a);
    for (let i = 0; i < a.need; i++) a.obs.push({ id: 600 + i, k: 'climber', x: a.ladders[0], on: true, t: 0, alive: true, h: DEF.fortdef.climb * FP - 1, lad: 0 });
    stepAction(a, 0);
    expect(a.breach).toBe(a.need);
    expect(a.result).toBe('fail');
    const b = createAction({ kind: 'fortdef', seed: 6, difficulty: 'hard' });
    quiet(b);
    while (!b.result) stepAction(b, 0);
    expect(b.result).toBe('win');
    expect(b.t).toBe(DEF.fortdef.limit);
  });

  it('열차 지키기: 적이 기관차에 닿으면 실패, 기어오르는 적도 주먹으로 떨어진다', () => {
    const a = createAction({ kind: 'traindef', seed: 1, difficulty: 'normal' });
    quiet(a);
    a.obs.push({ id: 500, k: 'raider', x: a.goal - 1, on: true, t: 0, alive: true });
    a.x = a.cars[0][0] + 40 * FP;
    stepAction(a, 0);
    expect(a.result).toBe('fail');
    const b = createAction({ kind: 'traindef', seed: 1, difficulty: 'normal' });
    quiet(b);
    const x = b.cars[1][0] + 10 * FP;
    b.obs.push({ id: 501, k: 'raider', x, on: false, t: DEF.traindef.climb, alive: true });
    b.x = x + 20 * FP;
    stepAction(b, A_LEFT); // 왼쪽을 본다
    stepAction(b, A_PUNCH);
    for (let i = 0; i < 4; i++) stepAction(b, 0);
    expect(b.obs.find((o) => o.id === 501)!.alive).toBe(false);
  });

  it('열차 지키기: 신호 다리는 엎드려 피하고, 객차 사이에 빠지면 돌아와 멈춘다', () => {
    for (const duck of [false, true]) {
      const a = createAction({ kind: 'traindef', seed: 2, difficulty: 'normal' });
      quiet(a);
      a.obs.push({ id: 400, k: 'beam', x: a.x + 30 * FP, on: true, t: 0, alive: true });
      let hit = false;
      for (let i = 0; i < 20; i++) {
        stepAction(a, duck ? A_DUCK : 0);
        hit ||= a.ev.some((e) => e.k === 'hit');
      }
      expect(hit).toBe(!duck);
    }
    const b = createAction({ kind: 'traindef', seed: 2, difficulty: 'normal' });
    quiet(b);
    b.x = b.cars[1][1] - 2 * FP;
    let fell = false;
    for (let i = 0; i < 30 && !fell; i++) {
      stepAction(b, A_RIGHT);
      fell = b.ev.some((e) => e.k === 'fall');
    }
    expect(fell).toBe(true);
    expect(b.cars.some(([s, e]) => b.x >= s && b.x <= e)).toBe(true);
  });
});

describe('지붕 위 적과 신호 다리 (습격 · 지키기)', () => {
  /** 적 하나 · 다리 하나만 두고 다리가 적을 지나갈 때까지 */
  function pass(kind: 'train' | 'traindef', difficulty: Difficulty, enemyId: number) {
    const a = createAction({ kind, seed: 9, difficulty });
    if (kind === 'traindef') quiet(a);
    a.phase = 'run';
    a.boardCar = 0;
    a.x = a.cars[0][0] + 20 * FP;
    const ex = a.cars[1][0] + 100 * FP;
    const enemy = { id: enemyId, k: (kind === 'train' ? 'enemy' : 'raider') as 'enemy' | 'raider', x: ex, on: true, t: 0, alive: true };
    const beam = { id: 1, k: 'beam' as const, x: ex + 120 * FP, on: true, t: 0, alive: true };
    a.obs = [enemy, beam];
    let ducked = false;
    let killedByBeam = false;
    for (let i = 0; i < 40 && enemy.alive; i++) {
      // 적이 움직이지 않게 (다리만 지나가게)
      enemy.x = ex;
      stepAction(a, A_DUCK);
      ducked ||= !!(enemy as { dk?: number }).dk;
      killedByBeam ||= a.ev.some((e) => e.k === 'kill' && e.id === enemyId && e.by === 'beam');
    }
    return { a, enemy, ducked, killedByBeam, ducks: enemyDucks(a, 1, enemyId) };
  }

  for (const kind of ['train', 'traindef'] as const) {
    it(`${kind}: 엎드리기로 정해진 적은 엎드려 살고, 아니면 맞아 떨어진다`, () => {
      let seenDuck = false;
      let seenHit = false;
      for (let id = 100; id < 140; id++) {
        const r = pass(kind, 'normal', id);
        expect(r.ducked).toBe(r.ducks);
        expect(r.enemy.alive).toBe(r.ducks);
        expect(r.killedByBeam).toBe(!r.ducks);
        seenDuck ||= r.ducks;
        seenHit ||= !r.ducks;
      }
      expect(seenDuck && seenHit).toBe(true);
    });
  }

  it('엎드리는 확률은 난이도별 (쉬움 50 · 보통 70 · 어려움 85 %), 같은 씨앗 · 번호면 늘 같다', () => {
    for (const d of DIFFS) {
      const a = createAction({ kind: 'train', seed: 4, difficulty: d });
      let n = 0;
      for (let b = 0; b < 40; b++) for (let e = 0; e < 50; e++) if (enemyDucks(a, b, e)) n++;
      const pct = (n * 100) / 2000;
      expect(Math.abs(pct - ACT.train.enemyDuck[d])).toBeLessThan(5);
      const b2 = createAction({ kind: 'train', seed: 4, difficulty: d });
      for (let e = 0; e < 50; e++) expect(enemyDucks(b2, 3, e)).toBe(enemyDucks(a, 3, e));
    }
  });

  it('열차 지키기: 다리에 맞아 떨어진 적은 물리친 것 (모두 떨어지면 일찍 성공)', () => {
    let r = pass('traindef', 'easy', 100);
    let id = 100;
    while (r.ducks) r = pass('traindef', 'easy', ++id);
    expect(r.a.result).toBe(null); // quiet() 가 남긴 먼 적 하나 때문에 아직
    r.a.spawns = [];
    stepAction(r.a, 0);
    expect(r.a.result).toBe('win');
    expect(r.a.breach).toBe(0);
  });
});

describe('요새 공격 다시 맞춤 (규칙 5 후보)', () => {
  it('시간 · 장애물: 보통 22초, 수도는 40초 · 더 길고 빽빽하다', () => {
    expect(actionLimit({ kind: 'fort', seed: 1, difficulty: 'normal' })).toBe(22 * 60);
    expect(actionLimit({ kind: 'fort', seed: 1, difficulty: 'hard', capital: true })).toBe(40 * 60);
    const n = createAction({ kind: 'fort', seed: 1, difficulty: 'hard' });
    const c = createAction({ kind: 'fort', seed: 1, difficulty: 'hard', capital: true });
    expect(c.goal).toBeGreaterThan(n.goal);
    const count = (a: ActionSim, k: string) => a.obs.filter((o) => o.k === k).length;
    expect(count(c, 'shooter') + count(c, 'barrel')).toBeGreaterThan(count(n, 'shooter') + count(n, 'barrel') + 6);
  });

  it('거의 완벽한 봇: 보통 ≈ 80~90 %, 수도(어려움)는 더 낮다', () => {
    const normal = rate('fort', 'normal', 40, false, (a) => actionBot(a));
    const cap = rate('fort', 'hard', 40, true, (a) => actionBot(a));
    expect(normal).toBeGreaterThanOrEqual(70);
    expect(normal).toBeLessThanOrEqual(95);
    expect(cap).toBeLessThan(normal);
  });
});

describe('혼자 하기: AI 의 요새 공격 · 열차 습격을 막기 (\'d\')', () => {
  /** AI 가 공격해 와서 사람이 막아야 하는 때까지 진행 (사람 쪽은 MapAi, 전투 자동, 습격 안 함) */
  function toDefense(setup: SoloSetup, want: 'fort' | 'train'): Solo | null {
    const g = new Solo(setup);
    const me = new MapAi(setup.side, setup.difficulty, mixSeed(setup.seed, 9));
    while (!g.over) {
      const p = g.waiting!;
      if (g.defending) {
        if (p.k === want) return g;
        g.act(['d', '']);
        continue;
      }
      let a: SoloAct;
      if (p.k === 'orders') {
        const o = me.nextOrder(g.s);
        a = o.t === 'move' ? ['m', o.army, o.to] : o.t === 'merge' ? ['g', o.a, o.b] : o.t === 'split' ? ['s', o.army, o.f.inf, o.f.cav, o.f.art] : ['e'];
      } else if (p.k === 'battle') a = ['b', 0];
      else if (p.k === 'raid') a = ['r', 0];
      else a = [p.k === 'fort' ? 'f' : 't', ''];
      g.act(a);
    }
    return null;
  }
  function find(want: 'fort' | 'train'): [SoloSetup, Solo] {
    for (let seed = 1; seed <= 200; seed++) {
      for (const difficulty of ['hard', 'normal'] as Difficulty[]) {
        const setup: SoloSetup = { seed, difficulty, side: (seed % 2) as 0 | 1 };
        const g = toDefense(setup, want);
        if (g) return [setup, g];
      }
    }
    throw new Error(`no ${want}`);
  }

  for (const want of ['fort', 'train'] as const) {
    it(`${want}: 막기 설정 · 잘 막으면 그대로, 빈 기록이면 뚫리고, 다시 돌려도 같다`, () => {
      const [setup, g] = find(want);
      const p = g.waiting!;
      expect(p.k).toBe(want);
      const cfg = g.actionConfig();
      expect(cfg.kind).toBe(want === 'fort' ? 'fortdef' : 'traindef');
      expect(cfg.difficulty).toBe(setup.difficulty);
      expect(cfg.seed).toBe((p as { seed: number }).seed);
      // 공격 기록 · 습격 결정은 받지 않는다
      expect(why(() => g.act([want === 'fort' ? 'f' : 't', '']))).toBe('bad act');
      expect(why(() => g.act(['d', 'zz']))).toBe('bad log');
      expect(why(() => g.act(['d'] as unknown as SoloAct))).toBe('bad act');
      // 이기는 기록을 찾는다 (봇)
      const { a, bits } = run(cfg);
      const pre = g.acts.slice();
      const fail = new Solo(setup);
      for (const x of pre) fail.act(x);
      fail.act(['d', '']);
      g.act(['d', encodeLog(bits)]);
      if (want === 'fort') {
        const lastFort = (s: Solo) => [...s.s.log].reverse().find((e) => e.k === 'fort') as { ok: boolean } | undefined;
        expect(lastFort(fail)!.ok).toBe(true); // 못 막음 = AI 공격 성공
        expect(lastFort(g)!.ok).toBe(a.result !== 'win');
      } else {
        const lastRaid = (s: Solo) => [...s.s.log].reverse().find((e) => e.k === 'raided') as { ok: boolean } | undefined;
        expect(lastRaid(fail)!.ok).toBe(true);
        expect(lastRaid(g)!.ok).toBe(a.result !== 'win');
      }
      // 다시 돌리기: 같은 지도 상태
      const r = new Solo(setup);
      for (const x of JSON.parse(JSON.stringify(g.acts)) as SoloAct[]) r.act(x);
      expect(JSON.stringify(r.s)).toBe(JSON.stringify(g.s));
    });
  }

  it('막기 봇으로 한 판 (공격 · 습격 · 막기 모두) 은 verifySolo 로 같은 결과', () => {
    let d = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const setup: SoloSetup = { seed: seed * 37, difficulty: (['easy', 'normal', 'hard'] as Difficulty[])[seed % 3], side: (seed % 2) as 0 | 1 };
      const { acts, result } = autoplay(setup, { battles: 'auto', actions: true });
      d += acts.filter((a) => a[0] === 'd').length;
      const json = JSON.stringify(acts);
      expect(json.length).toBeLessThan(LOG_CAP.json);
      expect(verifySolo(setup, { rules: WAR_RULES, log: JSON.parse(json) })).toEqual(result);
      expect(replaySolo(setup, acts)).toEqual(result);
    }
    expect(d).toBeGreaterThan(0);
  });

  it("aiActions 'chance' (AI 끼리 판): 막기를 기다리지 않고 확률로 정한다", () => {
    let waited = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const g = new Solo({ seed, difficulty: 'hard', side: 0 }, { aiActions: 'chance' });
      expect(g.defends).toBe(false);
      while (!g.over) {
        const p = g.waiting!;
        expect(g.defending).toBe(false);
        if (p.k === 'fort' || p.k === 'train') waited++;
        g.act(p.k === 'orders' ? ['e'] : p.k === 'battle' ? ['b', 0] : p.k === 'raid' ? ['r', 0] : [p.k === 'fort' ? 'f' : 't', '']);
      }
      // 'd' 는 받지 않는다
      expect(why(() => new Solo({ seed, difficulty: 'hard', side: 0 }, { aiActions: 'chance' }).act(['d', '']))).toBe('bad act');
    }
    expect(waited).toBe(0);
    expect(MAP.aiFortPct.normal).toBeGreaterThan(0);
  });
});
