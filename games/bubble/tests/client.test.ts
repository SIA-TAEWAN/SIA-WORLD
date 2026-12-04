/** 화면 쪽: 고정 틱 Run · 입력 붙잡기 · 조각 보내기(ChunkSender) — 기기에서 쓴 기록을 서버(테스트 모드 api)가 같은 결과로 다시 돌리는지 */
import { describe, expect, it } from 'vitest';
import { botInput, newBotMemo } from '../src/bot.ts';
import { BUBBLE, INPUT, LIMITS, createGame, decodeLog, hashState, replayChunk, resultOf } from '../src/rules.ts';
import { DT, Run } from '../src/game/run.ts';
import { Input, fireInfoOf } from '../src/game/input.ts';
import { JOY_DEAD, joyBits, joyFollow, joyKnob, joyStart } from '../src/ui/joystick.ts';
import { ChunkSender, splitPiece } from '../src/game/chunks.ts';
import { ApiError, createLocalApi, type BubbleApi, type ChunkResult } from '../src/net/api.ts';

const fakeWindow = () => {
  const ls: Record<string, ((e: unknown) => void)[]> = {};
  return {
    addEventListener: (t: string, f: (e: unknown) => void) => { (ls[t] ??= []).push(f); },
    fire: (t: string, e: unknown) => ls[t]?.forEach((f) => f(e)),
  };
};
(globalThis as unknown as { document: unknown }).document ??= { addEventListener() {}, hidden: false };
(globalThis as unknown as { localStorage: unknown }).localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };

describe('Run', () => {
  it('프레임 시간만큼 60틱으로 돌고, 사라진 거품을 알려 주고, 기록을 다시 돌리면 같은 상태', () => {
    const s = createGame({ seed: 11, startRegion: 1, players: [{ character: 'rat' }] });
    const run = new Run(s);
    const memo = newBotMemo();
    let gone = 0, pops = 0;
    run.onTick = (t) => { gone += t.gone.length; pops += t.events.filter((e) => e.t === 'pop').length; };
    let ticks = 0;
    for (let f = 0; f < 4000 && !run.over; f++) ticks += run.update(f % 3 === 0 ? 33.4 : 8.3, () => botInput(run.s, 0, memo));
    expect(ticks).toBe(run.s.tick);
    expect(pops).toBeGreaterThan(0);
    expect(gone).toBeGreaterThan(0);
    const { log, ticks: logged } = run.takeChunk();
    expect(logged).toBe(ticks);
    const again = createGame({ seed: 11, startRegion: 1, players: [{ character: 'rat' }] });
    replayChunk(again, log);
    expect(hashState({ ...again, events: [] })).toBe(hashState({ ...run.s, events: [] }));
  });

  it('멈춤 중에는 돌지 않고, 한 프레임에 너무 많이 몰아 돌지 않는다', () => {
    const run = new Run(createGame({ seed: 1, startRegion: 1, players: [{ character: 'rat' }] }));
    run.paused = true;
    expect(run.update(1000, () => 0)).toBe(0);
    run.paused = false;
    expect(run.update(5000, () => 0)).toBeLessThanOrEqual(Math.ceil(250 / DT));
  });

  it('보간: 아래 구멍으로 떨어져 위에서 나오면 건너뛴다', () => {
    const run = new Run(createGame({ seed: 1, startRegion: 1, players: [{ character: 'rat' }] }));
    run.prev.set('p0', { x: 100, y: 6600 });
    run.acc = DT / 2;
    expect(run.lerp('p0', 100, 10).y).toBe(10);
    run.prev.set('p0', { x: 100, y: 100 });
    expect(run.lerp('p0', 200, 200)).toEqual({ x: 150, y: 150 });
  });
});

describe('Input', () => {
  it('두 틱 사이에 눌렀다 뗀 거품도 한 틱은 눌린 것으로', () => {
    const w = fakeWindow();
    const inp = new Input(w as unknown as Window);
    inp.enabled = true;
    w.fire('keydown', { code: 'KeyZ', repeat: false, preventDefault() {} });
    w.fire('keyup', { code: 'KeyZ' });
    expect(inp.read() & INPUT.FIRE).toBe(INPUT.FIRE);
    expect(inp.read() & INPUT.FIRE).toBe(0);
    inp.set('jump', INPUT.JUMP);
    expect(inp.read()).toBe(INPUT.JUMP);
    expect(inp.read()).toBe(INPUT.JUMP); // 누르고 있으면 계속 (거품 밟고 오르기)
    inp.set('jump', 0);
    expect(inp.read()).toBe(0);
    inp.enabled = false;
    w.fire('keydown', { code: 'ArrowLeft', repeat: false, preventDefault() {} });
    expect(inp.read()).toBe(0);
  });
});

