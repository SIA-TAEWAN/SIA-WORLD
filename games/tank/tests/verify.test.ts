import { describe, expect, it } from 'vitest';
import { botPlay } from './bot';
import {
  TANK_RULES,
  VerifyError,
  cleanItems,
  cleanTank,
  itemsOk,
  replay,
  replayRoom,
  replayTarget,
  roomMap,
  roomOptions,
  roomSetups,
  targetSetups,
  type SeatIn,
  type TurnLog,
} from '../src/game/replay';
import { dsin, dcos, datan2, dexp, dpow, dhypot } from '../../../supabase/functions/_shared/tank/dmath.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

const seats2v2: SeatIn[] = [
  { id: 'a', name: 'A', tank: 'tiger', team: 0, items: ['double', 'power', 'repair'] },
  { id: 'b', name: 'B', tank: 'random', team: 1, items: ['repair', 'teleport'] },
  { id: 'c', name: 'C', tank: 'pig', team: 0, items: ['power'] },
  { id: 'd', name: 'D', tank: 'sheep', team: 1, items: [] },
];

/** 방 판을 봇으로 끝까지 두고 기록을 만든다 (기기 쪽) */
function roomGame(players: SeatIn[], seed: number, map = 'random', mode = 'normal', wind = 'normal', botSeed = 7) {
  const mapId = roomMap(map, seed);
  const setups = roomSetups(players, seed, map);
  return botPlay(setups, mapId, seed, roomOptions(wind, mode, mapId), botSeed);
}

describe('결정적 수학 (dmath)', () => {
  it('Math.* 와 마지막 몇 자리 안으로 같다', () => {
    for (let i = -500; i <= 500; i++) {
      const x = i * 0.37;
      expect(dsin(x)).toBeCloseTo(Math.sin(x), 13);
      expect(dcos(x)).toBeCloseTo(Math.cos(x), 13);
      expect(datan2(x, 3.1 - i * 0.02)).toBeCloseTo(Math.atan2(x, 3.1 - i * 0.02), 13);
      expect(dexp(-Math.abs(x) / 10)).toBeCloseTo(Math.exp(-Math.abs(x) / 10), 13);
      expect(dhypot(x, 2)).toBeCloseTo(Math.hypot(x, 2), 12);
    }
    expect(dpow(0.3, 0.35)).toBeCloseTo(Math.pow(0.3, 0.35), 13);
    expect(dpow(0, 1.4)).toBe(0);
  });
});

describe('방 설정 (모든 기기와 서버가 같게)', () => {
  it('열두빛은 고를 수 없다 (어흥이로), 모르는 탱크도 어흥이로, 랜덤은 그대로', () => {
    expect(cleanTank('zodiac')).toBe('tiger');
    expect(cleanTank('nope')).toBe('tiger');
    expect(cleanTank('random')).toBe('random');
    expect(cleanTank('cat')).toBe('cat');
    const s = roomSetups([{ tank: 'zodiac', team: 0 }, { tank: 'dog', team: 1 }], 5, 'valley');
    expect(s.map((x) => x.tank)).toEqual(['tiger', 'dog']);
  });

  it('아이템은 3칸 · 1,000포인트 안에서만 (넘치는 것은 버린다)', () => {
    expect(cleanItems(['double', 'double', 'double'])).toEqual(['double', 'double']);
    expect(cleanItems(['double', 'power', 'power', 'repair'])).toEqual(['double', 'power', 'power']);
    expect(cleanItems(['x', 'power', 3])).toEqual(['power']);
    expect(itemsOk(['double', 'power', 'repair'])).toBe(true);
    expect(itemsOk(['double', 'double', 'power'])).toBe(false);
    expect(itemsOk(['power', 'power', 'power', 'power'])).toBe(false);
  });

  it('2:1 이면 사람이 적은 팀에 AI 하나 (씨앗으로)', () => {
    const s = roomSetups(seats2v2.slice(0, 3), 99, 'sky');
    expect(s).toHaveLength(4);
    expect(s[3].ai).not.toBeNull();
    expect(s[3].team).toBe(1);
  });
});

describe('다시 돌리기 = 기기에서 둔 판', () => {
  it('2:2 판: 같은 기록이면 서버도 같은 승패 · 같은 상태', () => {
    for (const seed of [11, 202, 3003]) {
      const g = roomGame(seats2v2, seed);
      expect(g.match.over).toBe(true);
      const v = replayRoom({ seed, map: 'random', mode: 'normal', wind: 'normal', players: seats2v2 }, clone(g.log));
      expect(v.winner).toBe(g.match.winner);
      expect(v.match.stateHash()).toBe(g.match.stateHash());
    }
  });

  it('2:1 (AI 낀) 판 · 초보 모드 · 빠른 바람 · 다른 맵도 같다', () => {
    for (const [seed, map, mode, wind] of [
      [41, 'ledge', 'easy', 'fast'],
      [42, 'sphinx', 'normal', 'slow'],
      [43, 'valley', 'easy', 'normal'],
    ] as const) {
      const players = seats2v2.slice(0, 3);
      const g = roomGame(players, seed, map, mode, wind, seed);
      const v = replayRoom({ seed, map, mode, wind, players }, clone(g.log));
      expect(v.winner).toBe(g.match.winner);
      expect(v.match.stateHash()).toBe(g.match.stateHash());
    }
  });

  it('기록 끝에 물이 차올라 끝나는 판도 결과가 정해진다', () => {
    const players: SeatIn[] = [{ id: 'a', tank: 'ox', team: 0 }, { id: 'b', tank: 'ox', team: 1 }];
    const g = roomGame(players, 77, 'valley', 'normal', 'normal', 1234);
    const v = replayRoom({ seed: 77, map: 'valley', mode: 'normal', wind: 'normal', players }, clone(g.log));
    expect(v.winner).not.toBeNull();
    expect(v.winner).toBe(g.match.winner);
  });

  it('백발백중: 혼자 · 둘이서 점수가 같다, 다 쏘기 전 기록은 끝나지 않은 판', () => {
    for (const n of [1, 2] as const) {
      const g = botPlay(targetSetups(n), 'target', 500 + n, {}, 9 + n);
      expect(g.match.over).toBe(true);
      const v = replayTarget(500 + n, n, clone(g.log));
      expect(v.done).toBe(true);
      expect(v.score).toBe(g.match.tanks[0].damageDealt);
      expect(replayTarget(500 + n, n, clone(g.log).slice(0, -1)).done).toBe(false);
    }
  });

  it('수리킷은 기록된 걸음 사이 그 자리에서 쓴다 (usedAt)', () => {
    let found = 0;
    for (let s = 1; s < 12 && found < 2; s++) {
      const g = roomGame(seats2v2, 900 + s, 'random', 'normal', 'normal', s);
      if (g.log.some((r) => r.used?.length && (r.usedAt?.[0] ?? 0) > 0)) found++;
      const v = replayRoom({ seed: 900 + s, map: 'random', mode: 'normal', wind: 'normal', players: seats2v2 }, clone(g.log));
      expect(v.match.stateHash()).toBe(g.match.stateHash());
    }
    expect(found).toBeGreaterThan(0);
  });
});

