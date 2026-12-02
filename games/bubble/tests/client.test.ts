/** 화면 쪽: 고정 틱 Run · 입력 붙잡기 · 조각 보내기(ChunkSender) — 기기에서 쓴 기록을 서버(테스트 모드 api)가 같은 결과로 다시 돌리는지 */
import { describe, expect, it } from 'vitest';
import { botInput, newBotMemo } from '../src/bot.ts';
import { INPUT, LIMITS, createGame, decodeLog, hashState, replayChunk, resultOf } from '../src/rules.ts';
import { DT, Run } from '../src/game/run.ts';
import { Input } from '../src/game/input.ts';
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
    const api = createLocalApi({ coins: 0, locked: true, seed: 5 });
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

  it('통신 오류는 다시 보내고, 못 보낸 조각은 다음 조각과 이어 붙인다', async () => {
    const local = createLocalApi({ coins: 0, locked: true, seed: 6 });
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
    expect(sent).toEqual([0]); // 두 조각이 한 번에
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
