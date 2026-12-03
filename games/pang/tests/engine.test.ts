import { describe, expect, it } from 'vitest';
import * as E from '../../../supabase/functions/_shared/pang/engine.ts';
import { LEVELS } from '../../../supabase/functions/_shared/pang/levels.ts';

const open8 = (kinds = ['fire', 'water', 'wind', 'leaf', 'heart']) => ({ map: Array(8).fill('........'), kinds, moves: 20, goals: [{ t: 'score', n: 1e9 }], stars: [1, 2] });
/** 판의 정령을 직접 정한다 (줄마다 한 글자 = 정령 첫 글자: f w i l h e b g d) */
const CODE: Record<string, string> = { f: 'fire', w: 'water', i: 'wind', l: 'leaf', h: 'heart', e: 'earth', b: 'bolt', g: 'light', d: 'dark' };
function setBoard(G: any, rows: string[]) {
  rows.forEach((row, r) => [...row].forEach((ch, c) => { if (G.cells[r][c].t) G.cells[r][c].t = { id: 1000 + r * 10 + c, k: CODE[ch], sp: null }; }));
}
const filler = ['fwiflwih', 'wiflwihf', 'iflwihfw', 'flwihfwi', 'lwihfwif', 'wihfwifl', 'ihfwiflw', 'hfwiflwi'];

describe('판 만들기', () => {
  it('처음 판에는 이미 맞춰진 줄이 없고, 둘 수 있는 수가 있다', () => {
    for (let s = 1; s <= 30; s++) {
      const G: any = E.createGame(open8(), s);
      expect(E.findGroups(G)).toEqual([]);
      expect(E.hasMoves(G)).toBe(true);
    }
  });
  it('같은 시드면 같은 판', () => {
    const a = E.createGame(open8(), 7), b = E.createGame(open8(), 7);
    expect(a.cells.map((r: any[]) => r.map((e) => e.t.k).join()).join()).toBe(b.cells.map((r: any[]) => r.map((e) => e.t.k).join()).join());
  });
  it('스테이지 200개(시즌1 1~100 · 시즌2 101~200) 모두 판을 만들 수 있고, 장애물 목표는 0이 아니다', () => {
    expect(LEVELS.length).toBe(200);
    LEVELS.forEach((L: any, i: number) => {
      expect(L.id).toBe(i + 1);
      const G: any = E.createGame(L, 3);
      expect(G.goals.length).toBeGreaterThan(0);
      for (const g of G.goals) expect(g.n).toBeGreaterThan(0);
      expect(L.moves).toBeGreaterThanOrEqual(10);
      expect(L.stars[1]).toBeGreaterThan(L.stars[0]);
      for (const k of L.kinds) expect(E.KINDS).toContain(k);
      for (const g of L.goals) if (g.t === 'collect') expect(L.kinds).toContain(g.k);
    });
  });
});

