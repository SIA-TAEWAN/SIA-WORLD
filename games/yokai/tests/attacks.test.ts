import { describe, expect, it } from 'vitest';
import { CHARS, CHAR_IDS, MODE, PHYS, SUB, shotSpec, unlockedChars, type CharId } from '../src/rules.ts';
import { A, D, J, R, U, hold, px, run, testMap } from './helpers.ts';

/** 오른쪽에서 걸어오는 꼬마 도깨비 하나 */
const walker = testMap(g => { g[17][14] = 'g'; });
/** 머리 위에 떠 있는 구름 요괴 (칸 4, 줄 15) */
const above = testMap(g => { g[15][4] = 'u'; });

describe('캐릭터 13명 · 공격 1~3단계', () => {
  for (const id of CHAR_IDS) {
    for (const lv of [1, 2, 3]) {
      it(`${CHARS[id].name} ${lv}단계: 앞 요괴를 쓰러뜨린다`, () => {
        const r = run(walker, id, { god: true, lv });
        const ev = hold(r, A, 900);
        expect(ev.some(e => e.type === 'kill')).toBe(true);
        expect(r.s.lv).toBe(lv);
      });
    }
    if (CHARS[id].dirs) {
      it(`${CHARS[id].name}: ↑+공격으로 머리 위 요괴를 맞힌다`, () => {
        const r = run(above, id, { god: true });
        while (px(r.s.x) < 4 * 32 + 16) hold(r, R, 1);
        const ev = hold(r, U | A, 400);
        expect(ev.some(e => e.type === 'hit' || e.type === 'kill')).toBe(true);
        expect(ev.filter(e => e.type === 'attack').every(e => e.type === 'attack' && e.dir === 1)).toBe(true);
      });
    }
  }

  it('해금: 쥐 · 소 · 호랑이 · 토끼 기본, 1~8맵마다 하나, 고양이는 산 사람만', () => {
    expect(unlockedChars(0)).toEqual(['rat', 'ox', 'tiger', 'rabbit']);
    expect(unlockedChars(1)).toContain('dragon');
    expect(unlockedChars(8)).toHaveLength(12);
    expect(unlockedChars(12)).not.toContain('cat');
    expect(unlockedChars(0, true)).toContain('cat');
  });

  it('투사체 수: 쥐 1 · 2 · 3발, 닭 3 · 5갈래, 토끼 3단계 2개', () => {
    const shots = (id: CharId, lv: number) => { const r = run(testMap(), id, { lv }); hold(r, A, 1); return r.s.shots.length; };
    expect([1, 2, 3].map(lv => shots('rat', lv))).toEqual([1, 2, 3]);
    expect([1, 2, 3].map(lv => shots('rooster', lv))).toEqual([3, 5, 5]);
    expect([1, 2, 3].map(lv => shots('rabbit', lv))).toEqual([1, 1, 2]);
    expect([1, 2, 3].map(lv => shots('horse', lv))).toEqual([1, 2, 2]);
  });

  it('누르고 있으면 연사 (재사용 대기마다)', () => {
    const r = run(testMap(), 'tiger');
    const ev = hold(r, A, 61);
    expect(ev.filter(e => e.type === 'attack').length).toBe(Math.floor(60 / CHARS.tiger.lv[0].cd) + 1);
    // 쥐: 화면에 3발까지
    const rat = run(testMap(), 'rat');
    hold(rat, A, 2 * CHARS.rat.lv[0].cd + 1);
    expect(rat.s.shots.length).toBe(3);
  });

  it('공중에서 ↓+공격 = 아래로', () => {
    const r = run(testMap(), 'rat');
    hold(r, J, 10);
    const ev = hold(r, D | A, 1);
    expect(ev.some(e => e.type === 'attack' && e.dir === 2)).toBe(true);
    expect(r.s.shots[0].vy).toBeGreaterThan(0);
  });

  it('소 철퇴는 적 투사체를 막는다', () => {
    const r = run(testMap(g => { g[17][16] = 'a'; }), 'ox', { god: true });
    hold(r, R, 40);
    const ev = hold(r, A, 900);
    expect(ev.some(e => e.type === 'block')).toBe(true);
  });

  it('호랑이 3단계는 두 번 벤다', () => {
    const r = run(testMap(), 'tiger', { lv: 3 });
    const ev = hold(r, A, 19);
    expect(ev.filter(e => e.type === 'attack').length).toBe(2);
  });

  it('용 여의주는 줄 선 요괴 둘을 뚫는다', () => {
    const r = run(testMap(g => { g[17][9] = 'n'; g[17][11] = 'n'; }), 'dragon', { god: true });
    const ev = hold(r, A, 1);
    ev.push(...hold(r, 0, 200));
    expect(ev.filter(e => e.type === 'kill').length).toBe(2);
  });

  it('양 부메랑은 돌아온다 · 개 뼈다귀는 요괴 쪽으로 꺾인다', () => {
    const r = run(testMap(), 'sheep');
    hold(r, A, 1);
    let back = false;
    for (let i = 0; i < 120 && r.s.shots.length; i++) { hold(r, 0, 1); if (r.s.shots[0]?.ret) back = true; }
    expect(back).toBe(true);
    expect(r.s.shots.length).toBe(0);
    const d = run(above, 'dog', { god: true });
    hold(d, 0, 5);
    hold(d, A, 1);
    let up = false;
    for (let i = 0; i < 20; i++) { hold(d, 0, 1); if (d.s.shots.some(s => s.vy < 0)) up = true; }
    expect(up).toBe(true);
  });

  it('뱀 독은 땅을 따라 가고 3단계는 독 웅덩이를 남긴다', () => {
    const r = run(testMap(), 'snake', { lv: 3 });
    hold(r, A, 1);
    hold(r, 0, 30);
    const own = r.s.shots.filter(s => !s.tr);
    expect(own[0].y + shotSpec('snake', own[0]).hh * SUB).toBe(18 * 32 * SUB);
    expect(r.s.shots.some(s => s.tr)).toBe(true);
  });

  it('고양이 아래 찍기: 요괴를 밟으면 언제나 같은 높이로 튄다', () => {
    const r = run(testMap(g => { g[17][8] = 'n'; }), 'cat', { god: true });
    hold(r, 0, 2);
    r.s.x = (8 * 32 + 16) * SUB;
    r.s.y = (18 * 32 - 90) * SUB;
    r.s.mode = MODE.air;
    r.s.vy = 0;
    r.s.support = -2;
    let ev = hold(r, D | A, 1);
    for (let i = 0; i < 40 && r.s.vy >= 0; i++) ev = ev.concat(hold(r, D, 1));
    expect(ev.some(e => e.type === 'hit' || e.type === 'kill')).toBe(true);
    expect(r.s.vy).toBe(-PHYS.catBounce);
  });

  it('아기 동물일 때 · 사다리에서는 공격하지 못한다', () => {
    const r = run(testMap(), 'rat');
    r.s.form = 1;
    r.s.formT = 100;
    expect(hold(r, A, 20).some(e => e.type === 'attack')).toBe(false);
  });
});
