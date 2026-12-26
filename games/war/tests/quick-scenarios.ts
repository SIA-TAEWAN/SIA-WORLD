/**
 * 빠른 대전 줄의 시나리오 한 벌 — 같은 걸음을 두 구현에 돌려 같은 답이 나오는지 본다.
 *   vitest  tests/quick.test.ts      → supabase/functions/_shared/quick.ts (테스트 모드가 쓰는 것)
 *   PGlite  scripts/pg-check.ts      → SQL _quick_seek · _quick_open (서버가 쓰는 진짜)
 * 규칙을 바꾸면 여기에 걸음을 더하고 두 쪽을 같이 고친다. (node --experimental-strip-types 로도 읽히게 타입 말고는 쓰지 않는다)
 */
export type Who = 'a' | 'b' | 'c' | 'd' | 'e';
export const WHO: Who[] = ['a', 'b', 'c', 'd', 'e'];

export interface Reply {
  state: 'none' | 'wait' | 'pair';
  why?: string;
  waited?: number;
  code?: string;
  peer?: Who;
  seat?: 0 | 1;
  opened?: boolean;
  fresh?: boolean;
}
export interface Want {
  state: 'none' | 'wait' | 'pair';
  why?: 'meet';
  peer?: Who;
  opened?: boolean;
  fresh?: boolean;
  /** 서버가 센 기다린 시간 (ms) — [부터, 까지] */
  waited?: [number, number];
}
export type Step =
  /** 시간이 흐른다 (ms) */
  | { wait: number }
  /** 찾기 한 걸음. rating · ver 는 한 번 주면 그 사람의 다음 걸음에도 그대로다. drop = 그 사람이 마지막으로 받은 짝의 방을 '못 만났다'고 알린다 */
  | { seek: Who; rating?: number; ver?: number; how?: 'stop' | 'rest'; drop?: boolean; skip?: Who[]; want: Want }
  /** 판 열기: 그 사람(또는 code 로 적은 사람)이 마지막으로 받은 짝의 방 */
  | { open: Who; code?: Who; want: 'ok' | 'no pair' }
  /** [0] 이 [1] 을 차단했다 */
  | { block: [Who, Who] }
  /** 남아 있는 줄 수 */
  | { rows: number };
export interface Scenario {
  name: string;
  steps: Step[];
}

/** 두 구현이 맞추는 모양 */
export interface QuickBackend {
  /** 줄 · 차단을 모두 비운다 */
  reset(): Promise<void>;
  wait(ms: number): Promise<void>;
  seek(who: Who, o: { ver: number; rating: number; how: 'stop' | 'rest' | null; drop: string | null; skip: Who[] }): Promise<Reply>;
  /** 짝이 풀렸거나 이미 열렸으면 null */
  open(who: Who, code: string): Promise<{ peer: Who; seat: 0 | 1 } | null>;
  block(a: Who, b: Who): Promise<void>;
  rows(): Promise<number>;
}

