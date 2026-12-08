import { describe, expect, it } from 'vitest';
import { AI_LEVEL, CHARS, CHAR_IDS, COURT, LEAGUE, STEP_TICKS, YOKAI, playerDef, unlockedByWins } from '../src/game/data.ts';
import { NO_PAD, areaOf, clampOutfield, createMatch, flightPos, giveBall, infieldX, step, specialNow, type Flight, type Match, type Pad } from '../src/game/sim.ts';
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
    const s = leagueSetup('easy', 1, { seed: 9, myTeam: team });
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

describe('대전 조작 묶음', () => {
  it('던지기/받기(act) 칸까지 8칸, 예전 7칸도 받는다', async () => {
    const { packPad, unpackPad } = await import('../src/net/sync.ts');
    expect(unpackPad(packPad(1, -1, [0, 0, 0, 0, 0, 3]))).toEqual({ dx: 1, dy: -1, counts: [0, 0, 0, 0, 0, 3] });
    expect(unpackPad('0,0,1,0,0,0,0')?.counts).toEqual([1, 0, 0, 0, 0, 0]);
    expect(unpackPad('0,0,1')).toBeNull();
  });
});
