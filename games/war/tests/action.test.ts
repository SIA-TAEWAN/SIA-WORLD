import { describe, expect, it } from 'vitest';
import { ACT, A_DUCK, A_JUMP, A_LEFT, A_PUNCH, A_RIGHT, FP, actionBot, createAction, encodeLog, grabZone, playActionLog, stepAction, type ActionConfig, type ActionSim, type Difficulty } from '../src/rules.ts';

const DIFFS: Difficulty[] = ['easy', 'normal', 'hard'];

function botRun(cfg: ActionConfig, skip = 0) {
  const a = createAction(cfg);
  const bits: number[] = [];
  while (!a.result) {
    const b = actionBot(a, skip);
    bits.push(b);
    stepAction(a, b);
  }
  return { a, bits };
}

describe('요새 공격 · 열차 습격', () => {
  for (const kind of ['fort', 'train'] as const) {
    it(`${kind}: 봇은 난이도마다 시간 안에 깨고 (요새는 빽빽해서 대부분), 가만히 있으면 실패`, () => {
      for (const difficulty of DIFFS) {
        let wins = 0;
        const n = kind === 'fort' ? 20 : 8;
        for (let seed = 1; seed <= n; seed++) {
          const { a } = botRun({ kind, seed, difficulty });
          if (a.result === 'win') wins++;
          expect(a.t).toBeLessThanOrEqual(a.limit);
          expect(a.t).toBeGreaterThan(8 * 60);
        }
        // 요새: 거의 완벽한 봇도 시간이 빠듯하다 (보통 ≈ 85 %)
        expect(wins, difficulty).toBeGreaterThanOrEqual(kind === 'fort' ? 12 : 8);
        if (kind === 'fort' && difficulty !== 'easy') expect(wins, difficulty).toBeLessThan(n);
        const idle = createAction({ kind, seed: 1, difficulty });
        while (!idle.result) stepAction(idle, 0);
        expect(idle.result).toBe('fail');
        // 열차: 가만히 있으면 열차가 다 지나가 버린다 (시간보다 먼저 실패)
        if (kind === 'fort') expect(idle.t).toBe(ACT.fort.limit[difficulty]);
        else expect(idle.t).toBeLessThan(ACT.train.limit);
      }
    });
    it(`${kind}: 같은 씨앗 · 같은 입력이면 같은 결과, 기록으로 다시 돌려도 같다`, () => {
      const x = botRun({ kind, seed: 5, difficulty: 'hard' });
      const y = botRun({ kind, seed: 5, difficulty: 'hard' });
      expect(y.bits).toEqual(x.bits);
      expect(y.a.t).toBe(x.a.t);
      expect(playActionLog({ kind, seed: 5, difficulty: 'hard' }, encodeLog(x.bits))).toBe(x.a.result === 'win');
      // 반만 보내면 실패 (그만둔 것)
      expect(playActionLog({ kind, seed: 5, difficulty: 'hard' }, encodeLog(x.bits.slice(0, x.bits.length >> 1)))).toBe(false);
      expect(() => playActionLog({ kind, seed: 5, difficulty: 'hard' }, encodeLog([...x.bits, 1]))).toThrow('after end');
    });
  }

  it('배치는 씨앗과 난이도로 정해진다', () => {
    const a = createAction({ kind: 'fort', seed: 3, difficulty: 'easy' });
    const b = createAction({ kind: 'fort', seed: 3, difficulty: 'hard' });
    const c = createAction({ kind: 'fort', seed: 4, difficulty: 'easy' });
    expect(b.obs.length).toBeGreaterThan(a.obs.length);
    expect(JSON.stringify(a.obs)).not.toBe(JSON.stringify(c.obs));
    const t = createAction({ kind: 'train', seed: 3, difficulty: 'hard' });
    expect(t.cars.length).toBe(ACT.train.cars.hard);
    expect(t.obs.filter((o) => o.k === 'enemy').length).toBe(ACT.train.enemies.hard);
  });

  it('점프는 누른 순간만, 엎드리면 멈추고, 주먹은 앞의 개를 쓰러뜨린다', () => {
    const a = createAction({ kind: 'fort', seed: 1, difficulty: 'easy' });
    stepAction(a, A_JUMP);
    expect(a.y).toBeGreaterThan(0);
    while (a.y > 0) stepAction(a, A_JUMP);
    stepAction(a, A_JUMP); // 계속 누르고 있으면 다시 뛰지 않는다
    expect(a.y).toBe(0);
    const x = a.x;
    stepAction(a, A_DUCK | A_RIGHT);
    expect(a.x).toBe(x);
    expect(a.duck).toBe(true);
    // 개를 바로 앞에 두고 주먹
    const dog = a.obs.find((o) => o.k === 'dog')!;
    dog.x = a.x + 30 * FP;
    dog.on = false;
    stepAction(a, 0);
    stepAction(a, A_PUNCH);
    for (let i = 0; i < 4; i++) stepAction(a, 0);
    expect(dog.alive).toBe(false);
  });

  it('열차: 객차 사이에 빠지면 앞 객차로 돌아와 잠깐 멈춘다', () => {
    const a = createAction({ kind: 'train', seed: 1, difficulty: 'easy' });
    a.obs = [];
    onRoof(a, 0);
    let fell = false;
    for (let i = 0; i < 400 && !fell; i++) {
      stepAction(a, A_RIGHT);
      fell = a.ev.some((e) => e.k === 'fall');
    }
    expect(fell).toBe(true);
    expect(a.x).toBeLessThanOrEqual(a.cars[0][1]);
    expect(a.stunT).toBeGreaterThan(0);
  });
});

