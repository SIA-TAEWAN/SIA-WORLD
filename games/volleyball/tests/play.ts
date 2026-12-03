import { STEP_MS } from '../src/game/constants';
import { aiInput, makeAi } from '../src/game/ai';
import { makeRng } from '../src/game/rng';
import { NO_INPUT } from '../src/game/sim';
import { Match } from '../src/match/game';
import type { NetMsg } from '../src/net/channel';
import type { MatchResult, MatchSetup } from '../src/match/game';
import { OnlineMatch } from '../src/match/online';
import type { GuestPart, HostPart } from '../../../supabase/functions/_shared/volleyball/verify.ts';

/**
 * 두 기기(방장 · 상대)를 가짜 통신으로 붙여 한 경기를 끝까지 하고, 각자 올릴 몫(part)으로 서버의 다시 돌려 보기를 해 본다.
 * lag: 한쪽 지연(ms), jitter: 그 위에 더하는 들쭉날쭉한 지연, drop: 메시지를 잃을 확률
 */
export function play(seed: number, lag: number, jitter = 0, drop = 0) {
  let now = 1_000_000;
  const rng = makeRng(seed * 31 + 7);
  const queue: { at: number; to: 0 | 1; m: NetMsg; n: number }[] = [];
  let order = 0;
  const fns: [((m: NetMsg) => void)[], ((m: NetMsg) => void)[]] = [[], []];
  const link = (side: 0 | 1) => ({
    send: (m: NetMsg) => {
      if (rng() < drop) return;
      queue.push({ at: now + lag + rng() * jitter, to: (side === 0 ? 1 : 0) as 0 | 1, m: JSON.parse(JSON.stringify(m)) as NetMsg, n: order++ });
    },
    onMsg: (fn: (m: NetMsg) => void) => {
      fns[side].push(fn);
      return () => undefined;
    },
    online: () => true,
  });
  const setup = (mySide: 0 | 1): MatchSetup => ({
    mode: 'online', mySide, seed, bg: 0, matchNo: 42, startAt: now + 3000,
    fighters: [{ id: 'L', name: 'L', char: 'tiger', ai: false }, { id: 'R', name: 'R', char: 'pig', ai: false }],
  });
  const host = new OnlineMatch(setup(0), link(0), () => now);
  const guest = new OnlineMatch(setup(1), link(1), () => now);
  const results: [MatchResult | null, MatchResult | null] = [null, null];
  host.onOver = (r) => (results[0] = r);
  guest.onOver = (r) => (results[1] = r);
  const ais = [makeAi(0, seed + 1), makeAi(1, seed + 2)];
  for (let f = 0; f < 60 * 60 * 15 && (!results[0] || !results[1]); f++) {
    now += STEP_MS;
    queue.sort((a, b) => a.at - b.at || a.n - b.n);
    while (queue.length && queue[0].at <= now) {
      const q = queue.shift()!;
      fns[q.to].forEach((fn) => fn(q.m));
    }
    Object.assign(host.input, host.phase === 'play' ? aiInput(ais[0], host.state) : NO_INPUT);
    Object.assign(guest.input, guest.phase === 'play' ? aiInput(ais[1], guest.state) : NO_INPUT);
    host.update();
    guest.update();
  }
  const out = { results, hostPart: host.part() as HostPart, guestPart: guest.part() as GuestPart };
  host.dispose();
  guest.dispose();
  return out;
}

const aiSetup = (seed: number): MatchSetup => ({
  mode: 'ai', mySide: 0, seed, bg: 0,
  fighters: [{ name: '나', char: 'tiger', ai: false }, { name: 'AI', char: 'pig', ai: true }],
});

/**
 * 화면처럼 들쭉날쭉한 프레임 간격(8~40ms, 가끔 멈춤)으로 AI 대전 한 판을 끝까지 한다. 사람 자리는 다른 AI 가 누른다.
 * reseed: 카운트다운 중에 서버 씨앗으로 바꾼다 (matchView 와 같은 순서: hold → 씨앗 → reseed → 풀기)
 */
export function playAi(seed: number, opts: { reseed?: number; quitAt?: number } = {}) {
  const m = new Match(aiSetup(seed));
  const me = makeAi(0, seed * 7 + 3);
  const rng = makeRng(seed + 99);
  let now = 0;
  let res: MatchResult | null = null;
  m.onOver = (r) => (res = r);
  if (opts.reseed !== undefined) m.hold = true;
  for (let f = 0; f < 200_000 && !res; f++) {
    now += rng() < 0.02 ? 300 : 8 + rng() * 32;
    if (opts.reseed !== undefined && f === 400) {
      if (m.phase !== 'countdown' || !m.reseed(opts.reseed)) throw new Error('reseed failed');
      m.hold = false;
    }
    if (opts.quitAt !== undefined && m.state.tick >= opts.quitAt) {
      m.quit();
      break;
    }
    Object.assign(m.input, m.phase === 'play' ? aiInput(me, m.state) : NO_INPUT);
    m.update(now);
  }
  return { result: res as MatchResult | null, part: m.aiPart(), match: m };
}
