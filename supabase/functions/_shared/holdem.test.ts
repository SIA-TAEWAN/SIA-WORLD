import { describe, expect, it } from 'vitest';
import { seededRng, type SeatInfo } from './engine.ts';
import { holdem, holdemOptions, type HoldemAction, type HoldemState } from './holdem.ts';

const human = (seat: number, stack = 100_000): SeatInfo => ({ seat, kind: 'human', name: `P${seat}`, stack });
const round = (seats: SeatInfo[], button: number | null = null, seed = 1, baseUnit = 100) =>
  holdem.newRound({ seats, baseUnit, carry: button === null ? null : { button }, rng: seededRng(seed) });
const act = (s: HoldemState, a: HoldemAction) => holdem.apply(s, s.turn!, a, seededRng(9));
const opts = (s: HoldemState) => holdemOptions(s, s.players.find((p) => p.seat === s.turn)!)!;

/** 리버까지 와 있는 상태로 바꾼다 (카드를 정해서 쇼다운 결과를 확인) */
function atRiver(s0: HoldemState, holes: Record<number, string>, board: string): HoldemState {
  const s = JSON.parse(JSON.stringify(s0)) as HoldemState;
  s.board = board.split(' ');
  for (const p of s.players) if (holes[p.seat]) p.hole = holes[p.seat].split(' ');
  s.phase = 'river';
  for (const p of s.players) {
    p.betRound = 0;
    p.acted = false;
    p.mayRaise = true;
  }
  s.curBet = 0;
  const actors = s.players.filter((p) => !p.excluded && !p.folded && !p.allIn).map((p) => p.seat).sort((a, b) => a - b);
  s.turn = actors.find((x) => x > s.button) ?? actors[0];
  return s;
}
const checkDown = (s: HoldemState) => {
  while (s.phase !== 'done') s = act(s, { type: 'check' });
  return s;
};

describe('블라인드·버튼', () => {
  it('버튼은 지난 판 다음 자리, 그다음 SB·BB, 프리플롭은 BB 다음부터', () => {
    const s = round([human(0), human(1), human(2), human(3)], 1);
    expect(s.button).toBe(2);
    expect(s.sbSeat).toBe(3);
    expect(s.bbSeat).toBe(0);
    expect(s.players.find((p) => p.seat === 3)!.total).toBe(100);
    expect(s.players.find((p) => p.seat === 0)!.total).toBe(200);
    expect(s.turn).toBe(1);
    expect(holdem.settle({ ...s, phase: 'done', result: { cancelled: false, uncontested: true, winners: [], pots: [], hands: {}, deltas: {}, excluded: [], board: [] } }).carry.button).toBe(2);
  });
  it('취소된 판(참가자 2명 미만)은 넘어온 버튼을 다음 판에 그대로 넘긴다', () => {
    const s = round([human(0), human(2, 50)], 2);
    expect(s.phase).toBe('done');
    expect(s.result?.cancelled).toBe(true);
    expect(holdem.settle(s).carry.button).toBe(2);
    // 다음 판: 버튼을 다시 뽑지 않고 넘어온 버튼 다음 자리
    expect(round([human(0), human(1), human(2)], holdem.settle(s).carry.button).button).toBe(0);
    // 첫 판부터 취소면 넘길 버튼이 없다
    expect(holdem.settle(round([human(0), human(2, 50)])).carry.button).toBeNull();
  });
  it('레이즈 사건의 amount 는 이번에 실제로 더 낸 칩 (to 는 이번 라운드 합계)', () => {
    let s = round([human(0), human(1), human(2)], 2);
    // 지난 버튼 2 → 버튼 0 → SB 1(100) · BB 2(200), 먼저 0
    s = act(s, { type: 'raise', to: 600 });
    s = act(s, { type: 'raise', to: 1400 }); // SB: 100 낸 상태 → 1300 더
    const ev = s.events.filter((e) => e.t === 'raise');
    expect(ev[0]).toMatchObject({ seat: 0, to: 600, amount: 600 });
    expect(ev[1]).toMatchObject({ seat: 1, to: 1400, amount: 1300 });
  });
  it('헤즈업: 버튼이 SB이고 프리플롭 먼저, 플롭부터는 BB가 먼저', () => {
    let s = round([human(0), human(2)], 0);
    expect(s.button).toBe(2);
    expect(s.sbSeat).toBe(2);
    expect(s.bbSeat).toBe(0);
    expect(s.turn).toBe(2);
    s = act(s, { type: 'call' });
    expect(s.turn).toBe(0); // BB 옵션
    s = act(s, { type: 'check' });
    expect(s.phase).toBe('flop');
    expect(s.board).toHaveLength(3);
    expect(s.turn).toBe(0);
  });
  it('플롭부터는 버튼 다음 남은 사람이 먼저', () => {
    let s = round([human(0), human(1), human(2), human(3)], 1); // 버튼 2, SB 3, BB 0, 첫 행동 1
    s = act(s, { type: 'call' }); // 1
    s = act(s, { type: 'fold' }); // 2 (버튼)
    s = act(s, { type: 'call' }); // 3 (SB)
    s = act(s, { type: 'check' }); // 0 (BB)
    expect(s.phase).toBe('flop');
    expect(s.turn).toBe(3);
  });
});