describe('매치와 특수 블록', () => {
  it('맞춰지지 않는 이동은 되돌리고 이동 수를 쓰지 않는다', () => {
    const G: any = E.createGame(open8(), 1);
    setBoard(G, filler);
    const before = G.moves;
    expect(E.swap(G, [0, 0], [0, 1]).ok).toBe(false);
    expect(G.moves).toBe(before);
  });
  it('4개를 맞추면 그 정령의 강화 정령이 생긴다', () => {
    const G: any = E.createGame(open8(), 1);
    setBoard(G, ['fffwliwh', ...filler.slice(1)]);
    G.cells[1][3].t.k = 'fire';
    expect(E.swap(G, [0, 3], [1, 3]).ok).toBe(true);
    const ev = E.stepClear(G)!;
    expect(ev.created).toEqual([expect.objectContaining({ k: 'fire', sp: 'line', r: 0, c: 3 })]);
  });
  it('불 강화 정령은 가로 한 줄을, 물은 세로 한 줄을 터뜨린다', () => {
    for (const [k, count] of [['fire', 8], ['water', 8]] as const) {
      const G: any = E.createGame(open8(), 2);
      setBoard(G, filler);
      G.cells[3][3].t.sp = 'line'; G.cells[3][3].t.k = k;
      G.forced = [[3, 3]];
      const ev = E.stepClear(G)!;
      expect(ev.cleared.length).toBe(count);
    }
  });
  it('정령왕 구슬과 바꾸면 그 종류가 모두 사라진다', () => {
    const G: any = E.createGame(open8(), 3);
    setBoard(G, filler);
    G.cells[4][4].t = { id: 9999, k: 'orb', sp: 'orb' };
    const k = G.cells[4][5].t.k;
    const n = G.cells.flat().filter((e: any) => e.t && e.t.k === k).length;
    expect(E.swap(G, [4, 4], [4, 5]).ok).toBe(true);
    const ev = E.stepClear(G)!;
    expect(ev.cleared.filter((c: any) => c.k === k).length).toBe(n);
  });
  it('마음 강화 정령은 이동 수를 1 돌려준다', () => {
    const G: any = E.createGame(open8(), 4);
    setBoard(G, filler);
    G.cells[2][2].t.sp = 'line'; G.cells[2][2].t.k = 'heart';
    G.forced = [[2, 2]];
    const before = G.moves;
    E.stepClear(G);
    expect(G.moves).toBe(before + 1);
  });
  it('땅 강화 정령은 판의 상자를 모두 한 번씩 때린다', () => {
    const L = { ...open8(['fire', 'water', 'wind', 'leaf', 'earth']), map: ['b......b', '........', '........', '........', '........', '........', '........', 'B......B'], goals: [{ t: 'box' }] };
    const G: any = E.createGame(L, 5);
    const r = G.cells.findIndex((row: any[]) => row.some((e) => e.t));
    const c = G.cells[3].findIndex((e: any) => e.t);
    G.cells[3][c].t.sp = 'line'; G.cells[3][c].t.k = 'earth';
    G.forced = [[3, c]];
    E.stepClear(G);
    expect(G.cells[0][0].box).toBe(0);
    expect(G.cells[7][0].box).toBe(1);
    expect(G.goals[0].left).toBe(6 - 4);
    void r;
  });
  it('터진 뒤에는 빈 칸 없이 채워진다 (상자·덩굴·구멍은 그대로)', () => {
    const L = { ...open8(), map: ['x......x', '...b....', '..v.....', '........', '....1...', '........', '........', '........'] };
    const G: any = E.createGame(L, 6);
    for (let i = 0; i < 15; i++) {
      const m = E.botMove(G, 0);
      if (!m) break;
      E.swap(G, m[0], m[1]);
      E.resolveAll(G);
      for (const row of G.cells) for (const e of row) {
        if (e.hole) expect(e.t).toBeNull();
        else if (e.box) expect(e.t).toBeNull();
        else expect(e.t).not.toBeNull();
      }
    }
  });
});

describe('스테이지 진행', () => {
  it('자동 플레이가 1장 스테이지를 대부분 깬다', () => {
    let wins = 0;
    for (let s = 0; s < 10; s++) if (E.playBot(LEVELS[1], 100 + s).won) wins++;
    expect(wins).toBeGreaterThanOrEqual(7);
  });
  it('목표를 끝내면 보너스 타임 → 남은 이동이 0이 되고 끝난다', () => {
    const r = E.playBot(LEVELS[4], 11);
    expect(r.won).toBe(true);
    expect(r.score).toBeGreaterThan(r.preBonus);
  });
});

