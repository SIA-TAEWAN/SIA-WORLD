import { describe, expect, it } from 'vitest';
import {
  CLOCK_TICKS, DEAD_TICKS, LIVES, MODE, POP_INV, RESPAWN_INV, SCORE, SUB, TRANSFORM_TICKS, createRun, step, type Run,
} from '../src/rules.ts';
import { A, J, R, hold, px, run, testMap } from './helpers.ts';

const flat = testMap();
/** 플레이어 몸 한가운데로 날아오는 투사체 */
const shoot = (r: Run, kind: 'bolt' | 'spell' = 'bolt') =>
  r.s.bullets.push({ kind, x: r.s.x + 40 * SUB, y: r.s.y - 20 * SUB, vx: -1024, vy: 0, hw: 6, hh: 6, grav: 0, age: 0 });
const give = (r: Run, c: 's' | 'w' | 'c' | 'g' | 't' | 'k' | 'p') => r.s.items.push({ c, x: r.s.x, y: r.s.y, vy: 0, age: 20 });

describe('한 대 맞으면 죽음 · 방울 · 무기', () => {
  it('맞으면 그 자리에서 쓰러진다 (넉백 없음), 목숨 −1, 무기는 1단계로', () => {
    const r = run(flat, 'rat', { lv: 3 });
    hold(r, R, 20);
    const x = r.s.x;
    shoot(r);
    const ev = hold(r, R, 12);
    expect(ev.find(e => e.type === 'die')).toMatchObject({ why: 'hit', lives: LIVES.start - 1 });
    expect(r.s.mode).toBe(MODE.dead);
    expect(Math.abs(r.s.x - x)).toBeLessThan(40 * SUB);
    const xd = r.s.x;
    hold(r, R, 10);
    expect(r.s.x).toBe(xd);
    const ev2 = hold(r, 0, DEAD_TICKS);
    expect(ev2.some(e => e.type === 'respawn')).toBe(true);
    expect(r.s.lv).toBe(1);
    expect(r.s.inv).toBeGreaterThan(RESPAWN_INV - DEAD_TICKS);
  });

  it('방울: 맞으면 방울만 터지고 1초 무적, 두 번째 구슬은 점수만', () => {
    const r = run(flat);
    give(r, 's');
    expect(hold(r, 0, 1).some(e => e.type === 'bubble')).toBe(true);
    const sc = r.s.score;
    give(r, 's');
    hold(r, 0, 1);
    expect(r.s.score - sc).toBe(SCORE.extraShield);
    shoot(r);
    const ev = hold(r, 0, 12);
    expect(ev.some(e => e.type === 'bubblePop')).toBe(true);
    expect(r.s.mode).not.toBe(MODE.dead);
    expect(r.s.shield).toBe(0);
    expect(r.s.inv).toBeGreaterThan(POP_INV - 12);
    shoot(r);
    hold(r, 0, 12);
    expect(r.s.mode).not.toBe(MODE.dead);
  });

  it('방울이 터져도 무기 단계는 남고, 무기 구슬은 3단계까지', () => {
    const r = run(flat);
    for (let i = 0; i < 4; i++) { give(r, 'w'); hold(r, 0, 1); }
    expect(r.s.lv).toBe(3);
    give(r, 's'); hold(r, 0, 1);
    shoot(r); hold(r, 0, 12);
    expect(r.s.lv).toBe(3);
  });

  it('구덩이는 방울도 god 도 막지 못한다', () => {
    const r = run(testMap(g => { for (let rr = 18; rr < 22; rr++) for (let c = 5; c < 9; c++) g[rr][c] = '.'; }), 'rat', { god: true });
    give(r, 's'); hold(r, 0, 1);
    const ev = hold(r, R, 120);
    expect(ev.find(e => e.type === 'die')).toMatchObject({ why: 'pit' });
  });

  it('가시 · 용암 · 물에 닿으면 죽는다', () => {
    for (const [ch, why] of [['^', 'spike'], ['L', 'lava'], ['~', 'water']] as const) {
      const r = run(testMap(g => { for (let c = 6; c < 9; c++) g[ch === '^' ? 17 : 18][c] = ch; }), 'rat', { god: true });
      const ev = hold(r, R, 120);
      expect(ev.find(e => e.type === 'die')).toMatchObject({ why });
    }
  });
});

