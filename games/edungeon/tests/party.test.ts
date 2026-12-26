/** 같이 하기의 방: 들어가기 · 꽉 참 · 차단 · 다음 층으로 함께 가기 (서버 대신 메모리 안의 채널) */
import { afterEach, describe, expect, it } from 'vitest';
import type { Channel, Member, NetMsg } from '../src/net/channel.ts';
import { keyOf, Lobby, Party, readFloor, roomsFrom, type Floor0, type Hooks, type Mate } from '../src/net/party.ts';

const rooms = new Map<string, Map<string, { meta: unknown; p: ((l: Member<unknown>[]) => void)[]; m: ((m: NetMsg) => void)[] }>>(), LAG = 15;
function mem<M>(name: string, key: string): Channel<M> {
  const r = rooms.get(name) ?? new Map(); rooms.set(name, r); const p: ((l: Member<M>[]) => void)[] = [], m: ((x: NetMsg) => void)[] = []; let on = false;
  const sync = () => setTimeout(() => { const l = [...r].map(([k, v]) => ({ key: k, meta: JSON.parse(JSON.stringify(v.meta)) as M })); for (const v of r.values()) for (const f of v.p) f(l); }, LAG);
  return { onPresence: (f) => void p.push(f), onMessage: (f) => void m.push(f), connected: () => on, async join(meta) { r.set(key, { meta, p: p as never, m }); on = true; sync(); await new Promise((q) => setTimeout(q, LAG + 5)); }, async track(meta) { const e = r.get(key); if (e) { e.meta = meta; sync(); } }, send(x) { if (!on) return; const s = JSON.stringify(x); setTimeout(() => { for (const [k, v] of r) if (k !== key) for (const f of v.m) f(JSON.parse(s) as NetMsg); }, LAG); }, async leave() { on = false; r.delete(key); sync(); } };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const made: Party[] = []; let n = 0; const run = (floor = 1, seed = 7): Floor0 => ({ id: `r${String(++n).padStart(4, '0')}:0.0.${floor}`, region: 0, floor, diff: 0, seed });
function who(id: string, o: { block?: string[]; open?: boolean } = {}) {
  const clash: Floor0[] = [], went: Mate[] = [], byes: string[] = [], h: Hooks = { channel: async (nm, k) => mem(nm, k), blocked: (x) => !!o.block?.includes(x), now: () => performance.now(), direct: false, change: () => undefined, packet: () => undefined, bye: (x) => void byes.push(x), went: (m) => void went.push(m), clash: (r) => { clash.push(r); p.settle({ ...r, id: run(2).id }); } };
  const lobby = new Lobby('local-' + id, h), p = new Party({ me: 'local-' + id, seat: { name: id, elem: 'fire', sex: 'm', lv: 5 }, open: o.open ?? true, lobby, h }); made.push(p); return { p, lobby, went, byes, clash };
}
async function pair(ids = ['a', 'b']) { const l = ids.map((i) => who(i)); await l[0].p.create(run()); for (const x of l.slice(1)) { const r = await x.p.enter(l[0].p.code); expect(typeof r).toBe('object'); x.p.settle({ ...(r as Floor0), id: run().id }); await sleep(60); } return l; }
afterEach(() => { for (const p of made.splice(0)) p.leave(); rooms.clear(); });

describe('방', () => {
  it('만들면 목록에 뜨고, 들어가면 같은 층을 받고 서로 보인다', async () => {
    const a = who('a'), b = who('b'); await a.p.create(run(2, 99)); b.lobby.read(true); await sleep(80); const l = b.lobby.rooms(); expect(l).toHaveLength(1); expect(l[0]).toMatchObject({ code: a.p.code, name: 'a', n: 1, run: { floor: 2, seed: 99 } });
    const r = (await b.p.enter(l[0].code)) as Floor0; expect(keyOf(r)).toBe(keyOf(a.p.seat.run!)); expect(a.p.list).toHaveLength(0); b.p.settle({ ...r, id: 'mine1' }); await sleep(60);
    expect(a.p.list.map((m) => m.id)).toEqual(['local-b']); expect(b.p.list.map((m) => m.id)).toEqual(['local-a']); expect(b.p.ord).toBeGreaterThan(a.p.ord); expect(a.p.path('local-b')).toBe('relay');
    b.p.leave(); await sleep(60); expect(a.p.list).toHaveLength(0); expect(a.byes).toEqual(['local-b']);
  });
  it('넷이면 꽉 차고, 없는 방은 사라졌다고 한다', async () => { const l = await pair(['a', 'b', 'c', 'd']); expect(l[0].p.list).toHaveLength(3); expect(new Set(l.map((x) => x.p.ord)).size).toBe(4); const e = who('e'); expect(await e.p.enter(l[0].p.code)).toBe('full'); e.lobby.read(true); await sleep(80); expect(e.lobby.rooms()).toHaveLength(0); }, 20000);
  it('차단한 사람은 못 들어오고, 그 사람의 방은 목록에 없다', async () => { const a = who('a', { block: ['local-x'] }), x = who('x'); await a.p.create(run()); expect(await x.p.enter(a.p.code)).toBe('gone'); const c = who('c', { block: ['local-a'] }); c.lobby.read(true); await sleep(80); expect(c.lobby.rooms()).toHaveLength(0); });
  it('친구만 여는 방은 목록에 없지만 코드로는 들어간다', async () => { const a = who('a', { open: false }), b = who('b'); await a.p.create(run()); b.lobby.read(true); await sleep(80); expect(b.lobby.rooms()).toHaveLength(0); expect(typeof (await b.p.enter(a.p.code))).toBe('object'); });
  it('목록을 올리던 사람이 나가면 다음 사람이 올린다', async () => { const [a, b] = await pair(), c = who('c'); a.p.leave(); await sleep(120); c.lobby.read(true); await sleep(120); expect(c.lobby.rooms().map((r) => r.id)).toEqual(['local-b']); void b; });
  it('이상한 목록 · 층은 버린다', () => { expect(roomsFrom([{ key: 'local-z', meta: { r: null } }, { key: 'x', meta: { r: {} as never } }, { key: 'local-y', meta: { r: { code: 'abcdef', n: 1, elem: 'fire', run: { id: 'r0001', region: 99, floor: 1, diff: 0, seed: 1 } } as never } }], 'local-a', () => false)).toEqual([]); expect(readFloor({ id: '<b>', region: 0, floor: 1, diff: 0, seed: 1 })).toBeNull(); });
});
describe('다음 층', () => {
  const T = { region: 0, floor: 2, diff: 0 }; const how = (made0: Floor0[]) => ({ start: async () => { await sleep(60); const r = run(2, 1000 + n); made0.push(r); return r; }, join: async (r: Floor0) => { await sleep(40); return { ...r, id: run(2).id }; } });
  it('먼저 누른 사람의 판에 나머지가 들어간다', async () => { const [a, b] = await pair(), opened: Floor0[] = []; const r1 = await b.p.next(T, how(opened)); await sleep(50); expect(a.went.map((m) => m.run!.floor)).toEqual([2]); const r2 = await a.p.next(T, how(opened)); expect(opened).toHaveLength(1); expect(keyOf(r1!)).toBe(keyOf(r2!)); });
  it('여는 중에 누르면 기다렸다가 들어간다', async () => { const [a, b] = await pair(), opened: Floor0[] = []; const p1 = b.p.next(T, how(opened)); await sleep(30); const r = await Promise.all([p1, a.p.next(T, how(opened))]); expect(opened).toHaveLength(1); expect(keyOf(r[0]!)).toBe(keyOf(r[1]!)); });
  it('셋이 똑같이 눌러도 한 판으로 모인다', async () => { const l = await pair(['a', 'b', 'c']), opened: Floor0[] = []; const r = await Promise.all(l.map((x) => x.p.next(T, how(opened)))); expect(new Set(r.map((x) => keyOf(x!))).size).toBe(1); await sleep(60); for (const x of l) expect(x.p.list.every((m) => keyOf(m.run!) === keyOf(r[0]!))).toBe(true); });
  it('서로 모르는 채 바로 열려 갈라져도 앞사람 판으로 다시 모인다', async () => { const l = await pair(['a', 'b', 'c']); const seeds = [1, 2, 3]; await Promise.all(l.map((x, i) => x.p.next(T, { start: async () => run(2, seeds[i]), join: async (r) => ({ ...r, id: run(2).id }) }))); await sleep(150); expect(l.map((x) => x.p.seat.run!.seed)).toEqual([1, 1, 1]); expect(l[0].clash).toHaveLength(0); });
  it('혼자 열 수 없는 층은 앞사람이 열 때까지 못 들어간다', async () => { const [a, b] = await pair(), opened: Floor0[] = []; expect(await b.p.next(T, { ...how(opened), start: null })).toBeNull(); await a.p.next(T, how(opened)); await sleep(40); expect(await b.p.next(T, { ...how(opened), start: null })).not.toBeNull(); });
  it('방금 끝낸 판으로는 다시 들어가지 않는다', async () => { const [a, b] = await pair(), opened: Floor0[] = []; const r = await b.p.next({ region: 0, floor: 1, diff: 0 }, { start: async () => { const x = run(1, 555); opened.push(x); return x; }, join: async (x) => x }); expect(r!.seed).toBe(555); void a; });
});
describe('방의 빈틈', () => {
  const T = { region: 0, floor: 2, diff: 0 };
  it('늦게 온 옛 자리는 새 자리를 덮지 않고, 떠난 사람을 되살리지 않는다', async () => {
    const [a, b] = await pair(), r = rooms.get('edungeon:' + a.p.code)!, old = JSON.parse(JSON.stringify(r.get('local-b')!.meta)) as unknown; const stale = () => { for (const f of r.get('local-a')!.p) f([{ key: 'local-b', meta: old }]); };
    b.p.settle(run(2, 77)); await sleep(60); expect(a.p.list[0].run!.floor).toBe(2); stale(); expect(a.p.list[0].run!.floor).toBe(2);
    b.p.leave(); await sleep(60); expect(a.p.list).toHaveLength(0); stale(); expect(a.p.list).toHaveLength(0);
  });
  it('층이 끝난 방은 목록에서 빠지고 잠깐 기다리라고 답한다. 다음 층을 열면 다시 받는다', async () => {
    const a = who('a'), b = who('b'), c = who('c'); await a.p.create(run()); c.lobby.read(true); await sleep(80); expect(c.lobby.rooms()).toHaveLength(1); a.p.shut = true; await sleep(80); expect(c.lobby.rooms()).toHaveLength(0); expect(await b.p.enter(a.p.code)).toBe('over');
    a.p.settle(run(2, 5)); await sleep(80); expect(c.lobby.rooms()).toHaveLength(1); expect(typeof (await who('d').p.enter(a.p.code))).toBe('object');
  });
  it('친구만으로 바꾸면 바로 목록에서 빠진다', async () => { const a = who('a'), c = who('c'); await a.p.create(run()); c.lobby.read(true); await sleep(80); a.p.open = false; await sleep(80); expect(c.lobby.rooms()).toHaveLength(0); });
  it('다음 층을 기다리다 떠나면 판을 열지 않는다', async () => { const [a, b] = await pair(); let n0 = 0; void a.p.next(T, { start: async () => { await sleep(400); return run(2, 9); }, join: async (r) => r }); await sleep(40); const q = b.p.next(T, { start: async () => { n0++; return run(2, 8); }, join: async (r) => { n0++; return r; } }); await sleep(60); b.p.leave(); expect(await q).toBeNull(); expect(n0).toBe(0); });
});