/** 올라타기를 건너뛰고 객차 i 지붕 뒤끝에 세운다 */
function onRoof(a: ActionSim, i: number) {
  a.phase = 'run';
  a.boardCar = i;
  a.x = a.cars[i][0] + 16 * FP;
}

/** 땅에서 hold 를 누른 채 t0 틱 기다렸다가 점프, 내려올 때까지. 잡았으면 객차 번호, 못 잡았으면 -1 */
function jumpAt(cfg: ActionConfig, t0: number, hold = A_RIGHT): number {
  const a = createAction(cfg);
  for (let k = 0; k < t0 && !a.result; k++) stepAction(a, hold);
  stepAction(a, hold | A_JUMP);
  for (let k = 0; k < 40 && a.phase === 'board' && !a.result; k++) stepAction(a, hold);
  return a.phase === 'board' ? -1 : a.boardCar;
}

describe('열차 습격 올라타기 (규칙 4)', () => {
  const cfg: ActionConfig = { kind: 'train', seed: 2, difficulty: 'normal' };

  it('땅에서 시작하고, 열차가 뒤에서 지나가며, → 는 천천히 · ← 는 빨리 지나간다', () => {
    const a = createAction(cfg);
    expect(a.phase).toBe('board');
    expect(a.x).toBeGreaterThan(a.cars[a.cars.length - 1][1]);
    const x0 = a.x;
    stepAction(a, 0);
    expect(x0 - a.x).toBe(ACT.train.board.drift);
    stepAction(a, A_RIGHT);
    expect(a.drift).toBe(ACT.train.board.driftFast);
    stepAction(a, A_LEFT);
    expect(a.drift).toBe(ACT.train.board.driftSlow);
    // 땅에서는 기관차 앞이라도 이긴 것이 아니다
    expect(a.result).toBe(null);
  });

  it('사다리 칸에서 뛰어오르면 잡고 기어올라 그 객차 지붕에서 달린다, 칸 밖에서 뛰면 못 잡는다', () => {
    // 첫 사다리(맨 앞 객차)를 잡는 점프 시작 틱들
    const hits: number[] = [];
    for (let t0 = 0; t0 < 400; t0++) if (jumpAt(cfg, t0) >= 0) hits.push(t0);
    expect(hits.length).toBeGreaterThan(20);
    const first = hits[0];
    const n = createAction(cfg).cars.length;
    expect(jumpAt(cfg, first)).toBe(n - 2);
    expect(jumpAt(cfg, first - 1)).toBe(-1); // 조금 일찍 = 못 잡음
    // 잡은 뒤: 기어오르기 → 지붕
    const a = createAction(cfg);
    for (let k = 0; k < first; k++) stepAction(a, A_RIGHT);
    stepAction(a, A_RIGHT | A_JUMP);
    let grabbed = false;
    for (let k = 0; k < 40 && a.phase === 'board'; k++) {
      stepAction(a, A_RIGHT);
      grabbed ||= a.ev.some((e) => e.k === 'grab');
    }
    expect(grabbed).toBe(true);
    expect(a.phase).toBe('climb');
    const z = grabZone(a, n - 2)!;
    expect(a.x).toBe(z[0]);
    for (let k = 0; k < ACT.train.board.climb; k++) stepAction(a, 0);
    expect(a.phase).toBe('run');
    expect(a.x).toBe(a.cars[n - 2][0] + 16 * FP);
    expect(a.y).toBe(0);
  });

  it('사다리는 앞 객차일수록 좁고, 기관차에는 없다', () => {
    const a = createAction(cfg);
    const n = a.cars.length;
    expect(grabZone(a, n - 1)).toBe(null);
    const w = (i: number) => { const z = grabZone(a, i)!; return z[1] - z[0]; };
    for (let i = 0; i < n - 2; i++) expect(w(i)).toBeGreaterThan(w(i + 1));
    expect(w(n - 2)).toBe(ACT.train.board.zone.normal * FP);
  });

  it('점프를 놓치면 다음 객차를 노릴 수 있고, 맨 뒤까지 다 놓치면 실패', () => {
    const n = createAction(cfg).cars.length;
    // 맨 뒤 객차만 노리는 봇 = 앞 객차를 다 보내고도 잡는다
    const late = botRun(cfg, n - 2);
    expect(late.a.boardCar).toBe(0);
    expect(late.a.result).toBe('win');
    // 계속 뛰기만 하는 사람 (사다리 칸이 아닌 때만 누름 = 한 번도 못 잡게 → 그냥 오른쪽만)
    const a = createAction(cfg);
    while (!a.result) stepAction(a, A_RIGHT);
    expect(a.result).toBe('fail');
    expect(a.boardCar).toBe(-1);
    expect(a.x).toBeLessThan(a.cars[0][0]);
    expect(a.t).toBeLessThan(a.limit);
  });

  it('봇은 어느 객차에 타든 시간 안에 깨고, 같은 입력이면 같은 결과 (기록으로 다시 돌려도)', () => {
    for (const difficulty of DIFFS) {
      const n = ACT.train.cars[difficulty];
      for (const skip of [0, 1, n - 3, n - 2]) {
        for (let seed = 1; seed <= 4; seed++) {
          const c: ActionConfig = { kind: 'train', seed, difficulty };
          const x = botRun(c, skip);
          expect(x.a.result, `${difficulty} skip ${skip} seed ${seed}`).toBe('win');
          expect(x.a.boardCar).toBe(n - 2 - skip);
          const y = botRun(c, skip);
          expect(y.bits).toEqual(x.bits);
          expect(playActionLog(c, encodeLog(x.bits))).toBe(true);
        }
      }
    }
  });
});
