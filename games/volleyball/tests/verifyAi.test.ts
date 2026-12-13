import { describe, expect, it } from 'vitest';
import { Match, type MatchSetup } from '../src/match/game';
import { playAi } from './play';
import { VerifyError, replayAi, type AiPart } from '../../../supabase/functions/_shared/volleyball/verify.ts';
import { decideAi } from '../../../supabase/functions/_shared/volleyball/finish.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const rejects = (f: () => unknown) => expect(f).toThrow(VerifyError);

const setup = (seed: number): MatchSetup => ({
  mode: 'ai', mySide: 0, seed, bg: 0,
  fighters: [{ name: '나', char: 'tiger', ai: false }, { name: 'AI', char: 'pig', ai: true }],
});

describe('AI 대전 다시 돌려 보기 (188 · volleyball-finish { ai })', () => {
  it('여러 씨앗 · 들쭉날쭉한 프레임: 다시 돌린 승패 · 점수가 화면과 같다', () => {
    let wins = 0;
    for (let i = 0; i < 12; i++) {
      const seed = 1000 + i * 7919;
      const { result, part } = playAi(seed);
      expect(result?.reason).toBe('normal');
      const out = replayAi(seed, clone(part));
      expect(out.winner).toBe(result!.winner);
      expect(out.score).toEqual(result!.score);
      if (out.winner === 0) wins++;
    }
    // 사람 자리를 AI 가 눌러도 이기고 지는 판이 섞인다 (한쪽만 시험하지 않았는지)
    expect(wins).toBeGreaterThan(0);
    expect(wins).toBeLessThan(12);
  }, 60_000);

  it('카운트다운 중에 서버 씨앗으로 바꾼 경기는 그 씨앗으로만 맞는다', () => {
    const { result, part, match } = playAi(5, { reseed: 777_777 });
    expect(match.setup.seed).toBe(777_777);
    expect(replayAi(777_777, part).winner).toBe(result!.winner);
    // 시작이 끝난 뒤에는 바꾸지 않는다
    expect(match.reseed(1)).toBe(false);
  });

  it('씨앗이 올 때까지 카운트다운이 1에서 기다린다', () => {
    const m = new Match(setup(3));
    m.hold = true;
    for (let t = 0; t <= 10_000; t += 16) m.update(t);
    expect(m.phase).toBe('countdown');
    expect(m.events.filter((e) => e.t === 'count').map((e) => (e as { n: number }).n)).toEqual([3, 2, 1]);
    m.hold = false;
    m.update(10_016);
    expect(m.phase).toBe('play');
  });

  it('조작을 고치거나 지어낸 기록 · 다른 씨앗 · 잘라 낸 끝은 받지 않거나 결과가 바뀌지 않는다', () => {
    const seed = 4242;
    const { result, part } = playAi(seed);
    const won = result!.winner === 0;
    // 다른 씨앗(서버가 정한 것이 아님)
    let ok = 0;
    for (const other of [seed + 1, seed + 2, seed + 3]) {
      try {
        if ((replayAi(other, clone(part)).winner === 0) === won) ok++;
      } catch (e) {
        expect(e).toBeInstanceOf(VerifyError);
      }
    }
    expect(ok).toBeLessThan(3);
    // 끝을 잘라 냄 · 끝 뒤에 더 붙임
    rejects(() => replayAi(seed, { ...clone(part), end: part.end - 30, inp: part.inp.filter((_, i, a) => a[i - (i % 2)] < part.end - 30) }));
    rejects(() => replayAi(seed, { ...clone(part), end: part.end + 30 }));
    // 조작을 바꾸면 그 뒤 계산이 달라져 같은 틱에 끝나지 않는다 (점프 비트 하나는 공중 · 득점 멈춤 중이면 아무 일도 없을 수 있어 몇 군데를)
    const h = clone(part);
    for (const q of [1, 2, 3]) h.inp[Math.floor((h.inp.length * q) / 8) * 2 + 1] ^= 4;
    rejects(() => replayAi(seed, h));
    // '항상 이기는' 기록을 지어내도: 아무 조작 없이 끝 틱만 맞춘 것은 받지 않는다
    rejects(() => replayAi(seed, { v: 1, mode: 'ai', end: part.end, inp: [] }));
  });

  it('모양이 이상한 기록 · 옛 판본 · 나간 기록은 다시 돌려 볼 경기가 아니다', () => {
    const { part } = playAi(77);
    rejects(() => replayAi(77, { ...clone(part), v: 0 }));
    rejects(() => replayAi(77, { ...clone(part), mode: 'x' }));
    rejects(() => replayAi(77, { ...clone(part), inp: [5, 9] }));
    rejects(() => replayAi(77, { ...clone(part), inp: [10, 1, 10, 0] }));
    rejects(() => replayAi(77, { ...clone(part), left: 100 }));
    rejects(() => replayAi(77, null));
  });

  it('나간 경기는 나간 틱이 적힌 기록', () => {
    const { result, part } = playAi(31, { quitAt: 1500 });
    expect(result).toBeNull();
    expect(part.left).toBeGreaterThanOrEqual(1500);
  });
});

describe('decideAi (volleyball-finish 의 AI 대전 판단)', () => {
  const NOW = 50_000_000;
  it('끝까지 한 경기는 다시 돌린 승패, 나간 경기는 패배, 흐른 시간보다 긴 기록 · 맞지 않는 기록은 거절', () => {
    const seed = 2024;
    const { result, part } = playAi(seed);
    expect(decideAi(seed, NOW - 30 * 60_000, part, NOW)).toEqual({ won: result!.winner === 0, score: [result!.score[0], result!.score[1]] });
    const left: AiPart = { ...clone(part), left: 100 };
    expect(decideAi(seed, NOW - 30 * 60_000, left, NOW)).toEqual({ won: false });
    expect(decideAi(seed, NOW - 5_000, part, NOW)).toEqual({ reject: 'too long' });
    expect(decideAi(seed, NOW - 30 * 60_000, { ...clone(part), end: part.end + 1 }, NOW)).toHaveProperty('reject');
  });
});
