// 다시 보기 재생기 (src/game/playback.ts): 화면이 쓰는 길(한 칸씩 advance · 스테이지마다 open · 건너뛰기 run)로 돌린 결과가
// 규칙의 replayAll · 기기에서 실제로 한 판과 똑같다 — 스테이지가 바뀌고 이어하기(C)가 들어간 판으로 확인한다.
// 이 테스트가 깨지면 다시 보기 화면은 기록을 그대로 따라가지 못하는 것이다 (화면을 고치기 전에 여기부터).
import { describe, expect, it } from 'vitest';
import { NO_INPUT, type Input, type Sim } from '../src/game/sim';
import { ACE_RULES, CONTINUE, LogWriter, RunReplay, replayAll, simOptions, type RunInfo } from '../../../supabase/functions/_shared/ace/replay.ts';
import { Playback, checkReplay, sameResult, type PlayStep } from '../src/game/playback';
import { botPlay } from './bot';

const ARCADE: RunInfo = { mode: 'arcade', seed: 424242, ship: 'dragon', difficulty: 'normal', firstStage: 1 };
const UP: Input = { ...NO_INPUT, ky: -1 };

/** 기기처럼 기록하며 같은 입력을 누른다 (격추당하거나 limit 까지) */
function hold(live: RunReplay, w: LogWriter, inp: Input, limit: number) {
  let n = 0;
  while (live.canStep && n++ < limit) { w.push(inp); live.step(inp); }
}

// 판 하나: 봇이 스테이지 1 을 깨고(조각 끝) → 스테이지 2 에서 위로 붙어 격추 → 이어하기(C) → 다시 격추되어 판 끝
const bot = botPlay(ARCADE, { maxTicks: 60 * 60 * 6, untilStage: 1, every: 8 });
const live = bot.live;
const tape = new LogWriter();
hold(live, tape, UP, 60 * 60 * 10);
const firstOver = live.sim?.state === 'over';
const cut = tape.take().log;
if (firstOver) { live.continueRun(); tape.mark(CONTINUE); }
hold(live, tape, UP, 60 * 60 * 10);
const chunks = [...bot.chunks, cut, tape.take().log];
const want = live.result();

/** 화면(StageScene 의 다시 보기)이 하는 대로: 스테이지마다 open() 한 Sim 을 그리고, 한 칸씩 advance() */
function watch(p: Playback) {
  const seen = { step: 0, stage: 0, continue: 0, opened: [] as number[] };
  let sim: Sim = p.open();
  seen.opened.push(sim.opt.stage);
  for (;;) {
    const frame = sim.frame, state = sim.state;
    const r: PlayStep = p.advance();
    if (r === 'end') break;
    seen[r]++;
    if (r === 'continue') {
      // 같은 Sim 이 그 자리에서 다시 시작한다
      expect(state).toBe('over');
      expect(sim.state).toBe('play');
      expect(sim.frame).toBe(frame);
      continue;
    }
    // 화면이 들고 있는 바로 그 Sim 이 한 스텝 나아갔다
    expect(sim.frame).toBe(frame + 1);
    if (r === 'stage') {
      expect(sim.state).toBe('clear');
      if (!p.more) break;
      const next = p.open();
      expect(next).not.toBe(sim);
      expect(next.frame).toBe(0);
      expect(next.opt.stage).toBe(sim.opt.stage + 1);
      sim = next;
      seen.opened.push(sim.opt.stage);
    } else expect(p.open()).toBe(sim);
  }
  return seen;
}

