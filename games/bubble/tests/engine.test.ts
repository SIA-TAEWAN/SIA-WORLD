import { describe, expect, it } from 'vitest';
import { botInput, newBotMemo } from '../src/bot.ts';
import {
  ALL_LETTERS, BODY, BUBBLE, CHARACTERS, H, INPUT, LETTERS, LIVES, MAX_LIVES, ROUNDS, ROUND_COUNT, SCORE, TILE, TIMES, LogWriter, START_CHAR,
  checkRound, createGame, decodeLog, encodeLog, hashState, jumpToRound, replay, replayChunk, resultOf, step,
  type Bubble, type GameState,
} from '../src/rules.ts';

const T = TILE;
const solo = (seed = 7, region = 1) => createGame({ seed, startRegion: region, players: [{ character: START_CHAR }] });
const duo = (seed = 7, region = 1) => createGame({ seed, startRegion: region, players: [{ character: 'rat' }, { character: 'ox' }] });
/** 시작 연출을 건너뛰고 바로 놀기 */
const play = (s: GameState) => { s.phase = 'play'; s.phaseT = 0; for (const p of s.players) p.invuln = 0; return s; };
const run = (s: GameState, n: number, inp: number[] = [0, 0]) => { for (let i = 0; i < n; i++) step(s, inp); return s; };
const bubble = (s: GameState, kind: Bubble['kind'], x: number, y: number, extra: Partial<Bubble> = {}): Bubble => {
  const b: Bubble = { id: s.nextId++, kind, x, y, phase: 'float', vx: 0, shotT: 0, age: 0, owner: 0, enemy: kind === 'trap' ? 'wisp' : null, letter: 0, ...extra };
  s.bubbles.push(b);
  return b;
};
/** 봇으로 n 틱 (기록도 같이) */
function botRun(s: GameState, ticks: number, log?: LogWriter) {
  const memos = s.players.map(() => newBotMemo());
  for (let i = 0; i < ticks && s.phase !== 'over' && s.phase !== 'ending'; i++) {
    const inp = s.players.map((_, p) => botInput(s, p, memos[p]));
    log?.push(inp);
    step(s, inp);
  }
  return s;
}

describe('라운드 데이터', () => {
  it('96라운드, 지역마다 8번째가 대장전, 모두 검사 통과', () => {
    expect(ROUNDS.length).toBe(ROUND_COUNT);
    ROUNDS.forEach((d, i) => {
      expect(d.n).toBe(i + 1);
      expect(d.region).toBe(Math.ceil((i + 1) / 8));
      expect(d.boss).toBe((i + 1) % 8 === 0);
      expect(checkRound(d)).toEqual([]);
      if (d.boss) expect(d.enemies).toEqual([]);
    });
  });
  it('지역이 커질수록 요괴 수 · 속도가 늘고 종류는 PRD 표대로 나온다', () => {
    const first: Record<string, number> = {};
    for (const d of ROUNDS) for (const e of d.enemies) first[e.type] ??= d.region;
    expect(first).toEqual({ wisp: 1, rock: 2, ghost: 3, spring: 4, wing: 5, fire: 6, bottle: 8, laser: 10 });
    const avg = (r: number) => ROUNDS.filter((d) => d.region === r && !d.boss).reduce((a, d) => a + d.enemies.length, 0) / 7;
    expect(avg(12)).toBeGreaterThan(avg(1));
    expect(ROUNDS[95].speed).toBeGreaterThan(ROUNDS[0].speed);
  });
});

