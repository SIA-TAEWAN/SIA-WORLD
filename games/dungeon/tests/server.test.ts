/**
 * 서버 기록 조각 (supabase/functions/_shared/dungeon/server.ts · dungeon-finish · 176_dungeon.sql · src/net/chunks.ts).
 *  - 봇 판을 화면처럼 조각(장 깸 · 장 시작 = 저장 지점 · 끝 · 일정 틱)으로 잘라, 서버처럼 조각마다 JSON(jsonb)을 거쳐 이어 돌려도 살아 있는 판과 같다
 *  - 저장 지점에서 이어하기 (그 뒤 조각을 다시 돌려도 같다)
 *  - 바꾼 기록은 결과가 다르거나 받지 않는다
 *  - SQL 상수 = 규칙 코드
 *  - ChunkSender: 저장 지점에서 붙이기를 멈춤 · 답을 잃은 조각 · 한 번 다시 보내고 멈춤
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { botCommands, botInput, newBotMemo } from '../src/bot.ts';
import { DUNGEON_RULES, LogWriter, ReplayError, hashState, isOver, step, type ClassId, type Command, type GameState } from '../src/rules.ts';
import {
  SERVER, chunkResult, isSavePoint, newRunState, replayChunk, viaJson,
} from '../../../supabase/functions/_shared/dungeon/server.ts';
import { ApiError, type ChunkAnswer, type DungeonApi } from '../src/net/api.ts';
import { ChunkSender, type Piece } from '../src/net/chunks.ts';
import { Run, pieceAfterTick } from '../src/game/run.ts';

const same = (a: GameState, b: GameState) => hashState(viaJson(a)) === hashState(viaJson(b));

/** 화면(main.ts)처럼 봇으로 놀며 조각을 자른다: 'clear' → mid, 'chapter' → save, 끝 → final, cutTicks 마다 mid */
function playPieces(seed: number, classes: ClassId[], maxTicks: number, cutTicks: number) {
  const s = newRunState(seed, classes);
  const memos = classes.map(() => newBotMemo());
  let w = new LogWriter();
  const pieces: (Piece & { hash: string; tick: number })[] = [];
  const cut = (kind: 'mid' | 'save' | 'final') => {
    pieces.push({ log: w.toString(), cmds: w.commandsText(), ticks: w.ticks, final: kind === 'final', save: kind === 'save', hash: hashState(viaJson(s)), tick: s.tick });
    w = new LogWriter();
  };
  while (!isOver(s) && s.tick < maxTicks) {
    const cmds: Command[] = [];
    classes.forEach((_, pi) => cmds.push(...botCommands(s, pi, memos[pi]).map((c) => ({ ...c, tick: s.tick }))));
    const inp = classes.map((_, pi) => botInput(s, pi, memos[pi]));
    w.push(inp, cmds);
    step(s, inp, cmds);
    let done = false;
    for (const e of s.events) {
      if (e.t === 'clear') { cut('mid'); done = true; } else if (e.t === 'chapter') { cut('save'); done = true; } else if (e.t === 'end' || e.t === 'over') { cut('final'); done = true; }
    }
    if (!done && w.ticks >= cutTicks) cut('mid');
  }
  if (w.ticks > 0 && !isOver(s)) cut('mid');
  return { live: s, pieces };
}

/** dungeon-finish 처럼: 앞 조각 상태(jsonb 를 거친 것)에서 이어 돌리기 */
function serverRun(seed: number, classes: ClassId[], pieces: Piece[], from: GameState | null = null) {
  let stored: GameState | null = from;
  let save: GameState | null = null;
  const results = [];
  for (const p of pieces) {
    const state = stored ? viaJson(stored) : newRunState(seed, classes);
    replayChunk(state, p.log, p.cmds);
    const r = chunkResult(state);
    state.events = [];
    const final = p.final || r.over;
    if (!final && isSavePoint(state)) save = viaJson(state);
    results.push({ r, save: !final && isSavePoint(state), state: viaJson(state) });
    stored = final ? null : viaJson(state);
  }
  return { results, save, last: results[results.length - 1] };
}