/** 시나리오 하나를 돌린다 → 어긋난 곳의 글 (없으면 빈 배열) */
export async function runScenario(sc: Scenario, be: QuickBackend): Promise<string[]> {
  const bad: string[] = [];
  const rating: Partial<Record<Who, number>> = {};
  const ver: Partial<Record<Who, number>> = {};
  const last: Partial<Record<Who, Reply>> = {};
  await be.reset();
  let i = 0;
  for (const st of sc.steps) {
    i++;
    const at = `${sc.name} #${i} ${JSON.stringify(st)}`;
    if ('wait' in st) await be.wait(st.wait);
    else if ('block' in st) await be.block(st.block[0], st.block[1]);
    else if ('rows' in st) {
      const n = await be.rows();
      if (n !== st.rows) bad.push(`${at}: 줄 ${n}개`);
    } else if ('open' in st) {
      const code = last[st.code ?? st.open]?.code ?? 'zzzz';
      const r = await be.open(st.open, code);
      if ((r ? 'ok' : 'no pair') !== st.want) bad.push(`${at}: ${r ? 'ok' : 'no pair'}`);
      // 여는 사람의 자리 · 상대는 짝이 될 때 받은 그대로다
      const mine = last[st.open];
      if (r && mine && (r.peer !== mine.peer || r.seat !== mine.seat)) bad.push(`${at}: 연 판의 상대 · 자리가 짝과 다르다 ${JSON.stringify(r)}`);
    } else {
      const u = st.seek;
      if (st.rating !== undefined) rating[u] = st.rating;
      if (st.ver !== undefined) ver[u] = st.ver;
      const r = await be.seek(u, {
        ver: ver[u] ?? 100, rating: rating[u] ?? 1000, how: st.how ?? null,
        drop: st.drop ? (last[u]?.code ?? 'zzzz') : null, skip: st.skip ?? [],
      });
      const w = st.want;
      const miss: string[] = [];
      if (r.state !== w.state) miss.push(`state ${r.state}`);
      if ((r.why ?? undefined) !== w.why) miss.push(`why ${r.why}`);
      if (w.peer !== undefined && r.peer !== w.peer) miss.push(`peer ${r.peer}`);
      if (w.opened !== undefined && r.opened !== w.opened) miss.push(`opened ${r.opened}`);
      if (w.fresh !== undefined && r.fresh !== w.fresh) miss.push(`fresh ${r.fresh}`);
      if (w.waited && !(typeof r.waited === 'number' && r.waited >= w.waited[0] && r.waited <= w.waited[1])) miss.push(`waited ${r.waited}`);
      if (r.state === 'pair') {
        // 어떤 짝이든: 방 코드가 있고, 두 사람은 같은 방 · 서로 다른 자리, 같은 짝은 다시 물어도 같은 방 · 자리
        if (!r.code || !/^[a-z0-9]{4,24}$/.test(r.code) || (r.seat !== 0 && r.seat !== 1) || !r.peer || r.peer === u) miss.push(`짝 모양 ${JSON.stringify(r)}`);
        const mate = r.peer ? last[r.peer] : undefined;
        if (mate && mate.code === r.code && (mate.peer !== u || mate.seat === r.seat)) miss.push(`짝의 자리가 겹친다 ${JSON.stringify([r, mate])}`);
        const prev = last[u];
        if (prev && prev.code === r.code && (prev.seat !== r.seat || prev.peer !== r.peer)) miss.push('같은 방인데 자리 · 상대가 바뀌었다');
        if (prev && prev.code === r.code && r.fresh) miss.push('같은 짝을 다시 fresh 로 알렸다');
        if ((!prev || prev.code !== r.code) && r.fresh === false && !(mate && mate.code === r.code)) miss.push('처음 보는 짝인데 아무도 fresh 로 받지 않았다');
        last[u] = r;
      } else if (r.code !== undefined || r.peer !== undefined) miss.push(`짝이 아닌데 방이 실렸다 ${JSON.stringify(r)}`);
      if (miss.length) bad.push(`${at}: ${miss.join(' · ')} ← ${JSON.stringify(r)}`);
    }
  }
  return bad;
}

const wait = (ms: number): Step => ({ wait: ms });
type SeekMore = { rating?: number; ver?: number; how?: 'stop' | 'rest'; drop?: boolean; skip?: Who[] };
const seek = (who: Who, want: Want, more: SeekMore = {}): Step => ({ seek: who, want, ...more });
const WAIT: Want = { state: 'wait' };
const NONE: Want = { state: 'none' };
const pair = (peer: Who, more: Partial<Want> = {}): Want => ({ state: 'pair', peer, opened: false, ...more });
/** 여러 사람이 차례로 한 번씩 부른다 */
const all = (who: Who[], want: (u: Who) => Want): Step[] => who.map((u) => seek(u, want(u)));
/** 처음 본 짝 · 다시 본 짝 */
const FRESH = { fresh: true };
const SAME = { fresh: false };

