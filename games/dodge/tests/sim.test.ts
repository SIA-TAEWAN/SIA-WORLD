import { describe, expect, it } from 'vitest';
import { RIVAL_COLOR, UNIFORMS, streakLevel, teamColors, uniformsOpen, AI_LEVEL, CHARS, CHAR_IDS, COURT, JUST_SLOW, JUST_TICKS, LEAGUE, STEP_TICKS, TEAM_HOLD_LIMIT, YOKAI, ZODIAC_IDS, playerDef, unlockedByWins, type AiSkill } from '../src/game/data.ts';
import { NO_PAD, areaOf, clampOutfield, createMatch, flightPos, giveBall, hittable, infieldX, step, specialNow, zoneClamp, type Flight, type Match, type Pad } from '../src/game/sim.ts';
import { pvpSetup, streakLineup, streakSetup } from '../src/game/setup.ts';
import { NET_V, pairUp, quickRoomCode, validRoomCode, type QuickMeta } from '../src/net/pvp.ts';
import { seriesWinner, setSeed } from '../src/game/series.ts';
import { leagueSetup } from '../src/game/setup.ts';

const team = ['rat', 'ox', 'tiger', 'rabbit'];

function aiMatch(seed: number, ticks?: number): Match {
  const s = leagueSetup('normal', 3, { seed, myTeam: team, ticks });
  s.human = [false, false];
  s.teams[0].skill = AI_LEVEL.normal;
  return createMatch(s);
}

function run(m: Match, pads: [Pad | null, Pad | null] = [null, null], max = 30000) {
  const ev = [];
  for (let i = 0; i < max && !m.over; i++) ev.push(...step(m, pads));
  return ev;
}

describe('데이터', () => {

  it('AI 선수는 걸어도 공 쪽을 본다 (달릴 때 · 공을 들었을 때 빼고)', () => {
    const m = aiMatch(11, 60 * 60);
    let n = 0, away = 0;
    for (let k = 0; k < 60 * 40 && !m.over; k++) {
      step(m, [null, null]);
      for (const q of m.p) {
        if (q.st !== 'walk' || q.enter || (m.ball.mode === 'held' && m.ball.owner === q.i)) continue;
        const fx = m.ball.x - q.x;
        if (Math.abs(fx) <= 12) continue;
        n++;
        if (Math.sign(fx) !== q.face) away++;
      }
    }
    expect(n).toBeGreaterThan(500);
    // 선수가 먼저 움직이고 공이 그 뒤에 움직여, 공이 선수 옆을 지나가는 틱에는 한 틱 늦게 돈다
    expect(away / n).toBeLessThan(0.01);
  });
  it('십이지 · 고양이 능력치 합은 모두 12, 걸음은 5~7', () => {
    for (const id of CHAR_IDS) {
      const s = CHARS[id].stats;
      expect(s.pow + s.spd + s.cat + s.tuf, id).toBe(12);
      expect(CHARS[id].step).toBeGreaterThanOrEqual(5);
      expect(CHARS[id].step).toBeLessThanOrEqual(7);
    }
  });
  it('리그 팀은 8개, 선수는 모두 요괴 표에 있다', () => {
    expect(LEAGUE.length).toBe(8);
    for (const t of LEAGUE) for (const id of t.members) expect(YOKAI[id], id).toBeTruthy();
  });
  it('요괴 필살 꼬리 그림(shotfx2)은 요괴 순서 × 걸음슛 · 점프슛 칸 — 순서 · 이름이 바뀌면 art/build.py YFX 도 같이 고친다', () => {
    // 꼬리 칸은 이름으로 찾는다 (scene.ts SHOT_FX2_OF): 요괴끼리 이름이 겹치면 한쪽이 남의 꼬리를 쓴다
    const names = Object.values(YOKAI).flatMap((d) => [d.stepShot.name, d.jumpShot.name]);
    expect(new Set(names).size).toBe(names.length);
    expect(Object.keys(YOKAI).join()).toBe('imp,acorn,mud,club,wisp,wisp2,firecart,bomber,water,catfish,toad,ferryman,fox,lynx,fox2,spirit,skeleton,skeleton2,shade,sleeper,guard,guard2,yaksha,bamboo,spirit2,lynx2,gumiho,yeomra,reaper,tiger2');
  });
  it('해금: 0승 6명, 6승 12명', () => {
    expect(unlockedByWins(0).length).toBe(6);
    expect(unlockedByWins(1)).toContain('horse');
    expect(unlockedByWins(9).length).toBe(12);
  });
});

describe('구역', () => {
  it('코트 안은 내야, 밖은 상대 쪽 외야', () => {
    expect(areaOf(100, 100)).toEqual({ team: 0, out: false });
    expect(areaOf(COURT.mid + 100, 100)).toEqual({ team: 1, out: false });
    expect(areaOf(COURT.w + 50, 100)).toEqual({ team: 0, out: true });
    expect(areaOf(-30, 100)).toEqual({ team: 1, out: true });
  });
  it('외야 선수는 상대 코트 안으로 못 들어간다', () => {
    const [x, y] = clampOutfield(0, COURT.mid + COURT.w / 4, COURT.h / 2);
    expect(x > COURT.w || y < 0 || y > COURT.h).toBe(true);
  });
  it('처음 자리는 모두 자기 구역 안', () => {
    const m = aiMatch(1);
    for (const q of m.p) {
      const a = areaOf(q.x, q.y);
      if (q.slot < 3) expect(a, `${q.i}`).toEqual({ team: q.team, out: false });
      else expect(a, `${q.i}`).toEqual({ team: q.team, out: true });
    }
  });
});

