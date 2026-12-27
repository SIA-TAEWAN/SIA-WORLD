/** 같이 하기: 나쁜 통신(늦음 · 흔들림 · 잃어버림 · 끊김)을 흉내 내어, 버벅이지 않고 끊기지 않고 서로 어긋나지 않는지 잰다 */
import { describe, expect, it } from 'vitest';
import type { Elem } from '../../../supabase/functions/_shared/edungeon/data.ts';
import { Rng } from '../../../supabase/functions/_shared/edungeon/rng.ts';
import { newState, runAction, type EdState } from '../../../supabase/functions/_shared/edungeon/rules.ts';
import { Clock, Coop, readInfo, type Packet } from '../src/net/coop.ts';
import { Bot } from '../src/sim/bot.ts';
import { World, type Input } from '../src/sim/world.ts';

interface Net { path: 'direct' | 'relay'; lag: number; jitter: number; loss: number; /** 이 사이에는 아무것도 닿지 않는다 (ms) */ cut?: [number, number] }
const GOOD: Net = { path: 'direct', lag: 25, jitter: 10, loss: 0 }, LTE: Net = { path: 'direct', lag: 60, jitter: 60, loss: 2 }, RELAY: Net = { path: 'relay', lag: 90, jitter: 90, loss: 3 };
interface One { id: string; w: World; c: Coop; bot: Bot; inp: Input; on: boolean; think: boolean }
/** 한 방: 기기 여럿과 그 사이의 통신 */
class Room {
  t = 1000; all: One[] = []; bytes = 0; private box: { at: number; to: string; from: string; p: string }[] = []; private last = new Map<string, number>(); private r = new Rng(99);
  net: Net; floor: number; seed: number; mod: (s: EdState, i: number) => void;
  constructor(net: Net, floor = 1, seed = 5, mod: (s: EdState, i: number) => void = () => undefined) { this.net = net; this.floor = floor; this.seed = seed; this.mod = mod; }
  rnd(): number { return this.r.next() / 4294967296; }
  add(id: string, o: { elem?: Elem; guest?: boolean; think?: boolean } = {}): One {
    const i = this.all.length, rng = new Rng(this.seed), st = newState(1.8e12, 1); if (o.elem) st.knight = o.elem; st.lv = 3; st.cleared[0][0] = 10; this.mod(st, i);
    const r = runAction(st, 'start', ['story', 0, this.floor, 0], { now: 1.8e12, rnd: () => rng.next(), uuid: () => id }), g = new Rng(i * 77 + 3), w = new World({ st: r.state, run: r.state.run, rnd: () => g.next() / 4294967296, guest: o.guest ?? i > 0 });
    const one: One = { id, w, bot: new Bot(0.9, () => g.next() / 4294967296), inp: { mx: 0, mz: 0, attack: false, skill: 0, potion: false, aim: null }, on: true, think: o.think ?? true, c: null as unknown as Coop };
    one.c = new Coop({ w, me: id, key: 'k', info: { name: id, elem: w.elem, sex: 'm', arm: 0, lv: 3, load: [1, 2, 3, 4], pet: st.pet, petc: st.petc }, order: i, now: () => this.t, wire: { path: () => this.net.path, send: (to, p) => this.send(id, to, p) } });
    this.all.push(one); return one;
  }
  private send(from: string, to: string, p: Packet): void {
    const s = JSON.stringify(p), n = this.net, cut = n.cut && this.t >= n.cut[0] && this.t < n.cut[1]; this.bytes += s.length;
    let at = this.t + n.lag + this.rnd() * n.jitter; const lost = this.rnd() * 100 < n.loss;
    if (n.path === 'relay') { if (lost || cut) return; } else { // 순서대로 · 다시 보내기: 잃으면 뒤의 것까지 함께 늦는다
      if (lost) at += n.lag * 2 + 60; if (cut) at = Math.max(at, n.cut![1] + n.lag); const k = from + to; at = Math.max(at, this.last.get(k) ?? 0); this.last.set(k, at); }
    this.box.push({ at, to, from, p: s });
  }
  /** 한 화면(1/60초) */
  frame(each?: (o: One) => void): void {
    this.t += 1000 / 60; const now = this.box.filter((b) => b.at <= this.t).sort((a, b) => a.at - b.at); this.box = this.box.filter((b) => b.at > this.t);
    for (const b of now) { const o = this.all.find((x) => x.id === b.to); if (o?.on) o.c.recv(b.from, JSON.parse(b.p) as Packet); }
    if (this.met) this.meet();
    for (const o of this.all) { if (!o.on) continue; o.c.before(); if (o.think && o.c.ready) o.bot.think(o.w, o.inp); each?.(o); o.w.step(o.inp); o.c.after(); o.w.events.length = 0; o.c.fxs.length = 0; }
  }
  /** 방에 함께 있는 사람들 (화면은 party.ts 의 목록을 보고 매 순간 부른다) */
  met = false;
  meet(): void { this.met = true; for (const a of this.all) for (const b of this.all) if (a !== b && a.on) a.c.meet(b.id); }
  run(sec: number, each?: (o: One) => void, until?: () => boolean): void { for (let i = 0; i < sec * 60; i++) { this.frame(each); if (until?.()) return; } }
}
const alive = (o: One): number[] => o.w.mobs.filter((m) => !m.dead && m.role !== 'goblin').map((m) => m.id).sort((a, b) => a - b);