// ---------- 시즌2 장애물 ----------
const S1_CH = /[12bBvV]/;
describe('시즌2 (101~200판)', () => {
  it('시한 정령 수는 이동 수보다 확실히 작다 (같거나 크면 터질 일이 없다)', () => {
    for (const L of LEVELS as any[]) if (L.bombTimer) expect(L.bombTimer, `${L.id}판`).toBeLessThanOrEqual(L.moves - 2);
  });
  it('시즌2 판에는 얼음·상자·덩굴이 없고, 새 장애물 목표만 (구멍은 쓴다)', () => {
    for (const L of LEVELS.slice(100) as any[]) {
      expect(L.map.join('')).not.toMatch(S1_CH);
      for (const g of L.goals) expect(['nut', 'lock', 'fog', 'paint', 'bomb', 'collect', 'score']).toContain(g.t);
      expect(L.chapter).toBeGreaterThanOrEqual(10);
      expect(L.moves).toBeLessThanOrEqual(60);
    }
  });
  it('11~16장은 장마다 새 장애물 하나씩 처음 나온다 (101 열매 · 111 자물쇠 · 121 안개 · 131 빛 바닥 · 141 시한 정령 · 151 정령 문)', () => {
    const first = (f: (L: any) => boolean) => (LEVELS as any[]).find(f)?.id;
    expect(first(L => L.goals.some((g: any) => g.t === 'nut'))).toBe(101);
    expect(first(L => L.goals.some((g: any) => g.t === 'lock'))).toBe(111);
    expect(first(L => L.goals.some((g: any) => g.t === 'fog'))).toBe(121);
    expect(first(L => L.goals.some((g: any) => g.t === 'paint'))).toBe(131);
    expect(first(L => L.goals.some((g: any) => g.t === 'bomb'))).toBe(141);
    expect(first(L => (L.portals || []).length > 0)).toBe(151);
  });

  it('열매: 맞출 수 없고, 길의 맨 아래 칸에 닿으면 모인다', () => {
    const L = { ...open8(), map: ['n.......', ...Array(7).fill('........')], goals: [{ t: 'nut', n: 1 }] };
    const G: any = E.createGame(L, 1);
    expect(G.cells[0][0].t.k).toBe(E.NUT);
    expect(E.findGroups(G)).toEqual([]);
    // 맨 아래로 옮겨 두면 다음 정리 때 모인다
    G.cells[7][0].t = G.cells[0][0].t; G.cells[0][0].t = { id: 5000, k: 'fire', sp: null };
    const ev = E.stepClear(G)!;
    expect(ev.nuts.length).toBe(1);
    expect(G.goals[0].left).toBe(0);
    expect(E.settle(G)).toBe('win');
  });
  it('열매는 강화 효과에 맞아도 사라지지 않는다', () => {
    const L = { ...open8(), map: ['........', '....n...', ...Array(6).fill('........')], goals: [{ t: 'nut', n: 1 }] };
    const G: any = E.createGame(L, 2);
    setBoard(G, filler);
    G.cells[1][4].t = { id: 7000, k: E.NUT, sp: null };
    G.cells[1][1].t.sp = 'line'; G.cells[1][1].t.k = 'fire';
    G.forced = [[1, 1]];
    const ev = E.stepClear(G)!;
    expect(ev.cleared.some((c: any) => c.id === 7000)).toBe(false);
    expect(G.cells[1][4].t.id).toBe(7000);
  });
  it('색 자물쇠: 옆에서 같은 색이 터지면 풀리고, 다른 색은 못 푼다', () => {
    const L = { ...open8(), map: ['........', '..F.W...', ...Array(6).fill('........')], goals: [{ t: 'lock' }] };
    const G: any = E.createGame(L, 3);
    expect(G.goals[0].n).toBe(2);
    expect(G.cells[1][2].t).toBeNull();
    setBoard(G, ['fffwliwh', ...filler.slice(1)]);
    G.cells[0][3].t.k = 'water'; // 0줄: f f f w … → 불 3개가 터진다 (2,1 칸 위 · 1,2 의 위)
    G.forced = [];
    const ev = E.stepClear(G)!;
    expect(ev.locks.map((l: any) => l[2])).toEqual(['fire']);
    expect(G.cells[1][2].lock).toBeNull();
    expect(G.cells[1][4].lock).toBe('water');
    expect(G.goals[0].left).toBe(1);
  });
  it('색 자물쇠는 강화 효과에 맞으면 색과 상관없이 풀린다', () => {
    const L = { ...open8(), map: ['........', '..F.W...', ...Array(6).fill('........')], goals: [{ t: 'lock' }] };
    const G: any = E.createGame(L, 4);
    setBoard(G, filler);
    G.cells[1][0].t.sp = 'line'; G.cells[1][0].t.k = 'fire';
    G.forced = [[1, 0]];
    E.stepClear(G);
    expect(G.goals[0].left).toBe(0);
  });
  it('어둠 안개: 안개 위 정령이 터지면 걷히고, 한 수 동안 하나도 못 걷으면 옆으로 하나 번진다', () => {
    const L = { ...open8(), map: ['........', '........', '........', '........', '........', '........', '........', 'f.......'], goals: [{ t: 'fog' }] };
    const G: any = E.createGame(L, 5);
    // 안개와 먼 곳에서 한 수
    const m = E.botMove(G, 0);
    G.turnDone = false; G.fogHit = false;
    expect(G.goals[0].left).toBe(1);
    E.settle(G);
    expect(G.goals[0].left).toBe(2);
    expect(G.fogSpread).not.toBeNull();
    void m;
    // 안개 위 정령을 터뜨리면 걷힌다
    G.forced = [[7, 0]];
    const ev = E.stepClear(G)!;
    expect(ev.fogs).toEqual([[7, 0]]);
    expect(G.goals[0].left).toBe(1);
    expect(G.fogHit).toBe(true);
  });
  it('빛 바닥: 칠해진 칸이 낀 매치는 그 매치 칸을 모두 칠한다', () => {
    const L = { ...open8(), map: ['p.......', ...Array(7).fill('........')], goals: [{ t: 'paint' }] };
    const G: any = E.createGame(L, 6);
    expect(G.goals[0].n).toBe(63);
    setBoard(G, ['fffwliwh', ...filler.slice(1)]);
    const ev = E.stepClear(G)!;
    expect(ev.painted.length).toBe(2);
    expect(G.goals[0].left).toBe(61);
    // 칠해지지 않은 칸끼리 매치는 칠하지 않는다
    const G2: any = E.createGame(L, 6);
    setBoard(G2, ['wfffliwh', ...filler.slice(1)]);
    G2.cells[0][0].t.k = 'water';
    expect(E.stepClear(G2)!.painted.length).toBe(0);
  });
  it('빛 바닥 목표는 색 자물쇠 칸도 처음부터 센다 (풀려도 목표가 늘지 않는다)', () => {
    const L = { ...open8(), map: ['p.......', '..F.....', ...Array(6).fill('........')], goals: [{ t: 'paint' }, { t: 'lock' }] };
    const G: any = E.createGame(L, 9);
    expect(G.goals[0].n).toBe(63);
    G.cells[1][0].t.sp = 'line'; G.cells[1][0].t.k = 'fire';
    G.forced = [[1, 0]];
    E.stepClear(G);
    expect(G.goals[1].left).toBe(0);
    expect(G.goals[0].left).toBeLessThanOrEqual(63);
  });
  it('땅 강화는 색 자물쇠를 모두 풀고 어둠 안개를 모두 걷는다', () => {
    const L = { ...open8(['fire', 'water', 'wind', 'leaf', 'earth']), map: ['W......f', ...Array(6).fill('........'), 'f......H'], goals: [{ t: 'lock' }, { t: 'fog' }] };
    const G: any = E.createGame(L, 10);
    G.cells[3][3].t.sp = 'line'; G.cells[3][3].t.k = 'earth';
    G.forced = [[3, 3]];
    E.stepClear(G);
    expect(G.goals.map((g: any) => g.left)).toEqual([0, 0]);
  });
  it('위에서 새로 떨어진 시한 정령은 그 수에는 숫자가 줄지 않는다', () => {
    const L = { ...open8(), goals: [{ t: 'bomb', n: 3 }], bombTimer: 5, bombCap: 3 };
    const G: any = E.createGame(L, 11);
    G.cells[0][0].t.bomb = 5; G.cells[0][0].t.fresh = true;
    G.turnDone = false; E.settle(G);
    expect(G.cells[0][0].t.bomb).toBe(5);
    G.turnDone = false; E.settle(G);
    expect(G.cells[0][0].t.bomb).toBe(4);
  });
  it('시한 정령: 한 수마다 1씩 줄고 0이 되면 실패, 터뜨리면 목표가 준다', () => {
    const L = { ...open8(), map: ['........', '........', '...m....', ...Array(5).fill('........')], goals: [{ t: 'bomb', n: 1 }], bombTimer: 2 };
    const G: any = E.createGame(L, 7);
    expect(G.cells[2][3].t.bomb).toBe(2);
    G.turnDone = false; expect(E.settle(G)).not.toBe('lose');
    expect(G.cells[2][3].t.bomb).toBe(1);
    G.turnDone = false; expect(E.settle(G)).toBe('lose');
    expect(G.loseWhy).toBe('bomb');
    const H: any = E.createGame(L, 7);
    H.forced = [[2, 3]];
    const ev = E.stepClear(H)!;
    expect(ev.bombs.length).toBe(1);
    expect(H.goals[0].left).toBe(0);
  });
  it('정령 문: a 줄 맨 아래로 떨어진 정령이 b 줄 맨 위로 나오고, b 줄은 위에서 새로 채우지 않는다', () => {
    const L = { ...open8(), portals: [[0, 7]] };
    const G: any = E.createGame(L, 8);
    expect(G.lanes.length).toBe(7);
    const below = G.cells[7][0].t.id;   // 0줄 맨 아래 정령
    // 7줄 아래 세 칸을 비우면 0줄 아래 세 정령이 7줄 위로 넘어간다
    G.cells[5][7].t = null; G.cells[6][7].t = null; G.cells[7][7].t = null;
    E.gravity(G);
    expect(G.cells[2][7].t.id).toBe(below);   // 0줄 맨 아래 셋(5·6·7줄)이 7줄 0·1·2 칸으로
    expect(G.teleports).toContain(below);
    for (const row of G.cells) for (const e of row) expect(e.t).not.toBeNull();
  });
  it('시즌1 판은 시즌2 규칙이 더해져도 그대로 (자동 플레이 결과가 같은지는 calibrate 때 본다)', () => {
    for (const L of LEVELS.slice(0, 100) as any[]) expect(L.map.join('')).not.toMatch(/[nmfpFWNTLEGDH]/);
  });
});
