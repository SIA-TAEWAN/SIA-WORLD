import { describe, expect, it } from 'vitest';
import { LEVELS, MAX_H, MAX_W, TRAFFIC_LEVELS, TRAFFIC_RULES, parseLevel, verifyRun, type LevelDef } from '../src/rules.ts';
import { levelStats } from '../src/bot.ts';

describe('판 목록 (판 300개)', () => {
  it('번호가 1부터 이어지고 처음 출시는 200판 (20장), 2026-12-07 에 300판 (30장)', () => {
    expect(LEVELS.length).toBeGreaterThanOrEqual(300);
    LEVELS.forEach((lv, i) => expect(lv.n).toBe(i + 1));
  });
  it('모든 판이 크기 안 · 조각 · 바위 수가 맞고 풀이기로 풀리며, 기록된 깊이 · 점수와 같고 해답이 서버 검증을 통과', () => {
    for (const lv of LEVELS) {
      expect(lv.w, `${lv.n}판`).toBeLessThanOrEqual(MAX_W);
      expect(lv.h, `${lv.n}판`).toBeLessThanOrEqual(MAX_H);
      const st = parseLevel(lv.map, lv.w, lv.h);
      expect([lv.n, st.board.pieces.length, st.board.rocks.length]).toEqual([lv.n, lv.pieces, lv.rocks]);
      const s = levelStats(st);
      expect(s, `${lv.n}판`).not.toBeNull();
      expect([lv.n, s!.depth, s!.score]).toEqual([lv.n, lv.depth, lv.score]);
      // 처음부터 절반 넘게 바로 나갈 수 있는 판은 없다
      expect(s!.startFree * 2, `${lv.n}판`).toBeLessThanOrEqual(lv.pieces);
      expect(verifyRun(lv.n, { stage: lv.n, log: s!.path, rules: TRAFFIC_RULES, levels: TRAFFIC_LEVELS })).toEqual({ stage: lv.n, taps: lv.pieces, bumps: 0 });
    }
  });
  it('장별: 바위는 3장부터, 양쪽 캐릭터는 6장부터, 1장은 2칸 조각만', () => {
    for (const lv of LEVELS) {
      const ch = Math.ceil(lv.n / 10);
      const st = parseLevel(lv.map, lv.w, lv.h);
      if (ch < 3) expect(lv.rocks, `${lv.n}판`).toBe(0);
      if (ch === 3) expect(lv.rocks, `${lv.n}판`).toBeGreaterThan(0);
      const both = st.board.pieces.filter(p => p.dir === 'both').length;
      if (ch < 6) expect(both, `${lv.n}판`).toBe(0);
      if (ch === 6) expect(both, `${lv.n}판`).toBeGreaterThan(0);
      if (ch === 1) expect(st.board.pieces.every(p => p.len === 2), `${lv.n}판`).toBe(true);
    }
  });
  it('같은 판이 두 번 나오지 않는다', () => {
    expect(new Set(LEVELS.map(l => `${l.w}x${l.h}:${l.map}`)).size).toBe(LEVELS.length);
  });
  it('이미 내보낸 판은 그대로 (처음 200판 지문)', () => {
    // 판을 고치거나 순서를 바꾸면 이 값이 달라진다. 판은 뒤에만 덧붙이고, 이 값은 고치지 않는다.
    const sig = (ls: readonly LevelDef[]) => ls.map(l => `${l.w}x${l.h}:${l.map}`).join('|');
    let h = 0;
    for (const ch of sig(LEVELS.slice(0, 200))) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
    expect(h).toBe(FINGERPRINT_200);
  });
  it('이미 내보낸 판은 그대로 (처음 300판 지문, 21~30장 덧붙임)', () => {
    const sig = (ls: readonly LevelDef[]) => ls.map(l => `${l.w}x${l.h}:${l.map}`).join('|');
    let h = 0;
    for (const ch of sig(LEVELS.slice(0, 300))) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
    expect(h).toBe(FINGERPRINT_300);
  });
  it('21~30장은 8 × 10 판, 양쪽 캐릭터 · 바위가 있고 막힘 사슬이 10 이상', () => {
    for (const lv of LEVELS.slice(200, 300)) {
      const st = parseLevel(lv.map, lv.w, lv.h);
      expect([lv.n, lv.w, lv.h]).toEqual([lv.n, 8, 10]);
      expect(lv.rocks, `${lv.n}판`).toBeGreaterThan(1);
      expect(st.board.pieces.some(p => p.dir === 'both'), `${lv.n}판`).toBe(true);
      expect(lv.depth, `${lv.n}판`).toBeGreaterThanOrEqual(10);
    }
  });
});

/** 처음 200판의 지문 (판을 뒤에 덧붙여도 그대로여야 한다) */
const FINGERPRINT_200 = 441978943;
/** 처음 300판의 지문 (21~30장을 덧붙인 뒤, 2026-12-07). 고치지 않는다 */
const FINGERPRINT_300 = -1990170541;