describe('거품 연사 (누르고 있으면 계속)', () => {
  /** 거품을 누른 채 ticks 틱: 쏜 틱 목록 */
  const hold = (candy: boolean, ticks: number) => {
    const run = new Run(createGame({ seed: 7, startRegion: 1, players: [{ character: 'rat' }] }));
    if (candy) run.s.players[0].candyRate = true;
    const inp = new Input(fakeWindow() as unknown as Window);
    inp.enabled = true;
    inp.fireInfo = () => fireInfoOf(run.s, run.s.players[0]);
    const fired: number[] = [];
    run.onTick = (t) => { if (t.events.some((e) => e.t === 'fire')) fired.push(run.s.tick); };
    inp.set('fire', INPUT.FIRE);
    for (let i = 0; i < ticks && !run.over; i++) run.tick(inp.read());
    return { run, fired };
  };
  const gaps = (a: number[]) => a.slice(1).map((v, i) => v - a[i]);

  it('쏠 수 있게 되는 틱마다 다시 쏜다 (쉬는 틱 = fireCd) · 기록을 다시 돌리면 같은 상태', () => {
    const { run, fired } = hold(false, 400);
    expect(fired.length).toBeGreaterThan(6);
    expect(new Set(gaps(fired))).toEqual(new Set([BUBBLE.fireCd]));
    const again = createGame({ seed: 7, startRegion: 1, players: [{ character: 'rat' }] });
    const c = run.takeChunk();
    expect(replayChunk(again, c.log)).toBe(c.ticks);
    expect(hashState(again)).toBe(hashState(run.s));
  });
  it('연사 사탕이면 그 짧은 간격으로', () => {
    const { fired } = hold(true, 300);
    expect(new Set(gaps(fired))).toEqual(new Set([BUBBLE.fireCdCandy]));
  });
  it('키보드 Z 를 누르고 있어도 같다 · 떼면 멈춘다', () => {
    const w = fakeWindow();
    const inp = new Input(w as unknown as Window);
    inp.enabled = true;
    inp.fireInfo = null; // 상태 없음: 기본 쉬는 틱마다
    w.fire('keydown', { code: 'KeyZ', repeat: false, preventDefault() {} });
    const out: number[] = [];
    for (let i = 0; i < 60; i++) out.push(inp.read() & INPUT.FIRE ? 1 : 0); // 60틱 = 1초
    const presses = out.map((v, i) => (v && !out[i - 1] ? i : -1)).filter((i) => i >= 0);
    expect(presses).toEqual([0, 1, 2, 3, 4].map((k) => k * BUBBLE.fireCd).filter((t) => t < 60));
    w.fire('keyup', { code: 'KeyZ' });
    expect(inp.read() & INPUT.FIRE).toBe(0);
    expect(inp.read() & INPUT.FIRE).toBe(0);
  });
  it('쏠 수 없을 때(죽음 · 라운드 시작 글자)는 누름을 만들지 않는다', () => {
    const inp = new Input(fakeWindow() as unknown as Window);
    inp.enabled = true;
    inp.fireInfo = () => null;
    inp.set('fire', INPUT.FIRE);
    expect(inp.read() & INPUT.FIRE).toBe(INPUT.FIRE); // 처음 누른 틱은 그대로
    for (let i = 0; i < 30; i++) expect(inp.read() & INPUT.FIRE).toBe(0);
  });
});

describe('가상 조이스틱', () => {
  it('가로로 반지름의 5 % 넘게 밀면 ← / →, 위아래는 무시', () => {
    const R = 60;
    expect(joyBits(0, 0, R)).toBe(0);
    expect(joyBits(R * JOY_DEAD, 0, R)).toBe(0);
    expect(joyBits(-R * JOY_DEAD, 0, R)).toBe(0);
    expect(joyBits(R * JOY_DEAD + 1, 0, R)).toBe(INPUT.RIGHT);
    expect(joyBits(-R * JOY_DEAD - 1, 0, R)).toBe(INPUT.LEFT);
    expect(joyBits(2, -R, R)).toBe(0); // 위로 밀어도 점프 없음
    expect(joyBits(200, 50, R)).toBe(INPUT.RIGHT);
    expect(joyBits(10, 0, 0)).toBe(0);
  });
  it('손잡이는 반지름 안, 받침은 멀리 간 엄지를 따라온다', () => {
    expect(joyKnob(30, 40, 100)).toEqual({ x: 30, y: 40 });
    expect(joyKnob(300, 400, 100)).toEqual({ x: 60, y: 80 });
    expect(joyFollow(0, 0, 50, 0, 60)).toEqual({ x: 0, y: 0 });
    expect(joyFollow(0, 0, 100, 0, 60)).toEqual({ x: 40, y: 0 });
  });
  it('가장자리에 댄 엄지: 받침은 데드존 안에서만 당겨져 닿자마자 걷지 않는다', () => {
    const R = 66;
    for (const t of [0, 5, 20, 50, 300, 320]) {
      const b = joyStart(t, R + 4, 320 - R - 4, R);
      expect(joyBits(t - b, 0, R)).toBe(0);
    }
    expect(joyStart(150, R + 4, 320 - R - 4, R)).toBe(150);
  });
});