describe('서버 조각 다시 돌리기', () => {
  const seed = 4242;
  const classes: ClassId[] = ['knight'];
  const { live, pieces } = playPieces(seed, classes, 70_000, 9_000);

  it('조각마다 jsonb 를 거쳐 이어 돌려도 살아 있는 판과 같다', () => {
    expect(pieces.length).toBeGreaterThan(3);
    const { results, last } = serverRun(seed, classes, pieces);
    results.forEach((res, i) => expect(hashState(res.state)).toBe(pieces[i].hash));
    expect(same(last.state, live)).toBe(true);
    expect(last.r.best).toBe(live.best);
    expect(last.r.cleared).toBe(chunkResult(live).cleared);
  });

  it('조각은 서버 한계 안 · 저장 지점은 장 시작', () => {
    for (const p of pieces) expect(p.ticks).toBeLessThanOrEqual(SERVER.chunkTicks);
    const { results } = serverRun(seed, classes, pieces);
    pieces.forEach((p, i) => { if (p.save) { expect(results[i].save).toBe(true); expect(results[i].state.phase).toBe('intro'); } });
  });

  it('저장 지점에서 이어하기: 그 뒤 조각을 다시 돌려도 같다', () => {
    const at = pieces.findIndex((p) => p.save);
    if (at < 0) return; // 봇이 1장을 못 깸 (엔진이 바뀌는 중)
    const head = serverRun(seed, classes, pieces.slice(0, at + 1));
    expect(head.save).not.toBeNull();
    const tail = serverRun(seed, classes, pieces.slice(at + 1), head.save);
    expect(same(tail.last.state, live)).toBe(true);
  });

  it('바꾼 기록은 결과가 다르다 · 이상한 기록은 받지 않는다', () => {
    const i = pieces.findIndex((p) => p.ticks > 500 && !p.final);
    const p = pieces[i];
    // 입력 한 줄을 다른 값으로 (같은 틱 수)
    const parts = p.log.split(',');
    const k = Math.floor(parts.length / 2);
    const [, n] = parts[k].split(':');
    parts[k] = `${(16).toString(36)}:${n}`;
    const changed = parts.join(',') === p.log ? parts.map((q) => `0:${q.split(':')[1]}`).join(',') : parts.join(',');
    const tampered = [...pieces.slice(0, i), { ...p, log: changed }, ...pieces.slice(i + 1)];
    const { last } = serverRun(seed, classes, tampered);
    expect(same(last.state, live)).toBe(false);

    const st = newRunState(seed, classes);
    expect(() => replayChunk(st, 'zz:zz:zz')).toThrow(ReplayError);
    expect(() => replayChunk(newRunState(seed, classes), `0:${(SERVER.chunkTicks + 1).toString(36)}`)).toThrow(ReplayError);
    expect(() => replayChunk(newRunState(seed, classes), '0:a', 'nope')).toThrow(ReplayError);
    expect(() => replayChunk(newRunState(seed, classes), '0:a', 5 as unknown as string)).toThrow(ReplayError);
    // 1인 판에 2P 입력 비트
    expect(() => replayChunk(newRunState(seed, classes), `${(1 << 12).toString(36)}:a`)).toThrow(ReplayError);
  });

  it('둘이 하기 판도 같은 방식 (방장이 두 사람 입력을 보냄)', () => {
    const duo: ClassId[] = ['knight', 'mage'];
    const r = playPieces(77, duo, 20_000, 6_000);
    const { last } = serverRun(77, duo, r.pieces);
    expect(same(last.state, r.live)).toBe(true);
    expect(last.r.scores.length).toBe(2);
    expect(last.r.present).toEqual([true, true]);
    expect(last.r.alone).toBe(false);
  });
});

describe('SQL 상수 = 규칙 코드', () => {
  it('_dungeon_const (가장 늦은 정의)', () => {
    const dir = join(__dirname, '../../../supabase/migrations');
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    let text = '';
    for (const f of files) {
      const t = readFileSync(join(dir, f), 'utf8');
      const m = /function public\._dungeon_const\(\)[\s\S]*?select '(\{[^']*\})'::jsonb/.exec(t);
      if (m) text = m[1];
    }
    const k = JSON.parse(text);
    expect(k.rules).toBe(DUNGEON_RULES);
    expect(k.chunkTicks).toBe(SERVER.chunkTicks);
    expect(k.maxDays).toBe(SERVER.maxDays);
    expect(k.chapters).toBe(SERVER.chapters);
    expect(SERVER.cutTicks).toBeLessThan(SERVER.chunkTicks);
  });
});

