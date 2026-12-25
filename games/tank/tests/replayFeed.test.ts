import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { botPlay, type BotGame } from './bot';
import { Match } from '../src/game/match';
import { Rng } from '../src/game/rng';
import { AI_RNG_SALT, aiGame, replay, roomMap, roomOptions, roomSetups, targetSetups, type AiGame, type SeatIn, type TurnLog } from '../src/game/replay';
import {
  NO_REPLAY,
  REPLAY_AGAIN,
  REPLAY_BUTTON,
  REPLAY_END,
  REPLAY_LABEL,
  REPLAY_LEAVE,
  REPLAY_SPEEDS,
  ReplayFeed,
  drive,
  newMatch,
  nextSpeed,
  openReplay,
  recordOf,
  type ReplayData,
} from '../src/game/replayFeed';

/**
 * 방금 끝난 판 다시 보기 (src/game/replayFeed.ts · src/ui/replay.ts · GameScene 의 cfg.replay).
 *  1. 그대로 다시 본다: 봇이 둔 판의 턴 기록을, 화면이 쓰는 것과 같은 먹이기(ReplayFeed)로 다시 돌리면 끝 상태가 똑같다.
 *  2. 그대로가 아니면 열지 않는다 (openReplay → null) · 보는 중에 달라지면 더 주지 않는다 (next → null · check → false).
 *  3. 다시 보기는 결과 · 보상 · 저장으로 가는 길에 닿지 않는다 (소스를 읽어 본다).
 */

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

const seats2: SeatIn[] = [
  { id: 'a', name: 'A', tank: 'tiger', team: 0, items: ['double', 'power', 'repair'] },
  { id: 'b', name: 'B', tank: 'dragon', team: 1, items: ['repair', 'teleport'] },
];
const seats4: SeatIn[] = [
  { id: 'a', name: 'A', tank: 'tiger', team: 0, items: ['double', 'power', 'repair'] },
  { id: 'b', name: 'B', tank: 'random', team: 1, items: ['repair', 'teleport'] },
  { id: 'c', name: 'C', tank: 'pig', team: 0, items: ['power'] },
  { id: 'd', name: 'D', tank: 'sheep', team: 1, items: [] },
];
// 3명 (2:1) 이면 모자란 팀에 AI 가 들어온다 (roomSetups)
const seats3: SeatIn[] = seats4.slice(0, 3);

/** 방 대전 한 판을 봇으로 끝까지 (기기 쪽 턴 기록) */
function roomGame(players: SeatIn[], seed: number, map = 'random', mode = 'normal', wind = 'normal', botSeed = 7): BotGame {
  const mapId = roomMap(map, seed);
  return botPlay(roomSetups(players, seed, map), mapId, seed, roomOptions(wind, mode, mapId), botSeed);
}

/** AI 1:1 한 판: 내 턴은 봇, AI 턴은 화면(GameScene.updateAi)처럼 — 기록에는 AI 턴도 들어간다 (ai: 1) */
function aiMatch(g: AiGame, botSeed = 3): BotGame {
  const { setups, mapId, options } = aiGame(g);
  return botPlay(setups, mapId, g.seed, options, botSeed, 400, new Rng(g.seed ^ AI_RNG_SALT));
}

/**
 * 화면(GameScene)이 다시 보기를 돌리는 방식을 옮긴 것.
 *  · 턴 넘기기는 nextTurn 과 같은 순서: 끝났나 → startTurn → (물이 차올라) 끝났나 → net.turnStarted → 턴 재생 → net.turnDone.
 *  · net 은 ui/replay.ts 의 가짜 net 과 같은 일을 한다: turnStarted 에서 feed.next (AI 가 넘겨받은 턴이면 그 탱크를 AI 로),
 *    turnDone 에서 feed.check — 틀리면 거기서 멈춘다.
 *  · 한 턴의 재생은 onRemoteTurn → updateRemote 와 같은 순서: 걸음을 프레임마다 chunk 개씩, 바로 쓴 아이템은 걸음 수(usedAt)에 맞춰,
 *    떨어지면 승패 확인, 아니면 남은 아이템 → 방향 → 쏘기(없으면 넘기기).
 */
