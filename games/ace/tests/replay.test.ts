// 서버 다시 돌려 보기 (_shared/ace/replay.ts · ace-finish): 같은 입력 기록이면 기기와 서버가 같은 결과, 고친 기록은 다른 결과 · 거절
import { describe, expect, it } from 'vitest';
import { NO_INPUT, Sim } from '../src/game/sim';
import { ENDLESS_STAGE } from '../src/data/stages';
import { atan2, cos, hypot, sin } from '../../../supabase/functions/_shared/ace/dmath.ts';
import {
  CONTINUE, LogWriter, ReplayError, RunReplay, SERVER, decodeLog, packInput, quantize, replayAll, simOptions, stageSeed, unpackInput, type RunInfo,
} from '../../../supabase/functions/_shared/ace/replay.ts';
import { botPlay } from './bot';

const ARCADE: RunInfo = { mode: 'arcade', seed: 424242, ship: 'dragon', difficulty: 'normal', firstStage: 1 };
/** 조각마다 서버처럼 상태를 JSON(jsonb)으로 넣었다 빼며 이어 돌린다 */
function replayChunked(info: RunInfo, chunks: string[]) {
  let state = null;
  for (const c of chunks) {
    const r = RunReplay.fromJSON(info, state);
    r.feed(c);
    state = JSON.parse(JSON.stringify(r.toJSON()));
  }
  return RunReplay.fromJSON(info, state).result();
}

describe('dmath: 어디서나 같은 삼각함수', () => {
  it('Math 와 1e-12 안에서 같다', () => {
    let worst = 0;
    for (let i = -20000; i <= 20000; i++) {
      const x = i * 0.0137;
      worst = Math.max(worst, Math.abs(sin(x) - Math.sin(x)), Math.abs(cos(x) - Math.cos(x)));
      const y = Math.sin(i) * 300, z = Math.cos(i * 1.7) * 300;
      worst = Math.max(worst, Math.abs(atan2(y, z) - Math.atan2(y, z)), Math.abs(hypot(y, z) - Math.hypot(y, z)) / 300);
    }
    expect(worst).toBeLessThan(1e-12);
    expect(atan2(0, -1)).toBe(Math.PI);
    expect(atan2(-0, -1)).toBe(Math.PI); // 0 의 부호를 보지 않는다 (JSON 에 넣었다 빼도 같게)
    expect(atan2(0, 0)).toBe(0);
    expect(atan2(1, 0)).toBeCloseTo(Math.PI / 2, 14);
  });
});

describe('입력 기록', () => {
  it('묶고 풀면 같은 입력 (극단값 포함)', () => {
    const w = new LogWriter();
    const ins = [NO_INPUT, NO_INPUT, { dx: -127, dy: 127, kx: -1, ky: 1, bomb: true, charge: true }, { dx: 3, dy: -4, kx: 0, ky: -1, bomb: false, charge: true }];
    for (const i of ins) w.push(i);
    w.mark(CONTINUE);
    w.push(NO_INPUT);
    const { log, ticks } = w.take();
    expect(ticks).toBe(5);
    expect(log.startsWith('0*2,')).toBe(true);
    const { items } = decodeLog(log);
    const flat = items.flatMap(it => (it ? Array(it[1]).fill(it[0]) : ['C']));
    expect(flat).toEqual([...ins, 'C', NO_INPUT]);
  });

  it('기기 입력은 정수 · 범위 안으로 (남는 끌기는 버린다)', () => {
    expect(quantize({ dx: 300.4, dy: -2.6, kx: 0.5, ky: -1, bomb: false, charge: false })).toEqual({ dx: 127, dy: -3, kx: 1, ky: -1, bomb: false, charge: false });
    for (const c of [0, 1, 2, 4096 * 255, (1 << 22) - 1 - (2 << 2) - (2 << 4)]) expect(packInput(unpackInput(c))).toBe(c);
  });

  it('이상한 기록은 거절', () => {
    for (const bad of ['x', '0*0', '0,,0', '-1', 'zzzzzz', '8', '0*' + (SERVER.chunkTicks + 1).toString(36), 12 as unknown as string]) {
      expect(() => decodeLog(bad), String(bad)).toThrow(ReplayError);
    }
  });
});