/** 봇으로 돌린 판 → 조각 두 개 (중간 · 끝). 첫 조각은 판이 끝나기 전에 자른다 */
function playTwo(seed: number) {
  const run = new Run(createGame({ seed, startRegion: 1, players: [{ character: 'rat' }] }));
  const memo = newBotMemo();
  const chunks: { log: string; ticks: number }[] = [];
  for (let i = 0; i < 1200; i++) run.tick(botInput(run.s, 0, memo));
  expect(run.over).toBe(false);
  chunks.push(run.takeChunk());
  for (let i = 0; i < 2400 && !run.over; i++) run.tick(botInput(run.s, 0, memo));
  chunks.push(run.takeChunk());
  return { run, chunks };
}

describe('ChunkSender', () => {
  const noSleep = { retryMs: [1, 1], sleep: () => Promise.resolve() };

  it('조각을 순서대로 보내고, 서버(테스트 모드)가 같은 점수로 받는다', async () => {
    const api = createLocalApi({ coins: 0, locked: true, seed: 2 }); // 규칙 6(중력): 시드 5 는 봇이 1200틱 안에 끝남
    const st = await api.start('rat', 1);
    const { run, chunks } = playTwo(st.seed);
    const sender = new ChunkSender(api, st.run, noSleep);
    const results: ChunkResult[] = [];
    sender.onResult = (r) => results.push(r);
    await Promise.all(chunks.map((c, i) => sender.push(c.log, c.ticks, i === chunks.length - 1)));
    expect(sender.finished).toBe(true);
    expect(results.at(-1)!.players[0].score).toBe(run.s.players[0].score);
    expect(results.at(-1)!.result).toEqual(resultOf(run.s));
  });

  it('통신 오류는 다시 보내고, 다시 보낼 때는 처음 묶음 그대로 · 그 뒤 줄 선 조각은 다음에', async () => {
    const local = createLocalApi({ coins: 0, locked: true, seed: 10 }); // 봇이 1200틱 넘게 버티는 시드 (규칙 5: 6 → 9, 규칙 6: 9 → 10)
    const st = await local.start('rat', 1);
    const { run, chunks } = playTwo(st.seed);
    let fail = 3;
    const sent: number[] = [];
    const api: BubbleApi = { ...local, chunk: async (r, seq, log, final) => { if (fail-- > 0) throw new Error('network'); sent.push(seq); return local.chunk(r, seq, log, final); } };
    const sender = new ChunkSender(api, st.run, noSleep);
    await sender.push(chunks[0].log, chunks[0].ticks, false); // 1 + 2번 다시 = 3번 실패 → 멈춤
    expect(sender.stalled).toBe(true);
    await sender.push(chunks[1].log, chunks[1].ticks, true); // 멈춘 동안은 줄만 선다
    await sender.retry();
    expect(sender.finished).toBe(true);
    expect(sent).toEqual([0, 1]); // 처음 묶음(조각 0)을 그대로 다시 → 조각 1 은 다음 seq 로
    expect(sender.last!.players[0].score).toBe(run.s.players[0].score);
  });

  it("답만 못 받은 조각: 'stale seq' (서버 seq = 지금 + 1) 이면 보낸 것으로 친다", async () => {
    const local = createLocalApi({ coins: 0, locked: true, seed: 8 });
    const st = await local.start('rat', 1);
    const { chunks } = playTwo(st.seed);
    let lose = true;
    const api: BubbleApi = {
      ...local,
      chunk: async (r, seq, log, final) => {
        const out = await local.chunk(r, seq, log, final);
        if (lose) { lose = false; throw new Error('timeout'); } // 서버는 받았는데 답이 안 옴
        return out;
      },
    };
    const sender = new ChunkSender(api, st.run, noSleep);
    await sender.push(chunks[0].log, chunks[0].ticks, false);
    expect(sender.seq).toBe(1);
    expect(sender.waiting).toBe(false);
    await sender.push(chunks[1].log, chunks[1].ticks, true);
    expect(sender.finished).toBe(true);
  });

  it("답을 잃고 다시 보내기 전에 판 끝 조각이 줄 서도, 'stale seq' 는 처음 묶음만 보낸 것으로 친다", async () => {
    // 검토 재현: 조각 A 는 서버에 닿았는데 답만 잃음 → 기다리는 동안 판 끝 F 가 줄 섬 → 예전엔 A+F 를 seq 0 으로 보내
    // 'stale seq'(서버 seq 1)를 받고 F 까지 보낸 것으로 쳐서 finished=true 인데 서버 판은 안 끝났다
    let serverSeq = 0;
    const got: string[] = [];
    let call = 0;
    const api = {
      async chunk(_r: string, seq: number, log: string, final: boolean) {
        call++;
        if (seq !== serverSeq) throw new ApiError('stale seq', serverSeq);
        serverSeq++;
        got.push(log + (final ? ' F' : ''));
        if (call === 1) throw new Error('network'); // 저장은 됐는데 답이 안 옴
        return { seq: serverSeq, final, round: 1, unlockedRegion: 1, players: [], duoRank: null, result: null } as unknown as ChunkResult;
      },
    } as unknown as BubbleApi;
    let wake: () => void = () => {};
    const sender = new ChunkSender(api, 'r', { retryMs: [10], sleep: () => new Promise<void>((r) => { wake = r; }) });
    const p = sender.push('0:a', 10, false);
    await new Promise((r) => setTimeout(r, 5));
    sender.push('1:b', 11, true);
    wake();
    await p;
    await sender.idle();
    expect(got).toEqual(['0:a', '1:b F']);
    expect(sender.finished).toBe(true);
    expect(sender.seq).toBe(2);
    expect(sender.waiting).toBe(false);
  });

  it("같은 seq 를 두 번 보내 둘째가 'stale seq' 로 거절돼도 (서버 seq = 지금 + 1) 이어서 보낸다", async () => {
    // bubble-finish 가 SQL 의 'stale seq' 에도 서버 seq 를 돌려줘야 이 길로 온다
    let serverSeq = 0;
    const got: string[] = [];
    let first = true;
    const api = {
      async chunk(_r: string, seq: number, log: string, final: boolean) {
        if (first) { first = false; serverSeq++; got.push(log); throw new Error('timeout'); } // 첫 요청은 저장됨, 답은 시간 초과
        if (seq !== serverSeq) throw new ApiError('stale seq', serverSeq);
        serverSeq++;
        got.push(log + (final ? ' F' : ''));
        return { seq: serverSeq, final, round: 1, unlockedRegion: 1, players: [], duoRank: null, result: null } as unknown as ChunkResult;
      },
    } as unknown as BubbleApi;
    const sender = new ChunkSender(api, 'r', noSleep);
    await sender.push('0:a', 10, false);
    await sender.push('1:b', 11, true);
    expect(sender.dead).toBe(null);
    expect(got).toEqual(['0:a', '1:b F']);
    expect(sender.finished).toBe(true);
  });

  it('되돌릴 수 없는 거절은 멈추고 알린다', async () => {
    const api: BubbleApi = { ...createLocalApi({ coins: 0, locked: true, seed: 1 }), chunk: async () => { throw new ApiError('too fast'); } };
    const sender = new ChunkSender(api, 'x', noSleep);
    let fatal = false;
    sender.onError = (_e, f) => { fatal = f; };
    await sender.push('0:1', 1, true);
    expect(sender.dead?.message).toBe('too fast');
    expect(fatal).toBe(true);
  });
});

