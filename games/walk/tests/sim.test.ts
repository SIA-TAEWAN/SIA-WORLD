import { describe, expect, it } from 'vitest';
import {
  BELL_SAFE, COYOTE_TICKS, DRUM_JUMP, ENDLESS, GROUND_Y, HOURGLASS_TICKS, JUMP, JUMP_DIST, LogWriter, MODE, PHYS, RESULT, SCORE, STAGES, STUMBLE_PUSH,
  STUMBLE_TICKS, SUB, TICKS_PER_SEC, buildChunks, buildEndless, endlessChunk, cloneState, createRun, decodeLog, encodeLog, extendEndless, pondWidth, step, vineTip,
  BODY_H, SIZES, VINE, VINE2,
  type Run, type WalkEvent,
} from '../src/rules.ts';
import { solveHard } from '../src/bot.ts';

const R = 2;
const RJ = 6;
/** 입력 목록대로 돌리고 사건을 모은다 */
function play(run: Run, bits: readonly number[]): WalkEvent[] {
  const ev: WalkEvent[] = [];
  for (const b of bits) step(run, b, ev);
  return ev;
}
const rep = (b: number, n: number) => Array<number>(n).fill(b);
/** 땅에서 최고 속도가 될 때까지 달린 판 */
function running(chunks: Parameters<typeof buildChunks>[0], ticks = 60, items: Parameters<typeof buildChunks>[2] = []): Run {
  const run = createRun(buildChunks(chunks, 120, items));
  play(run, rep(R, ticks));
  return run;
}

