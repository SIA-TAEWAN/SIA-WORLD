import { describe, expect, it } from 'vitest';
import { GROUND_Y } from '../src/game/constants';
import { createState } from '../src/game/sim';
import { play } from './play';
import { decide } from '../../../supabase/functions/_shared/volleyball/finish.ts';
import { MAX_ROWS, REST_H, RISE_MAX, VerifyError, checkMoves, replayMatch } from '../../../supabase/functions/_shared/volleyball/verify.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const reject = (f: () => unknown, why?: string) => {
  let err: unknown = null;
  try {
    f();
  } catch (e) {
    err = e;
  }
  expect(err).toBeInstanceOf(VerifyError);
  if (why) expect((err as Error).message).toBe(why);
};

describe('서버의 다시 돌려 보기 (volleyball-finish): 진짜 경기는 그대로 받아 준다', () => {
  const cases: [number, number, number, number][] = [
    [7, 0, 0, 0],
    [11, 60, 0, 0],
    [23, 150, 40, 0],
    [31, 90, 120, 0.05],
    [47, 250, 200, 0.1],
  ];
  for (const [seed, lag, jitter, drop] of cases) {
    it(`씨앗 ${seed} · 지연 ${lag}ms ±${jitter} · 잃음 ${drop * 100}%: 방장 기록 + 상대 기록으로 같은 점수 · 같은 승자`, () => {
      const { results, hostPart, guestPart } = play(seed, lag, jitter, drop);
      const rh = results[0]!;
      expect(rh.reason).toBe('normal');
      const t0 = performance.now();
      const out = replayMatch(seed, clone(hostPart), clone(guestPart));
      const ms = performance.now() - t0;
      expect(out.winner).toBe(rh.winner);
      expect(out.score).toEqual(rh.score);
      // 상대 몫이 없어도 같은 결과가 나온다 (방장이 쓴 패킷 내용으로)
      expect(replayMatch(seed, clone(hostPart), null)).toEqual(out);
      const kb = (v: unknown) => (JSON.stringify(v).length / 1024).toFixed(0);
      console.log(`[다시 돌리기] ${(out.ticks / 60).toFixed(0)}초 경기 · ${ms.toFixed(0)}ms · 방장 몫 ${kb(hostPart)}KB · 상대 몫 ${kb(guestPart)}KB · 스냅샷 ${guestPart.sn.length / 5}개`);
    }, 60_000);
  }
});

it('나쁜 통신에서도 진짜 경기를 거절하지 않는다 (여러 씨앗 · 지연 · 흔들림 · 잃음)', () => {
  const fails: string[] = [];
  for (let i = 0; i < 40; i++) {
    const seed = 100 + i * 17;
    const lag = [30, 120, 250, 400][i % 4];
    const jitter = [0, 80, 200, 300][(i >> 2) % 4];
    const drop = [0, 0.05, 0.15, 0.25][i % 3 + (i % 7 === 0 ? 1 : 0)];
    const { results, hostPart, guestPart } = play(seed, lag, jitter, drop);
    const rh = results[0]!;
    if (rh.reason !== 'normal') continue;
    try {
      const out = replayMatch(seed, hostPart, guestPart);
      if (out.winner !== rh.winner || out.score.join() !== rh.score.join()) fails.push(`${seed}: 결과 다름`);
    } catch (e) {
      fails.push(`${seed} (${lag}±${jitter}, ${drop}): ${(e as Error).message}`);
    }
  }
  expect(fails).toEqual([]);
}, 120_000);

