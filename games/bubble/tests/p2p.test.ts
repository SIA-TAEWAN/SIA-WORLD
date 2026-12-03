/** 둘이 하기 직접 연결 (WebRTC): 가짜 RTCPeerConnection 으로 신호 주고받기 · 열기 · 실패하면 방 채널 · 방(DuoRoom)이 길을 고르는지 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DIRECT, MAX_BUFFERED, OPEN_TIMEOUT_MS, P2PLink, P2P_OPTS, RETRY_MAX, RETRY_MS, type PcFactory, type RtcSignal } from '../src/net/p2p.ts';
import { DuoRoom, type RoomMeta } from '../src/duo/room.ts';
import type { Channel, Member, NetMsg } from '../src/net/channel.ts';

// ---------------- 가짜 WebRTC ----------------

class FakeDc {
  readyState: 'connecting' | 'open' | 'closed' = 'connecting';
  bufferedAmount = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  peer: FakeDc | null = null;
  sent = 0;
  send(d: string) {
    if (this.readyState !== 'open') throw new Error('not open');
    this.sent++;
    const p = this.peer;
    queueMicrotask(() => p?.onmessage?.({ data: d }));
  }
  close() {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    const p = this.peer;
    this.peer = null;
    if (p && p.readyState !== 'closed') { p.readyState = 'closed'; p.peer = null; queueMicrotask(() => p.onclose?.()); }
  }
}

/** 가짜 망: blocked 이면 신호는 오가도 끝내 이어지지 않는다 (직접 연결이 막힌 휴대폰 망 흉내) */
function fakeNet(opts: { blocked?: boolean; old?: (n: number) => boolean } = {}) {
  const all = new Map<string, FakePc>();
  let n = 0;
  class FakePc {
    id = `pc${++n}`;
    localDescription: { type: string; sdp: string } | null = null;
    remoteDescription: { type: string; sdp: string } | null = null;
    signalingState = 'stable';
    connectionState = 'new';
    onicecandidate: ((e: { candidate: { toJSON(): RTCIceCandidateInit } | null }) => void) | null = null;
    onconnectionstatechange: (() => void) | null = null;
    dc: FakeDc | null = null;
    /** 빠른 길 (id 1). opts.old 면 만들지 않는 옛 버전 흉내 — 받는 쪽이 없어 보낸 것이 사라진다 */
    fdc: FakeDc | null = null;
    gotIce = false;
    constructor() { all.set(this.id, this); }
    createDataChannel(_label: string, o: { id?: number } = {}) {
      const d = new FakeDc();
      if (o.id === 1) this.fdc = d; else this.dc = d;
      return d;
    }
    async createOffer() { return { type: 'offer', sdp: this.id }; }
    async createAnswer() { return { type: 'answer', sdp: this.id }; }
    async setLocalDescription(d: { type: string; sdp: string }) {
      this.localDescription = d;
      this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable';
      queueMicrotask(() => this.onicecandidate?.({ candidate: { toJSON: () => ({ candidate: `c:${this.id}` }) } }));
    }
    async setRemoteDescription(d: { type: string; sdp: string }) {
      this.remoteDescription = d;
      this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable';
      this.tryConnect();
    }
    async addIceCandidate() { this.gotIce = true; this.tryConnect(); }
    tryConnect() {
      const o = this.remoteDescription && all.get(this.remoteDescription.sdp);
      if (opts.blocked || !o || o.remoteDescription?.sdp !== this.id || !this.gotIce || !o.gotIce) return;
      if (this.connectionState === 'connected' || this.connectionState === 'closed' || o.connectionState === 'closed') return;
      this.connectionState = o.connectionState = 'connected';
      const a = this.dc!, b = o.dc!;
      a.peer = b; b.peer = a;
      a.readyState = b.readyState = 'open';
      const fa = this.fdc, fb = o.fdc;
      if (fa) { fa.readyState = 'open'; fa.peer = fb; }
      if (fb) { fb.readyState = 'open'; fb.peer = fa; }
      queueMicrotask(() => { a.onopen?.(); b.onopen?.(); });
    }
    close() {
      this.connectionState = 'closed';
      this.dc?.close();
      this.fdc?.close();
      all.delete(this.id);
    }
  }
  const make: PcFactory = () => {
    const pc = new FakePc();
    // 옛 버전 기기: 빠른 길을 만들지 않고 'fastok' 도 보내지 않는다
    if (opts.old?.(n)) {
      const real = pc.createDataChannel.bind(pc);
      pc.createDataChannel = (label, o = {}) => {
        if (o.id === 1) return new FakeDc();
        const d = real(label, o);
        const send = d.send.bind(d);
        d.send = (x: string) => { if (x !== '{"t":"fastok"}') send(x); };
        return d;
      };
    }
    return pc as unknown as RTCPeerConnection;
  };
  return { make, all };
}