describe('베팅', () => {
  it('최소 레이즈 = BB 또는 직전 레이즈 폭', () => {
    let s = round([human(0), human(1), human(2)], 0); // 버튼 1, SB 2, BB 0, 첫 행동 1
    expect(s.turn).toBe(1);
    expect(opts(s).minTo).toBe(400);
    expect(() => act(s, { type: 'raise', to: 300 })).toThrow();
    s = act(s, { type: 'raise', to: 1000 }); // 폭 800
    expect(opts(s).minTo).toBe(1800);
    expect(() => act(s, { type: 'raise', to: 1700 })).toThrow();
  });
  it('모자란 올인 레이즈는 이미 행동한 사람에게 레이즈를 다시 열지 않는다', () => {
    let s = round([human(0), human(1), human(2, 1500)], 0); // 버튼 1, SB 2(1500칩), BB 0
    s = act(s, { type: 'raise', to: 1000 }); // 1: 1000 (폭 800)
    s = act(s, { type: 'allin' }); // 2: 1500까지 올인 (폭 500 < 800)
    expect(s.turn).toBe(0);
    expect(opts(s).canRaise).toBe(true); // BB는 아직 행동 전 → 레이즈 가능
    s = act(s, { type: 'call' });
    expect(s.turn).toBe(1);
    const o = opts(s);
    expect(o.call).toBe(500);
    expect(o.canRaise).toBe(false); // 이미 행동했으므로 콜·폴드만
    expect(() => act(s, { type: 'raise', to: 3000 })).toThrow();
  });
  it('모자란 올인이 쌓여 마지막 행동 뒤로 최소 레이즈 폭 이상 오르면 다시 연다 (TDA)', () => {
    const play = (sbStack: number) => {
      let s = round([human(0), human(1, 1500), human(2, sbStack), human(3)], 0); // 버튼 1, SB 2, BB 3, 첫 행동 0
      expect([s.button, s.sbSeat, s.bbSeat, s.turn]).toEqual([1, 2, 3, 0]);
      s = act(s, { type: 'raise', to: 1000 }); // 0: 1000 (폭 800)
      s = act(s, { type: 'allin' }); // 1: 1500 (폭 500)
      s = act(s, { type: 'allin' }); // 2: sbStack 까지
      s = act(s, { type: 'call' }); // 3 (BB)
      expect(s.turn).toBe(0);
      return opts(s);
    };
    expect(play(1900).canRaise).toBe(true); // 1000 → 1900: 900 ≥ 800 → 다시 열림
    expect(play(1900).minTo).toBe(2700);
    expect(play(1700).canRaise).toBe(false); // 1000 → 1700: 700 < 800 → 콜·폴드만
  });
  it('완전한 레이즈는 다시 연다', () => {
    let s = round([human(0), human(1), human(2)], 0);
    s = act(s, { type: 'raise', to: 1000 }); // 1
    s = act(s, { type: 'raise', to: 2000 }); // 2 (폭 1000 ≥ 800)
    s = act(s, { type: 'call' }); // 0
    expect(s.turn).toBe(1);
    expect(opts(s).canRaise).toBe(true);
  });
  it('시간 초과: 체크할 수 있으면 체크, 아니면 폴드', () => {
    const s = round([human(0), human(1), human(2)], 0);
    expect(holdem.timeout(s, s.turn!, seededRng(1))).toEqual({ type: 'fold' });
    let t = act(s, { type: 'call' });
    t = act(t, { type: 'call' });
    expect(holdem.timeout(t, t.turn!, seededRng(1))).toEqual({ type: 'check' }); // BB
  });
  it('혼자 남으면 공개 없이 팟', () => {
    let s = round([human(0), human(1), human(2)], 0);
    s = act(s, { type: 'raise', to: 600 });
    s = act(s, { type: 'fold' });
    s = act(s, { type: 'fold' });
    expect(s.phase).toBe('done');
    expect(s.result!.uncontested).toBe(true);
    expect(s.result!.deltas).toEqual({ 0: -200, 1: 300, 2: -100 });
    expect(holdem.view(s).public.showdown).toBeNull();
  });
  it('올인 runout 중에는 남은 사람 패를 공개 (족보는 쇼다운에서), 접은 사람 패는 비공개', () => {
    // 3인 · 버튼 0 (지난 판 버튼 2): 0 폴드, 1(SB) 올인, 2(BB) 콜 → 남은 공용 카드를 모두 깔고 쇼다운
    let s = round([human(0), human(1, 1000), human(2)], 2);
    s = act(s, { type: 'fold' });
    s = act(s, { type: 'allin' });
    const before = s;
    s = act(s, { type: 'call' });
    expect(s.phase).toBe('done');
    expect(s.runout).toBe(true);
    const ev = holdem.view(s).public.events;
    expect(ev.findIndex((e) => e.t === 'runout')).toBeLessThan(ev.findIndex((e) => e.t === 'showdown'));
    // 엔진은 runout 을 한 번에 끝내지만, 그 사이 상태(플롭까지 깔고 runout)를 보여 주면 남은 두 사람 패만 펼친다
    const mid = JSON.parse(JSON.stringify(before)) as HoldemState;
    mid.runout = true;
    mid.phase = 'flop';
    mid.turn = null;
    mid.board = s.board.slice(0, 3);
    const pub = holdem.view(mid).public;
    const hole = (seat: number) => s.players.find((p) => p.seat === seat)!.hole;
    expect(pub.showdown).toEqual([
      { seat: 1, cards: hole(1), hand: '', best: [] },
      { seat: 2, cards: hole(2), hand: '', best: [] },
    ]);
    const text = JSON.stringify(pub);
    for (const c of hole(0)) expect(text.includes(`"${c}"`)).toBe(false);
    // runout 이 아니면 그대로 비공개
    expect(holdem.view(before).public.showdown).toBeNull();
  });
});