describe('다시 보기 재생기: 화면이 쓰는 길 = replayAll', () => {
  it('시험 판: 스테이지가 바뀌고, 이어하기 한 번, 격추로 끝난다', () => {
    expect(firstOver).toBe(true);
    expect(chunks.join(',').split(',').filter(t => t === CONTINUE).length).toBe(1);
    expect(want.clears).toBeGreaterThanOrEqual(1);
    expect(want.stage).toBeGreaterThanOrEqual(2);
    expect(want).toMatchObject({ mode: 'arcade', over: true, playing: false });
    // 이어하기 전 점수가 랭킹 점수로 남았다 (스테이지 1 을 깬 점수 이상)
    expect(want.rankScore).toBeGreaterThan(50_000);
    expect(want.rankScore).not.toBe(want.score);
  });

  it('한 칸씩 돌린 결과가 replayAll · 실제로 한 판과 똑같다 (스테이지 넘어가기 · 이어하기 포함)', () => {
    const p = new Playback(ARCADE, chunks);
    const seen = watch(p);
    expect(p.result()).toEqual(replayAll(ARCADE, chunks));
    expect(p.result()).toEqual(want);
    expect(p.more).toBe(false);
    expect(p.ticks).toBe(want.ticks);
    // 넣은 칸 수 = 스텝 수, 스테이지 넘어가기 = 깬 스테이지 수, 이어하기 한 번
    expect(seen.step + seen.stage).toBe(want.ticks);
    expect(seen.stage).toBe(want.clears);
    expect(seen.continue).toBe(1);
    expect(seen.opened).toEqual(Array.from({ length: want.stage }, (_, i) => i + 1));
    // 끝난 뒤에는 더 나아가지 않는다
    expect(p.advance()).toBe('end');
    expect(p.result()).toEqual(want);
  });

  it('조각을 어디서 자르든 (빈 조각 · 이어하기 바로 앞뒤 포함) 같다', () => {
    const toks = chunks.join(',').split(',');
    const c = toks.indexOf(CONTINUE);
    for (const cuts of [[c], [c + 1], [1, c, c + 1, toks.length - 1], [Math.floor(toks.length / 3), Math.floor(toks.length / 2)]]) {
      const parts: string[] = [''];
      let from = 0;
      for (const at of [...cuts, toks.length]) { parts.push(toks.slice(from, at).join(','), ''); from = at; }
      const p = new Playback(ARCADE, parts);
      expect(p.run(Infinity), String(cuts)).toBe('end');
      expect(p.result(), String(cuts)).toEqual(want);
    }
  });

  it('건너뛰기(run): 나눠 돌리든 스테이지에서 멈추든 한 칸씩 돌린 것과 같은 판 · 같은 Sim', () => {
    const a = new Playback(ARCADE, chunks);
    watch(a);
    // 조금씩 나눠서 (보여 주기 전 확인이 쓰는 길)
    const b = new Playback(ARCADE, chunks);
    let calls = 0;
    while (b.run(977) !== 'end') calls++;
    expect(calls).toBeGreaterThan(5);
    expect(b.result()).toEqual(want);
    expect(JSON.stringify(b.open().snapshot())).toBe(JSON.stringify(a.open().snapshot()));
    // '다음 스테이지로': 스테이지가 바뀐 데서 멈춘다. 멈춘 곳은 다음 스테이지의 첫 스텝 앞
    const c = new Playback(ARCADE, chunks);
    for (let k = 0; k < 300; k++) c.advance();
    let stops = 0;
    for (;;) {
      const r = c.run(1500, true);
      if (r === 'end') break;
      if (r !== 'stage') continue;
      stops++;
      expect(c.stage).toBe(stops + 1);
      if (c.more) expect(c.open().frame).toBe(0);
    }
    expect(stops).toBe(want.clears);
    expect(c.result()).toEqual(want);
    expect(JSON.stringify(c.open().snapshot())).toBe(JSON.stringify(a.open().snapshot()));
  });

  it('화면이 여는 Sim 은 RunReplay 가 스스로 여는 Sim 과 같은 설정 (먼저 열어 둬도 결과가 같다)', () => {
    const p = new Playback(ARCADE, chunks);
    expect(p.options()).toEqual(simOptions(ARCADE, 1));
    const first = p.open();
    expect(p.open()).toBe(first);
    expect(first.opt.seed).toBe(simOptions(ARCADE, 1).seed);
    // open() 을 한 번도 부르지 않은 재생기와 같은 결과
    const q = new Playback(ARCADE, chunks);
    expect(q.run(Infinity)).toBe('end');
    expect(p.run(Infinity)).toBe('end');
    expect(p.result()).toEqual(q.result());
  });

  it('보스 러시 · 끝없는 모드: 스테이지 넘어가기 · 이어하기 없이 끝까지 같다', () => {
    for (const mode of ['rush', 'endless'] as const) {
      const info: RunInfo = { mode, seed: 99, ship: 'pig', difficulty: 'hard', firstStage: 1 };
      const r = new RunReplay(info), w = new LogWriter();
      hold(r, w, NO_INPUT, 60 * 60 * 20);
      const log = [w.take().log];
      expect(r.result().playing, mode).toBe(false);
      const p = new Playback(info, log);
      const sim = p.open();
      expect(p.stage).toBe(0);
      let n = 0;
      for (;;) { const s = p.advance(); if (s === 'end') break; expect(s).toBe('step'); n++; }
      expect(n).toBe(r.ticks);
      expect(p.open()).toBe(sim);
      expect(sim.state).not.toBe('play');
      expect(p.result()).toEqual(replayAll(info, log));
      expect(p.result()).toEqual(r.result());
    }
  }, 30_000);
});

