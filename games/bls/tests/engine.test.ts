import { describe, expect, it } from 'vitest';
import { solve } from '../src/bot.ts';
import {
  applyMove, BLS_LEVELS, BLS_RULES, canStep, clone, endMove, LEVELS, logOf, MAX_H, MAX_W, parseLevel, parseMoves, replay, spikeUp, stepIn, VerifyError, verifyRun,
  type Dir, type LevelDef, type LevelSpec,
} from '../src/rules.ts';

const go = (spec: LevelSpec, log: string) => {
  const st = clone(parseLevel(spec));
  const evs = [];
  for (const m of parseMoves(log)!) { for (const d of m.path) { const e = stepIn(st, m.pit, d as Dir); if (!e) return { st, evs, blocked: true }; evs.push(e); } endMove(st); }
  return { st, evs, blocked: false };
};

describe('구덩이 움직이기', () => {
  it('같은 색은 삼키고, 다른 색 · 벽 · 판 밖 · 다른 구덩이는 막힌다', () => {
    const spec: LevelSpec = { rows: ['.ab', '.#.', '..a'], pits: [{ color: 'a', shape: 'x', r: 0, c: 0, n: 2 }, { color: 'b', shape: 'x', r: 2, c: 0, n: 1 }] };
    const st = parseLevel(spec);
    expect((['u', 'd', 'l', 'r'] as Dir[]).map(d => canStep(st, 0, d))).toEqual([false, true, false, true]);
    const { st: a } = go(spec, '0r');
    expect(a.left[0]).toBe(1);
    expect(canStep(a, 0, 'r')).toBe(false); // b
    expect(canStep(a, 0, 'd')).toBe(false); // 벽
    const { st: b } = go(spec, '0d');
    expect(canStep(b, 0, 'd')).toBe(false); // 다른 구덩이
  });
  it('큰 구덩이는 덮는 칸이 모두 비거나 같은 색이어야 한다', () => {
    const spec: LevelSpec = { rows: ['..', 'ab', '..'], pits: [{ color: 'a', shape: 'xx', r: 0, c: 0, n: 1 }, { color: 'b', shape: 'x', r: 2, c: 1, n: 1 }] };
    expect(go(spec, '0d').blocked).toBe(true);
    const { st } = go(spec, '1u0d');
    expect(st.solved).toBe(true);
  });
  it('숫자만큼 담으면 사라지고, 남은 솜뭉치는 그대로 둔다', () => {
    const spec: LevelSpec = { rows: ['.aa'], pits: [{ color: 'a', shape: 'x', r: 0, c: 0, n: 1 }] };
    const { st, evs } = go(spec, '0r');
    expect(evs[0].closed).toEqual([0]);
    expect(st.pr[0]).toBe(-1);
    expect(st.fluffs).toBe(1);
    expect(go(spec, '0rr').blocked).toBe(true);
  });
  it('화살표는 그 방향으로만', () => {
    const st = parseLevel({ rows: ['...', '...', '..a'], pits: [{ color: 'a', shape: 'x', r: 1, c: 1, n: 1, axis: 'h' }, { color: 'z', shape: 'x/x', r: 0, c: 0, n: 0, axis: 'v' }] });
    expect((['u', 'd', 'l', 'r'] as Dir[]).map(d => canStep(st, 0, d))).toEqual([false, false, false, true]);
    expect(canStep(st, 1, 'd')).toBe(true);
  });
});

describe('장치', () => {
  it('상자는 바로 옆에서 담을 때마다 한 번 맞는다', () => {
    const { st, evs } = go({ rows: ['.aa', '.2.'], pits: [{ color: 'a', shape: 'x', r: 0, c: 0, n: 2 }] }, '0rr');
    expect(evs[0].crates).toEqual([{ at: 4, hp: 1 }]);
    expect(evs[1].crates).toEqual([]);
    expect(st.cell[4]).toBe(-1);
  });
  it('얼음은 다른 구덩이가 닫힐 때마다 하나씩 녹고, 녹기 전에는 못 움직인다', () => {
    const spec: LevelSpec = { rows: ['.a.b'], pits: [{ color: 'a', shape: 'x', r: 0, c: 0, n: 1 }, { color: 'b', shape: 'x', r: 0, c: 2, n: 1, ice: 1 }] };
    expect(go(spec, '1r').blocked).toBe(true);
    const { st, evs } = go(spec, '0r1r');
    expect(evs[0].thawed).toEqual([1]);
    expect(st.solved).toBe(true);
  });
  it('문: 앞이 비면 나오고, 같은 색 구덩이가 덮고 있으면 바로 떨어진다', () => {
    const spec: LevelSpec = { rows: ['.a.', '...'], pits: [{ color: 'a', shape: 'x', r: 0, c: 0, n: 3 }, { color: 'b', shape: 'x', r: 1, c: 2, n: 1 }], gates: [{ side: 'u', r: 0, c: 1, q: 'aba' }] };
    const { st, evs } = go(spec, '0r');
    // 덮은 a 를 먹고 → 문의 a 도 바로 → b 는 못 떨어지고 기다린다
    expect(evs[0].ate.map(e => e.gate)).toEqual([undefined, 0]);
    expect(st.out[0]).toBe(1);
    const more = stepIn(st, 0, 'd')!;
    expect(more.came).toEqual([{ gate: 0, at: 1, color: 2 }]);
  });
  it('가시는 끌기 하나마다 바뀌고, 솟으면 못 들어가지만 이미 올라선 구덩이는 나올 수 있다', () => {
    const spec: LevelSpec = { rows: ['.^.', 'a..'], pits: [{ color: 'a', shape: 'x', r: 0, c: 0, n: 1 }, { color: 'z', shape: 'x', r: 1, c: 2, n: 0 }] };
    const st0 = parseLevel(spec);
    expect(spikeUp(st0, 1)).toBe(true);
    expect(canStep(st0, 0, 'r')).toBe(false);
    const { st } = go(spec, '1u0r');
    expect(st.pc[0]).toBe(1);
    expect(spikeUp(st, 1)).toBe(true);
    expect(canStep(st, 0, 'l')).toBe(true);
  });
});