describe('쇼다운', () => {
  it('키커로 가린다', () => {
    let s = atRiver(round([human(0), human(1)], 0), { 0: 'AD KC', 1: 'AH QC' }, 'AS 9D 7H 4C 2S');
    s = checkDown(s);
    expect(s.result!.winners).toEqual([0]);
  });
  it('나머지 칩은 버튼 다음 자리부터 가까운 승자에게', () => {
    // 기본 단위 1 → SB 1, BB 2. 버튼 1, SB 2, BB 0
    let s = round([human(0), human(1), human(2)], 0, 1, 1);
    s = act(s, { type: 'call' }); // 1: 2
    s = act(s, { type: 'fold' }); // 2: SB 1 남기고 폴드
    s = act(s, { type: 'check' }); // 0
    s = atRiver(s, { 0: '2D 3C', 1: '4D 5C' }, 'TS JD QH KC AS'); // 둘 다 보드 = 동점, 팟 5
    s = checkDown(s);
    expect(s.result!.winners).toEqual([0, 1]);
    // 버튼(1) 다음 순서: 2 → 0 → 1 → 0이 나머지 1칩
    expect(s.result!.deltas).toEqual({ 0: 1, 1: 0, 2: -1 });
  });
  it('완전 동점이면 팟을 똑같이 나눈다', () => {
    let s = round([human(0), human(1), human(2)], 0);
    s = act(s, { type: 'call' }); // 1
    s = act(s, { type: 'call' }); // 2 SB
    s = act(s, { type: 'check' }); // 0 BB
    s = atRiver(s, { 0: '2D 3C', 1: '4D 5C', 2: '2H 3H' }, 'TS JD QH KC AS');
    s = checkDown(s);
    expect(s.result!.winners).toEqual([0, 1, 2]);
    expect(s.result!.deltas).toEqual({ 0: 0, 1: 0, 2: 0 });
  });
  it('A-2-3-4-5는 가장 낮은 스트레이트', () => {
    let s = atRiver(round([human(0), human(1)], 0), { 0: 'AD 2C', 1: '6H 2H' }, '3S 4D 5H KC KS');
    s = checkDown(s);
    expect(s.result!.winners).toEqual([1]); // 2-3-4-5-6 > A-2-3-4-5
  });
  it('나머지가 모두 BB 이하로 올인하면 낼 돈이 없는 BB 에게 더 묻지 않고 바로 쇼다운', () => {
    // 지난 버튼 2 → 버튼 0 · SB 1 · BB 2, 먼저 0. 0·1 은 200 뿐이라 올인해도 BB(200)를 넘지 못한다
    let s = round([human(0, 200), human(1, 200), human(2)], 2);
    expect(s.bbSeat).toBe(2);
    s = act(s, { type: 'allin' });
    s = act(s, { type: 'allin' });
    expect(s.turn).toBeNull();
    expect(s.phase).toBe('done');
    expect(s.board).toHaveLength(5);
  });
  it('올인보다 덜 낸 BB 는 그대로 콜·폴드를 묻는다', () => {
    let s = round([human(0, 500), human(1, 200), human(2)], 2);
    s = act(s, { type: 'allin' }); // 0: 500
    s = act(s, { type: 'allin' }); // 1: 200
    expect(s.turn).toBe(2);
  });
  it('사이드 팟: 적게 올인한 사람은 메인 팟만', () => {
    let s = round([human(0, 1000), human(1), human(2)], 2); // 버튼 0, SB 1, BB 2
    expect(s.turn).toBe(0);
    s = act(s, { type: 'allin' }); // 0: 1000 올인
    s = act(s, { type: 'raise', to: 3000 }); // 1
    s = act(s, { type: 'call' }); // 2
    // 플롭: 1, 2만 베팅
    s = atRiver(s, { 0: 'AS AD', 1: 'KS KD', 2: 'QS QD' }, '2C 7H 9D 4S 3C');
    s = checkDown(s);
    const r = s.result!;
    expect(r.pots).toEqual([
      { amount: 3000, eligible: [0, 1, 2], winners: [0] },
      { amount: 4000, eligible: [1, 2], winners: [1] },
    ]);
    expect(r.deltas).toEqual({ 0: 2000, 1: 1000, 2: -3000 });
  });
});