describe('ChunkSender', () => {
  const answer = (seq: number, final = false): ChunkAnswer => ({ seq, final, saved: false, chapter: 1, cleared: 0, players: [], duoRank: null });
  const piece = (ticks: number, o: Partial<Piece> = {}): Piece => ({ log: `0:${ticks.toString(36)}`, cmds: '', ticks, final: false, save: false, ...o });
  function fakeApi(behave: (call: { seq: number; log: string; cmds: string; final: boolean }, n: number) => ChunkAnswer | Error) {
    const calls: { seq: number; log: string; cmds: string; final: boolean }[] = [];
    const api = {
      async chunk(_run: string, seq: number, log: string, cmds: string, final: boolean) {
        const c = { seq, log, cmds, final };
        calls.push(c);
        const r = behave(c, calls.length);
        if (r instanceof Error) throw r;
        return r;
      },
    } as unknown as DungeonApi;
    return { api, calls };
  }
  const noSleep = { sleep: async () => {} };

  it('앞 조각이 못 가면 이어 붙이되 저장 지점에서 멈춘다', async () => {
    let fail = true;
    const { api, calls } = fakeApi((c) => (fail ? new Error('offline') : answer(c.seq + 1)));
    const s = new ChunkSender(api, 'r', 0, { retryMs: [], ...noSleep });
    await s.push(piece(10, { cmds: '1.0.skip.0' }));
    expect(s.stalled).toBe(true);
    await s.push(piece(20, { save: true }));
    // 멈춰 있던 첫 묶음(조각 1)을 먼저 그대로 → 실패 → 다시 멈춤
    fail = false;
    await s.retry();
    await s.push(piece(30));
    await s.idle();
    expect(s.waiting).toBe(false);
    const sent = calls.filter((_, i) => i >= 2);
    expect(sent[0].log).toBe('0:a'); // 처음 묶음 그대로
    expect(sent[1].log).toBe('0:k'); // 저장 지점 조각은 따로 (뒤 조각과 안 붙임)
    expect(sent[2].log).toBe('0:u');
    expect(s.seq).toBe(3);
  });

  it('답만 잃은 조각 (통신 오류 뒤 다시 보냈더니 stale seq, 서버 seq = 지금 + 1) 은 닿은 것으로', async () => {
    let n = 0;
    // 1번: 서버에 닿았지만 답을 잃음(통신 오류) → 2번(같은 seq 다시): stale seq (서버 seq + 1) → 닿은 것
    const { api, calls } = fakeApi((c) => (++n === 1 ? new Error('offline') : n === 2 ? new ApiError('stale seq', c.seq + 1) : answer(c.seq + 1)));
    const s = new ChunkSender(api, 'r', 4, noSleep);
    await s.push(piece(5));
    await s.push(piece(6, { final: true }));
    await s.idle();
    expect(calls.map((c) => c.seq)).toEqual([4, 4, 5]);
    expect(s.seq).toBe(6);
    expect(s.finished).toBe(true);
  });

  it('처음 보낸 묶음이 stale seq 면 (다른 탭이 이어하기) 서버 seq 가 + 1 이어도 dead — 예전 탭이 새 판 위에 기록하지 않게', async () => {
    const { api, calls } = fakeApi((c) => new ApiError('stale seq', c.seq + 1));
    const s = new ChunkSender(api, 'r', 3, noSleep);
    await s.push(piece(5));
    expect(s.dead?.message).toBe('stale seq');
    expect(s.seq).toBe(3);
    expect(calls.length).toBe(1);
  });

  it('통신 오류는 한 번 더 보내고 멈춤 · 거절은 dead', async () => {
    const { api, calls } = fakeApi(() => new Error('500'));
    const errs: boolean[] = [];
    const s = new ChunkSender(api, 'r', 0, noSleep);
    s.onError = (_e, fatal) => errs.push(fatal);
    await s.push(piece(5));
    expect(calls.length).toBe(2);
    expect(s.stalled).toBe(true);
    expect(errs).toEqual([false]);
    const b = fakeApi(() => new ApiError('bad log'));
    const d = new ChunkSender(b.api, 'r', 0, noSleep);
    await d.push(piece(5));
    expect(d.dead?.message).toBe('bad log');
  });
});