describe('목숨 · 중간 지점 · 시간', () => {
  it('목숨 3개를 다 쓰면 게임 오버 (fail)', () => {
    const r = run(flat);
    for (let i = 0; i < 3; i++) { shoot(r); hold(r, 0, 12 + DEAD_TICKS + (i < 2 ? RESPAWN_INV : 0)); }
    expect(r.s.result).toBe('fail');
    expect(r.s.why).toBe('gameover');
    expect(r.s.deaths).toBe(3);
  });

  it('중간 지점을 지나면 거기서 다시 시작, 시간을 다시 채운다', () => {
    const r = run(flat);
    const ev = hold(r, R, Math.ceil((30 * 32 - 80) / 2.5) + 2);
    expect(ev.some(e => e.type === 'checkpoint' && e.index === 1)).toBe(true);
    r.s.timer = 100;
    shoot(r);
    hold(r, 0, 12 + DEAD_TICKS);
    expect(px(r.s.x)).toBe(30 * 32 + 16);
    expect(r.s.timer).toBeGreaterThan(240 * 60 - 20);
  });

  it('시간이 다 되면 목숨 하나', () => {
    const r = run(flat);
    r.s.timer = 2;
    const ev = hold(r, 0, 3);
    expect(ev.find(e => e.type === 'die')).toMatchObject({ why: 'time' });
  });

  it('아이템: 시계 +30초 · 복주머니 목숨 +1 (5개까지) · 보물 점수', () => {
    const r = run(flat);
    const t0 = r.s.timer;
    give(r, 'k'); hold(r, 0, 1);
    expect(r.s.timer).toBe(t0 - 1 + CLOCK_TICKS);
    for (let i = 0; i < 3; i++) { give(r, 'p'); hold(r, 0, 1); }
    expect(r.s.lives).toBe(LIVES.max);
    const sc = r.s.score;
    give(r, 't'); hold(r, 0, 1);
    expect(r.s.score - sc).toBe(2000);
  });

  it('항아리를 치면 아이템이 나오고, 숨은 궤짝은 가까이 가면 솟는다', () => {
    const def = testMap(g => { g[17][8] = 'j'; g[17][14] = 'h'; }, { loot: 'wg' });
    const r = run(def);
    hold(r, 0, 40);
    const ev = hold(r, A, 60);
    expect(ev.find(e => e.type === 'open')).toMatchObject({ item: 'w' });
    const ev2 = hold(r, R, 200);
    expect(ev2.some(e => e.type === 'lvUp')).toBe(true);
    expect(ev2.some(e => e.type === 'rise')).toBe(true);
  });

  it('도깨비 술사 함정: 마법에 맞으면 8초 아기 동물 (공격 불가 · 낮은 점프 · 작은 몸), 술사를 먼저 쓰러뜨릴 수도', () => {
    const r = run(flat);
    shoot(r, 'spell');
    const ev = hold(r, 0, 12);
    expect(ev.some(e => e.type === 'transform')).toBe(true);
    expect(r.s.form).toBe(1);
    expect(r.s.mode).not.toBe(MODE.dead);
    expect(hold(r, A, 20).some(e => e.type === 'attack')).toBe(false);
    const y0 = r.s.y;
    let top = y0;
    for (let i = 0; i < 40; i++) { hold(r, J, 1); top = Math.min(top, r.s.y); }
    expect(px(y0 - top)).toBeLessThan(50);
    const ev2 = hold(r, 0, TRANSFORM_TICKS);
    expect(ev2.some(e => e.type === 'untransform')).toBe(true);
    // 함정 상자 → 술사가 솟아 주문 → 먼저 치면 쓰러짐
    const def = testMap(g => { g[17][6] = 'j'; }, { loot: 'm' });
    const r2 = run(def, 'rat');
    hold(r2, 0, 40);
    const ev3 = hold(r2, A, 120);
    expect(ev3.some(e => e.type === 'trap')).toBe(true);
    expect(ev3.some(e => e.type === 'kill' && e.foe === 'mage')).toBe(true);
    expect(r2.s.form).toBe(0);
  });

  it('같은 입력이면 같은 결과 (결정적)', () => {
    const def = testMap(g => { g[17][14] = 'g'; g[17][20] = 'z'; g[16][24] = 'r'; });
    const play = () => {
      const r = createRun(def, 'rabbit', 7);
      const ev = [];
      for (let t = 0; t < 1500; t++) ev.push(...step(r, (t % 50 < 30 ? 2 : 0) | (t % 7 === 0 ? 32 : 0) | (t % 90 < 14 ? 16 : 0)));
      return JSON.stringify([r.s, ev]);
    };
    expect(play()).toBe(play());
  });
});