describe('서버의 다시 돌려 보기: 지어낸 기록은 받지 않는다', () => {
  const base = play(7, 60, 30, 0.02);
  const seed = 7;

  it('방장이 자기 조작을 나중에 고치면 상대가 받은 스냅샷과 어긋난다', () => {
    const h = clone(base.hostPart);
    // 가운데쯤의 조작 하나를 바꾼다
    // (점프를 못 하는 때의 한 개만 바꾸면 결과가 그대로일 수 있어 이어진 여러 개를 바꾼다)
    const i = Math.floor(h.inp.length / 4) * 2;
    for (let j = i; j < i + 16 && j < h.inp.length; j += 2) h.inp[j + 1] = h.inp[j + 1] ^ 4;
    reject(() => replayMatch(seed, h, clone(base.guestPart)));
  });

  it('방장이 상대 패킷을 지어내거나 바꾸면 상대가 보낸 것과 다르다', () => {
    const h = clone(base.hostPart);
    h.pk[Math.floor(h.pk.length / 2)][2] += 64 * 30;
    reject(() => replayMatch(seed, h, clone(base.guestPart)), 'packet mismatch');
    const h2 = clone(base.hostPart);
    h2.pk.push([999_999, 10, 400 * 64, GROUND_Y * 64, 0, 0, 0]);
    h2.sw.push(h2.end - 1, 999_999);
    reject(() => replayMatch(seed, h2, clone(base.guestPart)));
  });

  it('방장이 상대 패킷을 오래 묵혀 쓰면(일부러 늦게 갈아 끼움) 받지 않는다', () => {
    const h = clone(base.hostPart);
    // 갈아 끼운 틱을 모두 400틱 뒤로 미룬다 (같은 순서 그대로)
    const sw: number[] = [];
    for (let i = 0; i < h.sw.length; i += 2) if (h.sw[i] + 400 < h.end) sw.push(h.sw[i] + 400, h.sw[i + 1]);
    h.sw = sw;
    reject(() => replayMatch(seed, h, null));
  });

  it('씨앗이 다르면(서버가 정한 씨앗이 아님 → 첫 서브가 다름) 맞지 않는다', () => {
    let other = seed + 1;
    while (createState(other).server === createState(seed).server) other++;
    reject(() => replayMatch(other, clone(base.hostPart), clone(base.guestPart)));
  });

  it('경기 끝을 잘라 낸 기록 · 끝나지 않은 기록은 결과가 없다', () => {
    const h = clone(base.hostPart);
    h.end -= 200;
    h.inp = h.inp.filter((_, i, a) => a[i - (i % 2)] < h.end);
    h.sw = h.sw.filter((_, i, a) => a[i - (i % 2)] < h.end);
    reject(() => replayMatch(seed, h, null));
    reject(() => replayMatch(seed, h, clone(base.guestPart)));
  });

  /** 상대 패킷을 고친다 (방장 몫에 들어간 같은 패킷도 함께: 상대가 실제로 그렇게 보낸 것처럼) */
  const tamper = (fn: (r: number[], i: number) => void) => {
    const g = clone(base.guestPart);
    const h = clone(base.hostPart);
    g.pk.forEach((r, i) => fn(r, i));
    const bySeq = new Map(g.pk.map((r) => [r[0], r]));
    h.pk = h.pk.map((r) => [...bySeq.get(r[0])!] as typeof r);
    return { g, h };
  };

  it('상대가 공중에 떠 있기 · 너무 높이 뜨는 패킷을 보냈으면 받지 않는다 (방장이 그대로 썼어도)', () => {
    const mid = Math.floor(base.guestPart.pk.length / 2);
    const air = tamper((r, i) => {
      if (i >= mid && i < mid + 40) r[3] = (GROUND_Y - 55) * 64;
    });
    reject(() => replayMatch(seed, air.h, air.g), 'bad move');
    const high = tamper((r, i) => {
      if (i === mid) r[3] = (GROUND_Y - RISE_MAX - 10) * 64;
    });
    reject(() => replayMatch(seed, high.h, high.g), 'bad move');
  });

  it('바닥에 떨어진 공 위에 올라서 가만히 있는 것(땅에서 공 지름 안)은 떠 있기가 아니다', () => {
    const rows = Array.from({ length: 80 }, (_, i) => [i + 1, i * 2, 535 * 64, (GROUND_Y - 21) * 64, 0, 0, 0]);
    expect(() => checkMoves(rows as never)).not.toThrow();
    const hover = rows.map((r) => [...r.slice(0, 3), (GROUND_Y - REST_H - 4) * 64, ...r.slice(4)]);
    expect(() => checkMoves(hover as never)).toThrow('bad move');
    // REST_H 바로 아래(47px)에 오래 떠 있기도 거절, 득점 뒤 멈춘 동안 공 위(40px)에 서 있기는 괜찮다
    const low = rows.map((r) => [...r.slice(0, 3), (GROUND_Y - REST_H + 1) * 64, ...r.slice(4)]);
    expect(() => checkMoves(low as never)).toThrow('bad move');
    const onBall = rows.slice(0, 45).map((r) => [...r.slice(0, 3), (GROUND_Y - 40) * 64, ...r.slice(4)]);
    expect(() => checkMoves(onBall as never)).not.toThrow();
  });

  it('상대가 받은 스냅샷이 너무 적으면(끝 무렵이 없음) 받지 않는다', () => {
    const g = clone(base.guestPart);
    g.sn = g.sn.slice(0, Math.floor(g.sn.length / 10) * 5);
    reject(() => replayMatch(seed, clone(base.hostPart), g), 'too few snapshots');
  });

  it('나간 경기 · AI가 이어받은 경기는 다시 돌려 볼 정상 경기가 아니다', () => {
    reject(() => replayMatch(seed, { ...clone(base.hostPart), take: 100 }, clone(base.guestPart)), 'not normal');
    reject(() => replayMatch(seed, clone(base.hostPart), { ...clone(base.guestPart), left: 100, oppWins: true }), 'not normal');
  });

  it('모양이 이상한 기록 · 옛 규칙 판본 · 너무 큰 기록은 받지 않는다', () => {
    reject(() => replayMatch(seed, { ...clone(base.hostPart), v: 0 }, null), 'old rules');
    reject(() => replayMatch(seed, { ...clone(base.hostPart), inp: [0, 9] }, null));
    reject(() => replayMatch(seed, { ...clone(base.hostPart), side: 1 }, null));
    reject(() => replayMatch(seed, null, null));
    reject(() => replayMatch(seed, { ...clone(base.hostPart), pk: Array.from({ length: MAX_ROWS + 1 }, (_, i) => [i + 1, 0, 0, 0, 0, 0, 0]) }, null));
  });
});

