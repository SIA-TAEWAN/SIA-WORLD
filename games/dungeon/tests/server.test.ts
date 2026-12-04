/**
 * 서버 기록 조각 (supabase/functions/_shared/dungeon/server.ts · dungeon-finish · 176_dungeon.sql · src/net/chunks.ts).
 *  - 봇 판을 화면처럼 조각(장 깸 · 장 시작 = 저장 지점 · 끝 · 일정 틱)으로 잘라, 서버처럼 조각마다 JSON(jsonb)을 거쳐 이어 돌려도 살아 있는 판과 같다
 *  - 저장 지점(장 시작 · 상점 · 갈림길 입구)에서 이어하기 (그 뒤 조각을 다시 돌려도 같다) · 이어하기 상태(resumeState)는 쓴 이어하기를 돌려주지 않는다
 *  - 명령 수 한도 · 규칙 지문(golden): 정해 둔 기록을 돌린 상태 지문이 DUNGEON_RULES 와 묶여 있다 (규칙을 바꾸고 버전을 안 올리면 실패)
 *  - 바꾼 기록은 결과가 다르거나 받지 않는다
 *  - SQL 상수 = 규칙 코드
 *  - ChunkSender: 저장 지점에서 붙이기를 멈춤 · 답을 잃은 조각 · 한 번 다시 보내고 멈춤
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { botCommands, botInput, newBotMemo } from '../src/bot.ts';
import { DUNGEON_RULES, LIVES, LogWriter, ReplayError, cloneState, createGame, hashState, isOver, replay, step, type ClassId, type Command, type GameState } from '../src/rules.ts';
import {
  ADMIN_GOLD, SERVER, chunkResult, isSavePoint, newRunState, replayChunk, resumeState, viaJson,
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
    const k = pieceAfterTick(s.events, w.ticks, cutTicks);
    if (k) cut(k);
  }
  if (w.ticks > 0 && !isOver(s)) cut('mid');
  return { live: s, pieces };
}

/** dungeon-finish 처럼: 앞 조각 상태(jsonb 를 거친 것)에서 이어 돌리기 · 저장 지점 · 이어하기 상태(resume) */
function serverRun(seed: number, classes: ClassId[], pieces: Piece[], from: GameState | null = null) {
  let stored: GameState | null = from;
  let save: GameState | null = from;
  let resume: GameState | null = null;
  const results = [];
  for (const p of pieces) {
    const state = stored ? viaJson(stored) : newRunState(seed, classes);
    replayChunk(state, p.log, p.cmds);
    const r = chunkResult(state);
    state.events = [];
    const final = p.final || r.over;
    const isSave = !final && isSavePoint(state);
    const base = final ? null : isSave ? state : (save ?? newRunState(seed, classes));
    resume = base ? viaJson(resumeState(base, state)) : null;
    if (isSave) save = viaJson(state);
    results.push({ r, save: isSave, state: viaJson(state) });
    stored = final ? null : viaJson(state);
  }
  return { results, save, resume, last: results[results.length - 1] };
}