// 300판을 30판씩 나눠 돌린다 (한 테스트가 수십 초 CPU를 잡으면 부하가 큰 배포 기기에서
// vitest 워커 RPC가 시간 초과로 실패한다). 판마다 시드가 따로라 나눠도 검사하는 판은 같다
const RANDOM_GAMES = 300;
const RANDOM_CHUNK = 30;
/** 이벤트 루프에 잠깐 양보 (워커가 진행 상황을 보낼 수 있게) */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

describe('무작위 판 (AI끼리 · 사람 섞어서)', () => {
  for (let from = 0; from < RANDOM_GAMES; from += RANDOM_CHUNK) {
    it(`불변식: 정산 합 0, 사람 손실 ≤ 칩, 종료, 공개 정보에 남의 개인 카드 없음 (시드 ${1000 + from}~${1000 + from + RANDOM_CHUNK - 1})`, async () => {
      for (let g = from; g < from + RANDOM_CHUNK; g++) {
        if (g % 5 === 0) await breathe();
        const rng = seededRng(1000 + g);
        const n = 2 + rng.int(3);
        const seats: SeatInfo[] = Array.from({ length: n }, (_, i) =>
          rng.next() < 0.5 ? { seat: i, kind: 'ai', name: `AI${i}`, stack: null } : human(i, 400 + rng.int(20_000)),
        );
        let s = holdem.newRound({ seats, baseUnit: 100, carry: { button: rng.int(n) }, rng });
        let guard = 0;
        while (!holdem.done(s)) {
          const seat = holdem.pending(s)[0];
          const v = holdem.view(s);
          // 공개 정보에 개인 카드가 없어야 한다
          const pubText = JSON.stringify(v.public);
          for (const p of s.players) for (const c of p.hole) if (!s.board.includes(c)) expect(pubText.includes(`"${c}"`)).toBe(false);
          const a = rng.next() < 0.05 ? holdem.timeout(s, seat, rng) : holdem.ai(v.public, v.private[seat], seat, rng);
          s = holdem.apply(s, seat, a, rng);
          if (++guard > 200) throw new Error('끝나지 않음');
        }
        // 한 판의 사건이 잘리지 않는다 (화면이 처음부터 한 동작씩 되돌려 보여 줄 수 있게)
        expect(s.events.length).toBe(s.nextEventId - 1);
        const st = holdem.settle(s);
        const sum = Object.values(st.deltas).reduce((a, b) => a + b, 0);
        expect(sum).toBe(0);
        for (const x of seats) if (x.stack !== null) expect(st.deltas[x.seat]).toBeGreaterThanOrEqual(-x.stack);
        // 보드 5장 + 개인 카드 + 버린 카드 = 겹침 없음
        const all = [...s.board, ...s.players.flatMap((p) => p.hole), ...s.deck];
        expect(new Set(all).size).toBe(all.length);
      }
    });
  }
});

