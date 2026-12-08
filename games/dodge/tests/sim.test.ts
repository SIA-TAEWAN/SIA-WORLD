import { describe, expect, it } from 'vitest';
import { AI_LEVEL, CHARS, CHAR_IDS, LEAGUE, STEP_TICKS, YOKAI, playerDef, unlockedByWins } from '../src/game/data.ts';
import { NO_PAD, areaOf, clampOutfield, createMatch, giveBall, step, specialNow, type Match, type Pad } from '../src/game/sim.ts';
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
  it('십이지 · 고양이 능력치 합은 모두 12, 걸음은 5~7', () => {
    for (const id of CHAR_IDS) {
      const s = CHARS[id].stats;
      expect(s.pow + s.spd + s.cat + s.hp, id).toBe(12);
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
    expect(areaOf(700, 100)).toEqual({ team: 1, out: false });
    expect(areaOf(1250, 100)).toEqual({ team: 0, out: true });
    expect(areaOf(-30, 100)).toEqual({ team: 1, out: true });
  });
  it('외야 선수는 상대 코트 안으로 못 들어간다', () => {
    const [x, y] = clampOutfield(0, 900, 180);
    expect(x > 1200 || y < 0 || y > 360).toBe(true);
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
  it('시간이 끝나면 남은 선수 · 체력으로 정하고, 같으면 연장', () => {
    const m = aiMatch(3, 200);
    m.kick = 0;
    // 아무도 못 움직이게 공을 계속 쥔 채로 두기는 어렵다 → 체력을 맞춰 둔다
    const ev = [];
    for (let i = 0; i < 400 && !m.overtime && !m.over; i++) {
      for (const q of m.p) q.hp = q.max;
      ev.push(...step(m, [null, null]));
    }
    expect(m.overtime || m.over).toBeTruthy();
  });
  it('달리다 정해진 걸음에 던지면 필살슛, 화면이 멈춘다', () => {
    const s = leagueSetup('easy', 1, { seed: 7, myTeam: team });
    const m = createMatch(s);
    m.kick = 0;
    giveBall(m, 1);
    const q = m.p[1];
    q.x = 60;
    q.y = 180;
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
    m.p[5].x = 700;
    m.p[5].y = 180;
    m.p[1].x = 450;
    m.p[1].y = 180;
    m.p[0].y = 40; m.p[2].y = 320;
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
