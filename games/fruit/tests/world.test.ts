import { describe, expect, it } from 'vitest';
import { World, clampX, radiusOf } from '../src/game/world.ts';
import { BOX_H, BOX_W, DROP_GAP, FRUITS, LINE_Y, MELON_BONUS, TOP, fruitSequence, maxOutcome, mergeScore, verifyRun, VerifyError } from '../src/rules.ts';

const run = (w: World, ticks: number) => { const ev = []; for (let i = 0; i < ticks; i++) ev.push(...w.step()); return ev; };
/** 시드 가운데 처음 두 과일이 같은 단계인 것 */
const seedWithPair = () => { for (let s = 1; s < 1000; s++) { const q = fruitSequence(s, 2); if (q[0] === q[1]) return s; } throw new Error('no seed'); };

describe('과일 순서 · 점수', () => {
  it('같은 시드면 같은 순서, 1~5단계만', () => {
    const a = fruitSequence(123, 300), b = fruitSequence(123, 300);
    expect(a).toEqual(b);
    expect(Math.min(...a)).toBe(1); expect(Math.max(...a)).toBe(5);
    expect(fruitSequence(124, 300)).not.toEqual(a);
  });
  it('합칠 때 점수 표 (PRD) · 연쇄 2번째부터 1.5배 · 수박끼리 66', () => {
    // 이웃한 단계끼리 색이 겹치지 않는 순서 (체리 · 포도 · 귤 · 딸기 · 배 · 감 · 복숭아 · 사과 · 멜론 · 파인애플 · 수박)
    expect(FRUITS.map(f => f.id)).toEqual(['cherry', 'grape', 'tangerine', 'strawberry', 'pear', 'persimmon', 'peach', 'apple', 'melon', 'pineapple', 'watermelon']);
    expect(FRUITS.map(f => f.score)).toEqual([0, 1, 3, 6, 10, 15, 21, 28, 36, 45, 55]);
    expect(FRUITS.map(f => f.r)).toEqual([12, 16, 22, 27, 33, 41, 48, 56, 66, 78, 92]);
    expect(mergeScore(1, 1)).toBe(1);
    expect(mergeScore(1, 2)).toBe(2);
    expect(mergeScore(5, 1)).toBe(15);
    expect(mergeScore(5, 3)).toBe(23);
    expect(mergeScore(TOP, 1)).toBe(MELON_BONUS);
  });
  it('낼 수 있는 가장 큰 점수', () => {
    expect(maxOutcome([1])).toEqual({ score: 0, top: 1, merges: 0, pops: 0 });
    expect(maxOutcome([1, 1])).toEqual({ score: 2, top: 2, merges: 1, pops: 0 });
    // 체리 4개 → 딸기 2개 → 포도 1개
    expect(maxOutcome([1, 1, 1, 1])).toEqual({ score: 2 + 2 + 5, top: 3, merges: 3, pops: 0 });
  });
});