describe('AI 는 카드 5장(플롭)까지 폴드하지 않는다', () => {
  it('프리플롭·플롭에서는 어떤 패든 폴드 안 함 (체크 아니면 콜), 턴·리버는 폴드할 수 있다', () => {
    let early = 0;
    let lateFolds = 0;
    for (let g = 0; g < 60; g++) {
      const r = seededRng(7000 + g);
      const n = 2 + r.int(3);
      const seats: SeatInfo[] = Array.from({ length: n }, (_, i) => (i === 0 ? human(0, 1_000_000) : { seat: i, kind: 'ai', name: `AI${i}`, stack: null }));
      let s = holdem.newRound({ seats, baseUnit: 100, carry: { button: r.int(n) }, rng: r });
      for (let k = 0; k < 300 && !holdem.done(s); k++) {
        const seat = holdem.pending(s)[0];
        const v = holdem.view(s);
        const o = v.public.options!;
        let a: HoldemAction;
        if (seat === 0) {
          // 사람은 크게 걸어 AI 가 폴드를 고민하게 만든다
          a = o.canRaise ? { type: 'raise', to: Math.min(o.maxTo, Math.max(o.minTo, v.public.pot)) } : o.canCheck ? { type: 'check' } : { type: 'call' };
        } else {
          a = holdem.ai(v.public, v.private[seat], seat, r);
          if (s.board.length <= 3) {
            early++;
            expect(a.type).not.toBe('fold');
            if (o.canCheck) expect(a.type === 'call').toBe(false);
          } else if (a.type === 'fold') lateFolds++;
        }
        s = holdem.apply(s, seat, a, r);
      }
      expect(holdem.done(s)).toBe(true);
    }
    expect(early).toBeGreaterThan(100);
    expect(lateFolds).toBeGreaterThan(0);
  });
});

describe('늦게 닿은 버튼', () => {
  it('화면이 본 단계 · 최고 베팅액과 다르면 거절, 같거나 안 보내면 (옛 화면) 그대로', () => {
    const r = seededRng(3);
    let s = holdem.newRound({ seats: [human(0, 100_000), human(1, 100_000)], baseUnit: 100, carry: null, rng: r });
    const seen = { phase: s.phase, curBet: s.curBet };
    const act = (a: object) => holdem.apply(s, holdem.pending(s)[0], a as HoldemAction, r);
    expect(() => act({ type: 'call', ...seen })).not.toThrow();
    s = act({ type: 'call', ...seen });
    s = act({ type: 'check', ...seen });
    expect(s.phase).toBe('flop');
    for (const a of [{ type: 'raise', to: 400 }, { type: 'fold' }, { type: 'allin' }]) expect(() => act({ ...a, ...seen })).toThrow('이미 지난 차례예요');
    expect(() => act({ type: 'check', phase: s.phase, curBet: s.curBet })).not.toThrow();
    expect(() => act({ type: 'check' })).not.toThrow();
  });
});