describe('경기', () => {
  it('AI 끼리 한 판이 끝나고 승자가 나온다 (여러 씨앗)', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const m = aiMatch(seed);
      const ev = run(m);
      expect(m.over, `seed ${seed}`).not.toBeNull();
      expect(ev.some((e) => e.k === 'hit')).toBe(true);
      expect(ev.some((e) => e.k === 'throw')).toBe(true);
    }
  });
  it('같은 씨앗 · 같은 입력이면 같은 경기', () => {
    const a = aiMatch(42);
    const b = aiMatch(42);
    run(a, [null, null], 3000);
    run(b, [null, null], 3000);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
  it('시간이 끝나면 남은 선수 수로 정하고, 같으면 연장(서든 데스)', () => {
    const m = aiMatch(3, 5);
    m.kick = 0;
    for (let i = 0; i < 5; i++) step(m, [null, null]);
    expect(m.overtime).toBe(true);
    expect(m.over).toBeNull();
    const n = aiMatch(3, 5);
    n.kick = 0;
    n.p[5].st = 'out';
    for (let i = 0; i < 5; i++) step(n, [null, null]);
    expect(n.over).toEqual({ winner: 0, why: 'time' });
  });
  it('한 번 맞으면 바로 탈락, 연장에서는 먼저 맞힌 쪽이 이긴다', () => {
    for (const ot of [false, true]) {
      const m = aiMatch(11);
      m.kick = 0;
      m.overtime = ot;
      const ev = run(m, [null, null], 20000);
      const hit = ev.find((e) => e.k === 'hit');
      expect(hit).toBeTruthy();
      if (hit?.k !== 'hit') continue;
      // 탈락 (첫 탈락이면 외야 선수와 자리를 바꿔 외야로 나가 있다)
      expect(m.p[hit.p].st === 'out' || m.p[hit.p].slot === 3).toBe(true);
      const i = ev.indexOf(hit);
      expect(ev.slice(i, i + 3).some((e) => e.k === 'out' && e.p === hit.p)).toBe(true);
      if (ot) expect(m.over).toEqual({ winner: m.p[hit.by].team, why: 'overtime' });
      // 연장의 결승 한 방에는 외야 투입이 없다
      if (ot) expect(ev.some((e) => e.k === 'sub')).toBe(false);
    }
  });
  it('첫 탈락: 외야 선수가 걸어 들어와 내야가 되고, 탈락한 선수는 외야로 (팀마다 한 번)', () => {
    const m = aiMatch(11);
    m.kick = 0;
    const ev = run(m, [null, null], 20000);
    const subs = ev.filter((e) => e.k === 'sub');
    expect(subs.length).toBeGreaterThan(0);
    for (const t of [0, 1]) expect(subs.filter((e) => e.k === 'sub' && m.p[e.p].team === t).length).toBeLessThanOrEqual(1);
    const sub = subs[0];
    if (sub?.k !== 'sub') return;
    const o = m.p[sub.p];
    const d = m.p[sub.out];
    expect(o.slot).toBeLessThan(3);
    expect(d.slot).toBe(3);
    expect(sub.p % 4).toBe(3);
    // 들어온 뒤에는 자기 내야 안에 있거나 (다시) 탈락
    expect(o.enter).toBe(0);
  });
  it('들어오는 동안은 맞지 않고, 다 들어오면 자기 내야에 선다', () => {
    let seen = 0;
    for (const seed of [11, 12, 13, 14]) {
      const m = aiMatch(seed);
      m.kick = 0;
      let entering = -1;
      for (let k = 0; k < 20000 && !m.over; k++) {
        const ev = step(m, [null, null]);
        for (const e of ev) {
          if (e.k === 'sub') entering = e.p;
          if (e.k === 'hit') expect(m.p[e.p].enter).toBe(0);
        }
        if (entering >= 0 && m.p[entering].enter === 0 && m.p[entering].st !== 'out') {
          const o = m.p[entering];
          const [x0, x1] = infieldX(o.team);
          expect(o.x).toBeGreaterThanOrEqual(x0 - 1);
          expect(o.x).toBeLessThanOrEqual(x1 + 1);
          entering = -1;
          seen++;
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
  it('패스: 뒤를 보고 주면 뒤쪽 내야 동료, 앞을 보면 외야', () => {
    const s = leagueSetup('easy', 1, { seed: 5, myTeam: team });
    for (const back of [true, false]) {
      const m = createMatch(s);
      m.kick = 0;
      giveBall(m, 1);
      const q = m.p[1];
      q.face = back ? -1 : 1;
      const ev = step(m, [{ ...NO_PAD, pass: true }, null]);
      const pe = ev.find((e) => e.k === 'pass');
      expect(pe).toBeTruthy();
      if (pe?.k !== 'pass') continue;
      if (back) {
        expect(m.p[pe.to].slot).toBeLessThan(3);
        expect(m.p[pe.to].x).toBeLessThan(q.x);
      } else expect(m.p[pe.to].slot).toBe(3);
    }
  });
  it('필살슛 모양: 모든 종류가 끝(u=1)에 목표 자리에 닿는다', () => {
    const kinds = new Set([...Object.values(CHARS), ...Object.values(YOKAI)].flatMap((d) => [d.stepShot.kind, d.jumpShot.kind]));
    for (const kind of kinds) {
      if (kind === 'homing') continue;
      const f = { sx: 100, sy: 60, sz: 36, tx: 600, ty: 180, kind, lane: 0 } as Flight;
      const [x, y] = flightPos(f, 1);
      expect(Math.abs(x - 600) + Math.abs(y - 180), kind).toBeLessThan(2);
    }
    // 13명 선수의 필살 26개는 거의 모두 다른 모양
    const zk = Object.values(CHARS).flatMap((d) => [d.stepShot.kind, d.jumpShot.kind]);
    expect(new Set(zk).size).toBeGreaterThanOrEqual(24);
  });
  it('던지기/받기 한 버튼: 공을 들었으면 던지기, 아니면 받기', () => {
    const s = leagueSetup('easy', 1, { seed: 5, myTeam: team });
    const m = createMatch(s);
    m.kick = 0;
    giveBall(m, 1);
    const ev = step(m, [{ ...NO_PAD, act: true }, null]);
    expect(ev.some((e) => e.k === 'throw' && e.p === 1)).toBe(true);
    // 공이 없고 날아오는 공도 없으면 받기 = 숙이기
    const n = createMatch(s);
    n.kick = 0;
    giveBall(n, 5);
    n.ai[5].poss = n.ball.poss; n.ai[5].plan = 'pass'; n.ai[5].wait = 999;
    step(n, [{ ...NO_PAD, act: true }, null]);
    expect(n.p[n.ctrl[0]].st).toBe('duck');
  });
  it('달리다 정해진 걸음에 던지면 필살슛, 화면이 멈춘다', () => {
    const s = leagueSetup('easy', 1, { seed: 7, myTeam: team });
    const m = createMatch(s);
    m.kick = 0;
    giveBall(m, 1);
    const q = m.p[1];
    q.x = 40;
    q.y = COURT.h / 2;
    const at = playerDef(q.id).step * STEP_TICKS;
    step(m, [{ ...NO_PAD, run: true, dx: 1 }, null]);
    let ev: ReturnType<typeof step> = [];
    for (let i = 1; i < at; i++) {
      if (m.ball.mode !== 'held' || m.ball.owner !== 1) break;
      step(m, [{ ...NO_PAD, dx: 1 }, null]);
    }
    expect(specialNow(q)).toBe('step');
    ev = step(m, [{ ...NO_PAD, dx: 1, throw: true }, null]);
    expect(ev.some((e) => e.k === 'special')).toBe(true);
    expect(m.freeze).toBeGreaterThan(0);
  });
  it('받기를 맞춰 누르면 공을 잡는다', () => {
    // 3번 팀 = 도움 없음 (1~2번 팀은 상대 공이 느려 몸에 닿는 틱이 T 끝보다 한참 이르다)
    const s = leagueSetup('easy', 3, { seed: 9, myTeam: team });
    const m = createMatch(s);
    m.kick = 0;
    giveBall(m, 5);
    // 상대(팀 1) 선수가 던지고, 목표가 된 내 선수가 받기
    m.p[5].x = COURT.mid + 70;
    m.p[5].y = COURT.h / 2;
    m.p[1].x = COURT.mid - 80;
    m.p[1].y = COURT.h / 2;
    m.p[0].y = 20; m.p[2].y = COURT.h - 20;
    m.ai[5].poss = m.ball.poss;
    m.ai[5].plan = 'throw';
    m.ai[5].wait = 0;
    let caught = false;
    for (let i = 0; i < 200 && !caught; i++) {
      const b = m.ball;
      let pad: Pad = NO_PAD;
      if (b.mode === 'fly' && b.fly && b.fly.team === 1) {
        const left = b.fly.T - b.fly.t;
        if (left <= 4) pad = { ...NO_PAD, catch: true };
      }
      const ev = step(m, [pad, null]);
      if (ev.some((e) => e.k === 'catch')) caught = true;
    }
    expect(caught).toBe(true);
  });
});

describe('연승전', () => {
  it('빠진 선수는 내야 뒤 자리에서 탈락한 채 시작하고, 외야에는 늘 뛸 수 있는 선수가 선다', () => {
    expect(streakLineup(team, [])).toEqual(team);
    expect(streakLineup(team, ['ox'])).toEqual(['rat', 'tiger', 'ox', 'rabbit']);
    expect(streakLineup(team, ['rabbit'])).toEqual(['rat', 'ox', 'rabbit', 'tiger']); // 외야 선수가 빠지면 남은 마지막 선수가 외야
    expect(streakLineup(team, ['rat', 'rabbit'])).toEqual(['ox', 'rat', 'rabbit', 'tiger']);
    expect(streakLineup(team, ['rat', 'ox', 'tiger'])).toEqual(['tiger', 'rat', 'ox', 'rabbit']); // 많아야 둘만 빠진다
    const m = createMatch(streakSetup('normal', 4, { seed: 3, myTeam: team, out: ['rat', 'rabbit'] }));
    const mine = m.p.filter((q) => q.team === 0);
    expect(mine.filter((q) => q.st === 'out').map((q) => q.id).sort()).toEqual(['rabbit', 'rat']);
    expect(mine.filter((q) => q.slot < 3 && q.st !== 'out').map((q) => q.id)).toEqual(['ox']);
    expect(mine.find((q) => q.slot === 3)!.id).toBe('tiger');
    expect(m.p[m.ctrl[0]].id).toBe('ox');
    expect(m.p[m.ball.owner].st).not.toBe('out');
    expect(m.p.filter((q) => q.team === 1 && q.st === 'out').length).toBe(0);
  });
  it('둘이 빠진 팀: 한 번 맞으면 외야 선수가 들어오고, 두 번 맞으면 진다', () => {
    const s = streakSetup('easy', 1, { seed: 11, myTeam: team, out: ['rat', 'ox'] });
    s.human = [false, false];
    const m = createMatch(s);
    const ev = run(m);
    expect(m.over).toBeTruthy();
    const outs = ev.filter((e) => e.k === 'out' && m.p[e.p].team === 0).length;
    if (m.over!.winner === 1 && m.over!.why === 'ko') expect(outs).toBe(2);
    expect(outs).toBeLessThanOrEqual(2);
    for (const q of m.p) { expect(Number.isFinite(q.x)).toBe(true); expect(Number.isFinite(q.y)).toBe(true); }
  });
  it('빠진 선수가 있는 경기를 오래 돌려도 멈추지 않는다', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = streakSetup(streakLevel(1 + (seed % 7)), 1 + (seed % 8), { seed: seed * 77, myTeam: team, out: seed % 3 === 0 ? ['tiger'] : seed % 3 === 1 ? ['rabbit', 'rat'] : [] });
      s.human = [false, false];
      const m = createMatch(s);
      run(m);
      expect(m.over, `seed ${seed}`).toBeTruthy();
    }
  });
  it('단계: 1~2번째 쉬움 · 3~5번째 보통 · 6번째부터 어려움', () => {
    expect([1, 2, 3, 5, 6, 20].map(streakLevel)).toEqual(['easy', 'easy', 'normal', 'normal', 'hard', 'hard']);
  });
});

describe('유니폼', () => {
  it('색 8개, 빨강(상대 색)은 없다 · 조건대로 열린다', () => {
    expect(UNIFORMS.length).toBe(8);
    expect(new Set(UNIFORMS.map((u) => u.color.toLowerCase())).size).toBe(8);
    expect(UNIFORMS.some((u) => u.color.toLowerCase() === RIVAL_COLOR.toLowerCase())).toBe(false);
    const none = { champs: { easy: 0, normal: 0, hard: 0 }, pvpWins: 0, streakBest: 0 };
    expect(uniformsOpen(none)).toEqual(['blue']);
    expect(uniformsOpen({ champs: { easy: 1, normal: 0, hard: 2 }, pvpWins: 5, streakBest: 3 })).toEqual(['blue', 'green', 'gold', 'orange', 'teal']);
    expect(uniformsOpen({ ...none, pvpWins: 20, streakBest: 7 })).toEqual(['blue', 'orange', 'pink', 'teal', 'white']);
    expect(uniformsOpen({ ...none, all: true }).length).toBe(8);
  });
  it('대전에서 같은 색이면 상대를 빨강으로, 모르는 색은 파랑으로', () => {
    const blue = UNIFORMS[0].color; const gold = UNIFORMS.find((u) => u.id === 'gold')!.color;
    expect(teamColors('gold', null, 0)).toEqual([gold, RIVAL_COLOR]);
    expect(teamColors('gold', 'blue', 0)).toEqual([gold, blue]);
    expect(teamColors('blue', 'gold', 1)).toEqual([gold, blue]); // 손님(팀 1)이 보는 색: 팀 0 = 상대
    expect(teamColors('gold', 'gold', 1)).toEqual([RIVAL_COLOR, gold]);
    expect(teamColors('???', undefined, 0)).toEqual([blue, RIVAL_COLOR]);
  });
});

describe('빠른 대전 짝 짓기', () => {
  const q = (id: string, rating: number, at: number, w = 0, v = NET_V): QuickMeta => ({ id, name: id, rating, at, w, v });
  it('먼저 온 사람부터 점수가 가장 가까운 사람과, 150점 넘게 차이 나면 기다린다', () => {
    expect(pairUp([q('a', 1000, 1), q('b', 1300, 2)])).toEqual([]);
    const p = pairUp([q('a', 1000, 1), q('b', 1300, 2), q('c', 1100, 3), q('d', 1250, 4)]);
    expect(p.map(([x, y]) => x.id + y.id)).toEqual(['ac', 'bd']);
  });
  it('30초 · 50초 뒤 넓힌 사람은 더 먼 점수와도 짝이 된다, 판본이 다르면 안 된다', () => {
    expect(pairUp([q('a', 1000, 1, 1), q('b', 1300, 2)]).length).toBe(1);
    expect(pairUp([q('a', 1000, 1, 1), q('b', 1500, 2)]).length).toBe(0);
    expect(pairUp([q('a', 1000, 1, 2), q('b', 2500, 2)]).length).toBe(1);
    expect(pairUp([q('a', 1000, 1), q('b', 1000, 2, 0, NET_V - 1)]).length).toBe(0);
  });
  it('목록 순서가 달라도 같은 짝 · 같은 방 코드', () => {
    const l = [q('user-b', 1010, 5), q('user-a', 1000, 5), q('user-c', 990, 9)];
    const p1 = pairUp(l); const p2 = pairUp([...l].reverse());
    expect(p1).toEqual(p2);
    const code = quickRoomCode(p1[0][0], p1[0][1]);
    expect(code).toBe(quickRoomCode(p1[0][1], p1[0][0]));
    expect(validRoomCode(code)).toBe(true);
  });
});

describe('세트제 (3판 2선승)', () => {
  it('2세트를 먼저 따면 끝, 무승부 세트가 끼면 3세트 뒤 더 많이 딴 쪽', () => {
    expect(seriesWinner([1, 0], 1, 2)).toBeNull();
    expect(seriesWinner([2, 0], 2, 2)).toBe(0);
    expect(seriesWinner([1, 1], 2, 2)).toBeNull();
    expect(seriesWinner([1, 2], 3, 2)).toBe(1);
    expect(seriesWinner([1, 0], 2, 2)).toBeNull(); // 한 세트 무승부
    expect(seriesWinner([1, 0], 3, 2)).toBe(0);
    expect(seriesWinner([1, 1], 3, 2)).toBe(-1);
    expect(seriesWinner([0, 0], 3, 2)).toBe(-1);
    // 단판
    expect(seriesWinner([0, 0], 1, 1)).toBe(-1);
    expect(seriesWinner([0, 1], 1, 1)).toBe(1);
  });
  it('세트 씨앗은 첫 씨앗에서 셈한다 (0세트 = 첫 씨앗, 세트마다 다르고 32비트 양수)', () => {
    expect(setSeed(1234, 0)).toBe(1234);
    const s = [0, 1, 2].map((k) => setSeed(4000000000, k));
    expect(new Set(s).size).toBe(3);
    for (const v of s) { expect(Number.isInteger(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(2 ** 32); }
  });
});

describe('저스트 캐치', () => {
  /** 상대가 던진 보통 공을 내 선수(소, 받기 창 11틱)가 닿기 left 틱 전에 받기를 누른다 → 받은 사건과 경기 */
  function catchAt(left: number) {
    const s = leagueSetup('easy', 3, { seed: 9, myTeam: team });
    const m = createMatch(s);
    m.kick = 0;
    giveBall(m, 5);
    m.p[5].x = COURT.mid + 70; m.p[5].y = COURT.h / 2;
    m.p[1].x = COURT.mid - 80; m.p[1].y = COURT.h / 2;
    m.p[0].y = 20; m.p[2].y = COURT.h - 20;
    Object.assign(m.ai[5], { poss: m.ball.poss, plan: 'throw', wait: 0 });
    for (let i = 0; i < 200; i++) {
      const f = m.ball.fly;
      const pad: Pad = m.ball.mode === 'fly' && f && f.team === 1 && f.T - f.t <= left ? { ...NO_PAD, catch: true } : NO_PAD;
      const ev = step(m, [pad, null]);
      const c = ev.find((e) => e.k === 'catch');
      if (c && c.k === 'catch') return { m, c };
      if (ev.some((e) => e.k === 'hit')) break;
    }
    return { m, c: null };
  }
  it('받기 창의 한가운데에 닿으면 저스트, 너무 이르거나 늦으면 보통 받기', () => {
    const res = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((l) => catchAt(l).c);
    const caught = res.filter((c) => c);
    expect(caught.length).toBeGreaterThanOrEqual(6);
    const just = caught.filter((c) => c!.just).length;
    // 가운데 ± 1틱 = 3틱만 저스트
    expect(just).toBe(3);
    expect(caught.some((c) => c!.just === false)).toBe(true);
  });
  it('저스트 캐치: 잠깐 멈췄다가 느리게 가고, 3초 안에 던지면 반격슛 (받기 여유가 짧은 센 공)', () => {
    const hit = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((l) => catchAt(l)).find((r) => r.c?.just);
    expect(hit).toBeTruthy();
    const m = hit!.m;
    const q = m.p[hit!.c!.p];
    expect(q.just).toBe(JUST_TICKS);
    expect(m.freeze).toBeGreaterThan(0);
    expect(m.slow).toBe(JUST_SLOW);
    // 멈춤 + 느린 화면 동안은 반격 시간이 거의 줄지 않는다
    const wait = m.freeze + JUST_SLOW + 1;
    for (let i = 0; i < wait; i++) step(m, [NO_PAD, null]);
    expect(m.slow).toBe(0);
    expect(q.just).toBeGreaterThan(JUST_TICKS - JUST_SLOW);
    const base = createMatch(leagueSetup('easy', 3, { seed: 9, myTeam: team }));
    base.kick = 0; giveBall(base, q.i);
    step(base, [{ ...NO_PAD, act: true }, null]);
    const ev = step(m, [{ ...NO_PAD, act: true }, null]);
    expect(ev.some((e) => e.k === 'throw' && e.just === true && e.shot === 'dash')).toBe(true);
    expect(m.ball.fly?.just).toBe(true);
    expect(m.ball.fly!.speed).toBeGreaterThan(base.ball.fly!.speed * 1.3);
    expect(q.just).toBe(0);
  });
  it('반격 시간(3초)이 지나면 보통 던지기', () => {
    const hit = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((l) => catchAt(l)).find((r) => r.c?.just)!;
    const m = hit.m;
    const q = m.p[hit.c!.p];
    for (let i = 0; i < 400 && q.just > 0; i++) { m.ball.holdT = 0; m.ball.teamT = 0; step(m, [NO_PAD, null]); }
    expect(q.just).toBe(0);
    giveBall(m, q.i);
    const ev = step(m, [{ ...NO_PAD, act: true }, null]);
    expect(ev.some((e) => e.k === 'throw' && !e.just && e.shot === 'normal')).toBe(true);
  });
  it('AI 는 난이도가 높을수록 저스트 캐치를 더 자주 한다', () => {
    const rate = (lv: 'easy' | 'hard') => {
      let c = 0; let j = 0;
      for (let s = 0; s < 14; s++) {
        const st = leagueSetup(lv, 3, { seed: 300 + s, myTeam: team, cutin: 'off' });
        st.human = [false, false];
        st.teams[0].skill = AI_LEVEL[lv];
        st.teams[1].skill = AI_LEVEL[lv];
        for (const e of run(createMatch(st))) if (e.k === 'catch' && !e.special) { c++; if (e.just) j++; }
      }
      return j / Math.max(1, c);
    };
    const easy = rate('easy'); const hard = rate('hard');
    expect(hard).toBeGreaterThan(easy);
    expect(hard).toBeLessThan(0.6);
  });
});

describe('오래 돌려 보기 (AI 끼리)', () => {
  it('공이 10초 넘게 안 줍히는 일 · 맞을 수 없는 선수에게 던지기 · NaN · 구역 밖 선수가 없다', () => {
    let seed = 3;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
    const pick = () => [...ZODIAC_IDS].sort(() => rnd() - 0.5).slice(0, 4);
    let throws = 0;
    const bad: string[] = [];
    for (let i = 0; i < 60; i++) {
      const lv = (['easy', 'normal', 'hard'] as const)[i % 3];
      const s = pvpSetup(700 + i, { team: pick(), name: 'a' }, { team: pick(), name: 'b' }, 'off');
      s.human = [false, false];
      s.teams[0].skill = s.teams[1].skill = AI_LEVEL[lv];
      const m = createMatch(s);
      let loose = 0;
      while (!m.over && m.tick < 60 * 300) {
        const ev = step(m, [null, null]);
        for (const e of ev) if (e.k === 'throw') {
          throws++;
          if (!hittable(m.p[m.ball.fly!.target])) bad.push(`판 ${i} 틱 ${m.tick}: 맞을 수 없는 목표`);
        }
        loose = m.ball.mode === 'loose' ? loose + 1 : 0;
        if (loose === 600) bad.push(`판 ${i} 틱 ${m.tick}: 공 (${m.ball.x}, ${m.ball.y}) 10초`);
        for (const q of m.p) {
          if (!Number.isFinite(q.x + q.y + q.z + m.ball.x + m.ball.y + m.ball.z)) bad.push(`판 ${i} 틱 ${m.tick}: NaN`);
          if (q.st === 'out' || q.enter > 0) continue;
          const [cx, cy] = zoneClamp(q, q.x, q.y);
          if (Math.abs(cx - q.x) + Math.abs(cy - q.y) > 1) bad.push(`판 ${i} 틱 ${m.tick}: 선수 ${q.i} 구역 밖`);
        }
        if (bad.length > 5) break;
      }
      if (!m.over) bad.push(`판 ${i}: 안 끝남`);
    }
    expect(bad).toEqual([]);
    expect(throws).toBeGreaterThan(600);
  });
  it('코트 밖 가운데 선 옆에 멈춘 공도 외야 선수가 줍는다', () => {
    for (const [x, y] of [[COURT.mid + 5, -3], [COURT.mid - 5, -3], [COURT.mid + 5, COURT.h + 3]]) {
      const m = aiMatch(3);
      m.kick = 0;
      const b = m.ball;
      Object.assign(b, { mode: 'loose', owner: -1, x, y, z: 0, vx: 0, vy: 0, vz: 0, fly: null, pass: null, live: false });
      for (let t = 0; t < 600 && m.ball.mode === 'loose'; t++) step(m, [null, null]);
      expect(m.ball.mode, `${x},${y}`).toBe('held');
      expect(m.p[m.ball.owner].slot).toBe(3);
    }
  });
});

describe('필살 받기 (AI)', () => {
  const catcher: AiSkill = { react: 6, catchSkill: 0.85, dodge: 0, special: 0, dash: 0, pass: 0, hold: 9999 };
  const still: AiSkill = { react: 9999, catchSkill: 0, dodge: 0, special: 0, dash: 0, pass: 0, hold: 9999 };
  /** id 선수의 필살 (jump = 점프 필살)을 받기 잘하는 뱀 팀에 n번 던져 받은 비율 */
  function catchRate(id: string, jump: boolean, n: number): number {
    let seed = 1;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
    let caught = 0;
    for (let k = 0; k < n; k++) {
      const m = createMatch({ seed: 100 + k, teams: [{ members: [id, 'rat', 'rat', 'rat'], skill: still, name: 'a' }, { members: ['snake', 'snake', 'snake', 'snake'], skill: catcher, name: 'b' }], human: [true, false], cutin: 'off' });
      m.kick = 0;
      for (const q of m.p) {
        if (q.team === 1 && q.slot < 3) { q.x = COURT.mid + 10 + rnd() * (COURT.w / 2 - 24); q.y = 12 + rnd() * (COURT.h - 24); }
        Object.assign(m.ai[q.i], { regoal: 1e9, gx: q.x, gy: q.y });
      }
      const t = m.p[0];
      t.x = 30 + rnd() * (COURT.mid - 50);
      t.y = 12 + rnd() * (COURT.h - 24);
      giveBall(m, 0);
      if (jump) Object.assign(t, { jumpT: 16, jumpDash: true, z: 60, vz: 0.1, dashT: 40, st: 'dash', brake: 1 });
      else t.counter = true;
      step(m, [{ ...NO_PAD, throw: true }, null]);
      for (let s = 0; s < 400 && m.ball.mode === 'fly'; s++) step(m, [NO_PAD, null]);
      if (m.ball.mode === 'held' && m.p[m.ball.owner].team === 1) caught++;
    }
    return caught / n;
  }
  it('필살 모양마다 AI 가 받을 수 있다 (크거나 휘거나 도는 공도 곧은 공의 절반 이상)', () => {
    const shots = new Map<string, [string, boolean]>();
    for (const d of [...Object.values(CHARS), ...Object.values(YOKAI)]) {
      if (!shots.has(d.stepShot.kind)) shots.set(d.stepShot.kind, [d.id, false]);
      if (!shots.has(d.jumpShot.kind)) shots.set(d.jumpShot.kind, [d.id, true]);
    }
    const straight = catchRate('horse', false, 30);
    expect(straight).toBeGreaterThan(0.5);
    for (const [kind, [id, jump]] of shots) {
      const r = catchRate(id, jump, 12);
      expect(r, kind).toBeGreaterThan(0);
      if (kind === 'grow' || kind === 'cannon' || kind === 'orbit') expect(r, kind).toBeGreaterThanOrEqual(straight / 2);
    }
  });
});

describe('규칙 구석', () => {
  it('충격파로 쓰러진 선수도 맞으면 탈락한다', () => {
    const s = leagueSetup('easy', 1, { seed: 5, myTeam: team });
    const m = createMatch(s);
    m.kick = 0;
    const q = m.p[5];
    for (const o of m.p) if (o.team === 1 && o.slot < 3 && o !== q) { o.x = COURT.w - 14; o.y = o.slot === 0 ? 14 : COURT.h - 14; }
    q.x = COURT.mid + 150; q.y = COURT.h / 2;
    q.st = 'down'; q.lock = 70;
    const t = m.p[1];
    t.x = COURT.mid - 60; t.y = COURT.h / 2;
    giveBall(m, 1);
    const ev = run(m, [{ ...NO_PAD, throw: true }, null], 120);
    expect(ev.some((e) => e.k === 'out' && e.p === 5)).toBe(true);
  });
  it('패스만 돌리면 팀 소유 시간(15초)에 상대 공이 된다', () => {
    const s = leagueSetup('easy', 1, { seed: 5, myTeam: team });
    const m = createMatch(s);
    m.kick = 0;
    giveBall(m, 1);
    const ev: ReturnType<typeof step> = [];
    for (let i = 0; i < TEAM_HOLD_LIMIT + 200 && m.p[m.ball.owner]?.team !== 1; i++) {
      const holding = m.ball.mode === 'held' && m.p[m.ball.owner].team === 0;
      ev.push(...step(m, [holding && i % 60 === 59 ? { ...NO_PAD, pass: true } : NO_PAD, null]));
    }
    expect(ev.filter((e) => e.k === 'pass').length).toBeGreaterThan(5);
    expect(ev.some((e) => e.k === 'whistle' && e.why === 'team')).toBe(true);
    expect(m.p[m.ball.owner].team).toBe(1);
  });
  it('들어오는 외야 선수는 상대 코트 안을 지나지 않는다', () => {
    let seen = 0;
    for (const seed of [11, 12, 13, 14, 15, 16]) {
      const m = aiMatch(seed);
      m.kick = 0;
      while (!m.over && m.tick < 20000) {
        step(m, [null, null]);
        for (const q of m.p) if (q.enter > 0) {
          seen++;
          const inside = q.y > 0 && q.y < COURT.h && (q.team === 0 ? q.x > COURT.mid && q.x < COURT.w : q.x < COURT.mid && q.x > 0);
          expect(inside, `${seed} ${q.i} (${q.x}, ${q.y})`).toBe(false);
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
  it('벽에 막힌 달리기는 멈춘다', () => {
    const s = leagueSetup('easy', 1, { seed: 5, myTeam: team });
    const m = createMatch(s);
    m.kick = 0;
    giveBall(m, 5);
    m.ai[5].poss = m.ball.poss; m.ai[5].plan = 'pass'; m.ai[5].wait = 999;
    const q = m.p[m.ctrl[0]];
    step(m, [{ ...NO_PAD, run: true, dx: -1 }, null]);
    expect(q.dashT).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < 120; i++) step(m, [NO_PAD, null]);
    expect(q.dashT).toBe(-1);
    expect(q.st).not.toBe('dash');
  });
});

describe('대전 조작 묶음', () => {
  it('던지기/받기(act) 칸까지 8칸, 예전 7칸도 받는다', async () => {
    const { packPad, unpackPad } = await import('../src/net/sync.ts');
    expect(unpackPad(packPad(1, -1, [0, 0, 0, 0, 0, 3]))).toEqual({ dx: 1, dy: -1, counts: [0, 0, 0, 0, 0, 3] });
    expect(unpackPad('0,0,1,0,0,0,0')?.counts).toEqual([1, 0, 0, 0, 0, 0]);
    expect(unpackPad('0,0,1')).toBeNull();
  });
});

describe('혼자 하는 판 도움 (첫 3분 검토)', () => {
  it('리그 쉬움 1~2번 팀만 받기 여유 · 느린 공, 줍기 도움은 리그 · 연습 모두, 대전은 없음', async () => {
    const { leagueAssist, practiceSetup, HELP_CATCH_K, HELP_MIN_T } = await import('../src/game/setup.ts');
    expect(leagueAssist('easy', 1)).toEqual({ fetch: true, catchK: HELP_CATCH_K, minT: HELP_MIN_T });
    expect(leagueAssist('easy', 2).catchK).toBe(HELP_CATCH_K);
    expect(leagueAssist('easy', 3)).toEqual({ fetch: true, catchK: 1, minT: 0 });
    expect(leagueAssist('normal', 1)).toEqual({ fetch: true, catchK: 1, minT: 0 });
    expect(practiceSetup('easy', team, { seed: 1, myTeam: team }).assist).toEqual({ fetch: true, catchK: 1, minT: 0 });
    expect(createMatch(pvpSetup(1, { team, name: 'A' }, { team, name: 'B' })).assist).toBeNull();
  });
  it('1~2번 팀 상대 공은 가까이서 던져도 minT 틱 날아온다', () => {
    const m = createMatch(leagueSetup('easy', 1, { seed: 9, myTeam: team }));
    m.kick = 0;
    giveBall(m, 5);
    m.p[5].x = COURT.mid + 50; m.p[5].y = COURT.h / 2;
    m.p[1].x = COURT.mid - 60; m.p[1].y = COURT.h / 2;
    m.ai[5].poss = m.ball.poss; m.ai[5].plan = 'throw'; m.ai[5].wait = 0;
    for (let i = 0; i < 30 && m.ball.mode !== 'fly'; i++) step(m, [NO_PAD, null]);
    expect(m.ball.fly?.team).toBe(1);
    expect(m.ball.fly!.T).toBeGreaterThanOrEqual(m.assist!.minT);
  });
  it('사람이 가만히 있으면 우리 구역에 떨어진 공을 대신 줍는다 (도움이 없으면 줍지 않음)', () => {
    const run = (assist: boolean) => {
      const s = leagueSetup('easy', 3, { seed: 11, myTeam: team });
      if (!assist) s.assist = undefined;
      const m = createMatch(s);
      m.kick = 0;
      // 공을 우리 내야 앞쪽 구석(선수들 처음 자리에서 먼 곳)에 떨어뜨린다
      const b = m.ball;
      b.mode = 'loose'; b.owner = -1; b.fly = null; b.live = false;
      b.x = COURT.mid * 0.8; b.y = COURT.h * 0.08; b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0;
      for (let i = 0; i < 200 && m.ball.mode === 'loose'; i++) step(m, [NO_PAD, null]);
      return m.ball.mode === 'held' && m.p[m.ball.owner].team === 0;
    };
    expect(run(true)).toBe(true);
    expect(run(false)).toBe(false);
  });
});

describe('선수 찾기 (playerDef)', () => {
  it('모르는 id · 객체에 원래 있는 이름은 호랑이로', async () => {
    const { playerDef, CHARS } = await import('../src/game/data.ts');
    for (const id of ['__proto__', 'constructor', 'toString', 'nope']) expect(playerDef(id)).toBe(CHARS.tiger);
    expect(playerDef('rat')).toBe(CHARS.rat);
  });
});