function watchLikeScreen(feed: ReplayFeed, m: Match, chunk: number): Match {
  for (;;) {
    if (m.over) return m;
    m.startTurn();
    if (m.over) return m;
    const rec = feed.next(m);
    if (!rec) return m;
    const t = m.cur;
    if (rec.ai && !t.ai) t.ai = 'normal';
    const steps: (1 | -1)[] = [];
    for (const r of rec.runs) for (let i = 0; i < Math.abs(r); i++) steps.push(r > 0 ? 1 : -1);
    const used = rec.used ?? [];
    let usedN = 0;
    let applied = 0;
    const due = (all = false) => {
      while (usedN < used.length) {
        if (!all && (rec.usedAt?.[usedN] ?? 0) > applied) break;
        m.useItemNow(used[usedN++]);
      }
    };
    due();
    let fell = false;
    for (let frame = 0; !fell; frame++) {
      let n = 0;
      due();
      while (applied < steps.length && n < chunk) {
        m.moveStep(steps[applied++]);
        n++;
        if (!t.alive) break;
        due();
      }
      if (!t.alive) fell = true;
      else if (applied >= steps.length) break;
      if (frame > 10_000) throw new Error('stuck');
    }
    if (fell) m.checkWinner();
    else {
      due(true);
      t.facing = rec.facing;
      if (rec.input) m.fire(rec.input);
      else m.skipTurn();
    }
    if (!feed.check(m.turn, m.stateHash())) return m;
  }
}

/** 끝난 판 → 다시 보기 기록 → 화면처럼 다시 돌린 판 (걸음 chunk 는 빠르기 1× · 2× · 4× 의 한 프레임 걸음 수쯤) */
function rewatch(g: BotGame, chunk = 3) {
  const data = recordOf(g.match, g.log, 1.5);
  if (!data) throw new Error('no replay data');
  const open = openReplay(data);
  if (!open) throw new Error('refused');
  const feed = open();
  const m = watchLikeScreen(feed, newMatch(data), chunk);
  return { data, open, feed, m };
}

/** 진짜 판과 끝 상태가 똑같다: 판 지문 · 이긴 팀 · 턴 수 · 탱크마다의 값(체력 · 준 피해 · 아이템 …) · 상장 집계 */
function expectSame(m: Match, real: Match) {
  expect(m.over).toBe(true);
  expect(m.stateHash()).toBe(real.stateHash());
  expect(m.winner).toBe(real.winner);
  expect(m.turn).toBe(real.turn);
  const a = m.snapshot();
  const b = real.snapshot();
  expect(a.tanks).toEqual(b.tanks);
  expect(a.awards).toEqual(b.awards);
  expect(a.terrain).toEqual(b.terrain);
  expect(a.water).toEqual(b.water);
}