describe('splitPiece', () => {
  it('서버 한계를 넘는 조각은 한계 안의 조각 여럿으로 나누고, 이으면 원래 기록과 같다 · final 은 마지막에만', () => {
    const long = LIMITS.chunkTicks * 2 + 5;
    const log = `0:${long.toString(36)},4:3,8:${(LIMITS.chunkTicks - 1).toString(36)}`;
    const ticks = long + 3 + LIMITS.chunkTicks - 1;
    const parts = splitPiece(log, ticks, true);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) {
      expect(p.ticks).toBeLessThanOrEqual(LIMITS.chunkTicks);
      expect(decodeLog(p.log, 1).ticks).toBe(p.ticks);
    }
    expect(parts.map((p) => p.final)).toEqual([...parts.slice(1).map(() => false), true]);
    expect(parts.reduce((a, p) => a + p.ticks, 0)).toBe(ticks);
    const flat = (l: string) => decodeLog(l, 1, { ticks: 1e9, chars: 1e9 }).runs.flatMap(([v, n]) => Array<number>(n).fill(v));
    expect(parts.flatMap((p) => flat(p.log))).toEqual(flat(log));
  });
  it('한계 안이면 그대로', () => {
    expect(splitPiece('0:a', 10, false)).toEqual([{ log: '0:a', ticks: 10, final: false }]);
  });
});