describe('물리', () => {
  it('점프 수치: 걸으며 끝까지 누르면 87px · 68px · 0.48초 (레이스 허들 점프), 북은 138px · 175px (규칙 3: 걷기 3px/틱)', () => {
    expect(JUMP).toEqual({ ticks: 29, dist: 87, height: 68 });
    expect(DRUM_JUMP).toEqual({ ticks: 46, dist: 138, height: 175 });
    expect(JUMP_DIST).toBe(87);
    // 몸 높이의 1.5 ~ 1.8배, 0.45 ~ 0.5초
    expect(JUMP.height / BODY_H).toBeGreaterThanOrEqual(1.5);
    expect(JUMP.height / BODY_H).toBeLessThanOrEqual(1.8);
    expect(JUMP.ticks).toBeGreaterThanOrEqual(27);
    expect(JUMP.ticks).toBeLessThanOrEqual(30);
  });

  it('떠 있지 않기: 꼭대기에서 내려오는 시간이 오르는 시간보다 짧다 (내려올 때 중력 2배)', () => {
    const run = running([['run', 3000]]);
    let up = 0, down = 0;
    for (let i = 0; i < 80; i++) {
      step(run, i < 30 ? RJ : R, null);
      if (run.s.mode !== MODE.air) break;
      if (run.s.vy < 0) up++; else down++;
    }
    expect(up + down).toBeGreaterThan(20);
    expect(PHYS.fallGravity).toBe(2 * PHYS.gravity);
    expect(down).toBeLessThan(up);
  });

  it('걷기: → 를 누른 첫 틱부터 3px/틱 (가속 없음), 놓으면 그 틱에 멈추고, ← 는 바로 반대로', () => {
    const run = createRun(buildChunks([['run', 3000]]));
    const x0 = run.s.x;
    step(run, R, null);
    expect(PHYS.walkSpeed).toBe(3 * SUB);
    expect(run.s.vx).toBe(PHYS.walkSpeed);
    expect(run.s.x - x0).toBe(PHYS.walkSpeed);
    play(run, rep(R, 30));
    expect(run.s.vx).toBe(PHYS.walkSpeed);
    const x1 = run.s.x;
    step(run, 0, null);
    expect([run.s.vx, run.s.x]).toEqual([0, x1]);
    step(run, 1, null);
    expect([run.s.vx, run.s.face]).toEqual([-PHYS.walkSpeed, -1]);
  });

  it('긴 연못: 서서 뛰면 제자리로 떨어지고, 걸으며 뛰어야 건넌다', () => {
    const w = buildChunks([['pond', 300, pondWidth(84)], ['run', 300]]);
    const edge = w.obstacles[0].x0;
    // 연못 가장자리 (발 끝이 걸친 곳) 에 서서
    const stand = createRun(w);
    stand.s.x = (edge + 11) * SUB;
    const sx = stand.s.x;
    play(stand, [...rep(4, 30), ...rep(0, 60)]);
    // 제자리로 내려온다 (연못은 그대로 앞에)
    expect([stand.s.mode, stand.s.x, stand.s.obsIdx]).toEqual([MODE.ground, sx, 0]);
    // 걸으며
    const walk = createRun(w);
    walk.s.x = (edge - 30) * SUB;
    play(walk, [...rep(R, 13), ...rep(RJ, 30), ...rep(R, 40)]);
    expect(walk.s.misses).toBe(0);
    expect(walk.s.obsIdx).toBe(1);
  });

  it('짧게 누르면 낮은 점프 (1틱 약 21px · 3틱 약 35px), 길게 누르면 높은 점프 (68px)', () => {
    const top = (hold: number) => {
      const run = running([['run', 3000]]);
      let min = run.s.y;
      for (let i = 0; i < 80; i++) {
        step(run, i < hold ? RJ : R, null);
        min = Math.min(min, run.s.y);
      }
      return Math.floor((GROUND_Y * SUB - min) / SUB);
    };
    expect(top(1)).toBeGreaterThanOrEqual(18);
    expect(top(1)).toBeLessThan(SIZES.fenceLow);
    expect(top(3)).toBeGreaterThan(SIZES.fenceLow);
    expect(top(3)).toBeLessThan(SIZES.fenceHigh);
    expect(top(30)).toBe(68);
    expect(top(8)).toBeGreaterThan(top(1));
    expect(top(8)).toBeLessThan(top(30));
  });

  it('공중에서는 방향 입력이 가로 속도를 바꾸지 않는다', () => {
    const a = running([['run', 3000]]);
    const b = createRun(a.world);
    b.s = cloneState(a.s);
    step(a, RJ, null);
    step(b, RJ, null);
    for (let i = 0; i < 20; i++) { step(a, 4 | 1, null); step(b, 4 | 2, null); }
    expect(a.s.mode).toBe(MODE.air);
    expect(a.s.vx).toBe(PHYS.walkSpeed);
    expect(a.s.x).toBe(b.s.x);
  });

  it('발판 끝에서 0.1초(6틱) 안에는 아직 점프할 수 있다', () => {
    // 물 바로 앞에서 → 만 누르다 떨어지기 시작한 뒤 k 틱에 점프
    const tryJump = (k: number) => {
      const run = createRun(buildChunks([['pond', 400, pondWidth(40)]]));
      let air = -1;
      for (let i = 0; i < 300 && !run.s.misses && !run.s.result; i++) {
        const b = air >= 0 && i >= air + k && i < air + k + 10 ? RJ : R;
        step(run, b, null);
        if (air < 0 && run.s.mode === MODE.air) air = i;
      }
      return run.s.result === RESULT.clear && run.s.misses === 0;
    };
    expect(tryJump(1)).toBe(true);
    expect(tryJump(COYOTE_TICKS - 1)).toBe(true);
    expect(tryJump(COYOTE_TICKS + 3)).toBe(false);
  });
});