const settle = async (times = 20) => { for (let i = 0; i < times; i++) await new Promise((r) => setTimeout(r, 0)); };

/** 두 사람 신호를 바로 넘겨 주는 버스 (to 가 같은 사람에게만). 끊을 수도 있다 */
function bus() {
  const links = new Map<string, P2PLink>();
  let open = true;
  return {
    links,
    cut(v: boolean) { open = !v; },
    send: (m: RtcSignal) => { if (open) queueMicrotask(() => links.get(m.to)?.onSignal(JSON.parse(JSON.stringify(m)))); },
  };
}

function pairLinks(net: ReturnType<typeof fakeNet>, b: ReturnType<typeof bus>, first: 'a' | 'b' = 'a') {
  const got = { a: [] as NetMsg[], b: [] as NetMsg[] };
  const mk = (me: 'a' | 'b') => {
    const l = new P2PLink(b.send, me, me === 'a' ? 'b' : 'a', (m) => got[me].push(m), () => undefined, net.make);
    b.links.set(me, l);
    return l;
  };
  const x = mk(first);
  x.start();
  return { got, x, mk };
}

afterEach(() => { vi.useRealTimers(); P2P_OPTS.fast = false; });

describe('P2PLink', () => {
  it('id 가 작은 쪽이 offer · 열리면 직접 보내고 받는다', async () => {
    const net = fakeNet();
    const b = bus();
    const { got, x: a, mk } = pairLinks(net, b, 'a');
    const bb = mk('b');
    bb.start();
    await settle();
    expect(a.offerer).toBe(true);
    expect(bb.offerer).toBe(false);
    expect(a.state).toBe('open');
    expect(bb.state).toBe('open');
    expect(a.send({ t: 'in', k: 0 })).toBe(true);
    expect(bb.send({ t: 'gi', q: 3 })).toBe(true);
    await settle();
    expect(got.b).toEqual([{ t: 'in', k: 0 }]);
    expect(got.a).toEqual([{ t: 'gi', q: 3 }]);
  });

  it('빠른 길은 기본으로 꺼져 있다 (?fastp=1 일 때만)', async () => {
    const net = fakeNet();
    const b = bus();
    const { got, x: a, mk } = pairLinks(net, b, 'a');
    const bb = mk('b');
    bb.start();
    await settle();
    expect(a.state).toBe('open');
    expect(a.lossy).toBe(false);
    expect(a.send({ t: 'in', k: 0 }, true)).toBe(true);
    await settle();
    expect(got.b).toEqual([{ t: 'in', k: 0 }]);
    expect([...net.all.values()].every((p) => p.fdc === null)).toBe(true);
  });

  it("빠른 길을 켜면: 잃어도 된다고 한 'in' · 'gi' 만 그 길로, 나머지(판의 마지막 줄 포함)는 믿을 수 있는 길로", async () => {
    P2P_OPTS.fast = true;
    const net = fakeNet();
    const b = bus();
    const { got, x: a, mk } = pairLinks(net, b, 'a');
    const bb = mk('b');
    bb.start();
    await settle();
    expect(a.lossy).toBe(true);
    expect(bb.lossy).toBe(true);
    const pcs = [...net.all.values()];
    const before = pcs.map((p) => [p.dc!.sent, p.fdc!.sent]);
    a.send({ t: 'in', k: 0 }, true);
    a.send({ t: 'in', k: 1 });
    a.send({ t: 'full', n: 1 }, true);
    await settle();
    expect(got.b).toEqual([{ t: 'in', k: 0 }, { t: 'in', k: 1 }, { t: 'full', n: 1 }]);
    const diff = pcs.map((p, i) => [p.dc!.sent - before[i][0], p.fdc!.sent - before[i][1]]);
    expect(diff.sort()).toEqual([[0, 0], [2, 1]]);
  });

  it('상대가 옛 버전(빠른 길 없음)이면 빠른 길을 쓰지 않는다 — 메시지는 그대로 간다', async () => {
    P2P_OPTS.fast = true;
    const net = fakeNet({ old: (n) => n === 2 });
    const b = bus();
    const { got, x: a, mk } = pairLinks(net, b, 'a');
    const bb = mk('b');
    bb.start();
    await settle();
    expect(a.state).toBe('open');
    expect(a.lossy).toBe(false);
    expect(a.send({ t: 'in', k: 0 })).toBe(true);
    expect(bb.send({ t: 'gi', q: 3 })).toBe(true);
    await settle();
    expect(got.b).toEqual([{ t: 'in', k: 0 }]);
    expect(got.a).toEqual([{ t: 'gi', q: 3 }]);
  });

  it("늦게 온 쪽(answerer)은 'hi' 로 offer 를 다시 받는다 (먼저 보낸 offer 를 못 받았을 때)", async () => {
    const net = fakeNet();
    const b = bus();
    const { x: a, mk } = pairLinks(net, b, 'a');
    await settle(); // a 의 offer 는 받을 사람이 없어 버려진다
    const bb = mk('b');
    bb.start();
    await settle();
    expect(a.state).toBe('open');
    expect(bb.state).toBe('open');
  });

  it('상대가 새로고침(새 연결)해도 다시 이어진다 · 옛 연결은 닫힌다', async () => {
    const net = fakeNet();
    const b = bus();
    const { x: a, mk } = pairLinks(net, b, 'a');
    const b1 = mk('b');
    b1.start();
    await settle();
    expect(a.open).toBe(true);
    b1.close();
    const b2 = mk('b');
    b2.start();
    await settle();
    expect(a.open).toBe(true);
    expect(b2.open).toBe(true);
    expect(b1.send({ t: 'in' })).toBe(false);
  });

  it('이어지지 않는 망: 시간이 지나면 failed → send 는 false (방 채널로) · 다시 시도는 RETRY_MAX 번까지', async () => {
    vi.useFakeTimers();
    const net = fakeNet({ blocked: true });
    const b = bus();
    const { x: a, mk } = pairLinks(net, b, 'a');
    const bb = mk('b');
    bb.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(a.state).toBe('connecting');
    expect(a.send({ t: 'in' })).toBe(false);
    // 이제부터 b 에 닿는 offer 수 (처음 것은 이미 받았다)
    let offers = 0;
    const onSig = bb.onSignal.bind(bb);
    bb.onSignal = (m: RtcSignal) => { if (m.k === 'offer') offers++; onSig(m); };
    await vi.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS + 10);
    expect(a.state).toBe('failed');
    expect(a.send({ t: 'in' })).toBe(false);
    await vi.advanceTimersByTimeAsync((RETRY_MS + OPEN_TIMEOUT_MS + 50) * (RETRY_MAX + 2));
    expect(offers).toBe(RETRY_MAX);
    expect(a.state).toBe('failed');
  });

  it('열린 뒤 끊기면 failed 로 (방 채널로 돌아감) · offerer 가 다시 이어 붙인다', async () => {
    vi.useFakeTimers();
    const net = fakeNet();
    const b = bus();
    const { x: a, mk } = pairLinks(net, b, 'a');
    const bb = mk('b');
    bb.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(a.open).toBe(true);
    // 망이 끊김: 두 쪽 다 connectionState 'failed'
    for (const pc of [...net.all.values()]) { pc.connectionState = 'failed'; pc.onconnectionstatechange?.(); }
    await vi.advanceTimersByTimeAsync(10);
    expect(a.open).toBe(false);
    expect(a.send({ t: 'in' })).toBe(false);
    await vi.advanceTimersByTimeAsync(RETRY_MS + 50);
    expect(a.open).toBe(true);
    expect(bb.open).toBe(true);
  });

  it("잠깐 끊김('disconnected')이나 쌓인 바이트가 많으면 방 채널로 · 다시 이어지면 직접", async () => {
    const net = fakeNet();
    const b = bus();
    const { x: a, mk } = pairLinks(net, b, 'a');
    const bb = mk('b');
    bb.start();
    await settle();
    expect(a.send({ t: 'in' })).toBe(true);
    const pcs = [...net.all.values()];
    // Wi-Fi ↔ LTE: connectionState 'disconnected' 인데 DataChannel 은 'open' 그대로
    for (const pc of pcs) { pc.connectionState = 'disconnected'; pc.onconnectionstatechange?.(); }
    expect(a.state).toBe('open');
    expect(a.usable).toBe(false);
    expect(a.send({ t: 'in' })).toBe(false);
    expect(bb.send({ t: 'gi' })).toBe(false);
    for (const pc of pcs) { pc.connectionState = 'connected'; pc.onconnectionstatechange?.(); }
    expect(a.send({ t: 'in' })).toBe(true);
    // 보낼 것이 쌓여 안 나간다
    const dc = pcs.find((p) => p.dc && p.localDescription?.type === 'offer')!.dc!;
    dc.bufferedAmount = MAX_BUFFERED + 1;
    expect(a.send({ t: 'in' })).toBe(false);
    dc.bufferedAmount = 0;
    expect(a.send({ t: 'in' })).toBe(true);
  });

  it('남의 신호 · 다른 sid 의 옛 신호는 버린다', async () => {
    const net = fakeNet();
    const b = bus();
    const { x: a } = pairLinks(net, b, 'a');
    await settle();
    a.onSignal({ t: 'rtc', k: 'answer', to: 'a', from: 'zz', sid: 'x', sdp: { type: 'answer', sdp: 'pc1' } });
    a.onSignal({ t: 'rtc', k: 'answer', to: 'a', from: 'b', sid: 'old', sdp: { type: 'answer', sdp: 'pc1' } });
    expect(a.state).toBe('connecting');
  });
});