describe('물리 판', () => {
  it('같은 과일 둘을 같은 자리에 떨어뜨리면 합쳐진다', () => {
    const w = new World(seedWithPair());
    const lv = w.cur;
    expect(w.drop(200)).toBeTruthy();
    expect(w.drop(200)).toBeNull();            // 0.5초 안에는 못 놓는다
    run(w, DROP_GAP);
    expect(w.drop(200)).toBeTruthy();
    const ev = run(w, 240);
    expect(ev.length).toBe(1);
    expect(ev[0].level).toBe(lv);
    expect(ev[0].made!.level).toBe(lv + 1);
    expect(ev[0].points).toBe(mergeScore(lv, 1));
    expect(w.score).toBe(mergeScore(lv, 1));
    expect(w.fruits.size).toBe(1);
    expect(w.made[lv + 1]).toBe(true);
    expect(w.topFruit).toBeGreaterThanOrEqual(lv + 1);
    expect(w.log.map(d => d[1])).toEqual([lv, lv]);
    expect(w.over).toBe(false);
  });
  it('과일은 상자 밖으로 나가지 않는다 · 같은 시드와 같은 입력이면 같은 결과', () => {
    const play = () => {
      const w = new World(77);
      for (let i = 0; i < 40 && !w.over; i++) { w.drop((i * 97) % BOX_W); run(w, 40); }
      run(w, 200);
      return w;
    };
    const a = play(), b = play();
    for (const f of a.fruits.values()) {
      expect(f.body.position.x).toBeGreaterThan(f.r - 3); expect(f.body.position.x).toBeLessThan(BOX_W - f.r + 3);
      expect(f.body.position.y).toBeLessThan(BOX_H - f.r + 3);
    }
    expect(b.score).toBe(a.score);
    expect(b.log).toEqual(a.log);
    expect(a.merges).toBeGreaterThan(0);
  });
  it('한 자리에만 계속 쌓으면 선을 넘어 끝난다 (떨어지는 중인 과일은 세지 않는다)', () => {
    const w = new World(5);
    let n = 0;
    while (!w.over && n < 400) { w.drop(n % 2 ? 30 : 370); run(w, DROP_GAP); n++; }
    run(w, 300);
    expect(w.over).toBe(true);
    expect(n).toBeGreaterThan(20);
    // 끝난 뒤에는 더 못 놓고 멈춘다
    expect(w.drop(200)).toBeNull();
    const t = w.tick; run(w, 10); expect(w.tick).toBe(t);
    // 끝낸 과일이 정말 선 위에 있다
    expect([...w.fruits.values()].some(f => f.body.position.y - f.r < LINE_Y)).toBe(true);
  });
  it('매달려만 있던 과일은 최고 과일로 세지 않는다', () => {
    const w = new World(9);
    expect(w.topFruit).toBe(0);
    const lv = w.cur;
    w.drop(200);
    expect(w.topFruit).toBe(lv);
  });
  it('떨어뜨릴 자리는 상자 안으로 맞춘다', () => {
    expect(clampX(-50, 1)).toBe(radiusOf(1) + 1);
    expect(clampX(999, 5)).toBe(BOX_W - radiusOf(5) - 1);
    expect(clampX(200.4, 3)).toBe(200);
  });
});

describe('서버 상식 검사 (verifyRun)', () => {
  const played = () => {
    const w = new World(31);
    for (let i = 0; i < 60 && !w.over; i++) { w.drop(40 + ((i * 53) % 320)); run(w, 45); }
    return w;
  };
  const claimOf = (w: World) => ({ score: w.score, merges: w.merges, maxChain: w.maxChain, topFruit: w.topFruit });
  it('실제로 한 판은 통과한다', () => {
    const w = played();
    const v = verifyRun(31, w.log, claimOf(w));
    expect(v.ok).toBe(true);
    expect(v.drops).toBe(w.log.length);
    expect(v.score).toBe(w.score);
  });
  it('과일 순서가 다르거나 점수가 한계를 넘으면 통과하지 못한다', () => {
    const w = played();
    expect(verifyRun(32, w.log, claimOf(w)).ok).toBe(false);
    expect(verifyRun(31, w.log, { ...claimOf(w), score: 999999 }).ok).toBe(false);
    expect(verifyRun(31, w.log, { ...claimOf(w), topFruit: 11 }).ok).toBe(false);
  });
  it('모양이 틀린 기록은 거절한다', () => {
    const w = played();
    expect(() => verifyRun(31, [], claimOf(w))).toThrow(VerifyError);
    expect(() => verifyRun(31, [[10, 9, 0]], claimOf(w))).toThrow('bad log');
    expect(() => verifyRun(31, [[10, 1, 0], [10, 1, 100]], claimOf(w))).toThrow('bad log');   // 0.5초보다 빠름
    expect(() => verifyRun(31, w.log, { score: -1 })).toThrow('bad result');
  });
});