describe('숨긴 방장 탭 (watchDuo 가 판을 돌림 — 화면 프레임 없음)', () => {
  it('오래 돌아도 조각이 Run 안에서 잘려 서버 한계 안 · 서버가 받아 이어 돌린 판 = 살아 있는 판', async () => {
    const seed = 777;
    const classes: ClassId[] = ['knight', 'mage'];
    const run = new Run(newRunState(seed, classes));
    const pieces: Piece[] = [];
    run.onPiece = (kind) => { pieces.push({ ...run.cut(), final: kind === 'final', save: kind === 'save' }); };
    // 처음 ~80,000틱은 아무도 안 누름 (탭을 숨긴 채 두 사람 다 자리를 비움), 그 뒤는 봇이 논다
    const memos = classes.map(() => newBotMemo());
    let botOn = false;
    const inputs = () => {
      const s = run.s;
      if (!botOn) return classes.map(() => 0);
      classes.forEach((_, pi) => { for (const c of botCommands(s, pi, memos[pi])) run.queue(pi, c.kind, c.value); });
      return classes.map((_, pi) => botInput(s, pi, memos[pi]));
    };
    // watchDuo 처럼: 0.4초마다 최대 1초를 200ms 씩 (Phaser 프레임 · frame() 은 돌지 않는다)
    while (!run.over && run.s.tick < 130_000) {
      botOn = run.s.tick >= 80_000;
      let ms = 1000;
      while (ms > 0) { const d = Math.min(ms, 200); run.update(d, inputs); ms -= d; }
    }
    if (!run.over) pieces.push({ ...run.cut(), final: false, save: false });
    expect(pieces.length).toBeGreaterThan(3);
    for (const p of pieces) expect(p.ticks).toBeLessThanOrEqual(SERVER.cutTicks);
    expect(pieces.filter((p) => p.ticks === SERVER.cutTicks).length).toBeGreaterThanOrEqual(2);

    // dungeon-finish 처럼 받는 가짜 서버 (조각마다 jsonb 상태에서 이어 돌림 · 한계를 넘으면 'bad log')
    let stored: GameState | null = null;
    const sizes: number[] = [];
    const api = {
      async chunk(_run: string, seq: number, log: string, cmds: string, final: boolean): Promise<ChunkAnswer> {
        const state = stored ? viaJson(stored) : newRunState(seed, classes);
        try { sizes.push(replayChunk(state, log, cmds)); } catch (e) { throw new ApiError((e as Error).message); }
        state.events = [];
        stored = viaJson(state);
        return { seq: seq + 1, final: final || isOver(state), saved: isSavePoint(state), chapter: state.chapter, cleared: 0, players: [], duoRank: null };
      },
    } as unknown as DungeonApi;
    const sender = new ChunkSender(api, 'r', 0, { sleep: async () => {} });
    for (const p of pieces) void sender.push(p);
    await sender.idle();
    expect(sender.dead).toBeNull();
    expect(sender.waiting).toBe(false);
    for (const n of sizes) expect(n).toBeLessThanOrEqual(SERVER.chunkTicks);
    expect(same(stored!, run.s)).toBe(true);
  }, 120_000);

  it('pieceAfterTick: 끝 > 저장 지점 > 장 깸 > cutTicks', () => {
    expect(pieceAfterTick([{ t: 'clear' }, { t: 'chapter' }] as never, 10)).toBe('save');
    expect(pieceAfterTick([{ t: 'chapter' }, { t: 'over' }] as never, 10)).toBe('final');
    expect(pieceAfterTick([{ t: 'clear' }] as never, 10)).toBe('mid');
    expect(pieceAfterTick([], SERVER.cutTicks - 1)).toBeNull();
    expect(pieceAfterTick([], SERVER.cutTicks)).toBe('mid');
  });
});