describe('결정성 · 기록', () => {
  it('같은 시드 · 같은 입력 → 같은 상태 지문, JSON 으로 저장했다 이어도 같다', () => {
    const a = botRun(solo(11), 4000);
    const b = botRun(solo(11), 4000);
    expect(hashState(a)).toBe(hashState(b));
    const log = new LogWriter();
    const full = botRun(solo(12), 5000, log);
    const text = log.toString();
    // 조각으로 나눠 JSON 을 거쳐 이어 돌리기
    const parts = decodeLog(text, 1, { ticks: 1e9, chars: 1e9 }).runs;
    const half = Math.floor(parts.length / 2);
    const enc = (rs: [number, number][]) => rs.map(([v, n]) => `${v.toString(36)}:${n.toString(36)}`).join(',');
    let s = solo(12);
    replayChunk(s, enc(parts.slice(0, half)));
    s = JSON.parse(JSON.stringify(s));
    replayChunk(s, enc(parts.slice(half)));
    s.events = full.events;
    expect(hashState(s)).toBe(hashState(full));
    expect(replay(12, 1, [START_CHAR], text)).toEqual(resultOf(full));
  });
  it('기록 모양: 바뀔 때만 · 36진수, 이상한 기록은 거절', () => {
    expect(encodeLog([0, 0, 0, 5, 5, 0])).toBe('0:3,5:2,0:1');
    expect(decodeLog('0:3,5:2', 1).ticks).toBe(5);
    expect(decodeLog('', 1).ticks).toBe(0);
    for (const bad of ['0:0', 'x', '0:3,', '10:1', '0:3;1:1', 5, null]) expect(() => decodeLog(bad, 1), String(bad)).toThrow('bad log');
    expect(decodeLog('73:1', 2).runs).toEqual([[255, 1]]);
    expect(() => decodeLog('g:1', 1)).toThrow('bad log');
    expect(() => decodeLog('0:zz', 1, { ticks: 100, chars: 100 })).toThrow('bad log');
    expect(() => decodeLog('0:1,0:1', 1, { ticks: 100, chars: 5 })).toThrow('bad log');
  });
  it('입력은 쓰는 비트만 본다 (1P 4비트 + 2P 4비트)', () => {
    const w = new LogWriter();
    w.push([INPUT.FIRE | 64, INPUT.LEFT]);
    expect(w.toString()).toBe(`${(INPUT.FIRE | (INPUT.LEFT << 4)).toString(36)}:1`);
  });
});

describe('움직임', () => {
  it('바닥 구멍으로 떨어지면 위에서 나온다', () => {
    const s = play(solo());
    const p = s.players[0];
    p.x = 15 * T; p.y = 23 * T; p.grounded = false; p.vy = 40;
    s.enemies = [];
    s.bubbles = [];
    bubble(s, 'trap', 3 * T, 3 * T, { age: -100000 }); // 라운드가 끝나지 않게
    let wrapped = false;
    for (let i = 0; i < 40; i++) { const y = p.y; step(s, [0]); if (p.y < y - H / 2) wrapped = true; }
    expect(wrapped).toBe(true);
  });
  it('점프 높이는 일정하고 (약 5.7칸) 4줄 위 발판에 올라선다', () => {
    const s = play(solo());
    s.enemies = [];
    bubble(s, 'trap', 3 * T, 3 * T, { age: -100000 });
    const p = s.players[0];
    const y0 = p.y;
    step(s, [INPUT.JUMP]);
    let top = p.y;
    for (let i = 0; i < 30; i++) { step(s, [0]); top = Math.min(top, p.y); }
    expect(y0 - top).toBeGreaterThan(5 * T);
    expect(y0 - top).toBeLessThan(6 * T);
  });
  it('거품 위에서 점프를 누른 채 내려오면 튕겨 오르고, 누르지 않으면 터진다', () => {
    const s = play(solo());
    s.enemies = [];
    const p = s.players[0];
    p.x = 10 * T; p.y = 10 * T; p.grounded = false; p.vy = 20;
    const b = bubble(s, 'empty', 10 * T, 10 * T + BODY - 100);
    bubble(s, 'trap', 25 * T, 3 * T, { age: -100000 });
    step(s, [INPUT.JUMP]);
    expect(s.bubbles).toContain(b);
    expect(p.vy).toBeLessThan(0);
    const s2 = play(solo());
    s2.enemies = [];
    const p2 = s2.players[0];
    p2.x = 10 * T; p2.y = 10 * T; p2.grounded = false; p2.vy = 20;
    bubble(s2, 'empty', 10 * T, 10 * T + BODY - 100);
    bubble(s2, 'trap', 25 * T, 3 * T, { age: -100000 });
    step(s2, [0]);
    expect(s2.bubbles.filter((o) => o.kind === 'empty')).toHaveLength(0);
    expect(p2.score).toBe(SCORE.emptyPop);
  });
});