// ---------------- 방: 길 고르기 ----------------

/** 메모리 방 채널 (Presence + Broadcast, 바로 전달). 채널로 간 메시지 종류를 센다 */
function memHub() {
  const members = new Map<string, { meta: RoomMeta; ch: MemCh }>();
  const viaChannel: string[] = [];
  class MemCh implements Channel<RoomMeta> {
    pres: ((m: Member<RoomMeta>[]) => void)[] = [];
    msg: ((m: NetMsg) => void)[] = [];
    constructor(readonly key: string) {}
    onPresence(cb: (m: Member<RoomMeta>[]) => void) { this.pres.push(cb); }
    onMessage(cb: (m: NetMsg) => void) { this.msg.push(cb); }
    async join(meta: RoomMeta) { members.set(this.key, { meta, ch: this }); sync(); }
    async track(meta: RoomMeta) { const m = members.get(this.key); if (m) { m.meta = meta; sync(); } }
    send(m: NetMsg) {
      viaChannel.push(m.t);
      const copy = JSON.parse(JSON.stringify(m));
      for (const [k, v] of members) if (k !== this.key) queueMicrotask(() => v.ch.msg.forEach((f) => f(copy)));
    }
    async leave() { members.delete(this.key); sync(); }
    connected() { return true; }
  }
  const sync = () => queueMicrotask(() => {
    const list = [...members].map(([key, v]) => ({ key, meta: v.meta }));
    for (const v of members.values()) v.ch.pres.forEach((f) => f(list));
  });
  return { open: <M,>(_name: string, key: string) => new MemCh(key) as unknown as Channel<M>, viaChannel };
}