describe('방금 끝난 판을 그대로 다시 본다', () => {
  it('방 대전 1:1 (아이템 · 필살기 · 시간 초과가 섞인 판) — 빠르기와 상관없이 같은 끝', () => {
    const g = roomGame(seats2, 20261225, 'valley');
    expect(g.match.over).toBe(true);
    expect(g.log.length).toBeGreaterThan(6);
    for (const chunk of [1, 3, 6, 12, 1000]) {
      const { feed, m } = rewatch(g, chunk);
      expect(feed.matches(m)).toBe(true);
      expect(feed.left).toBe(0);
      expectSame(m, g.match);
    }
  });

  it('여러 맵 · 사람 수 · 모드 · 바람 (초보 모드는 사람 탄만 휜다)', () => {
    const games = [
      roomGame(seats4, 11, 'random', 'normal', 'fast', 5),
      roomGame(seats4, 12, 'random', 'easy', 'slow', 6),
      roomGame(seats3, 13, 'random', 'normal', 'normal', 7),
      roomGame(seats2, 14, 'random', 'easy', 'normal', 8),
      roomGame(seats2, 15, 'random', 'normal', 'slow', 9),
    ];
    for (const g of games) {
      expect(g.match.over).toBe(true);
      const { feed, m } = rewatch(g);
      expect(feed.matches(m)).toBe(true);
      expectSame(m, g.match);
    }
  });

  it('AI 1:1 (보통 · 어려움): AI 턴도 기록대로 돌린다 — AI 를 다시 계산하지 않는다', () => {
    const games: AiGame[] = [
      { seed: 101, difficulty: 'normal', tank: 'tiger', items: ['double', 'repair'], oppTank: 'random', map: 'random', wind: 'slow', sudden: true },
      { seed: 202, difficulty: 'hard', tank: 'random', items: ['power'], oppTank: 'dragon', map: 'valley', wind: 'normal', sudden: true },
      { seed: 303, difficulty: 'normal', tank: 'random', items: [], oppTank: 'random', map: 'random', wind: 'fast', sudden: false, admin: true },
    ];
    for (const game of games) {
      const g = aiMatch(game);
      expect(g.match.over).toBe(true);
      expect(g.log.some((r) => r.ai === 1)).toBe(true);
      expect(g.log.some((r) => !r.ai)).toBe(true);
      const { feed, m } = rewatch(g);
      expect(feed.matches(m)).toBe(true);
      expectSame(m, g.match);
    }
  });

  it('물이 차올라 끝난 판 (마지막 턴은 기록 없이 시작하자마자 끝난다)', () => {
    // 서든데스를 일찍 켜고 아무도 쏘지 않는 판: 물이 차올라 턴을 시작하는 순간 끝난다
    const setups = roomSetups(seats2, 77, 'valley');
    const mapId = roomMap('valley', 77);
    const real = new Match(setups, mapId, 77, { ...roomOptions('normal', 'normal', mapId), sudden: 2 });
    const log: TurnLog[] = [];
    while (!real.over && log.length < 300) {
      real.startTurn();
      if (real.over) break;
      log.push({ turn: real.turn, runs: [], input: null, facing: real.cur.facing, used: [], usedAt: [] });
      real.skipTurn();
    }
    expect(real.over).toBe(true);
    expect(real.water).not.toBeNull();
    // 마지막 기록의 턴을 계산한 뒤에는 끝나지 않았고, 다음 턴을 시작하려다 물에 잠겨 끝났다 (그 턴은 기록도 번호도 없다)
    expect(real.lastFlood?.hits.some((h) => h.dead)).toBe(true);
    expect(real.turn).toBe(log.length);
    expect(replay(setups, mapId, 77, real.options, log.slice()).match.stateHash()).toBe(real.stateHash());
    const { feed, m } = rewatch({ match: real, log });
    expect(feed.matches(m)).toBe(true);
    expectSame(m, real);
  });

  it('자리를 비운 사람의 탱크를 AI 가 넘겨받은 판: 기록의 ai 표시대로 그 턴부터 AI 탱크로 돌린다 (초보 모드 — 사람 탄만 휜다)', () => {
    const seed = 4242;
    const setups = roomSetups(seats2, seed, 'valley');
    const mapId = roomMap('valley', seed);
    const options = roomOptions('normal', 'easy', mapId);
    const real = new Match(setups, mapId, seed, options);
    const r = new Rng(99);
    const log: TurnLog[] = [];
    while (!real.over && log.length < 300) {
      real.startTurn();
      if (real.over) break;
      const t = real.cur;
      // 5턴째부터 2번 탱크는 AI 가 조종한다 (GameScene.takeover)
      if (real.turn >= 5 && t.idx === 1 && !t.ai) t.ai = 'normal';
      const enemy = real.tanks.find((o) => o.alive && o.team !== t.team) ?? t;
      const facing: 1 | -1 = enemy.x >= t.x ? 1 : -1;
      const input = { angle: r.int(t.def.angleMin, t.def.angleMax), facing, power: Math.round(r.range(35, 95) * 10) / 10, weapon: 0 as const, itemSlot: null };
      const rec: TurnLog = { turn: real.turn, runs: [], input, facing, used: [], usedAt: [] };
      if (t.ai) rec.ai = 1;
      log.push(rec);
      t.facing = facing;
      real.fire(input);
    }
    if (!real.over) real.startTurn();
    expect(real.over).toBe(true);
    expect(log.some((x) => x.ai === 1)).toBe(true);
    const { data, feed, m } = rewatch({ match: real, log });
    expect(feed.matches(m)).toBe(true);
    expectSame(m, real);
    expect(m.tanks[1].ai).toBe('normal');
    expect(m.tanks[0].ai).toBeFalsy();
    // 처음 설정에는 넘겨받기가 없다 (사람 탱크로 시작한다)
    expect(data.setups[1].ai).toBeFalsy();
    // ai 표시가 빠지면 (그 탱크를 끝까지 사람으로 돌리면) 탄이 휘어 다른 판이 된다 → 열지 않는다
    const plain = clone(data);
    for (const rec of plain.log) delete rec.ai;
    expect(openReplay(plain)).toBeNull();
  });

  it('다시 보기 기록은 진짜 판을 건드리지 않고, 서버가 다시 돌리는 것(replay)과 같은 끝을 낸다', () => {
    const g = roomGame(seats4, 31);
    const before = g.match.stateHash();
    const { data, m } = rewatch(g);
    expect(g.match.stateHash()).toBe(before);
    const server = replay(data.setups, data.mapId, data.seed, data.options, data.log);
    expect(server.match.stateHash()).toBe(m.stateHash());
    expect(server.winner).toBe(m.winner);
    // 기록은 떠 둔 것이다 (진짜 판의 기록 · 설정을 나중에 고쳐도 다시 보기는 그대로)
    g.log[0].runs.push(5);
    expect(data.log[0].runs).not.toContain(5);
    expect(data.setups).not.toBe(g.match.setups);
    expect(data.hash).toBe(before);
    expect(data.winner).toBe(g.match.winner ?? -1);
    expect(data.speed).toBe(1.5);
  });

  it("'한 번 더': 같은 기록으로 새 먹이기를 몇 번이고 — 매번 같은 끝", () => {
    const g = roomGame(seats2, 41);
    const { data, open } = rewatch(g);
    for (let i = 0; i < 3; i++) {
      const feed = open();
      const m = drive(feed, newMatch(data));
      expect(feed.matches(m)).toBe(true);
      expectSame(m, g.match);
    }
  });
});