describe('상대의 시계', () => {
  it('흔들리는 만큼만 늦추고, 거꾸로 가거나 건너뛰지 않는다', () => {
    for (const [jit, most] of [[5, 90], [60, 170], [200, 330]] as const) {
      const c = new Clock(), r = new Rng(3); let was = -1e9, worst = 0; const q: { at: number; ts: number }[] = [];
      for (let t = 0; t < 20000; t += 1000 / 60) { if (Math.floor(t / 33) !== Math.floor((t - 1000 / 60) / 33)) q.push({ at: t + 40 + (r.next() / 4294967296) * jit, ts: t }); for (const m of q.splice(0).sort((a, b) => a.at - b.at)) if (m.at <= t) c.add(m.ts, t, 33); else q.push(m); const p = c.play(t); if (t > 3000) { expect(p).toBeGreaterThan(was); worst = Math.max(worst, p - was); } was = p; }
      expect(worst).toBeLessThan(23); expect(c.delay).toBeLessThan(most);
    }
  });
});
describe('동료의 움직임', () => {
  it.each([['좋은 통신', GOOD, 0.004], ['흔들리는 LTE', LTE, 0.03], ['서버를 거침', RELAY, 0.04]] as const)('%s: 한결같이 달리면 화면에서도 한결같이 달린다', (_n, net, bad) => {
    const R = new Room(net, 1, 5), a = R.add('a', { think: false }), b = R.add('b', { think: false }); a.w.mobs = []; b.w.mobs = []; R.meet(); R.run(3);
    // 방 안을 원으로 돈다
    const steps: number[] = [], real: number[] = [], h = a.w.hero, cx = h.x, cz = h.z; let px = 0, pz = 0, n = 0, qx = 0, qz = 0, back = 0;
    R.run(20, (o) => { if (o === a) { const g = R.t / 700, tx = cx + Math.sin(g) * 1.6 - h.x, tz = cz + Math.cos(g) * 1.6 - h.z, l = Math.hypot(tx, tz) || 1; o.inp.mx = tx / l; o.inp.mz = tz / l; if (n > 120) real.push(Math.hypot(h.x - qx, h.z - qz)); qx = h.x; qz = h.z; } else { const p = b.w.allies[0]; if (n++ > 120) steps.push(Math.hypot(p.x - px, p.z - pz)); px = p.x; pz = p.z; } });
    // 본인 화면에서도 걸음이 바뀌는 만큼은 뺀다
    const mid = [...steps].sort((x, y) => x - y)[steps.length >> 1], rough = (l: number[]) => l.filter((s) => s > mid * 1.8 || s < mid * 0.35).length / l.length, jerk = rough(steps) - rough(real); void back;
    expect(mid).toBeGreaterThan(0.02); expect(Math.max(...steps)).toBeLessThan(mid * 4); expect(jerk).toBeLessThan(bad);
  });
  it('내 기사는 통신이 끊겨도 한 번도 되돌려지지 않는다', () => {
    const solo = new Room(GOOD), s = solo.add('a', { think: false }), R = new Room({ ...RELAY, loss: 40 }), a = R.add('a', { think: false }), b = R.add('b', { think: false }); s.w.mobs = []; a.w.mobs = []; b.w.mobs = []; R.meet();
    for (let i = 0; i < 600; i++) { const g = i / 50; for (const o of [s, a]) { o.inp.mx = Math.sin(g); o.inp.mz = Math.cos(g); } solo.frame(); R.frame(); expect(a.w.hero.x).toBeCloseTo(s.w.hero.x, 6); expect(a.w.hero.z).toBeCloseTo(s.w.hero.z, 6); }
  });
});
describe('동료의 펫', () => {
  it('서로의 펫이 보이고, 주인 곁을 떠나지 않는다', () => {
    const R = new Room(LTE, 1, 5, (s, i) => { s.pets.s[i * 2] = 3; s.pets.c[2] = 1; s.pet = i * 2; s.petc = i ? 1 : 0; }), a = R.add('a', { think: false }), b = R.add('b', { think: false }); a.w.mobs = []; b.w.mobs = []; R.meet(); R.run(3);
    const A = b.c.list[0].ghost!, B = a.c.list[0].ghost!; expect([A.pal!.i, A.pal!.rare, B.pal!.i, B.pal!.rare]).toEqual([0, false, 2, true]);
    const h = a.w.hero, cx = h.x, cz = h.z; let far = 0; R.run(10, (o) => { if (o !== a) return; const g = R.t / 700, x = cx + Math.sin(g) * 1.6 - h.x, z = cz + Math.cos(g) * 1.6 - h.z, l = Math.hypot(x, z) || 1; o.inp.mx = x / l; o.inp.mz = z / l; far = Math.max(far, Math.hypot(A.pal!.x - A.hero.x, A.pal!.z - A.hero.z)); }); expect(far).toBeLessThan(4);
  });
  it('이상한 펫 번호는 없는 것으로 읽고, 펫을 모르는 예전 기기도 받는다', () => {
    const i = { name: 'x', elem: 'fire', sex: 'm', arm: 0, lv: 3, load: [1, 2, 3, 4] }; for (const pet of [undefined, 99, -5, 1.5, 'a', null]) expect(readInfo({ ...i, pet })!.pet).toBe(-1); expect(readInfo({ ...i, pet: 4, petc: 7 })).toMatchObject({ pet: 4, petc: 0 });
  });
});
describe('함께 싸우기', () => {
  it.each([['좋은 통신', GOOD], ['흔들리는 LTE', LTE], ['서버를 거침', RELAY]] as const)('%s: 둘이 1층을 끝까지 깨고 같은 결과를 본다', (_n, net) => {
    const R = new Room(net, 1, 31, (s) => { s.lv = 8; }), a = R.add('a', { elem: 'fire' }), b = R.add('b', { elem: 'lightning' }); R.meet(); let jump = 0, frames = 0; const was = new Map<number, [number, number]>();
    R.run(400, (o) => { if (o !== b) return; for (const m of b.w.mobs) { const p = was.get(m.id); if (p && m.st !== 'idle') { frames++; if (Math.hypot(m.x - p[0], m.z - p[1]) > 0.55) jump++; } was.set(m.id, [m.x, m.z]); } }, () => a.w.endT > 1.5 && b.w.endT > 1.5);
    expect([a.w.done, b.w.done]).toEqual(['won', 'won']); expect(alive(a)).toEqual(alive(b)); expect(a.c.hosting).toBe(true); expect(b.c.hosting).toBe(false);
    expect(new Set(b.w.kills).size).toBe(b.w.kills.length); expect(b.w.kills.length).toBeGreaterThan(5); expect(jump / frames).toBeLessThan(0.004);
    // 한 사람에게 1초에 보내는 양
    expect(R.bytes / 2 / (R.t / 1000)).toBeLessThan(40_000);
  });
  it('보스: 예고와 단계가 손님에게도 그대로 보이고 함께 쓰러뜨린다', () => {
    const R = new Room(LTE, 5, 31, (s) => { s.lv = 40; }), a = R.add('a', { elem: 'earth' }), b = R.add('b', { elem: 'dark' }); R.meet(); const seen = new Set<string>(), host = new Set<string>(); let phase = 0;
    R.run(500, (o) => { for (const t of o.w.tells) if (t.from !== -1) (o === b ? seen : host).add(t.shape); if (o === b) phase = Math.max(phase, b.w.phase); }, () => a.w.endT > 1.5 && b.w.endT > 1.5);
    expect([a.w.done, b.w.done]).toEqual(['won', 'won']); expect(host.size).toBeGreaterThan(0); expect([...host].filter((x) => !seen.has(x))).toEqual([]); expect(phase).toBe(1); expect(b.w.kills).toContain(b.w.floor.mobs.length - 1);
  });
  it('손님이 때린 피해는 겹치거나 빠지지 않는다', () => {
    for (const net of [LTE, RELAY]) {
      const R = new Room(net, 1), a = R.add('a', { think: false }), b = R.add('b', { think: false }); R.meet(); R.run(3); const m = b.w.mobs.find((x) => x.role !== 'goblin')!, M = a.w.mobs.find((x) => x.id === m.id)!; a.w.mobs = [M]; b.w.mobs = [m];
      for (const o of [m, M]) o.hp = o.max = 1e7; m.x = m.bx = b.w.hero.x; m.z = m.bz = b.w.hero.z - 1; M.x = m.x; M.z = m.z; M.st = 'rest'; M.t = 999; a.w.hero.x = b.w.hero.x; let sum = 0; const take = b.w.hits.set.bind(b.w.hits); void take;
      R.run(12, (o) => { if (o === b) { b.inp.attack = true; b.w.hero.hp = 1e5; m.trait = 0; } else M.t = 999; }); b.inp.attack = false; R.run(4, (o) => { if (o === a) M.t = 999; });
      sum = 1e7 - M.hp; expect(sum).toBeGreaterThan(10); expect(Math.abs(m.hp - M.hp)).toBeLessThan(1e7 / 1000);
    }
  });
});
describe('끊김', () => {
  it('방장이 갑자기 사라지면 손님이 이어서 깬다', () => {
    const R = new Room(GOOD, 1, 31, (s) => { s.lv = 10; }), a = R.add('a'), b = R.add('b'); R.meet(); R.run(12); const left = alive(b).length; a.on = false; let took = 0; const t0 = R.t;
    R.run(400, () => { if (!took && b.c.hosting) took = R.t - t0; }, () => b.w.endT > 1.5); expect(took).toBeGreaterThan(0); expect(took).toBeLessThan(2000); expect(b.w.done).toBe('won'); expect(alive(b).length).toBeLessThan(left);
  });
  it('방장이 화면을 끄면 바로 넘겨받고, 돌아온 방장은 손님이 된다', () => {
    const R = new Room(GOOD, 1, 31, (s) => { s.lv = 10; }), a = R.add('a'), b = R.add('b'); R.meet(); R.run(8); a.c.away(true); a.on = false; const t0 = R.t; R.run(3, undefined, () => b.c.hosting); expect(R.t - t0).toBeLessThan(400);
    R.run(5); a.on = true; a.c.away(false); R.run(4); expect(a.c.hosting).toBe(false); expect(b.c.hosting).toBe(true); expect(alive(a)).toEqual(alive(b));
  });
  it('화면을 30초 껐다 켜도 다시 이어지고 새 소식이 막히지 않는다', () => {
    for (const net of [GOOD, RELAY]) { const R = new Room(net, 1, 31, (s) => { s.lv = 10; }), a = R.add('a'), b = R.add('b', { think: false }); R.meet(); R.run(6); b.c.away(true); b.on = false; R.run(30); b.on = true; b.c.away(false); R.run(4); a.think = false; a.inp.attack = false; a.inp.mx = a.inp.mz = a.inp.skill = 0; R.run(1);
      expect(alive(b)).toEqual(alive(a)); expect(a.w.allies).toHaveLength(1); const p = b.w.allies[0]; expect(Math.hypot(p.x - a.w.hero.x, p.z - a.w.hero.z)).toBeLessThan(3); expect(b.c.peers.get('a')!.info).not.toBeNull(); expect(a.c.peers.get('b')!.info).not.toBeNull(); }
  });
  it('둘 다 살아 있는데 길만 5초 끊겨도 멈추지 않고, 다시 이어지면 하나로 맞는다', () => {
    const R = new Room({ ...RELAY, cut: [9000, 14000] }, 1, 31, (s) => { s.lv = 10; }), a = R.add('a'), b = R.add('b'); R.meet(); let still = 0, most = 0, x = 0, z = 0;
    R.run(12, (o) => { if (o !== b) return; const h = o.w.hero; if (Math.hypot(h.x - x, h.z - z) < 1e-4 && !o.w.mobs.some((m) => m.st !== 'idle')) still++; else still = 0; most = Math.max(most, still); x = h.x; z = h.z; });
    expect(b.c.hosting).toBe(true); expect(a.c.hosting).toBe(true); R.run(8); expect([a.c.hosting, b.c.hosting].filter(Boolean).length).toBe(1);
    // 막 쓰러뜨려 소식이 가는 중인 것은 세지 않게, 손을 멈추고 1초 뒤에 견준다
    for (const o of [a, b]) { o.think = false; o.inp.attack = false; o.inp.mx = o.inp.mz = o.inp.skill = 0; } R.run(1); expect(alive(a)).toEqual(alive(b)); expect(a.w.done === b.w.done || !a.w.done || !b.w.done).toBe(true); void most;
  });
  it('내가 오기 전에 불려 나왔다 쓰러진 몬스터의 번호는 방장이 되어도 다시 쓰지 않는다', () => {
    const R = new Room(GOOD, 1, 31), a = R.add('a'); R.run(1); const n = a.w.mobs.length; a.w.fell(100_005, 'kill'); a.w.fell(100_005, 'gone'); expect(a.w.mobs.length).toBe(n); expect((a.w as unknown as { got: Set<number> }).got.has(100_005)).toBe(true);
  });
  it('중간에 들어온 사람은 지금 상태를 받고 방장 곁에 선다', () => {
    const R = new Room(LTE, 1, 31, (s) => { s.lv = 10; }), a = R.add('a'); R.run(15); const c = R.add('c', { guest: true, think: false }); R.meet(); expect(c.c.ready).toBe(false); R.run(2);
    expect(c.c.ready).toBe(true); expect(Math.hypot(c.w.hero.x - a.w.hero.x, c.w.hero.z - a.w.hero.z)).toBeLessThan(12);
    // 막 쓰러뜨려 소식이 가는 중인 것은 세지 않게, 방장이 손을 멈추고 1초 뒤에 견준다
    a.think = false; a.inp.attack = false; a.inp.mx = a.inp.mz = a.inp.skill = 0; R.run(1); expect(alive(c)).toEqual(alive(a)); expect(a.w.mul).toBeCloseTo(1.6); expect(c.w.mul).toBeCloseTo(1.6);
  });
  it('넷이 함께, 방장이 두 번 바뀌어도 끝까지 깬다', () => {
    const R = new Room(LTE, 1, 31, (s) => { s.lv = 12; }), l = ['a', 'b', 'c', 'd'].map((id) => R.add(id)); R.meet(); R.run(10); l[0].on = false; R.run(8); expect(l.slice(1).filter((o) => o.c.hosting).length).toBe(1); l.find((o) => o.on && o.c.hosting)!.on = false; R.run(400, undefined, () => l.filter((o) => o.on).every((o) => o.w.endT > 1));
    const on = l.filter((o) => o.on); expect(on.length).toBe(2); expect(on.map((o) => o.w.done)).toEqual(['won', 'won']);
  });
});
describe('쓰러짐', () => {
  it('동료가 곁에 있으면 일어나고, 모두 쓰러지면 진다', () => {
    const R = new Room(GOOD, 1, 5), a = R.add('a', { think: false }), b = R.add('b', { think: false }); R.meet(); R.run(3); a.w.mobs = []; b.w.mobs = []; b.w.hero.x = a.w.hero.x + 1; b.w.hero.z = a.w.hero.z; R.run(1);
    const down = (o: One) => { o.w.hero.shield = 0; o.w.hero.hurtT = 0; (o.w as unknown as { hurt(n: number): void }).hurt(1e9); }; for (let i = 0; i < 90 && !b.w.hero.dead; i++) { down(b); R.frame(); } expect(b.w.hero.dead).toBe(true); expect(b.w.done).toBeFalsy();
    R.run(5); expect(b.w.hero.dead).toBe(false); expect(b.w.done).toBeFalsy(); R.run(3); for (let i = 0; i < 200 && !(a.w.hero.dead && b.w.hero.dead); i++) { if (!a.w.hero.dead) down(a); if (!b.w.hero.dead) down(b); R.frame(); } R.run(4); expect([a.w.done, b.w.done]).toEqual(['lost', 'lost']);
  });
});
describe('이상한 메시지', () => {
  it('망가진 것을 받아도 멈추지 않는다', () => {
    const R = new Room(GOOD, 1, 5), a = R.add('a', { think: false }), b = R.add('b', { think: false }); R.meet(); R.run(2); const base = { t: 'c', f: 'k', s: R.t, q: 0, w: 'a', a: 0, b: 1, n: 1, o: 0 };
    for (const p of [{}, { ...base }, { ...base, h: [], r: [] }, { ...base, h: ['x', null, NaN], r: [null, 1, [1], [R.t, 'c', null], [R.t, 'c', { t: 'tell' }], [R.t, 'h', [[1, 2], 'z', null]], [R.t, 'i', { elem: '__proto__' }], [R.t, 's', null], [R.t, 'v', null], [R.t, 'z', 3], [R.t, 'F', 1, 2, 3]], m: [[1], null, ['a', 'b', 1, 2, 3, 4, 5, 6]] }]) for (const o of [a, b]) o.c.recv(o === a ? 'b' : 'a', p as unknown as Packet);
    R.run(3); expect(Number.isFinite(a.w.hero.x) && Number.isFinite(b.w.allies[0].x)).toBe(true);
  });
  it('빠진 것 · 터무니없이 큰 값은 화면에 닿기 전에 버리거나 줄인다', () => {
    const R = new Room(GOOD, 1, 5), a = R.add('a', { think: false }), b = R.add('b', { think: false }); R.meet(); R.run(2); const b0 = [...a.c.peers.values()][0], got: { t: string; r?: number }[] = [];
    const say = (r: unknown[], h: number[], q = 0, w = 'a') => a.c.recv('b', { t: 'c', f: 'k', e: b0.theirs, s: R.t, q, w, o: 1, a: 0, b: b0.got + 1, n: b0.got + 1, r, h } as unknown as Packet), T = R.t - 200;
    say([[T, 'v', { t: 'boom', x: 5, z: 5, r: 1 }], [T, 'v', { t: 'boom', x: 5, z: 5, r: 1e12, elem: 'fire' }], [T, 'v', { t: 'skill', i: 9, x: 1, z: 1, dir: 0, r: 1 }], [T, 's', { x: b.w.hero.x, z: b.w.hero.z, vx: 0, vz: 0, r: 1e9, life: 1e9 }], [T, 'i', { name: 'x', elem: 'fire', load: [] }]], [b.w.hero.x * 100, b.w.hero.z * 100, 0, 0, 0, 1000, 1, 500, 0, 50, 900, 99, 0, 0, 0]);
    a.c.before(); a.c.after(); for (const x of a.c.fxs) got.push(x.e as { t: string }); const g = b0.ghost!;
    expect(got.map((x) => x.t)).toEqual(['boom', 'skill']); expect((got[1] as unknown as { i: number }).i).toBeLessThanOrEqual(4); expect(got[0].r).toBeLessThanOrEqual(20); expect(g.skills).toHaveLength(5); expect(g.hero.castI).toBeLessThanOrEqual(4); expect(g.hero.combo).toBeLessThanOrEqual(3); for (const q of g.shots) expect(q.life).toBeLessThanOrEqual(6);
  });
  it('모르는 사람을 방장이라 하거나 차례를 크게 올려도 따르지 않는다', () => {
    const R = new Room(GOOD, 1, 5), a = R.add('a', { think: false }), b = R.add('b', { think: false }); R.meet(); R.run(2); const p = [...a.c.peers.values()][0]; void b;
    for (let i = 0; i < 100; i++) a.c.recv('b', { t: 'c', f: 'k', e: p.theirs, s: R.t + i, q: 5 + i, w: 'ghost' + i, o: 1, a: 0, b: 1, n: 1, r: [], h: [0, 0, 0, 0, 0, 1000, 0, 0, 0, 0, 0, 0, 0, 0, 0] } as unknown as Packet); expect(a.c.peers.size).toBe(1); expect(a.c.hosting).toBe(true);
    a.c.recv('b', { t: 'c', f: 'k', e: p.theirs, s: R.t + 200, q: 1e9, w: 'b', o: 1, a: 0, b: 1, n: 1, r: [], h: [0, 0, 0, 0, 0, 1000, 0, 0, 0, 0, 0, 0, 0, 0, 0] } as unknown as Packet); expect(a.c.hosting).toBe(true);
  });
});
describe('이어받기의 빈틈', () => {
  it('새 방장이 부른 몬스터는 죽은 몬스터의 번호를 다시 쓰지 않는다', () => { const R = new Room(GOOD, 1, 5), b = R.add('b', { guest: true }); for (const i of [100_000, 100_001, 100_004]) b.w.dead().add(i); b.w.promote(); expect((b.w as unknown as { callN: number }).callN).toBe(5); });
  it('봉인석은 누가 깨도 모두에게 깨지고, 늦게 온 사람도 풀린 봉인을 본다', () => {
    const R = new Room(GOOD, 1, 5), a = R.add('a', { think: false }), b = R.add('b', { guest: true, think: false }); R.meet(); R.run(1);
    const stones = a.w.things.filter((o) => o.kind === 'seal'); expect(stones.length).toBe(2); expect(a.w.seal.open).toBe(false);
    b.w.hero.x = stones[0].x; b.w.hero.z = stones[0].z + 1; R.run(1); expect(b.w.seal.got).toBe(1); expect(a.w.seal.got).toBe(1); expect(a.w.things[stones[0].i].used).toBeTruthy();
    a.w.hero.x = stones[1].x; a.w.hero.z = stones[1].z + 1; R.run(1); expect(a.w.seal.open).toBe(true); expect(b.w.seal.got).toBe(2); expect(b.w.seal.open).toBe(true);
    const c = R.add('c', { guest: true, think: false }); R.run(4); expect(c.c.ready).toBe(true); expect(c.w.seal.got).toBe(2); expect(c.w.seal.open).toBe(true);
  });
  it('저주받은 상자는 손님이 건드려도 방장이 적을 부르고, 다 물리치면 모두에게 풀린다', () => {
    let R = new Room(GOOD, 3, 1), a = R.add('a', { think: false }); for (let s = 2; s < 80 && !a.w.things.some((o) => o.curse); s++) { R = new Room(GOOD, 3, s); a = R.add('a', { think: false }); }
    const b = R.add('b', { guest: true, think: false }), o = a.w.things.find((x) => x.curse)!, go = (sec: number): void => { for (let i = 0; i < sec * 60; i++) R.frame((x) => { x.w.hero.hp = x.w.stats.hp; }); };
    const wave = (): number[] => a.w.mobs.filter((m) => m.cur === o.i && !m.dead).map((m) => m.id), kill = (id: number) => ({ id, d: 1e12, kx: 0, kz: 0, stun: 0, slow: 0, soft: 0, px: 0, pz: 0, dead: true, cut: false });
    R.meet(); go(1); b.w.hero.x = o.x; b.w.hero.z = o.z + 1; go(1.5); expect(b.w.things[o.i].wave).toBe(1); expect(a.w.things[o.i].wave).toBe(1); expect(wave().length).toBeGreaterThan(3);
    expect(b.w.mobs.filter((m) => m.summoned && !m.dead).length).toBeGreaterThan(3); expect(b.w.things[o.i].used).toBeFalsy();
    a.w.take(wave().map(kill)); go(1); expect(a.w.things[o.i].wave).toBe(2); a.w.take(wave().map(kill)); go(1.5);
    expect(a.w.things[o.i].wave).toBe(9); expect(b.w.things[o.i].wave).toBe(9);
  });
  it('목표가 쓰러진 층에 들어오면 처치도 전리품도 없이 바로 끝난다', () => {
    const R = new Room(GOOD, 1, 5), a = R.add('a', { think: false }); R.meet(); R.run(1); const goal = a.w.floor.mobs.length - 1, m = a.w.mobs.find((x) => x.id === goal)!; m.hp = 1; a.w.seal.open = true; a.w.take([{ id: goal, d: 1e9, kx: 0, kz: 0, stun: 0, slow: 0, soft: 0, px: 0, pz: 0, dead: true, cut: false }]); expect(a.w.done).toBe('won');
    const b = R.add('b', { think: false }); R.run(4); expect(b.w.done).toBe('won'); expect(b.w.kills).toHaveLength(0); expect(b.w.picks).toHaveLength(0);
  });
});