describe('가두기 · 터뜨리기', () => {
  it('쏜 거품이 요괴를 가두고, 8초 뒤 화나서 나온다', () => {
    const s = play(solo());
    const p = s.players[0];
    s.enemies = [s.enemies[0]];
    const e = s.enemies[0];
    e.x = p.x + 3 * T; e.y = p.y; e.grounded = true;
    p.dir = 1;
    step(s, [INPUT.FIRE]);
    run(s, 6);
    expect(s.enemies).toHaveLength(0);
    const trap = s.bubbles.find((b) => b.kind === 'trap')!;
    expect(trap.enemy).toBe('wisp');
    // 사람을 치워 두고 기다린다
    p.x = 26 * T; p.y = 23 * T;
    s.players[0].invuln = 10000;
    run(s, BUBBLE.trapLife);
    expect(s.bubbles.some((b) => b.kind === 'trap')).toBe(false);
    expect(s.enemies).toHaveLength(1);
    expect(s.enemies[0].angry).toBe(true);
  });
  it('붙은 거품은 같이 터지고 요괴 수에 따라 점수 (3마리 = 4,000 + 빈 거품 10씩), 간식 값도 연쇄만큼', () => {
    const s = play(solo());
    s.enemies = [];
    const p = s.players[0];
    p.x = 10 * T; p.y = 10 * T; p.grounded = false; p.vy = 0;
    bubble(s, 'empty', 10 * T, 10 * T);
    bubble(s, 'trap', 12 * T, 10 * T);
    bubble(s, 'trap', 14 * T, 10 * T);
    bubble(s, 'empty', 16 * T, 10 * T);
    bubble(s, 'trap', 18 * T, 10 * T);
    bubble(s, 'trap', 26 * T, 3 * T, { age: -100000 }); // 떨어져 있어 안 터짐
    step(s, [0]);
    const pop = s.events.find((e) => e.t === 'pop');
    expect(pop).toEqual({ t: 'pop', p: 0, bubbles: 5, enemies: 3, score: 2 * 10 + 4000 });
    expect(p.score).toBe(4020);
    expect(s.items.filter((i) => i.kind === 'food').map((i) => i.value)).toEqual([2000, 2000, 2000]);
    // 3마리 이상이면 글자 거품이 나온다
    expect(s.bubbles.some((b) => b.kind === 'letter')).toBe(true);
  });
  it('연쇄 점수표: 1~7마리', () => {
    for (const [n, want] of [[1, 1000], [2, 2000], [4, 8000], [7, 64000], [9, 64000]] as const) {
      const s = play(solo());
      s.enemies = [];
      const p = s.players[0];
      p.x = 2 * T; p.y = 10 * T; p.grounded = false;
      bubble(s, 'empty', 2 * T, 10 * T);
      for (let i = 0; i < n; i++) bubble(s, 'trap', (4 + i * 2) * T, 10 * T);
      step(s, [0]);
      expect(p.score, `${n}마리`).toBe(want + 10);
    }
  });
  it('요괴를 다 없애면 간식 시간 뒤 다음 라운드', () => {
    const s = play(solo());
    s.enemies = [];
    step(s, [0]);
    expect(s.phase).toBe('clear');
    run(s, TIMES.clear);
    expect(s.round).toBe(2);
    expect(s.phase).toBe('intro');
  });
});

describe('서둘러 · 저승사자', () => {
  it('60초 뒤 서둘러 (요괴 화남), 3초 뒤 저승사자가 쫓아오고 거품에 안 갇힌다', () => {
    const s = play(solo());
    s.hurryT = TIMES.hurry - 1;
    s.players[0].invuln = 100000;
    step(s, [0]);
    expect(s.events.some((e) => e.t === 'hurry')).toBe(true);
    expect(s.enemies.every((e) => e.angry)).toBe(true);
    run(s, TIMES.reaperDelay);
    const r = s.enemies.find((e) => e.type === 'reaper')!;
    expect(r).toBeTruthy();
    const p = s.players[0];
    const d0 = Math.abs(r.x - p.x) + Math.abs(r.y - p.y);
    run(s, 30);
    expect(Math.abs(r.x - p.x) + Math.abs(r.y - p.y)).toBeLessThan(d0);
    // 거품을 맞아도 그대로
    s.enemies = [r];
    bubble(s, 'trap', 26 * T, 3 * T, { age: -100000 }); // 라운드가 끝나지 않게
    r.x = p.x + 2 * T; r.y = p.y;
    p.dir = 1;
    p.prev = 0;
    step(s, [INPUT.FIRE]);
    run(s, 3);
    expect(s.enemies.some((e) => e.type === 'reaper')).toBe(true);
    expect(s.bubbles.some((b) => b.enemy === 'reaper')).toBe(false);
  });
  it('쓰러지면 저승사자는 물러가고 서둘러 시간은 처음부터', () => {
    const s = play(solo());
    s.hurryT = TIMES.hurry + TIMES.reaperDelay - 1;
    step(s, [0]);
    const r = s.enemies.find((e) => e.type === 'reaper')!;
    const p = s.players[0];
    r.x = p.x; r.y = p.y;
    p.invuln = 0;
    step(s, [0]);
    expect(p.mode).toBe('dead');
    expect(s.enemies.some((e) => e.type === 'reaper')).toBe(false);
    expect(s.hurryT).toBeLessThan(5);
  });
});