describe('그대로가 아니면 보여 주지 않는다', () => {
  const g = roomGame(seats2, 20261225, 'valley');
  const good = recordOf(g.match, g.log, 1.5)!;

  it('끝나지 않은 판 · 처음부터의 기록이 없는 기기 · 백발백중에는 기록이 없다 (버튼을 달지 않는다)', () => {
    expect(good).not.toBeNull();
    expect(recordOf(g.match, null, 1.5)).toBeNull();
    const mid = botPlay(roomSetups(seats2, 5, 'valley'), roomMap('valley', 5), 5, roomOptions('normal', 'normal', roomMap('valley', 5)), 7, 3);
    expect(mid.match.over).toBe(false);
    expect(recordOf(mid.match, mid.log, 1.5)).toBeNull();
    const target = new Match(targetSetups(1), 'target', 9, { sudden: 0 });
    expect(target.practice).toBe(true);
    expect(recordOf(target, [], 1.5)).toBeNull();
  });

  // 판 끝(GameScene.finish)이 결과 화면을 띄우기 전에 recordOf 를 부른다. 중간에 다른 기기에서 판 상태를 받아 이어 온 기기의 앞 기록은
  // 턴 번호만 확인한 것(completeLog)이라 모양이 틀릴 수 있다 — 거기서 던지면 결과 화면이 뜨지 않는다. 던지지 말고 '기록 없음'이어야 한다
  it('모양이 틀린 기록 (다른 기기에서 받은 앞 기록) 에도 던지지 않는다 — 기록 없음(null)', () => {
    const broken: [string, unknown[]][] = [
      ['걸음(runs)이 없다', [{ turn: 1 }, { turn: 2 }]],
      ['걸음이 배열이 아니다', [{ turn: 1, runs: 5, input: null, facing: 1 }]],
      ['쓴 아이템(used)이 배열이 아니다', [{ turn: 1, runs: [], input: null, facing: 1, used: 5 }]],
      ['쓴 때(usedAt)가 배열이 아니다', [{ turn: 1, runs: [], input: null, facing: 1, used: [0], usedAt: 3 }]],
      ['기록이 아니다', [null, 7, 'x']],
    ];
    for (const [name, log] of broken) {
      let out: ReplayData | null | undefined;
      expect(() => (out = recordOf(g.match, log as TurnLog[], 1.5)), name).not.toThrow();
      expect(out, name).toBeNull();
    }
    // 기록 자체가 배열이 아니어도
    expect(() => recordOf(g.match, {} as unknown as TurnLog[], 1.5)).not.toThrow();
    expect(recordOf(g.match, {} as unknown as TurnLog[], 1.5)).toBeNull();
  });

  it('끝 상태 · 이긴 팀 · 씨앗 · 설정 · 기록이 하나라도 다르면 열지 않는다', () => {
    expect(openReplay(good)).not.toBeNull();
    const bad: [string, (d: ReplayData) => void][] = [
      ['끝 지문', (d) => (d.hash = `${d.hash}x`)],
      ['이긴 팀', (d) => (d.winner = d.winner === 0 ? 1 : 0)],
      ['씨앗', (d) => (d.seed += 1)],
      ['맵', (d) => (d.mapId = d.mapId === 'valley' ? 'sky' : 'valley')],
      ['마지막 턴이 빠졌다', (d) => void d.log.pop()],
      ['첫 턴이 빠졌다', (d) => void d.log.shift()],
      ['턴이 남는다', (d) => void d.log.push({ ...d.log[d.log.length - 1], turn: d.log.length + 1 })],
      ['턴 번호가 어긋난다', (d) => (d.log[2].turn = 9)],
      ['모양이 틀린 기록', (d) => (d.log[1].runs = [0])],
      ['쏜 턴을 넘긴 턴으로', (d) => (d.log.find((x) => x.input)!.input = null)],
    ];
    for (const [name, change] of bad) {
      const d = clone(good);
      change(d);
      expect(openReplay(d), name).toBeNull();
    }
  });

  it('보는 중에 판이 달라지면 그 턴에서 멈춘다 (next → null · check → false) · 끝까지 가도 끝이 아니다', () => {
    const open = openReplay(good)!;
    // 1. 다른 판(씨앗이 다르다)에 물리면 첫 턴부터 주지 않는다
    const other = new Match(good.setups, good.mapId, good.seed + 1, good.options);
    const f1 = open();
    other.startTurn();
    expect(f1.next(other)).toBeNull();
    expect(f1.broken).toBe(true);
    expect(f1.matches(other)).toBe(false);

    // 2. 3턴째를 기록과 다르게 계산하면 (쏜 턴을 넘겼다) 그 턴의 맞춰 보기에서 걸린다
    const f2 = open();
    const m = newMatch(good);
    let stoppedAt = 0;
    for (;;) {
      m.startTurn();
      const rec = f2.next(m)!;
      expect(rec).not.toBeNull();
      if (m.turn === 3) {
        m.skipTurn();
        expect(f2.check(m.turn, m.stateHash())).toBe(false);
        stoppedAt = m.turn;
        break;
      }
      const t = m.cur;
      for (const n of rec.runs) for (let i = 0; i < Math.abs(n); i++) m.moveStep(n > 0 ? 1 : -1);
      if (!t.alive) m.checkWinner();
      else if (rec.input) m.fire(rec.input);
      else m.skipTurn();
      // 아이템을 걸음 사이에 쓰지 않아 달라졌을 수도 있다 — 그러면 그 턴에서 걸리면 된다
      if (!f2.check(m.turn, m.stateHash())) {
        stoppedAt = m.turn;
        break;
      }
    }
    expect(stoppedAt).toBeGreaterThan(0);
    expect(stoppedAt).toBeLessThanOrEqual(3);
    expect(f2.broken).toBe(true);
    // 한 번 틀어지면 더 주지 않고, 끝으로 치지도 않는다
    m.startTurn();
    expect(f2.next(m)).toBeNull();
    expect(f2.check(m.turn, m.stateHash())).toBe(false);
    expect(f2.matches(m)).toBe(false);

    // 3. 턴을 건너뛰어 맞춰 보면 (계산한 턴 수가 준 기록 수와 다르다) 틀린 것이다
    const f3 = open();
    const m3 = newMatch(good);
    m3.startTurn();
    expect(f3.next(m3)).not.toBeNull();
    expect(f3.check(2, m3.stateHash())).toBe(false);

    // 4. 끝나지 않은 판은 끝이 아니다
    const f4 = open();
    const m4 = newMatch(good);
    m4.startTurn();
    expect(f4.matches(m4)).toBe(false);
  });
});