describe('기록 · 검증', () => {
  it('글자 왕복, 이상한 글자는 거절', () => {
    expect(parseMoves('0rrd3lu')).toEqual([{ pit: 0, path: 'rrd' }, { pit: 3, path: 'lu' }]);
    expect(logOf(parseMoves('0rrdZlu')!)).toBe('0rrdZlu');
    for (const bad of ['', '0', 'rr', '0x', '0r ', '0r3']) expect(parseMoves(bad)).toBeNull();
  });
  it('verifyRun 거절 까닭', () => {
    const ok = solve(parseLevel(LEVELS[1]))!.log;
    const base = { stage: 2, log: ok, rules: BLS_RULES, levels: BLS_LEVELS };
    expect(verifyRun(2, base)).toMatchObject({ stage: 2, moves: LEVELS[1].par, fluffs: 10, pits: 2 });
    const bad = (stage: number, r: object, why: string) => expect(() => verifyRun(stage, { ...base, ...r }), why).toThrow(new VerifyError(why));
    bad(2, { rules: 0 }, 'old rules');
    bad(2, { levels: BLS_LEVELS + 1 }, 'new levels');
    bad(1, {}, 'wrong stage');
    bad(LEVELS.length + 1, { stage: LEVELS.length + 1 }, 'no level');
    bad(2, { log: '?' }, 'bad log');
    bad(2, { log: '9r' }, 'bad move');
    bad(2, { log: ok + '0u' }, 'after solved');
    bad(2, { log: ok.slice(0, -1) }, 'not solved');
  });
  it('applyMove 는 원래 상태를 바꾸지 않는다', () => {
    const st = parseLevel(LEVELS[0]), before = JSON.stringify(st);
    expect(applyMove(st, { pit: 0, path: 'r' })).not.toBeNull();
    expect(JSON.stringify(st)).toBe(before);
    expect(applyMove(st, { pit: 0, path: 'uu' })).toBeNull();
  });
});

describe('판', () => {
  const inGates = (l: LevelDef) => (l.gates ?? []).map(g => g.q).join('');
  it('번호 · 크기 · 색마다 솜뭉치 수 = 구덩이 숫자', () => {
    expect(LEVELS.length).toBe(200);
    LEVELS.forEach((l, i) => {
      expect(l.n).toBe(i + 1);
      const st = parseLevel(l);
      expect(st.board.w).toBeLessThanOrEqual(MAX_W);
      expect(st.board.h).toBeLessThanOrEqual(MAX_H);
      const want: Record<string, number> = {}, have: Record<string, number> = {};
      for (const p of l.pits) if (p.n) want[p.color] = (want[p.color] ?? 0) + p.n;
      for (const ch of l.rows.join('').replace(/[^a-h]/g, '') + inGates(l)) have[ch] = (have[ch] ?? 0) + 1;
      expect(have, `${l.n}판`).toEqual(want);
      // 문 앞은 처음에 차 있다 (엔진은 첫 움직임 뒤에야 문을 본다)
      for (const g of st.board.gates) expect(st.cell[g.at], `${l.n}판 문`).not.toBe(0);
    });
  });
  it('모든 판이 풀리고 기준 움직임이 기록과 맞는다', { timeout: 120_000 }, () => {
    for (const l of LEVELS) {
      const s = solve(parseLevel(l));
      expect(s, `${l.n}판`).toBeTruthy();
      expect(l.par, `${l.n}판`).toBeLessThanOrEqual(s!.moves.length);
      expect(replay(parseLevel(l), parseMoves(s!.log)!)?.solved).toBe(true);
    }
  });
  it('내보낸 판은 바뀌지 않는다 (지문)', () => {
    const fp = (from: number, to: number) => { let h = 2166136261; for (const ch of JSON.stringify(LEVELS.slice(from, to))) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return h; };
    expect(fp(0, 200)).toMatchInlineSnapshot(`700656806`);
  });
});