describe('판 다시 돌려 보기', () => {
  it('스테이지마다 다른 씨앗 · 화면과 같은 설정', () => {
    expect(stageSeed(1, 1)).not.toBe(stageSeed(1, 2));
    expect(simOptions(ARCADE, 3).waves.boss).toBeTruthy();
    expect(simOptions({ ...ARCADE, mode: 'rush' }, 1).lives).toBe(3);
    expect(simOptions({ ...ARCADE, mode: 'endless' }, 1).lives).toBe(1);
  });

  const bot = botPlay(ARCADE, { maxTicks: 60 * 60 * 6, untilStage: 1, every: 8 });
  const live = bot.live.result();

  it('봇이 스테이지 1 을 깨고, 기록을 조각으로 다시 돌리면 같은 결과', () => {
    expect(live.cleared).toBe(1);
    expect(live.score).toBeGreaterThan(50_000);
    expect(replayChunked(ARCADE, bot.chunks)).toEqual(live);
    expect(replayAll(ARCADE, bot.chunks)).toEqual(live);
    // 한 조각을 둘로 잘라도 같다 (서버 상태 JSON 이 Sim 을 그대로 되살린다)
    const one = bot.chunks.join(','), toks = one.split(','), half = Math.floor(toks.length / 2);
    expect(replayChunked(ARCADE, [toks.slice(0, half).join(','), toks.slice(half).join(',')])).toEqual(live);
  });

  it('다른 씨앗 · 고친 입력 · 아무것도 안 한 기록은 같은 점수가 나오지 않는다', () => {
    const toks = bot.chunks.join(',').split(',');
    const tampered = [...toks];
    const i = Math.floor(toks.length / 3);
    tampered[i] = tampered[i] === '0' ? '4' : '0';
    const results: (number | string)[] = [];
    for (const [info, log] of [[{ ...ARCADE, seed: 1 }, toks.join(',')], [ARCADE, tampered.join(',')]] as const) {
      try { results.push(replayAll(info, [log]).score); } catch (e) { results.push((e as Error).message); }
    }
    expect(results).not.toContain(live.score);
    // 입력 없이 스테이지 길이만큼 — 맞아서 끝나거나 점수가 훨씬 낮다
    const idle = new RunReplay(ARCADE);
    try { idle.feed('0*' + live.ticks.toString(36)); } catch (e) { expect(e).toBeInstanceOf(ReplayError); }
    expect(idle.result().cleared).toBe(0);
  });

  it('끝난 판에 더 넣기 · 이어하기 두 번 · 보스 러시 이어하기는 거절', () => {
    const r = new RunReplay(ARCADE);
    expect(() => r.feed(CONTINUE)).toThrow(ReplayError);
    const over = new RunReplay({ ...ARCADE, mode: 'endless' });
    // 끝없는 모드 (목숨 1): 가만히 있으면 언젠가 맞는다
    for (let k = 0; k < 60 * 60 * 5 && over.canStep; k++) over.step(NO_INPUT);
    expect(over.result().over).toBe(true);
    expect(() => over.feed('0')).toThrow(ReplayError);
    expect(() => over.feed(CONTINUE)).toThrow(ReplayError);
  });

  it('게임오버 → 이어하기: 랭킹 점수는 이어하기 전 점수', () => {
    const r = new RunReplay({ ...ARCADE, seed: 7 });
    let n = 0;
    while (r.canStep && n++ < 60 * 60 * 6) r.step({ ...NO_INPUT, ky: -1 }); // 위로 붙어 적과 부딪힌다
    expect(r.sim?.state).toBe('over');
    const before = r.sim!.score;
    expect(before).toBeGreaterThan(0);
    r.feed(CONTINUE);
    expect(r.result()).toMatchObject({ score: 0, rankScore: before, playing: true });
    expect(() => r.feed(CONTINUE)).toThrow(ReplayError);
  }, 30_000);
});

describe('조각 크기 · 다시 돌리는 시간 (Edge Function CPU)', () => {
  it('끝없는 모드 봇 3분: 다시 돌리는 시간을 재고, 한 조각(chunkTicks)이 1초 안쪽인지', () => {
    const info: RunInfo = { mode: 'endless', seed: 99, ship: 'pig', difficulty: 'hard', firstStage: 1 };
    const b = botPlay(info, { maxTicks: 60 * 60 * 3, every: 8 });
    const t0 = performance.now();
    const res = replayChunked(info, b.chunks);
    const ms = performance.now() - t0;
    expect(res).toEqual(b.live.result());
    const perTick = ms / res.ticks;
    // 가장 무거운 경우: 적 탄 400발이 꽉 찬 상태 (시험용 stress)
    const s = new Sim({ ...simOptions(info, 1), waves: ENDLESS_STAGE, stress: true, lives: 99 });
    s.iframes = 1e9;
    for (let k = 0; k < 600; k++) s.step(NO_INPUT);
    const t1 = performance.now();
    for (let k = 0; k < 3000; k++) s.step({ ...NO_INPUT, kx: k % 120 < 60 ? 1 : -1, charge: k % 200 < 140 });
    const heavy = (performance.now() - t1) / 3000;
    console.log(`끝없는 모드 ${res.ticks}스텝 다시 돌리기 ${ms.toFixed(0)}ms (${(perTick * 1000).toFixed(1)}µs/스텝, 기록 ${b.chunks.join(',').length}자) · 탄 400발 ${(heavy * 1000).toFixed(1)}µs/스텝 → 한 조각 ${SERVER.chunkTicks}스텝 ${(heavy * SERVER.chunkTicks).toFixed(0)}ms`);
    expect(Math.max(heavy, perTick) * SERVER.chunkTicks).toBeLessThan(1500);
  }, 120_000);
});