describe('관리자 모드 판', () => {
  it('최고 레벨 + 금화 ADMIN_GOLD 로 시작, 보통 판은 그대로', () => {
    const a = newRunState(7, ['knight'], true), b = newRunState(7, ['knight']);
    expect(a.players[0].lv).toBe(20);
    expect(a.players[0].gold).toBe(ADMIN_GOLD);
    expect(b.players[0].lv).toBe(1);
    expect(hashState(b)).toBe(hashState(newRunState(7, ['knight'], false)));
  });
});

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

  it('조각은 서버 한계 안 · 저장 지점은 장 시작 · 상점 입구 · 갈림길 입구', () => {
    for (const p of pieces) expect(p.ticks).toBeLessThanOrEqual(SERVER.chunkTicks);
    const { results } = serverRun(seed, classes, pieces);
    const at = new Set<string>();
    pieces.forEach((p, i) => { expect(results[i].save).toBe(p.save); if (p.save) at.add(results[i].state.phase); });
    expect([...at].sort()).toEqual(['intro', 'route', 'shop']);
  });

  it('상점 · 갈림길 입구에서 이어하기: 그 뒤를 다시 돌려도 같다 (장 코인 · 깬 장 수는 그대로)', () => {
    for (const ph of ['shop', 'route']) {
      const at = pieces.findIndex((p, i) => p.save && serverRun(seed, classes, pieces.slice(0, i + 1)).last.state.phase === ph);
      expect(at).toBeGreaterThan(0);
      const head = serverRun(seed, classes, pieces.slice(0, at + 1));
      expect(head.save!.phase).toBe(ph);
      expect(chunkResult(head.save!).cleared).toBe(head.save!.chapter);
      const tail = serverRun(seed, classes, pieces.slice(at + 1), head.resume);
      expect(same(tail.last.state, live)).toBe(true);
    }
  });

  it('저장 지점에서 이어하기: 그 뒤 조각을 다시 돌려도 같다', () => {
    const at = pieces.findIndex((p) => p.save);
    if (at < 0) return; // 봇이 1장을 못 깸 (엔진이 바뀌는 중)
    const head = serverRun(seed, classes, pieces.slice(0, at + 1));
    expect(head.save).not.toBeNull();
    const tail = serverRun(seed, classes, pieces.slice(at + 1), head.save);
    expect(same(tail.last.state, live)).toBe(true);
  });

  it('명령 수 한도: 사람마다 cmdsBase + 틱 / cmdsPerTicks', () => {
    const many = (n: number) => Array.from({ length: n }, () => '0.0.ring.0').join(';');
    const lim = SERVER.cmdsBase + Math.floor(60 / SERVER.cmdsPerTicks);
    expect(() => replayChunk(newRunState(seed, classes), '0:1o', many(lim))).not.toThrow();
    expect(() => replayChunk(newRunState(seed, classes), '0:1o', many(lim + 1))).toThrow(ReplayError);
    expect(() => replayChunk(newRunState(seed, ['knight', 'mage']), '0:1o', many(lim * 2))).not.toThrow();
    // 봇 판의 조각은 모두 한도 안
    for (const p of pieces) expect(p.cmds.split(';').filter(Boolean).length).toBeLessThanOrEqual(SERVER.cmdsBase + Math.floor(p.ticks / SERVER.cmdsPerTicks));
  });

  it('바꾼 기록은 결과가 다르다 · 이상한 기록은 받지 않는다', () => {
    const i = pieces.findIndex((p) => p.ticks > 500 && !p.final);
    const p = pieces[i];
    // 뒤 절반 입력을 모두 '아무것도 안 누름' 으로 (같은 틱 수) — 한 줄만 바꾸면 우연히 결과가 같을 수 있다
    const parts = p.log.split(',');
    const k = Math.floor(parts.length / 2);
    for (let j = k; j < parts.length; j++) parts[j] = `0:${parts[j].split(':')[1]}`;
    const changed = parts.join(',');
    expect(changed).not.toBe(p.log);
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

describe('이어하기 상태 (resumeState): 그만뒀다 이어하기가 이어하기보다 낫지 않게', () => {
  /** 쓰러질 때까지 오른쪽으로만 걷고 (공격 안 함) 이어하기 1 */
  /** 모두 쓰러질 때까지 오른쪽으로만 걷고 (공격 안 함) 먼저 쓰러진 사람이 이어하기 1. 그 사람 번호 */
  function dieAndContinue(s: GameState) {
    const w = new LogWriter();
    for (let i = 0; i < 60_000 && !s.players.some((p) => p.mode === 'dead'); i++) {
      const cmds: Command[] = s.phase === 'intro' ? [{ tick: s.tick, p: 0, kind: 'skip', value: 0 }] : [];
      const inp = s.players.map(() => 2);
      w.push(inp, cmds);
      step(s, inp, cmds);
    }
    const who = s.players.findIndex((p) => p.mode === 'dead');
    expect(who).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < 200 && s.players[who].mode === 'dead'; i++) {
      const cmds: Command[] = [{ tick: s.tick, p: who, kind: 'continue', value: 1 }];
      const inp = s.players.map(() => 0);
      w.push(inp, cmds);
      step(s, inp, cmds);
    }
    expect(s.players[who].mode).toBe('play');
    return who;
  }

  it('혼자: 저장 뒤 이어하기를 쓰고 그만두면 → 저장 지점 + 줄어든 이어하기 · 점수 0 · 이어하기 없이 깸 보너스 없음', () => {
    const save = viaJson(newRunState(31, ['knight']));
    save.players[0].score = 1234;
    save.best = 1234;
    const cur = viaJson(save);
    dieAndContinue(cur);
    expect(cur.continuesUsed).toBe(1);
    const r = resumeState(save, cur);
    expect(r.tick).toBe(save.tick);
    expect(r.phase).toBe('intro');
    expect(r.continues).toBe(LIVES.continuesSolo - 1);
    expect(r.continuesUsed).toBe(1);
    expect(r.players[0].score).toBe(0);
    expect(r.players[0].conts).toBe(1);
    expect(r.best).toBe(1234);
    // save · cur 는 그대로, 두 번 해도 같다
    expect(save.continuesUsed).toBe(0);
    expect(hashState(viaJson(resumeState(save, r)))).toBe(hashState(viaJson(r)));
    // 이어하기를 안 썼으면 저장 지점 그대로 (점수 · 이어하기)
    const calm = viaJson(save);
    step(calm, [0], []);
    const r2 = resumeState(save, calm);
    expect(hashState(viaJson(r2))).toBe(hashState(viaJson({ ...save, best: Math.max(save.best, calm.best) })));
  });

  it('둘이: 이어하기를 쓴 사람만 점수 0, 남은 이어하기는 판 전체에서 줄어듦', () => {
    const save = viaJson(newRunState(32, ['knight', 'mage']));
    save.players[0].score = 500; save.players[1].score = 700;
    const cur = viaJson(save);
    const who = dieAndContinue(cur);
    const r = resumeState(save, cur);
    expect(r.players.map((p) => p.score)).toEqual(who === 0 ? [0, 700] : [500, 0]);
    expect(r.continues).toBe(LIVES.continuesDuo - 1);
    expect(r.continuesUsed).toBe(1);
  });

  it('이어하기 상태에서 다시 돌려도 기기 = 서버 (jsonb 를 거친 같은 상태)', () => {
    const save = viaJson(newRunState(33, ['knight']));
    const cur = viaJson(save);
    dieAndContinue(cur);
    const r = viaJson(resumeState(save, cur));
    const { pieces, live } = (() => {
      const s = cloneState(r);
      const memo = newBotMemo();
      const w = new LogWriter();
      for (let i = 0; i < 3000; i++) {
        const cmds = botCommands(s, 0, memo).map((c) => ({ ...c, tick: s.tick }));
        const inp = [botInput(s, 0, memo)];
        w.push(inp, cmds);
        step(s, inp, cmds);
      }
      return { pieces: [{ log: w.toString(), cmds: w.commandsText(), ticks: w.ticks, final: false, save: false }], live: s };
    })();
    const srv = serverRun(33, ['knight'], pieces, r);
    expect(same(srv.last.state, live)).toBe(true);
  });
});

/**
 * 규칙 지문: 정해 둔 기록(fixtures/golden.json — 봇이 한 번 만든 입력 · 명령)을 돌린 상태 지문이 그때의 DUNGEON_RULES 와 묶여 있다.
 * 같은 입력의 결과가 바뀌었는데 DUNGEON_RULES 를 안 올렸으면 실패 → 버전을 올리고 (SQL _dungeon_const 도)
 * `GOLDEN_UPDATE=1 npx vitest run tests/server.test.ts -t 규칙 지문` 으로 다시 만든다.
 */
describe('규칙 지문 (golden)', () => {
  const file = join(__dirname, 'fixtures/golden.json');
  interface Golden { rules: number; runs: { seed: number; classes: ClassId[]; log: string; cmds: string; ticks: number; hash: string }[] }
  const make = (seed: number, classes: ClassId[], maxTicks: number) => {
    const s = createGame({ seed, players: classes.map((cls) => ({ cls })) });
    const memos = classes.map(() => newBotMemo());
    const w = new LogWriter();
    while (!isOver(s) && s.tick < maxTicks) {
      const cmds: Command[] = [];
      classes.forEach((_, pi) => cmds.push(...botCommands(s, pi, memos[pi]).map((c) => ({ ...c, tick: s.tick }))));
      const inp = classes.map((_, pi) => botInput(s, pi, memos[pi]));
      w.push(inp, cmds);
      step(s, inp, cmds);
    }
    return { seed, classes, log: w.toString(), cmds: w.commandsText(), ticks: s.tick, hash: hashState(s) };
  };
  if (process.env.GOLDEN_UPDATE) {
    const g: Golden = { rules: DUNGEON_RULES, runs: [make(4242, ['knight'], 130_000), make(77, ['cleric', 'thief'], 40_000), make(9, ['mage'], 60_000), make(5, ['elf', 'knight'], 40_000)] };
    writeFileSync(file, JSON.stringify(g));
  }
  it('정해 둔 기록 → 같은 지문 (규칙 버전이 같으면)', () => {
    expect(existsSync(file)).toBe(true);
    const g = JSON.parse(readFileSync(file, 'utf8')) as Golden;
    const msg = 'DUNGEON_RULES 가 기록을 만든 버전과 다름 — 규칙을 바꿨으면 GOLDEN_UPDATE=1 로 다시 만든다';
    expect(g.rules, msg).toBe(DUNGEON_RULES);
    for (const r of g.runs) {
      const { state } = replay({ seed: r.seed, players: r.classes.map((cls) => ({ cls })) }, r.log, r.cmds);
      expect(state.tick).toBe(r.ticks);
      expect(hashState(state), `같은 기록의 결과가 바뀜 (시드 ${r.seed} ${r.classes.join('+')}) — 규칙을 바꿨으면 DUNGEON_RULES 를 올리고 GOLDEN_UPDATE=1 로 다시 만든다`).toBe(r.hash);
    }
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
    expect(pieceAfterTick([{ t: 'continue', p: 0 }] as never, 10)).toBe('mid');
    expect(pieceAfterTick([{ t: 'clear' }] as never, 10)).toBe('mid');
    expect(pieceAfterTick([{ t: 'shop' }] as never, 10)).toBe('save');
    expect(pieceAfterTick([{ t: 'route', options: [] }] as never, 10)).toBe('save');
    expect(pieceAfterTick([], SERVER.cutTicks - 1)).toBeNull();
    expect(pieceAfterTick([], SERVER.cutTicks)).toBe('mid');
  });
});