describe('화면 글 · 빠르기', () => {
  it('다시 보기를 넣은 게임들이 같은 글을 쓴다', () => {
    expect(REPLAY_BUTTON).toBe('🎬 다시 보기');
    expect(REPLAY_LABEL).toBe('다시 보기 — 기록되지 않아요');
    expect(REPLAY_END).toBe('다시 보기 끝');
    expect(REPLAY_AGAIN).toBe('한 번 더');
    expect(REPLAY_LEAVE).toBe('나가기');
    expect(NO_REPLAY).toBe('이 판은 다시 볼 수 없어요');
  });
  it('빠르기는 1× → 2× → 4× → 1×', () => {
    expect([...REPLAY_SPEEDS]).toEqual([1, 2, 4]);
    expect(nextSpeed(1)).toBe(2);
    expect(nextSpeed(2)).toBe(4);
    expect(nextSpeed(4)).toBe(1);
    expect(nextSpeed(3)).toBe(1);
  });
});

// ---------- 소스를 읽어 본다: 다시 보기는 결과를 내는 길에 닿지 않는다 ----------

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
/** 주석을 뺀 코드 (주석에는 '올리지 않는다' 같은 설명이 있다) */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
/** from 부터 to 가 처음 나오는 곳까지 (둘 다 꼭 있어야 한다) */
function part(src: string, from: string, to: string): string {
  const a = src.indexOf(from);
  expect(a, from).toBeGreaterThanOrEqual(0);
  const b = src.indexOf(to, a + from.length);
  expect(b, to).toBeGreaterThan(a);
  return src.slice(a, b);
}