describe('volleyball-finish 가 결과를 정하는 규칙 (decide)', () => {
  const NOW = 10_000_000;
  const LIVE = NOW - 20 * 60 * 1000;
  // 방장이 이긴 경기 · 진 경기를 하나씩 찾는다
  const games: Record<0 | 1, { seed: number; g: ReturnType<typeof play> } | undefined> = { 0: undefined, 1: undefined };
  for (let s = 200; s < 240 && (!games[0] || !games[1]); s++) {
    const g = play(s, 60, 20, 0);
    const w = g.results[0]!.winner as 0 | 1;
    if (g.results[0]!.reason === 'normal' && !games[w]) games[w] = { seed: s, g };
  }

  it('방장 몫만: 방장이 진 결과면 기록, 이긴 결과면 상대 몫을 기다린다', () => {
    const lose = games[1]!;
    const d = decide(lose.seed, LIVE, lose.g.hostPart, null, NOW);
    expect(d).toMatchObject({ kind: 'normal', winner: 1, left: lose.g.results[0]!.score[0], right: lose.g.results[0]!.score[1] });
    const win = games[0]!;
    expect(decide(win.seed, LIVE, win.g.hostPart, null, NOW)).toBeNull();
    expect(decide(win.seed, LIVE, win.g.hostPart, win.g.guestPart, NOW)).toMatchObject({ kind: 'normal', winner: 0 });
  });

  it('스스로 나간 몫이면 이탈 (AI와 혼자였으면 나간 사람 패만)', () => {
    const { seed, g } = games[0]!;
    expect(decide(seed, LIVE, g.hostPart, { ...g.guestPart, left: 500, oppWins: true, sc: [2, 1] }, NOW))
      .toEqual({ kind: 'forfeit', left: 2, right: 1, winner: null, leaver: 1 });
    expect(decide(seed, LIVE, { ...g.hostPart, left: 500, take: 300, oppWins: false, sc: [0, 2] }, null, NOW))
      .toEqual({ kind: 'forfeit_solo', left: 0, right: 2, winner: null, leaver: 0 });
  });
  it('이어받지 않은 몫이 "상대도 없었다"(oppWins false)고 하면 그냥 이탈 — 진 쪽이 상대 승리를 지우지 못한다', () => {
    const { seed, g } = games[0]!;
    expect(decide(seed, LIVE, g.hostPart, { ...g.guestPart, left: 500, oppWins: false, sc: [3, 1] }, NOW))
      .toEqual({ kind: 'forfeit', left: 3, right: 1, winner: null, leaver: 1 });
  });

  it('한쪽이 사라져 남은 기기의 AI 가 이어받았고 남은 쪽 몫만 있으면: 사라진 사람 패를 걸어 둔다 (이어받은 때의 점수)', () => {
    const { seed, g } = games[0]!;
    const sn = g.guestPart.sn;
    // 경기 중간쯤의 스냅샷 틱에서 상대가 사라졌다고 한다 → 방장 기록을 그 틱까지 다시 돌린 점수 = 그 스냅샷의 점수
    let k = Math.floor(sn.length / 10) * 5;
    while (k > 0 && (sn[k + 3] >= 3 || sn[k + 4] >= 3)) k -= 5;
    const T = sn[k];
    const d = decide(seed, LIVE, { ...clone(g.hostPart), take: T }, null, NOW);
    expect(d).toEqual({ kind: 'forfeit_later', left: sn[k + 3], right: sn[k + 4], winner: null, leaver: 1 });
    // 상대 몫만: 받은 스냅샷이 이어받기 전에 끊겼으면 방장이 사라진 것
    const gp = { ...clone(g.guestPart), take: T + 600, sn: sn.slice(0, k + 5) };
    expect(decide(seed, LIVE, null, gp, NOW)).toEqual({ kind: 'forfeit_later', left: sn[k + 3], right: sn[k + 4], winner: null, leaver: 0 });
    // 스냅샷이 이어받은 뒤에도 왔으면(방장은 있었다) 정하지 않는다
    expect(decide(seed, LIVE, null, { ...clone(g.guestPart), take: T }, NOW)).toBeNull();
    // 둘 다 왔으면 예전처럼 무효
    expect(decide(seed, LIVE, { ...clone(g.hostPart), take: T }, gp, NOW)?.kind).toBe('void');
    // 이어받기 전에 끝난 경기를 이어받았다고 하면 정하지 않는다
    expect(decide(seed, LIVE, { ...clone(g.hostPart), take: g.hostPart.end }, null, NOW)).toBeNull();
  });

  it('진 쪽이 몫에 take(이어받음)만 적어 경기를 무효로 만들 수 없다: 끝까지 다시 돌려 맞으면 그 결과 (보안 점검 12-25)', () => {
    // 상대(오른쪽)가 진 경기: 상대가 take 를 적어 올린다 → 방장 기록 + 상대 패킷 · 스냅샷이 끝까지 맞으므로 방장 승
    const hw = games[0]!;
    expect(decide(hw.seed, LIVE, hw.g.hostPart, { ...clone(hw.g.guestPart), take: 300 }, NOW))
      .toMatchObject({ kind: 'normal', winner: 0, left: hw.g.results[0]!.score[0], right: hw.g.results[0]!.score[1] });
    // 방장(왼쪽)이 진 경기: 방장이 take 를 적어 올린다 → 상대 승
    const gw = games[1]!;
    expect(decide(gw.seed, LIVE, { ...clone(gw.g.hostPart), take: 300 }, gw.g.guestPart, NOW))
      .toMatchObject({ kind: 'normal', winner: 1, left: gw.g.results[0]!.score[0], right: gw.g.results[0]!.score[1] });
    // 둘 다 take 를 적었어도 끝까지 맞으면 정상 경기
    expect(decide(hw.seed, LIVE, { ...clone(hw.g.hostPart), take: 200 }, { ...clone(hw.g.guestPart), take: 300 }, NOW)).toMatchObject({ kind: 'normal', winner: 0 });
    // take 와 함께 끝 무렵 스냅샷을 빼고 올리면(진짜 이어받은 상대의 몫과 같은 모양) 확인할 수 없다 → 무효 (기록 · 해피코인 없음)
    const sn = hw.g.guestPart.sn;
    const trimmed = { ...clone(hw.g.guestPart), take: 300, sn: sn.slice(0, Math.floor(sn.length / 10) * 5) };
    expect(decide(hw.seed, LIVE, hw.g.hostPart, trimmed, NOW)).toMatchObject({ kind: 'void', why: 'takeover' });
    // take 를 적은 몫이 패킷도 고쳤으면 무효
    const bad = { ...clone(hw.g.guestPart), take: 300 };
    bad.pk[Math.floor(bad.pk.length / 2)][2] += 64 * 30;
    expect(decide(hw.seed, LIVE, hw.g.hostPart, bad, NOW)).toMatchObject({ kind: 'void', why: 'takeover' });
  });

  it('진짜 이어받은 몫(take 뒤로 상대의 흔적이 없다)은 상대 기록이 끝까지 맞아도 무효 그대로 — 조용해진 쪽이 지어낸 기록으로 이기지 못한다', () => {
    // 방장이 끝 무렵 스냅샷을 끊었다 → 정직한 상대는 마지막으로 받은 스냅샷 뒤에 이어받는다 (take ≥ 마지막 스냅샷 틱).
    // 방장은 그 스냅샷 표본 간격 안에서 '자기가 이긴' 기록을 올린다: take 를 빼고 다시 돌리면 모두 맞지만 승패를 내지 않는다
    for (const { seed, g } of [games[0]!, games[1]!]) {
      const sn = g.guestPart.sn;
      const lastSn = sn[sn.length - 5]!;
      for (const take of [lastSn, lastSn + 1, g.hostPart.end]) {
        const honest = { ...clone(g.guestPart), take };
        // 이 몫은 take 만 빼면 끝까지 맞는다 (그래서 take 를 빼고 돌려 보는 것만으로는 막지 못한다)
        expect(decide(seed, LIVE, g.hostPart, { ...clone(g.guestPart) }, NOW)?.kind).toBe('normal');
        expect(decide(seed, LIVE, g.hostPart, honest, NOW)).toMatchObject({ kind: 'void', why: 'takeover', winner: null });
      }
      // 반대쪽: 상대가 끝 무렵 패킷을 끊었다 → 정직한 방장이 마지막으로 갈아 끼운 패킷 뒤에 이어받는다
      const sw = g.hostPart.sw;
      const lastSw = sw[sw.length - 2]!;
      for (const take of [lastSw, lastSw + 1, g.hostPart.end]) {
        expect(decide(seed, LIVE, { ...clone(g.hostPart), take }, g.guestPart, NOW)).toMatchObject({ kind: 'void', why: 'takeover', winner: null });
      }
      // 끝난 경기의 몫에 take 만 적은 것(take 뒤에도 스냅샷 · 패킷이 있다)은 무효가 아니다
      expect(decide(seed, LIVE, g.hostPart, { ...clone(g.guestPart), take: lastSn - 1 }, NOW)).toMatchObject({ kind: 'normal', winner: g.results[0]!.winner });
      expect(decide(seed, LIVE, { ...clone(g.hostPart), take: lastSw - 1 }, g.guestPart, NOW)).toMatchObject({ kind: 'normal', winner: g.results[0]!.winner });
    }
  });

  it('AI가 이어받았는데 아무도 나갔다고 하지 않음 · 흐른 시간보다 긴 기록 · 어긋난 몫은 무효', () => {
    const { seed, g } = games[0]!;
    // 방장 기록을 이어받은 틱에서 끊고(진짜 이어받은 경기의 몫) 상대는 끝까지 했다고 한다: 끝까지 맞는 기록이 없다
    const cut = { ...clone(g.hostPart), take: 300, end: 300, inp: g.hostPart.inp.filter((_, i, a) => a[i - (i % 2)] < 300), sw: g.hostPart.sw.filter((_, i, a) => a[i - (i % 2)] < 300) };
    expect(decide(seed, LIVE, cut, g.guestPart, NOW)).toMatchObject({ kind: 'void', why: 'takeover' });
    expect(decide(seed, LIVE, { ...g.hostPart, take: 300 }, null, NOW)?.kind).toBe('forfeit_later');
    expect(decide(seed, NOW - 5000, g.hostPart, g.guestPart, NOW)?.kind).toBe('void');
    const bad = clone(g.guestPart);
    bad.pk[Math.floor(bad.pk.length / 2)][2] += 64 * 30;
    expect(decide(seed, LIVE, g.hostPart, bad, NOW)).toMatchObject({ kind: 'void', why: 'packet mismatch' });
  });
});