describe('장애물', () => {
  it('울타리에 걸리면 반 칸(24px) 뒤로 밀리고 1.5초 멈칫, 점수 없음', () => {
    const run = running([['fence', 300, SIZES.fenceHigh, SIZES.fenceW]], 30);
    const fx = run.world.fences[0].x;
    const ev = play(run, rep(R, 200));
    const st = ev.find(e => e.type === 'stumble')!;
    expect(st).toBeTruthy();
    expect(st.type === 'stumble' && st.x).toBe(fx - 12 - STUMBLE_PUSH);
    expect(run.s.stumbles).toBe(1);
    // 걸린 뒤 90틱 동안은 제자리
    const r2 = running([['fence', 300, SIZES.fenceHigh, SIZES.fenceW]], 30);
    let at = -1;
    for (let i = 0; i < 200; i++) {
      const e = step(r2, R);
      if (e.some(x => x.type === 'stumble')) { at = i; break; }
    }
    const x0 = r2.s.x;
    play(r2, rep(R, STUMBLE_TICKS - 1));
    expect(r2.s.x).toBe(x0);
    expect(r2.s.mode).toBe(MODE.stumble);
    step(r2, R);
    expect(r2.s.mode).toBe(MODE.ground);
    expect(at).toBeGreaterThan(0);
  });

  it('웅덩이에 빠지면 깃발로 돌아가고(시간은 계속) 노미스 보너스가 없다', () => {
    const run = running([['flag'], ['pond', 300, 400], ['run', 300]], 10);
    const ev = play(run, rep(R, 400));
    expect(ev.some(e => e.type === 'flag')).toBe(true);
    expect(ev.some(e => e.type === 'splash')).toBe(true);
    expect(ev.some(e => e.type === 'respawn' && e.x === run.world.flags[0])).toBe(true);
    expect(run.s.misses).toBeGreaterThan(0);
    expect(run.s.timer).toBe(run.world.limit - run.s.t);
  });

  it('북을 밟으면 크게 튀어 넓은 연못을 건넌다 (+100 · +50)', () => {
    // 북 + 연못이 점프 한 번(87px)보다 넓다 — 걸어서 밟기만 해도 건넌다
    const run = running([['drum', 200, pondWidth(76)], ['run', 600]], 10);
    expect(SIZES.drumW + pondWidth(76) - 24).toBeGreaterThan(JUMP_DIST);
    const ev = play(run, rep(R, 300));
    expect(ev.filter(e => e.type === 'trampoline')).toHaveLength(1);
    expect(run.s.misses).toBe(0);
    const t = ev.find(e => e.type === 'trampoline');
    expect(t?.type === 'trampoline' && t.points).toBe(SCORE.special);
    expect(ev.some(e => e.type === 'obstacle' && e.kind === 'drum')).toBe(true);
  });

  it('덩굴: 잡으면 끝을 따라가고, 점프로 놓으면 끝의 속도로 날아간다', () => {
    const run = createRun(buildChunks([['vine', 300, 160, ...VINE, 0], ['run', 600]]));
    let grabbed = false;
    for (let jt = 0; jt < 200 && !grabbed; jt++) {
      const r = createRun(run.world);
      for (let i = 0; i < 300 && !r.s.misses; i++) {
        step(r, i >= jt && i < jt + 26 ? RJ : R, null);
        if (r.s.mode === MODE.vine) {
          grabbed = true;
          const tip = vineTip(r.world.vines[0], r.s.t);
          expect(r.s.x).toBe(tip.x * SUB);
          step(r, 0, null);
          const ev = play(r, [4]);
          expect(ev.some(e => e.type === 'vine-release')).toBe(true);
          expect(r.s.mode).toBe(MODE.air);
          break;
        }
      }
    }
    expect(grabbed).toBe(true);
  });

  it('덩굴 반동 (규칙 5): 놓으면 덩굴 끝 가로 속도의 1.5배로, 놓은 자리보다 솟았다가 떨어진다', () => {
    const w = buildChunks([['vine', 300, 176, ...VINE, 0], ['run', 600]]);
    let hang: Run | null = null;
    for (let jt = 0; jt < 300 && !hang; jt++) {
      const r = createRun(w);
      for (let i = 0; i < 400 && !r.s.misses; i++) {
        step(r, i >= jt && i < jt + 26 ? RJ : R, null);
        if (r.s.mode === MODE.vine) { hang = r; break; }
      }
    }
    expect(hang).not.toBeNull();
    let far = 0;
    let across = 0;
    for (let h = 0; h < VINE[2]; h++) {
      const r: Run = { world: w, s: cloneState(hang!.s) };
      play(r, rep(0, h + 1));
      const a = vineTip(w.vines[0], r.s.t + 1);
      const b = vineTip(w.vines[0], r.s.t + 2);
      play(r, [4]);
      // 놓은 틱: 가로 = 끝 속도 × vineFling, 세로 = 끝 속도 − vineBoost (중력은 다음 틱부터)
      expect(r.s.vx).toBe(((b.x - a.x) * SUB * PHYS.vineFling[0]) / PHYS.vineFling[1]);
      expect(r.s.vy).toBe((b.y - a.y) * SUB - PHYS.vineBoost);
      const x0 = r.s.x;
      const y0 = a.y + BODY_H;
      let top = Infinity;
      let air = 0;
      for (; air < 200 && r.s.mode === MODE.air; air++) { step(r, 0, null); top = Math.min(top, r.s.y); }
      // 언제 놓아도 놓은 자리보다 12 px 넘게 솟고 0.25초 넘게 난다
      expect(y0 * SUB - top).toBeGreaterThan(12 * SUB);
      expect(air).toBeGreaterThanOrEqual(15);
      far = Math.max(far, r.s.x - x0);
      if (r.s.mode === MODE.ground && !r.s.misses && r.s.x > w.vines[0].x * SUB) across++;
    }
    // 가장 빠를 때 놓으면 90 px 넘게 날아간다 (규칙 4: 40 px 안쪽) · 건너편에 닿는 때가 0.3초 넘게 있다
    expect(far).toBeGreaterThan(90 * SUB);
    expect(across).toBeGreaterThanOrEqual(18);
  });

  it('통나무 계단 (규칙 4): 가만히 있는 발판 2n−1 칸이 한 칸씩 올랐다 내려오고, 칸 위에 내려서면 서서 걷고 물에 빠지면 실수', () => {
    const w = buildChunks([['stairs', 300, 3, 24, 64, 48], ['run', 600]]);
    expect(w.plats.map(p => [GROUND_Y - p.y, p.w, p.dx, p.dy, p.period, p.step])).toEqual(
      [24, 48, 72, 48, 24].map(h => [h, 64, 0, 0, 0, 1]),
    );
    const o = w.obstacles[0];
    expect([o.kind, o.x1 - o.x0]).toEqual(['stairs', 5 * 64 + 6 * 48]);
    // 첫 칸 위로 떨어뜨리면 그 높이에 서고 (support = 발판), 걸으면 가만히 있는 칸 위를 지나 끝에서 떨어진다
    const p0 = w.plats[0];
    const run = createRun(w);
    run.s.x = (p0.x + 20) * SUB;
    run.s.y = (p0.y - 30) * SUB;
    run.s.mode = MODE.air;
    run.s.support = -2;
    const ev = play(run, rep(0, 20));
    expect(ev.some(e => e.type === 'land')).toBe(true);
    expect([run.s.mode, run.s.support, run.s.y]).toEqual([MODE.ground, 0, p0.y * SUB]);
    const x0 = run.s.x;
    play(run, rep(R, 5));
    expect([run.s.mode, run.s.y, run.s.x - x0]).toEqual([MODE.ground, p0.y * SUB, 5 * PHYS.walkSpeed]);
    // 짧게 뛰어 다음 (더 높은) 칸에 오른다
    const up = (r: Run): boolean => {
      for (const h of [3, 4, 5, 6, 8]) for (let walk = 0; walk < 20; walk++) {
        const c: Run = { world: r.world, s: cloneState(r.s) };
        play(c, rep(R, walk));
        const mode = (): number => c.s.mode;
        if (mode() !== MODE.ground) continue;
        play(c, rep(RJ, h));
        let n = 0;
        while (mode() === MODE.air && n++ < 100) step(c, R, null);
        if (mode() === MODE.ground && c.s.support === 1 && !c.s.misses) return true;
      }
      return false;
    };
    expect(up(run)).toBe(true);
    // 그냥 걸어 나가면 칸 사이 물에 빠진다 (실수)
    const ev2: WalkEvent[] = [];
    for (let n = 0; n < 200 && !run.s.misses; n++) step(run, R, ev2);
    expect([run.s.misses, ev2.some(e => e.type === 'splash')]).toEqual([1, true]);
  });

  it('통나무 계단 · 덩굴 두 번 (규칙 4): 봇이 노미스로 건넌다 (쉬운 쪽 · 어려운 쪽 모두)', () => {
    const cases: Parameters<typeof buildChunks>[0][number][] = [
      ['stairs', 200, 3, 16, 80, 32], ['stairs', 200, 3, 24, 64, 48], ['stairs', 200, 4, 24, 48, 64],
      ['vine2', 200, VINE2.gap + 2 * VINE2.side, ...VINE, 0, VINE2.gap, VINE2.dphase, VINE2.rise],
      ['vine2', 200, VINE2.gap + 2 * VINE2.side, ...VINE, 100, VINE2.gap, VINE2.dphase, VINE2.rise],
    ];
    for (const c of cases) {
      const w = buildChunks([c, ['run', 400]], 120);
      const r = solveHard(w, { maxTicks: 120 * 60 });
      expect(r, JSON.stringify(c)).not.toBeNull();
      expect([r!.state.misses, r!.state.stumbles], JSON.stringify(c)).toEqual([0, 0]);
      // 덩굴 두 번은 두 덩굴을 다 탔다 (점수 +100 둘)
      if (c[0] === 'vine2') expect(r!.state.usedV).toEqual([3]);
    }
  });

  it('덩굴 두 번 (규칙 4): 첫 덩굴을 놓고 공중에서 둘째 덩굴을 잡는다 (vineLock 은 방금 놓은 덩굴만 막는다) · 첫 덩굴만으로는 못 건넌다', () => {
    const spec = ['vine2', 300, VINE2.gap + 2 * VINE2.side, ...VINE, 0, VINE2.gap, VINE2.dphase, VINE2.rise] as const;
    const w = buildChunks([spec, ['run', 600]]);
    expect(w.vines.length).toBe(2);
    expect(w.vines[1].x - w.vines[0].x).toBe(VINE2.gap);
    expect(w.vines[1].phase - w.vines[0].phase).toBe(VINE2.dphase);
    // 첫 덩굴이 rise 만큼 높다 · 가장 가까울 때도 끝 둘이 잡는 범위 밖 (놓으면 날아서 잡는다)
    expect(w.vines[1].y - w.vines[0].y).toBe(VINE2.rise);
    expect(VINE2.gap - 2 * VINE[1]).toBeGreaterThan(SIZES.grabX);
    // 첫 덩굴 잡기
    let hang: Run | null = null;
    for (let jt = 0; jt < 300 && !hang; jt++) {
      const r = createRun(w);
      for (let i = 0; i < 400 && !r.s.misses; i++) {
        step(r, i >= jt && i < jt + 26 ? RJ : R, null);
        if (r.s.mode === MODE.vine) { hang = r; break; }
      }
    }
    expect(hang?.s.vine).toBe(0);
    // 매달린 채 기다리다 놓는 틱마다: 둘째를 잡나 · 첫 덩굴만으로 건너편에 닿나
    let caught = 0;
    let across = 0;
    let minAir = Infinity;
    for (let h = 0; h < VINE[2]; h++) {
      const r: Run = { world: w, s: cloneState(hang!.s) };
      // 점프를 누른 채 잡았을 수 있어 한 틱은 뗀다 (놓기 = 새로 누르기)
      play(r, rep(0, h + 1));
      const ev = play(r, [4]);
      expect(ev.some(e => e.type === 'vine-release' && e.index === 0)).toBe(true);
      expect(r.s.vineLock).toBe(0);
      const ev2: WalkEvent[] = [...ev];
      let air = 0;
      for (; air < 200 && r.s.mode === MODE.air; air++) step(r, 0, ev2);
      if (r.s.mode === MODE.vine) {
        minAir = Math.min(minAir, air);
        expect([r.s.vine, ev2.some(e => e.type === 'vine-grab' && e.index === 1)]).toEqual([1, true]);
        caught++;
      }
      if (r.s.mode === MODE.ground && r.s.x >= w.obstacles[0].x1 * SUB) across++;
    }
    // 놓는 때가 있지만 (0.15초 넘게) 언제나 되지는 않는다 (때 맞추기) · 놓은 뒤 공중을 날아서 (8틱 넘게) 잡는다
    // 규칙 5 (반동): 더 멀리 날아 놓는 때가 12틱쯤 → 33틱쯤으로 넉넉해졌다 (그래도 주기의 1/4 안쪽)
    expect(caught).toBeGreaterThanOrEqual(9);
    expect(caught).toBeLessThan(VINE[2] / 4);
    expect(minAir).toBeGreaterThanOrEqual(7);
    expect(across).toBe(0);
  });

  it('위험물에 맞으면 깃발로, 방울이 있으면 한 번 막아 준다 (무적 1.5초)', () => {
    const chunks: Parameters<typeof buildChunks>[0] = [['yokai', 300, 400, 28, 200, 0]];
    const hit = running(chunks, 0);
    const ev = play(hit, rep(R, 300));
    expect(ev.some(e => e.type === 'hit')).toBe(true);
    const saved = running(chunks, 0, [['bell', 200, GROUND_Y - 20]]);
    const ev2 = play(saved, rep(R, 300));
    expect(ev2.some(e => e.type === 'pickup' && e.kind === 'bell')).toBe(true);
    const save = ev2.findIndex(e => e.type === 'bell-save');
    expect(save).toBeGreaterThanOrEqual(0);
    expect(saved.s.saves).toBe(1);
    expect(BELL_SAFE).toBe(90);
  });

  it('모래시계는 10초, 복주머니 +100 · 금 복주머니 +500', () => {
    const items: Parameters<typeof buildChunks>[2] = [['hourglass', 200, GROUND_Y - 20], ['pouch', 250, GROUND_Y - 20], ['gold', 300, GROUND_Y - 20]];
    const run = running([['run', 2000]], 0, items);
    const ev = play(run, rep(R, 100));
    expect(ev.filter(e => e.type === 'pickup').map(e => e.type === 'pickup' && [e.kind, e.points])).toEqual([['hourglass', 0], ['pouch', 100], ['gold', 500]]);
    expect(run.s.timer).toBe(run.world.limit + HOURGLASS_TICKS - 100);
    expect(run.s.score).toBe(600);
  });

  it('콤보: 착지 후 1초 안에 다음 장애물을 넘으면 ×1.1, ×1.2 …', () => {
    // 울타리 d px 앞에서 h 틱 누르는 점프로 세 개를 연달아 넘는다
    const tryCombo = (d: number, h: number) => {
      const run = running([['fence', 300, SIZES.fenceLow, SIZES.fenceW], ['fence', 150, SIZES.fenceLow, SIZES.fenceW], ['fence', 150, SIZES.fenceLow, SIZES.fenceW]], 0);
      const ev: WalkEvent[] = [];
      let hold = 0;
      for (let i = 0; i < 400 && !run.s.result; i++) {
        const fx = run.world.fences.find(f => f.x * SUB > run.s.x);
        if (run.s.mode === MODE.ground && fx && fx.x * SUB - run.s.x < d * SUB && !hold) hold = h;
        step(run, hold > 0 ? RJ : R, ev);
        if (hold > 0) hold--;
      }
      return run.s.stumbles ? null : ev.filter(e => e.type === 'obstacle').map(e => e.type === 'obstacle' && e.points);
    };
    expect(tryCombo(30, 8)).toEqual([50, 55, 60]);
  });
});