export const SCENARIOS: Scenario[] = [
  {
    name: '혼자면 기다리고, 둘이면 짝이 된다',
    steps: [
      seek('a', { state: 'wait', waited: [0, 500] }),
      { rows: 1 },
      seek('a', { state: 'wait', waited: [0, 800] }),
      { rows: 1 },
      wait(2000),
      seek('b', pair('a', { ...FRESH, waited: [0, 500] })),
      seek('a', pair('b', { ...SAME, waited: [2000, 2800] })),
      seek('b', pair('a', SAME)),
      { rows: 2 },
    ],
  },
  {
    name: '점수 차 150 밖은 30초 뒤에, 400 밖은 50초 뒤에',
    steps: [
      seek('a', WAIT, { rating: 1000 }),
      seek('b', WAIT, { rating: 1200 }),
      seek('c', WAIT, { rating: 1500 }),
      ...[6000, 6000, 6000, 6000, 5000].flatMap((ms) => [wait(ms), ...all(['a', 'b', 'c'], () => WAIT)]),
      // 31초: a 가 30초를 넘겨 기다렸다 → 400 까지 (b 와 200). c 와는 500 이라 아직
      wait(2000),
      seek('a', pair('b', { ...FRESH, waited: [31000, 32500] })),
      seek('c', WAIT),
      seek('d', WAIT, { rating: 1000 }),
      ...[6000, 6000, 6000].flatMap((ms) => [wait(ms), ...all(['c', 'd'], () => WAIT)]),
      // 51초: c 가 50초를 넘겨 기다렸다 → 누구나
      wait(2000),
      seek('c', pair('d', { ...FRESH, waited: [51000, 53000] })),
    ],
  },
  {
    name: '둘 중 오래 기다린 쪽의 점수 차를 쓴다 (고르는 사람이 방금 왔어도)',
    steps: [
      seek('a', WAIT, { rating: 1000 }),
      ...[6000, 6000, 6000, 6000, 6000].flatMap((ms) => [wait(ms), seek('a', WAIT)]),
      wait(1000),
      // a 는 31초 기다렸고 b 는 방금 왔다: 차이 300 은 a 의 400 안
      seek('b', pair('a', { ...FRESH, waited: [0, 500] }), { rating: 1300 }),
    ],
  },
  {
    name: '가장 가까운 점수를 고른다',
    steps: [
      seek('a', WAIT, { rating: 800 }),
      seek('b', WAIT, { rating: 1000 }),
      seek('c', pair('b', FRESH), { rating: 910 }),
      seek('a', WAIT),
    ],
  },
  {
    name: '점수 차가 같으면 먼저 온 사람',
    steps: [
      seek('b', WAIT, { rating: 850 }),
      wait(100),
      seek('a', WAIT, { rating: 1150 }),
      wait(100),
      seek('c', pair('b', FRESH), { rating: 1000 }),
    ],
  },
  {
    name: '부를 때마다 내 점수를 새로 적는다',
    steps: [
      seek('a', WAIT, { rating: 1000 }),
      seek('b', WAIT, { rating: 1300 }),
      seek('b', pair('a', FRESH), { rating: 1100 }),
    ],
  },
  {
    name: '판본이 다르면 짝이 안 된다',
    steps: [
      seek('a', WAIT, { ver: 701 }),
      seek('b', WAIT, { ver: 801 }),
      seek('a', WAIT),
      seek('c', pair('b', FRESH), { ver: 801 }),
    ],
  },
  {
    name: '내가 차단한 사람과는 짝이 안 된다',
    steps: [
      { block: ['a', 'b'] },
      seek('a', WAIT),
      seek('b', WAIT),
      seek('a', WAIT),
      seek('c', pair('a', FRESH)),
    ],
  },
  {
    name: '나를 차단한 사람과도 짝이 안 된다',
    steps: [
      { block: ['b', 'a'] },
      seek('a', WAIT),
      seek('b', WAIT),
      seek('a', WAIT),
    ],
  },
  {
    name: '고르지 않을 사람(skip)은 건너뛴다',
    steps: [
      seek('a', WAIT, { skip: ['b'] }),
      seek('b', WAIT, { skip: ['a'] }),
      seek('c', pair('a', FRESH)),
    ],
  },
  {
    name: '죽은 줄은 고르지 않고, 돌아오면 기다린 시간을 잇는다',
    steps: [
      seek('a', WAIT),
      wait(9000),
      seek('b', { state: 'wait', waited: [0, 500] }),
      seek('a', pair('b', { ...FRESH, waited: [9000, 9800] })),
    ],
  },
  {
    name: '1분 안에 돌아오면 기다린 시간이 이어진다',
    steps: [seek('a', WAIT), wait(55000), seek('a', { state: 'wait', waited: [55000, 55800] })],
  },
  {
    name: '1분 넘게 쉬면 기다린 시간을 다시 센다',
    steps: [seek('a', WAIT), wait(61000), seek('a', { state: 'wait', waited: [0, 500] })],
  },
  {
    name: '쉬기(rest): 줄이 죽고, 돌아오면 이어진다',
    steps: [
      seek('a', WAIT),
      wait(4000),
      seek('a', NONE, { how: 'rest' }),
      { rows: 1 },
      seek('b', WAIT),
      wait(3000),
      seek('a', pair('b', { ...FRESH, waited: [7000, 7800] })),
    ],
  },
  {
    name: '쉬기를 되풀이해도 기다린 시간을 잇는 동안이 늘지 않는다',
    steps: [
      seek('a', WAIT),
      seek('a', NONE, { how: 'rest' }),
      wait(40000),
      seek('a', NONE, { how: 'rest' }),
      wait(30000),
      seek('a', { state: 'wait', waited: [0, 500] }),
    ],
  },
  {
    name: '줄이 없는 사람의 쉬기 · 그만 찾기는 아무것도 만들지 않는다',
    steps: [seek('a', NONE, { how: 'rest' }), seek('a', NONE, { how: 'stop' }), { rows: 0 }],
  },
  {
    name: '그만 찾기(stop): 줄이 지워진다',
    steps: [
      seek('a', WAIT),
      wait(5000),
      seek('a', NONE, { how: 'stop' }),
      { rows: 0 },
      seek('b', WAIT),
      seek('a', pair('b', { ...FRESH, waited: [0, 500] })),
    ],
  },
  {
    name: '만나는 중에 쉬면 짝이 풀리고 상대는 그대로 찾는다',
    steps: [
      seek('a', WAIT),
      wait(1000),
      seek('b', pair('a', FRESH)),
      seek('a', NONE, { how: 'rest' }),
      wait(2000),
      seek('b', { state: 'wait', waited: [2000, 2800] }),
      seek('c', pair('b', FRESH)),
      // 쉬던 사람: 기다린 시간은 그대로, 실패로 세지 않는다 (지금은 남은 사람이 없다)
      seek('a', { state: 'wait', waited: [3000, 3800] }),
    ],
  },
  {
    name: '만나는 중에 그만 찾으면 상대 줄만 풀린다 (서로 피하지 않는다)',
    steps: [
      seek('a', WAIT),
      seek('b', pair('a', FRESH)),
      seek('b', NONE, { how: 'stop' }),
      { rows: 1 },
      seek('a', WAIT),
      seek('b', pair('a', FRESH)),
    ],
  },
  {
    name: '못 만났다고 알리면 서로 피하고, 세 번이면 찾기가 끝난다',
    steps: [
      seek('a', WAIT),
      wait(100),
      seek('b', pair('a', FRESH)),
      seek('a', pair('b', SAME)),
      seek('a', WAIT, { drop: true }),
      seek('b', WAIT),
      wait(100),
      seek('c', pair('a', FRESH)),
      seek('a', pair('c', SAME)),
      seek('a', WAIT, { drop: true }),
      wait(100),
      seek('d', pair('a', FRESH)),
      seek('a', pair('d', SAME)),
      seek('a', { state: 'none', why: 'meet' }, { drop: true }),
      { rows: 3 },
      // 남은 사람들은 서로 만난 적이 없으니 짝이 된다
      seek('b', pair('c', FRESH)),
      // 찾기가 끝난 사람은 새로 시작한다. 그를 만나지 못한 사람(d)은 여전히 그를 피한다
      seek('a', { state: 'wait', waited: [0, 500] }),
      seek('d', WAIT),
    ],
  },
  {
    name: '상대가 사라진 만남은 실패로 세지 않는다',
    steps: [
      seek('a', WAIT),
      seek('b', pair('a', FRESH)),
      wait(3000),
      seek('a', pair('b', SAME)),
      wait(3000),
      seek('a', pair('b', SAME)),
      wait(3000),
      seek('a', { state: 'wait', waited: [9000, 9900] }, { drop: true }),
      // 돌아온 상대와 다시 짝이 될 수 있다 (피하지 않는다)
      seek('b', pair('a', FRESH)),
    ],
  },
  {
    name: '판이 열리지 않은 채 20초가 지나면 짝이 풀리고 서로 피한다',
    steps: [
      seek('a', WAIT),
      seek('b', pair('a', FRESH)),
      ...[5000, 5000, 5000, 4000].flatMap((ms) => [wait(ms), seek('a', pair('b', SAME)), seek('b', pair('a', SAME))]),
      wait(2000),
      seek('a', { state: 'wait', waited: [21000, 22500] }),
      seek('b', WAIT),
      seek('a', WAIT),
      seek('c', pair('a', FRESH)),
    ],
  },
  {
    name: '판을 열면 두 줄이 열림이 되고, 한 번만 열린다',
    steps: [
      seek('a', WAIT),
      seek('b', pair('a', FRESH)),
      seek('a', pair('b', SAME)),
      { open: 'a', want: 'ok' },
      { open: 'b', want: 'no pair' },
      { open: 'a', want: 'no pair' },
      seek('a', pair('b', { ...SAME, opened: true })),
      seek('b', pair('a', { ...SAME, opened: true })),
      // 열린 줄은 20초 뒤 끝난 판의 줄이다: 다시 부르면 새로 찾는다
      wait(21000),
      seek('a', { state: 'wait', waited: [0, 500] }),
      seek('b', pair('a', FRESH)),
    ],
  },
  {
    name: '손님 자리 사람이 열어도 된다 (누가 방장인지는 방이 정한다)',
    steps: [
      seek('a', WAIT),
      seek('b', pair('a', FRESH)),
      seek('a', pair('b', SAME)),
      { open: 'b', want: 'ok' },
      { open: 'a', want: 'no pair' },
    ],
  },
  {
    name: '짝이 풀린 뒤에는 열 수 없고, 남의 방은 못 연다',
    steps: [
      seek('a', WAIT),
      seek('b', pair('a', FRESH)),
      seek('a', pair('b', SAME)),
      seek('b', NONE, { how: 'rest' }),
      { open: 'a', want: 'no pair' },
      seek('c', pair('a', FRESH)),
      { open: 'b', code: 'c', want: 'no pair' },
      { open: 'd', code: 'c', want: 'no pair' },
      { open: 'c', want: 'ok' },
    ],
  },
  {
    name: '열린 판을 시작하지 못했다고 알리면 내 줄만 풀린다',
    steps: [
      seek('a', WAIT),
      seek('b', pair('a', FRESH)),
      seek('a', pair('b', SAME)),
      { open: 'a', want: 'ok' },
      seek('a', WAIT, { drop: true }),
      seek('b', pair('a', { ...SAME, opened: true })),
      seek('b', WAIT, { drop: true }),
      // 둘 다 풀렸지만 서로 피한다
      seek('a', WAIT),
    ],
  },
  {
    name: '열린 판에서는 쉬기가 아무것도 바꾸지 않는다',
    steps: [
      seek('a', WAIT),
      seek('b', pair('a', FRESH)),
      { open: 'b', want: 'ok' },
      seek('a', NONE, { how: 'rest' }),
      seek('a', pair('b', { ...SAME, opened: true })),
    ],
  },
  {
    name: '열린 판에서 그만 찾으면 내 줄만 지워진다',
    steps: [
      seek('a', WAIT),
      seek('b', pair('a', FRESH)),
      seek('a', pair('b', SAME)),
      { open: 'a', want: 'ok' },
      seek('a', NONE, { how: 'stop' }),
      { rows: 1 },
      seek('b', pair('a', { ...SAME, opened: true })),
    ],
  },
  {
    name: '여러 번 못 만난 줄은 남이 고르지 않는다',
    steps: [
      seek('a', WAIT),
      ...(['b', 'c', 'd'] as Who[]).flatMap((u) => [
        seek(u, pair('a', FRESH)),
        seek('a', pair(u, SAME)),
        seek(u, WAIT, { drop: true }),
        seek(u, NONE, { how: 'stop' }),
      ]),
      // a 는 세 번 못 만났다 (아직 자기 차례에 부르지 않아 줄은 남아 있다): 처음 온 사람도 고르지 않는다
      { rows: 1 },
      seek('e', WAIT),
      seek('a', { state: 'none', why: 'meet' }),
      { rows: 1 },
    ],
  },
  {
    name: '버려진 줄은 10분 뒤 치운다',
    steps: [
      seek('a', WAIT),
      seek('b', pair('a', FRESH)),
      seek('a', pair('b', SAME)),
      { open: 'a', want: 'ok' },
      seek('c', WAIT),
      { rows: 3 },
      wait(601000),
      seek('d', WAIT),
      { rows: 1 },
    ],
  },
];