describe('다시 보기는 기록 · 보상 길에 닿지 않는다 (소스)', () => {
  const view = read('../src/ui/replay.ts');
  const scene = read('../src/scenes/GameScene.ts');
  const shell = read('../src/ui/app.ts');

  it('다시 보기 화면(ui/replay.ts): 서버 · 방 · 전적 · 미션 · 저장 · 결과 화면 · 승패 음악을 쓰지 않는다', () => {
    const src = code(view);
    // 가져오는 모듈은 이 넷뿐 (protocol · GameScene 은 타입만)
    const imports = [...src.matchAll(/^import\s+(type\s+)?[^;]*?from\s+'([^']+)';/gm)].map((x) => `${x[1] ? 'type ' : ''}${x[2]}`);
    expect(imports.sort()).toEqual(['../game/replayFeed', './app', 'type ../net/protocol', 'type ../scenes/GameScene']);
    expect(src).not.toMatch(/\bimport\s*\(/);
    const fromApp = /import \{([^}]*)\} from '\.\/app';/.exec(src)![1].split(',').map((x) => x.trim()).sort();
    expect(fromApp).toEqual(['app', 'closeOver', 'launchOver', 'toast']);
    for (const banned of [
      'backend',
      'Backend',
      'finishMatch',
      'finishAi',
      'endGame',
      'quitGame',
      'forfeit',
      'leave()',
      'record',
      'Recorder',
      'recordTarget',
      'showResult',
      'fillResultMissions',
      'mission',
      'Mission',
      'localStorage',
      'sessionStorage',
      'storage',
      'save(',
      'coin',
      'rank',
      'Ranking',
      'touchRoom',
      'supabase',
      'fetch(',
      'music',
      'sfx',
      'launchGame',
      'closeGame',
      'screen(',
      'state.',
      'chat',
      'quitNote',
      'resume',
    ]) {
      expect(src, banned).not.toContain(banned);
    }
    // 장면에 주는 끝 · 나가기는 여기서 만든 함수다: 끝은 맞춰 보고 끝 창만, 나가기는 닫기만
    expect(src).toContain('onEnd: () => (scene && feed.matches(scene.matchState) ? finished() : refuse())');
    expect(src).toContain('onQuit: leave');
    expect(src).toContain('const leave = () => void close();');
    // 닫기는 결과 화면으로 돌아가는 것뿐
    expect(part(src, 'const close = () => {', '};')).toContain('closeOver();');
    // 가짜 net: 보내는 것은 버리고, 턴마다 먹이기에서 받아 넣고 맞춰 본다 (틀리면 닫는다)
    expect(src).toContain('sendLive: () => undefined');
    expect(src).toContain('sendTurn: () => undefined');
    expect(src).toContain('const rec = feed.next(m);');
    expect(src).toContain('if (!rec || !scene) return refuse();');
    expect(src).toContain('if (!feed.check(turn, hash)) refuse();');
    expect(part(src, 'const refuse = () => {', '\n  };')).toContain('toast(NO_REPLAY)');
    // 열기 전에 먼저 돌려 본다 — 안 되면 열지 않고 알린다
    expect(part(src, 'function watchReplay(', '\n}')).toMatch(/const open = openReplay\(data\);\s*if \(!open\) return void toast\(NO_REPLAY\);/);
    // 화면 글은 한 곳(replayFeed.ts)의 것을 쓴다
    for (const name of ['REPLAY_BUTTON', 'REPLAY_LABEL', 'REPLAY_END', 'REPLAY_AGAIN', 'REPLAY_LEAVE', 'NO_REPLAY']) expect(src, name).toContain(name);
  });

  it('먹이기(game/replayFeed.ts)는 판 규칙만 쓰는 순수 모듈이다', () => {
    const src = code(read('../src/game/replayFeed.ts'));
    const imports = [...src.matchAll(/from\s+'([^']+)';/g)].map((x) => x[1]).sort();
    expect(imports).toEqual(['../data/maps', './match', './replay', './types']);
    for (const banned of ['localStorage', 'document', 'window', 'fetch(', 'Phaser', 'Math.random', 'Date.now', 'backend', 'mission', 'coin']) expect(src, banned).not.toContain(banned);
  });

  it('장면(GameScene): 다시 보기에서는 사람 조작 · AI 계산 · 감정 표현 · 첫 판 안내 저장 · 승패 음악이 없다', () => {
    // 모든 턴을 턴 기록으로 (사람도 AI 도 아니다) · 내 탱크가 없다
    expect(part(scene, 'private controlOf(t: TankState): Control {', '\n  }')).toMatch(/\{\s*(\/\/[^\n]*\s*)?if \(this\.cfg\.replay\) return 'remote';/);
    expect(part(scene, 'private viewer(): TankState | null {', '\n  }')).toMatch(/\{\s*(\/\/[^\n]*\s*)?if \(this\.cfg\.replay\) return null;/);
    // 조작 · 감정 표현을 받지 않는다 (함수의 첫 줄)
    expect(part(scene, 'private onControl(e: ControlEvent) {', '\n  }')).toMatch(/^private onControl\(e: ControlEvent\) \{\s*if \(this\.cfg\.replay\) return;/);
    expect(part(scene, 'this.hud.onEmote = (i) => {', '};')).toMatch(/^this\.hud\.onEmote = \(i\) => \{\s*if \(cfg\.replay\) return;/);
    // 첫 판 안내를 '봤다'고 기기에 적지 않는다 (장면에서 기기 저장에 쓰는 곳은 여기뿐)
    const coach = part(scene, 'private coachShot(power: number) {', '\n  }');
    expect(coach.indexOf('if (this.cfg.replay) return;')).toBeGreaterThan(0);
    expect(coach.indexOf('if (this.cfg.replay) return;')).toBeLessThan(coach.indexOf('coachSeen('));
    expect(code(scene).match(/\bcoachSeen\(\);/g)!.length).toBe(1);
    expect(code(scene).match(/localStorage\.setItem\(/g)!.length).toBe(1);
    expect(part(scene, 'function coachSeen() {', '\n}')).toContain('localStorage.setItem(COACH_KEY');
    // 나가기: 묻지 않고 다시 보기의 닫기만 (진짜 판의 나가기 확인 · 패배 안내보다 먼저 돌아간다)
    const quit = part(scene, 'this.quitBtn.onclick = () => {', '\n    };');
    expect(quit.indexOf('if (cfg.replay) return cfg.onQuit();')).toBeGreaterThan(0);
    expect(quit.indexOf('if (cfg.replay) return cfg.onQuit();')).toBeLessThan(quit.indexOf('confirm('));
    expect(quit.indexOf('if (cfg.replay) return cfg.onQuit();')).toBeLessThan(quit.indexOf('quitNote'));
    // 끝: 승리 · 패배 곡과 효과음은 진짜 판에서만, 다시 보기의 판에는 다시 보기 기록을 달지 않는다
    const fin = part(scene, 'private finish() {', '\n  }');
    expect(fin).toMatch(/if \(!this\.cfg\.replay\) \{\s*music\.play\(won \? 'win' : 'lose'\);\s*if \(won\) sfx\.win\(\);\s*else sfx\.lose\(\);\s*\}/);
    expect(code(scene).match(/music\.play\(won/g)!.length).toBe(1);
    expect(code(scene).match(/sfx\.(win|lose)\(\)/g)!.length).toBe(2);
    expect(fin).toContain('replay: this.cfg.replay ? undefined : (recordOf(m, this.log, this.baseSpeed) ?? undefined),');
    // 빠르기 · 멈춤은 다시 보기에서만 일한다
    expect(part(scene, '  setRate(rate: number) {', '\n  }')).toContain('if (!this.cfg.replay) return;');
    expect(part(scene, '  setPaused(on: boolean) {', '\n  }')).toContain('if (!this.cfg.replay) return;');
    // HUD 에 표시를 달아 조작 버튼을 숨긴다 (style.css .hud.replay)
    expect(scene).toContain("if (cfg.replay) this.hud.root.classList.add('replay');");
    const css = read('../src/style.css');
    expect(part(css, '.hud.replay .touch-pad,', '}')).toContain('display: none;');
  });

  it('결과 화면은 다시 그리지 않고 숨겨 둔다 (app.ts launchOver · closeOver) — 진짜 결과와 그 버튼이 그대로 남는다', () => {
    const over = code(part(shell, 'export function launchOver(', '\nexport function closeOver('));
    for (const banned of ['innerHTML', 'cleanupScreen', 'screen(']) expect(over, banned).not.toContain(banned);
    const back = code(part(shell, 'export function closeOver() {', '\n}'));
    for (const banned of ['innerHTML', 'cleanupScreen', 'screen(', 'keepResult', "'win'", "'lose'"]) expect(back, banned).not.toContain(banned);
    expect(back).toContain("app.classList.remove('hidden');");
    // 다른 화면 · 새 판이 열리면 다시 보기부터 닫힌다
    expect(part(shell, 'export function screen(', '\n}')).toContain('dropOver();');
    expect(part(shell, 'export function launchGame(', '\n}')).toContain('dropOver();');
  });

  it('결과 화면에 버튼을 다는 곳은 AI 전 · 방 대전의 진짜 판 끝 두 곳 — 판 요약의 기록(s.replay)이 있을 때만', () => {
    for (const file of ['../src/ui/offline.ts', '../src/ui/online.ts']) {
      const src = code(read(file));
      expect(src.match(/offerReplay\(/g)!.length, file).toBe(1);
      expect(src, file).toContain('offerReplay(s.replay);');
    }
    expect(part(code(view), 'export function offerReplay(', '\n}')).toContain('if (!data || !row || row.querySelector(\'#replay\')) return;');
  });
});
