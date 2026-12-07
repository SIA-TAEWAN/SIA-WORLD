import { describe, expect, it } from 'vitest';
import { botPlay } from './bot';
import { Rng } from '../src/game/rng';
import {
  AI_RNG_SALT,
  TANK_RULES,
  VerifyError,
  aiGame,
  replayAi,
  type AiGame,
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

  it('시간 초과 턴(input null)에 기록된 수리킷도 서버 재생에서 쓴다', () => {
    for (let s = 1; s < 20; s++) {
      const g = roomGame(seats2v2, 900 + s, 'random', 'normal', 'normal', s);
      const i = g.log.findIndex((r) => r.used?.length);
      if (i < 0) continue;
      const row = { seed: 900 + s, map: 'random', mode: 'normal', wind: 'normal', players: seats2v2 };
      // 그 턴을 시간 초과로 바꾸고 끝낸다: 수리킷을 넣은 기록 · 뺀 기록은 결과가 달라야 한다 (기기가 used 를 빠뜨리면 안 되는 이유)
      const withKit = clone(g.log.slice(0, i + 1));
      withKit[i].input = null;
      const noKit = clone(withKit);
      noKit[i].used = [];
      noKit[i].usedAt = [];
      const a = replayRoom(row, withKit);
      const b = replayRoom(row, noKit);
      expect(a.match.stateHash()).not.toBe(b.match.stateHash());
      return;
    }
    throw new Error('수리킷을 쓴 턴이 없음');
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

describe('AI 1:1: 서버가 AI 를 직접 돌려 본다', () => {
  /** 화면처럼 둔 AI 판 (내 턴은 봇, AI 턴은 GameScene.updateAi 와 같은 순서) */
  // 봇 씨앗: AI 턴이 여러 번 나오는 판 (TANK_RULES 2 의 사람 같은 AI 기준 — 어려움은 아슬아슬 맵에서 금방 끝낸다)
  const botSeeds = new Map<number, number>([[1234567, 3], [4000000001, 63], [77, 1]]);
  const aiPlay = (g: AiGame, botSeed = botSeeds.get(g.seed) ?? 6) => {
    const { setups, mapId, options } = aiGame(g);
    return botPlay(setups, mapId, g.seed, options, botSeed, 400, new Rng(g.seed ^ AI_RNG_SALT));
  };
  const games: AiGame[] = [
    { seed: 1234567, difficulty: 'normal', tank: 'tiger', items: ['repair', 'power'], oppTank: 'random', map: 'random', wind: 'normal', sudden: true },
    { seed: 4000000001, difficulty: 'hard', tank: 'random', items: ['double', 'power', 'power'], oppTank: 'dog', map: 'ledge', wind: 'fast', sudden: false },
    { seed: 77, difficulty: 'hard', tank: 'random', items: [], oppTank: 'random', map: 'sky', wind: 'slow', sudden: true, admin: true },
  ];

  it('같은 기록이면 같은 승패 · 같은 상태 (나눠서 확인해도 같다)', async () => {
    for (const g of games) {
      const p = aiPlay(g);
      expect(p.match.over).toBe(true);
      expect(p.log.filter((r) => r.ai).length).toBeGreaterThan(2);
      const v = await replayAi(g, clone(p.log));
      expect(v.done).toBe(true);
      expect(v.winner).toBe(p.match.winner);
      expect(v.match.stateHash()).toBe(p.match.stateHash());
      // AI 턴 1개씩 나눠서
      let from = null as Awaited<ReturnType<typeof replayAi>>['progress'] | null;
      let calls = 0;
      for (;;) {
        const c = await replayAi(g, clone(p.log), from, 1);
        calls++;
        if (c.done) {
          expect(c.winner).toBe(p.match.winner);
          expect(c.match.stateHash()).toBe(p.match.stateHash());
          break;
        }
        expect(c.progress.turns).toBeGreaterThan(from?.turns ?? -1);
        from = c.progress;
      }
      expect(calls).toBeGreaterThan(1);
    }
  }, 60_000);

  it('관리자: 랜덤은 열두빛 · 필살기 가득, 아니면 열두빛을 고를 수 없다', () => {
    expect(aiGame(games[2]).setups[0].tank).toBe('zodiac');
    expect(aiGame(games[2]).options.fullUlt).toEqual([0]);
    expect(aiGame({ ...games[0], tank: 'zodiac' }).setups[0].tank).toBe('tiger');
    expect(aiGame({ ...games[0], items: ['double', 'double', 'double'] }).setups[0].items).toEqual(['double', 'double']);
    expect(() => aiGame({ ...games[0], map: 'target' })).toThrow(VerifyError);
    expect(() => aiGame({ ...games[0], difficulty: 'easy' })).toThrow(VerifyError);
    expect(() => aiGame({ ...games[0], oppTank: 'zodiac' })).toThrow(VerifyError);
  });

  it('AI 턴을 바꾼 기록 (AI 가 빗나가게 · 덜 걷게 · 사람 턴으로) 은 VerifyError', async () => {
    const g = games[0];
    const p = aiPlay(g);
    const aiIdx = p.log.findIndex((r) => r.ai && r.input);
    expect(aiIdx).toBeGreaterThan(-1);
    const bad: ((l: TurnLog[]) => TurnLog[])[] = [
      (l) => { l[aiIdx].input!.power = Math.max(5, l[aiIdx].input!.power - 20); return l; },
      (l) => { l[aiIdx].input!.angle += 10; return l; },
      (l) => { l[aiIdx].input!.weapon = ((l[aiIdx].input!.weapon + 1) % 2) as 0; return l; },
      (l) => { l[aiIdx].input = null; return l; },
      (l) => { l[aiIdx].runs = [...l[aiIdx].runs, 1]; return l; },
      (l) => { delete l[aiIdx].ai; return l; },
      (l) => { const h = l.findIndex((r) => !r.ai); l[h].ai = 1; return l; },
      (l) => { l[aiIdx].used = [0]; l[aiIdx].usedAt = [0]; return l; },
    ];
    for (const f of bad) await expect(replayAi(g, f(clone(p.log)))).rejects.toThrow(VerifyError);
  }, 60_000);

  it('앞서 확인한 부분을 바꾸면 이어서 확인하지 않는다, 씨앗이 다르면 AI 가 다른 수를 둔다', async () => {
    const g = games[1];
    const p = aiPlay(g);
    const first = await replayAi(g, clone(p.log), null, 1);
    expect(first.done).toBe(false);
    const changed = clone(p.log);
    const h = changed.findIndex((r, i) => i < first.progress.turns && !r.ai && r.input);
    expect(h).toBeGreaterThanOrEqual(0);
    changed[h].input!.power = changed[h].input!.power === 100 ? 99 : changed[h].input!.power + 1;
    await expect(replayAi(g, changed, first.progress, 1)).rejects.toThrow(VerifyError);
    // 바꾸지 않았으면 이어서 끝까지
    let from = first.progress;
    for (;;) {
      const c = await replayAi(g, clone(p.log), from, 1);
      if (c.done) {
        expect(c.winner).toBe(p.match.winner);
        break;
      }
      from = c.progress;
    }
    await expect(replayAi({ ...g, seed: g.seed + 1 }, clone(p.log))).rejects.toThrow(VerifyError);
  }, 60_000);

  it('판이 끝나기 전에 멈춘 기록은 결과가 없다', async () => {
    const p = aiPlay(games[0]);
    const v = await replayAi(games[0], clone(p.log).slice(0, 2));
    expect(v.done).toBe(true);
    expect(v.winner).toBeNull();
  }, 60_000);
});

describe('판본', () => {
  it('TANK_RULES 는 마지막으로 정의한 마이그레이션의 _tank_const(rules) 와 같다', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const dir = new URL('../../../supabase/migrations/', import.meta.url);
    // 파일 이름 순으로 마지막에 _tank_const 를 다시 정의한 파일이 이긴다
    const last = readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((f) => readFileSync(new URL(f, dir), 'utf8'))
      .filter((sql) => /function public\._tank_const\(/.test(sql))
      .pop()!;
    const m = last.match(/when 'rules' then (\d+)/);
    expect(Number(m?.[1])).toBe(TANK_RULES);
  }, 60_000);

  it('정해 둔 판의 지문 (규칙이 바뀌어 같은 기록이 다른 결과를 내면 TANK_RULES · CLIENT_VERSION 을 올리고 여기를 고친다)', () => {
    const g = botPlay(roomSetups(seats2v2, 31337, 'random'), roomMap('random', 31337), 31337, roomOptions('normal', 'normal', roomMap('random', 31337)), 4242);
    const v = replay(roomSetups(seats2v2, 31337, 'random'), roomMap('random', 31337), 31337, roomOptions('normal', 'normal', roomMap('random', 31337)), clone(g.log));
    expect(`${v.winner}|${v.turns}|${v.match.stateHash().split('|').slice(0, 2).join('|')}|${v.match.terrain.hash()}`).toMatchInlineSnapshot(`"0|41|41|48819934|1263648757"`);
  });
});