describe('DuoRoom 직접 연결', () => {
  const init = (creator: boolean) => ({ title: '', char: creator ? 'rat' : 'ox', reg: 1, creator, pwHash: '' });

  it('둘 다 확인되면 이어지고, 판 메시지(DIRECT)는 직접 · 나머지는 방 채널로 · 받는 쪽은 똑같이 받는다', async () => {
    const net = fakeNet();
    const hub = memHub();
    const a = new DuoRoom(hub.open, 'ABCD', { id: 'a', name: '가' }, init(true), net.make);
    await a.join();
    await settle();
    const b = new DuoRoom(hub.open, 'ABCD', { id: 'b', name: '나' }, init(false), net.make);
    await b.join();
    expect(await b.waitWelcome(1000)).toBe('ok');
    await settle(40);
    expect(a.direct).toBe('open');
    expect(b.direct).toBe('open');
    const got: string[] = [];
    b.onMsg((m) => got.push(m.t));
    hub.viaChannel.length = 0;
    for (const t of DIRECT) a.send({ t, r: 'run1' });
    a.send({ t: 'emote', i: 1 });
    a.send({ t: 'go', r: 'run1' });
    await settle();
    expect(got.sort()).toEqual([...DIRECT, 'emote', 'go'].sort());
    expect(hub.viaChannel.sort()).toEqual(['emote', 'go']);
    // 친구가 나가면 닫히고 판 메시지도 방 채널로
    await b.leave();
    await settle();
    expect(a.direct).toBeNull();
    hub.viaChannel.length = 0;
    a.send({ t: 'in', r: 'run1' });
    expect(hub.viaChannel).toEqual(['in']);
    await a.leave();
  });

  it('직접 연결을 쓰지 않으면(null) 언제나 방 채널', async () => {
    const hub = memHub();
    const a = new DuoRoom(hub.open, 'EFGH', { id: 'a', name: '가' }, init(true), null);
    await a.join();
    const b = new DuoRoom(hub.open, 'EFGH', { id: 'b', name: '나' }, init(false), null);
    await b.join();
    expect(await b.waitWelcome(1000)).toBe('ok');
    await settle(20);
    expect(a.direct).toBeNull();
    hub.viaChannel.length = 0;
    a.send({ t: 'in', r: 'x' });
    expect(hub.viaChannel).toEqual(['in']);
  });
});