describe('보여 주기 전 확인 (checkReplay): 그대로 다시 볼 수 있는 판만', () => {
  const src = { info: ARCADE, rules: ACE_RULES, chunks, want };

  it('끝난 판 + 저장된 결과와 같으면 그 결과 (기기가 아는 값만 있어도)', async () => {
    expect(await checkReplay(src)).toEqual(want);
    expect(await checkReplay({ ...src, want: { ticks: want.ticks, score: want.score, stage: want.stage } })).toEqual(want);
    // 서버 결과에 이 기기가 모르는 칸이 더 있어도 아는 칸이 같으면 된다
    expect(await checkReplay({ ...src, want: { ...want, extra: 1 } as never })).toEqual(want);
  });

  it('나눠 돌리며 쉬고, 그만두라고 하면 null', async () => {
    let rests = 0;
    expect(await checkReplay(src, async () => { rests++; return true; }, 500)).toEqual(want);
    expect(rests).toBeGreaterThan(5);
    let asked = 0;
    expect(await checkReplay(src, async () => ++asked < 3, 500)).toBeNull();
    expect(asked).toBe(3);
  });

  it('다른 규칙 판본 · 이상한 기록 · 다른 결과 · 순서가 바뀐 조각은 null', async () => {
    expect(await checkReplay({ ...src, rules: ACE_RULES - 1 })).toBeNull();
    expect(await checkReplay({ ...src, want: null })).toBeNull();
    expect(await checkReplay({ ...src, want: { ...want, score: want.score + 1 } })).toBeNull();
    expect(await checkReplay({ ...src, want: { ...want, kills: want.kills + 1 } })).toBeNull();
    expect(await checkReplay({ ...src, want: { score: want.score } })).toBeNull();
    expect(await checkReplay({ ...src, chunks: ['x'] })).toBeNull();
    expect(await checkReplay({ ...src, chunks: [...chunks, '0'] })).toBeNull();
    expect(await checkReplay({ ...src, chunks: [...chunks].reverse() })).toBeNull();
    expect(await checkReplay({ ...src, info: { ...ARCADE, seed: 1 } })).toBeNull();
    expect(await checkReplay({ ...src, info: { ...ARCADE, ship: 'nope' as never } })).toBeNull();
    const toks = chunks.join(',').split(',');
    const i = Math.floor(toks.length / 3);
    toks[i] = toks[i] === '0' ? '4' : '0';
    expect(await checkReplay({ ...src, chunks: [toks.join(',')] })).toBeNull();
  });

  it('끝을 보내지 않은 판 (싸우는 중에 끊긴 기록) 은 결과가 맞아도 null', async () => {
    const part = [chunks[0].split(',').slice(0, 200).join(',')];
    const half = replayAll(ARCADE, part);
    expect(half.playing).toBe(true);
    expect(await checkReplay({ ...src, chunks: part, want: half })).toBeNull();
    // 스테이지를 깨고 끝낸 판 (여기서 끝내기) 은 끝난 판이다
    const one = replayAll(ARCADE, bot.chunks);
    expect(one).toMatchObject({ over: false, playing: false, cleared: 1 });
    expect(await checkReplay({ ...src, chunks: [...bot.chunks, ''], want: one })).toEqual(one);
  });

  it('sameResult: 스텝 수 · 점수가 없으면 같다고 하지 않는다', () => {
    expect(sameResult(want, want)).toBe(true);
    expect(sameResult(want, { ticks: want.ticks, score: want.score })).toBe(true);
    expect(sameResult(want, { ticks: want.ticks })).toBe(false);
    expect(sameResult(want, {})).toBe(false);
    expect(sameResult(want, undefined)).toBe(false);
    expect(sameResult(want, { ...want, over: !want.over })).toBe(false);
  });
});