describe('고친 기록 · 거짓 결과는 받지 않는다', () => {
  const seed = 5150;
  const players: SeatIn[] = [{ id: 'a', tank: 'tiger', team: 0, items: ['power'] }, { id: 'b', tank: 'rabbit', team: 1, items: [] }];
  const row = { seed, map: 'valley', mode: 'normal', wind: 'normal', players };
  const g = roomGame(players, seed, 'valley');

  it('모양이 틀린 기록은 VerifyError', () => {
    const bad: ((l: TurnLog[]) => unknown)[] = [
      (l) => { l[0].turn = 2; return l; },
      (l) => { l[0].runs = [0]; return l; },
      (l) => { l[0].runs = [5000]; return l; },
      (l) => { const r = l.find((x) => x.input)!; r.input!.power = 140; return l; },
      (l) => { const r = l.find((x) => x.input)!; r.input!.weapon = 3 as 0; return l; },
      (l) => { const r = l.find((x) => x.input)!; r.input!.angle = Number.NaN; return l; },
      (l) => { const r = l.find((x) => x.input)!; r.input!.itemSlot = 7; return l; },
      (l) => { l[0].used = [0, 0, 0, 0]; return l; },
      (l) => { l[0].facing = 0 as 1; return l; },
      (l) => [...l, { ...l[l.length - 1], turn: l.length + 1 }],
      () => 'x',
      () => Array.from({ length: 401 }, (_, i) => ({ turn: i + 1, runs: [], input: null, facing: 1 })),
    ];
    for (const f of bad) expect(() => replayRoom(row, f(clone(g.log)))).toThrow(VerifyError);
  });

  it('입력을 바꾸면 결과가 바뀐다 — 다른 기기의 기록과 맞지 않아 기록되지 않는다', () => {
    const fake = clone(g.log);
    // 상대 턴을 모두 시간 초과로 바꾸고 내 턴만 쏘는 기록: 끝까지 가면 결과가 진짜와 다르거나 판이 다르게 흘러간다
    for (const r of fake) if (r.turn % 2 === 0) r.input = null;
    let v: ReturnType<typeof replayRoom> | null = null;
    try {
      v = replayRoom(row, fake);
    } catch (e) {
      expect(e).toBeInstanceOf(VerifyError);
    }
    if (v) expect(v.match.stateHash()).not.toBe(g.match.stateHash());
  });

  it('판이 끝나기 전에 멈춘 기록은 결과가 없다 (null)', () => {
    expect(replayRoom(row, clone(g.log).slice(0, 3)).winner).toBeNull();
  });

  it('씨앗이 다르면 같은 기록도 다른 판 (서버가 정한 씨앗만 쓴다)', () => {
    let v: ReturnType<typeof replayRoom> | null = null;
    try {
      v = replayRoom({ ...row, seed: seed + 1 }, clone(g.log));
    } catch {
      v = null;
    }
    if (v) expect(v.match.stateHash()).not.toBe(g.match.stateHash());
  });
});

describe('판본', () => {
  it('TANK_RULES 는 185_tank_verify.sql 의 _tank_const(rules) 와 같다', async () => {
    const { readFileSync } = await import('node:fs');
    const sql = readFileSync(new URL('../../../supabase/migrations/185_tank_verify.sql', import.meta.url), 'utf8');
    const m = sql.match(/when 'rules' then (\d+)/);
    expect(Number(m?.[1])).toBe(TANK_RULES);
  });

  it('정해 둔 판의 지문 (규칙이 바뀌어 같은 기록이 다른 결과를 내면 TANK_RULES · CLIENT_VERSION 을 올리고 여기를 고친다)', () => {
    const g = botPlay(roomSetups(seats2v2, 31337, 'random'), roomMap('random', 31337), 31337, roomOptions('normal', 'normal', roomMap('random', 31337)), 4242);
    const v = replay(roomSetups(seats2v2, 31337, 'random'), roomMap('random', 31337), 31337, roomOptions('normal', 'normal', roomMap('random', 31337)), clone(g.log));
    expect(`${v.winner}|${v.turns}|${v.match.stateHash().split('|').slice(0, 2).join('|')}|${v.match.terrain.hash()}`).toMatchInlineSnapshot(`"0|41|41|48819934|1263648757"`);
  });
});