describe('판 끝', () => {
  it('결승: 남은 초 × 20 + 노미스 1000, 별 (금 복주머니 없으면 ★★)', () => {
    const run = running([['run', 300]], 0);
    const ev = play(run, rep(R, 400));
    const c = ev.find(e => e.type === 'clear');
    expect(run.s.result).toBe(RESULT.clear);
    expect(c?.type === 'clear' && [c.noMissBonus, c.stars]).toEqual([1000, 2]);
    expect(run.s.timeBonus).toBe(Math.floor(run.s.timer / TICKS_PER_SEC) * 20);
    // 끝난 뒤에는 아무 일도 없다
    const t = run.s.t;
    step(run, R);
    expect(run.s.t).toBe(t);
  });

  it('시간이 다 되면 실패', () => {
    const run = createRun(buildChunks([['run', 3000]], 2));
    const ev = play(run, rep(0, 2 * 60));
    expect(ev.some(e => e.type === 'fail' && e.why === 'time')).toBe(true);
    expect(run.s.result).toBe(RESULT.fail);
  });

  it('같은 입력이면 같은 결과, 상태는 JSON 으로 저장했다 이어 돌려도 같다', () => {
    const def = STAGES[14];
    const bits = Array.from({ length: 1500 }, (_, i) => (i % 37 < 9 ? RJ : i % 53 === 0 ? 0 : R));
    const a = createRun(def);
    play(a, bits);
    const b = createRun(def);
    play(b, bits.slice(0, 700));
    b.s = JSON.parse(JSON.stringify(b.s));
    play(b, bits.slice(700));
    expect(b.s).toEqual(a.s);
    for (const v of Object.values(a.s)) if (typeof v === 'number') expect(Number.isInteger(v)).toBe(true);
  });
});