describe('목숨', () => {
  it(`시작 목숨 ${LIVES}개, 닿으면 하나 잃고 다시 나온다, 다 잃으면 게임오버 (1인)`, () => {
    const s = play(solo());
    const p = s.players[0];
    expect(p.lives).toBe(2);
    const touch = () => { const e = s.enemies[0]; e.x = p.x; e.y = p.y; step(s, [0]); };
    touch();
    expect(p.mode).toBe('dead');
    expect(p.lives).toBe(1);
    run(s, TIMES.dead);
    expect(p.mode).toBe('play');
    expect(p.invuln).toBeGreaterThan(0);
    p.invuln = 0;
    touch();
    expect(p.lives).toBe(0);
    run(s, TIMES.dead);
    expect(p.mode).toBe('out');
    expect(s.phase).toBe('over');
    expect(resultOf(s).over).toBe(true);
  });
  it('2인: 한 사람이 다 잃으면 지켜보고 (목숨을 나눠 주지 않음), 둘 다 잃어야 게임오버', () => {
    const s = play(duo());
    const [a, b] = s.players;
    a.lives = 1;
    const e = s.enemies[0];
    e.x = a.x; e.y = a.y;
    step(s, [0, 0]);
    run(s, TIMES.dead, [0, 0]);
    expect(a.mode).toBe('out');
    expect(b.lives).toBe(LIVES);
    expect(s.phase).not.toBe('over');
    // 다음 라운드에도 a 는 그대로 out
    s.enemies = [];
    run(s, TIMES.clear + 2, [0, 0]);
    expect(s.round).toBe(2);
    expect(a.mode).toBe('out');
    b.lives = 1;
    play(s);
    const e2 = s.enemies[0];
    e2.x = b.x; e2.y = b.y;
    run(s, TIMES.dead + 2, [0, 0]);
    expect(s.phase).toBe('over');
  });
  it('30만 · 60만 점에 목숨 +1', () => {
    const s = play(solo());
    s.enemies = [];
    const p = s.players[0];
    p.score = SCORE.extend[0] - 5;
    p.x = 10 * T; p.y = 10 * T; p.grounded = false;
    bubble(s, 'empty', 10 * T, 10 * T);
    bubble(s, 'trap', 26 * T, 3 * T, { age: -100000 });
    step(s, [0]);
    expect(p.lives).toBe(LIVES + 1);
    expect(s.events.some((e) => e.t === 'extend')).toBe(true);
  });
  it('글자 거품 H · A · P · P · Y 다섯 개 → 목숨 +1, 다음 라운드로 바로', () => {
    expect(LETTERS).toEqual(['H', 'A', 'P', 'P', 'Y']);
    expect(ALL_LETTERS).toBe(0b11111);
    const s = play(solo());
    const p = s.players[0];
    p.letters = 0b01111;
    p.x = 10 * T; p.y = 10 * T; p.grounded = false;
    bubble(s, 'letter', 10 * T, 10 * T, { letter: 4 });
    step(s, [0]);
    expect(p.lives).toBe(LIVES + 1);
    expect(p.letters).toBe(0);
    expect(s.events.map((e) => e.t)).toEqual(expect.arrayContaining(['letter', 'extend', 'skip']));
    expect(s.phase).toBe('clear');
    run(s, 60);
    expect(s.round).toBe(2);
  });
  it('두 P 는 따로 모아야 한다: 같은 P 를 두 번 먹어도 완성이 아니다', () => {
    const s = play(solo());
    const p = s.players[0];
    p.letters = 0b10111; // H A P(첫째) Y — 둘째 P(3) 가 없다
    p.x = 10 * T; p.y = 10 * T; p.grounded = false;
    bubble(s, 'letter', 10 * T, 10 * T, { letter: 2 });
    step(s, [0]);
    expect(p.letters).toBe(0b10111);
    expect(p.lives).toBe(LIVES);
    expect(s.events.some((e) => e.t === 'extend')).toBe(false);
    expect(s.phase).toBe('play');
    bubble(s, 'letter', p.x, p.y, { letter: 3 });
    step(s, [0]);
    expect(p.letters).toBe(0);
    expect(p.lives).toBe(LIVES + 1);
  });
  it('목숨이 가득일 때 다섯 글자: 목숨은 그대로, extend 사건과 건너뛰기는 그대로', () => {
    const s = play(solo());
    const p = s.players[0];
    p.lives = MAX_LIVES;
    p.letters = 0b11110;
    p.x = 10 * T; p.y = 10 * T; p.grounded = false;
    bubble(s, 'letter', 10 * T, 10 * T, { letter: 0 });
    step(s, [0]);
    expect(p.lives).toBe(MAX_LIVES);
    expect(s.events.some((e) => e.t === 'extend')).toBe(true);
    expect(s.phase).toBe('clear');
  });
  it('글자 거품의 글자는 다섯 칸 (0~4) 이 모두 나온다', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 60 && seen.size < 5; seed++) {
      const s = play(solo(seed));
      s.enemies = [];
      const p = s.players[0];
      p.x = 10 * T; p.y = 10 * T; p.grounded = false; p.vy = 0;
      bubble(s, 'trap', 10 * T, 10 * T);
      bubble(s, 'trap', 12 * T, 10 * T);
      bubble(s, 'trap', 14 * T, 10 * T);
      step(s, [0]);
      for (const b of s.bubbles) if (b.kind === 'letter') { expect(b.letter).toBeGreaterThanOrEqual(0); expect(b.letter).toBeLessThan(5); seen.add(b.letter); }
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('특수 거품 · 아이템', () => {
  it('번개 거품: 터뜨린 사람 반대쪽으로 날아가 요괴를 없앤다', () => {
    const s = play(solo());
    const p = s.players[0];
    p.x = 15 * T; p.y = 10 * T; p.dir = 1; p.grounded = false; p.invuln = 1000;
    s.enemies = [s.enemies[0]];
    const e = s.enemies[0];
    e.type = 'ghost'; e.x = 6 * T; e.y = 10 * T;
    bubble(s, 'thunder', 15 * T, 10 * T);
    bubble(s, 'trap', 26 * T, 3 * T, { age: -100000 });
    step(s, [0]);
    expect(s.bolts[0].vx).toBeLessThan(0);
    run(s, 40);
    expect(s.enemies).toHaveLength(0);
    expect(p.score).toBe(1000);
  });
  it('물 거품: 물이 흘러 요괴를 쓸어 가고 사람도 휩쓸린다', () => {
    const s = play(solo());
    const p = s.players[0];
    p.x = 6 * T; p.y = 10 * T; p.dir = 1; p.grounded = false; p.invuln = 1000;
    s.enemies = [];
    bubble(s, 'water', 6 * T, 10 * T);
    bubble(s, 'trap', 26 * T, 3 * T, { age: -100000 });
    step(s, [0]);
    expect(s.waters).toHaveLength(1);
    step(s, [0]);
    expect(p.carried).toBe(s.waters[0].id);
  });
  it('우산은 대장전 라운드를 넘어 건너뛰지 않는다', () => {
    const s = solo();
    jumpToRound(s, 6);
    play(s);
    const p = s.players[0];
    s.items.push({ id: 999, kind: 'umbrella', x: p.x, y: p.y, vx: 0, vy: 0, grounded: true, value: 7, ttl: 100 });
    step(s, [0]);
    expect(s.next).toBe(8);
    run(s, 60);
    expect(s.round).toBe(8);
  });
  it('조건을 채우면 아이템이 나온다 (쏜 거품 35개 → 사거리 사탕)', () => {
    const s = play(solo());
    s.players[0].fired = 35;
    step(s, [0]);
    expect(s.items.some((i) => i.kind === 'candyRange')).toBe(true);
  });
  it('능력 아이템은 한 라운드에 하나만 (조건을 여럿 채워도) — 남은 조건은 다음 라운드에 나온다', () => {
    const power = (s: GameState) => s.items.filter((i) => i.kind !== 'food').map((i) => i.kind);
    const s = play(duo());
    const [a, b] = s.players;
    a.fired = 35; a.jumps = 35; a.pops = 35;
    b.fired = 35; b.walkT = 1800;
    step(s, [0, 0]);
    expect(power(s)).toEqual(['candyRange']);
    run(s, 30);
    expect(power(s)).toEqual(['candyRange']);
    // 막힌 조건의 수는 그대로 남는다
    expect(a.jumps).toBeGreaterThanOrEqual(35);
    expect(a.pops).toBeGreaterThanOrEqual(35);
    expect(b.fired).toBeGreaterThanOrEqual(35);
    // 다음 라운드: 또 하나만
    jumpToRound(s, 2);
    play(s);
    step(s, [0, 0]);
    expect(power(s)).toHaveLength(1);
    expect(['candySpeed', 'candyRate', 'candyRange', 'shoes']).toContain(power(s)[0]);
    // 간식은 이 제한과 따로
    expect(s.roundItems.filter((k) => k !== 'food')).toHaveLength(1);
  });
});

describe('대장전 · 엔딩', () => {
  it('대장은 거품에 맞아 체력이 줄고, 쓰러뜨리면 50,000점 · 지역 클리어 → 다음 지역', () => {
    const s = solo();
    jumpToRound(s, 8);
    play(s);
    const bo = s.boss!;
    expect(bo.hp).toBe(24);
    const p = s.players[0];
    p.invuln = 100000;
    bo.vx = 0; bo.vy = 0; bo.cd = 100000;
    s.bubbles.push({ id: 900, kind: 'empty', x: bo.x - T, y: bo.y, phase: 'shot', vx: 112, shotT: 10, age: 0, owner: 0, enemy: null, letter: 0 });
    step(s, [0]);
    expect(bo.hp).toBe(23);
    bo.hp = 1;
    s.bubbles.push({ id: 901, kind: 'empty', x: bo.x - T, y: bo.y, phase: 'shot', vx: 112, shotT: 10, age: 0, owner: 0, enemy: null, letter: 0 });
    step(s, [0]);
    expect(s.events.some((e) => e.t === 'bossDown')).toBe(true);
    expect(p.score).toBe(SCORE.boss);
    run(s, 125);
    expect(s.phase).toBe('clear');
    expect(s.regionsCleared).toEqual([1]);
    run(s, TIMES.clear);
    expect(s.round).toBe(9);
  });
  it('96라운드: 혼자 깨면 보통 엔딩, 둘이 함께 깨면 진짜 엔딩', () => {
    for (const [s, want] of [[solo(3, 12), 'normal'], [duo(3, 12), 'true']] as const) {
      jumpToRound(s, 96);
      play(s);
      expect(s.boss!.maxHp).toBe(100);
      for (const p of s.players) p.invuln = 100000;
      s.boss!.hp = 1;
      s.boss!.cd = 100000;
      s.bubbles.push({ id: 900, kind: 'empty', x: s.boss!.x, y: s.boss!.y, phase: 'shot', vx: 0, shotT: 10, age: 0, owner: 0, enemy: null, letter: 0 });
      run(s, 125 + TIMES.clear + 5, [0, 0]);
      expect(s.phase).toBe('ending');
      expect(s.ending).toBe(want);
      expect(resultOf(s)).toMatchObject({ done: true, ending: want, maxRegion: 12, regionsCleared: [12] });
    }
  });
});

describe('자동 플레이', () => {
  it('봇이 1 · 2라운드를 깬다 (몇 시드 중 하나 이상)', () => {
    const best = Math.max(...[1000, 1001, 1002, 1003, 1004, 1005].map((seed) => botRun(solo(seed), 60 * 60 * 5).round));
    expect(best).toBeGreaterThanOrEqual(3);
  });
  it('2인 봇도 돈다 · 기록을 다시 돌리면 같은 결과', () => {
    const log = new LogWriter();
    const s = botRun(duo(5), 6000, log);
    expect(replay(5, 1, ['rat', 'ox'], log.toString())).toEqual(resultOf(s));
  });
  it('캐릭터 목록 = 십이지 + 고양이, 시작은 쥐', () => {
    expect(CHARACTERS).toHaveLength(13);
    expect(START_CHAR).toBe('rat');
  });
});