describe('입력 기록', () => {
  it('묶고 풀면 그대로 (LogWriter = encodeLog)', () => {
    const bits = [2, 2, 2, 6, 6, 0, 1, 1, 1, 1, 7, ...rep(2, 100)];
    const w = new LogWriter();
    for (const b of bits) w.push(b);
    expect(w.toString()).toBe(encodeLog(bits));
    expect(w.ticks).toBe(bits.length);
    expect(encodeLog(bits)).toBe('23,62,01,14,71,22s');
    const back = decodeLog(encodeLog(bits), 1000).flatMap(([b, n]) => rep(b, n));
    expect(back).toEqual(bits);
    expect(decodeLog('', 10)).toEqual([]);
  });
});

describe('끝없는 모드', () => {
  it('같은 씨앗이면 같은 세계 (늘린 때와 상관없이), 다른 씨앗이면 다르다', () => {
    const a = buildEndless(7);
    extendEndless(a, 20000);
    const b = buildEndless(7);
    extendEndless(b, 8000);
    extendEndless(b, 20000);
    expect(b.ground.slice(0, 20)).toEqual(a.ground.slice(0, 20));
    expect(b.gates.slice(0, 10)).toEqual(a.gates.slice(0, 10));
    const c = buildEndless(8);
    extendEndless(c, 20000);
    expect(JSON.stringify(c.gates.slice(0, 10))).not.toBe(JSON.stringify(a.gates.slice(0, 10)));
  });

  it('울타리 · 돌담에 걸려도 바로 끝 (why fence, 규칙 3) — 모험 모드는 그대로 멈칫', () => {
    let seed = 1;
    while (endlessChunk(seed, 0).spec[0] !== 'fence') seed++;
    const run = createRun({ endless: true, seed });
    const ev = play(run, rep(R, 2000));
    expect(run.s.result).toBe(RESULT.fail);
    expect(run.s.why).toBe('fence');
    expect(ev.filter(e => e.type === 'stumble')).toHaveLength(1);
    expect(ev.at(-1)).toEqual({ type: 'fail', why: 'fence' });
    expect(run.s.score).toBe(Math.floor((run.s.maxX - run.world.startX) / 48));
    expect(run.s.score).toBeGreaterThan(0);
    // 방울은 울타리를 막지 않는다 (모험 모드와 같다): 방울을 쥐여 줘도 끝
    const r2 = createRun({ endless: true, seed });
    r2.s.bell = 1;
    play(r2, rep(R, 2000));
    expect([r2.s.why, r2.s.bell, r2.s.saves]).toEqual(['fence', 1, 0]);
  });

  it('한 번 빠지면 바로 끝, 점수 = 간 거리 (m), 남은 시간은 45초까지만 쌓임', () => {
    let seed = 1;
    while (endlessChunk(seed, 0).spec[0] !== 'pond') seed++;
    const run = createRun({ endless: true, seed });
    const ev = play(run, rep(R, 2000));
    expect(run.s.result).toBe(RESULT.fail);
    expect(ev.filter(e => e.type === 'splash' || e.type === 'hit')).toHaveLength(1);
    expect(run.s.score).toBe(Math.floor((run.s.maxX - run.world.startX) / 48));
    expect(run.s.timer).toBeLessThanOrEqual(ENDLESS.maxSec * 60);
  });
});
