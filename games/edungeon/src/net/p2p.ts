/**
 * 두 기기의 직접 연결 (WebRTC DataChannel). 시아보글 · 시아던전의 p2p.ts 를 옮겼다. 화면을 모른다.
 * 다른 점: 세 번 실패해도 포기하지 않고 20초마다 다시 잇는다 (Wi-Fi 에서 LTE 로 바뀌어도 판이 끝날 때까지 되돌아오게), 어떤 메시지를 이 길로 보낼지는 party.ts 가 정한다.
 *
 *  - 신호(offer · answer · ice)는 방 채널로: { t: 'rtc', k, to, from, sid, sdp?, c? }. 받는 사람(to)만 쓴다.
 *  - id 가 작은 쪽이 offer 를 만든다. 다른 쪽은 처음에 'hi' 를 보내고, 'hi' 를 받을 때마다 새로 시작한다 (늦게 들어왔거나 새로고침한 때). sid 가 다른 옛 신호는 버린다.
 *  - DataChannel 은 양쪽이 같은 번호로 미리 정한다 (negotiated, id 0, 순서대로 · 다시 보내기). 순서 없는 빠른 길은 아이폰 ↔ 안드로이드에서 바로 끊겼다 (시아보글 #204, #209): 쓰지 않는다.
 *  - 잠깐 끊김('disconnected')이나 보낼 것이 MAX_BUFFERED 넘게 쌓인 동안은 `usable` 이 false → 방 채널로 보낸다. 받는 쪽은 번호(coop.ts)로 겹침과 빠짐을 가린다.
 */
import type { NetMsg } from './channel.ts';

/** 공개 STUN (서로의 바깥 주소 찾기). TURN(중계)은 쓰지 않는다 — 직접 안 되면 방 채널이 중계다 */
export const ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
];
/** 이만큼 안에 열리지 않으면 이번 시도는 실패 (방 채널로 계속) */
export const OPEN_TIMEOUT_MS = 10000;
export const RETRY_MS = 4000;
/** 이만큼 잇달아 실패한 뒤에는 RETRY_SLOW 마다 */
export const RETRY_MAX = 3;
export const RETRY_SLOW = 20000;
/** DataChannel 에 아직 못 나간 바이트가 이만큼 넘게 쌓이면 길이 막힌 것으로 보고 방 채널로 (입력 메시지 하나 ≈ 50 B) */
export const MAX_BUFFERED = 16 * 1024;

export type P2PState = 'connecting' | 'open' | 'failed' | 'closed';

export interface RtcSignal {
  t: 'rtc';
  k: 'hi' | 'offer' | 'answer' | 'ice';
  to: string;
  from: string;
  sid?: string;
  sdp?: { type: string; sdp: string };
  c?: RTCIceCandidateInit;
}

export type PcFactory = () => RTCPeerConnection;

export const hasWebRtc = () => typeof RTCPeerConnection !== 'undefined';
export const newPc: PcFactory = () => new RTCPeerConnection({ iceServers: ICE_SERVERS });

export class P2PLink {
  state: P2PState = 'connecting';
  readonly offerer: boolean;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private sid = '';
  private ice: RTCIceCandidateInit[] = [];
  /** answerer: offer 보다 먼저 온 새 sid 의 ice (신호 순서는 보장되지 않는다) */
  private early: { sid: string; c: RTCIceCandidateInit[] } = { sid: '', c: [] };
  private tries = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private signal: (m: RtcSignal) => void,
    readonly me: string,
    readonly peer: string,
    private deliver: (m: NetMsg) => void,
    private onState: (s: P2PState) => void,
    private makePc: PcFactory = newPc,
  ) {
    this.offerer = me < peer;
  }

  get open() { return this.state === 'open'; }

  /** 열려 있고 지금 실제로 지나갈 수 있다 (잠깐 끊김 'disconnected' · 쌓인 바이트가 많으면 false) */
  get usable() {
    if (this.state !== 'open' || !this.dc || this.dc.readyState !== 'open') return false;
    if (this.pc?.connectionState === 'disconnected') return false;
    return (this.dc.bufferedAmount ?? 0) <= MAX_BUFFERED;
  }

  start() {
    if (this.state === 'closed') return;
    if (this.offerer) void this.offer();
    else this.signal({ t: 'rtc', k: 'hi', to: this.peer, from: this.me });
  }

  /** 열려 있으면 직접 보내고 true. 아니면 false (방 채널로 보낼 것) */
  send(m: NetMsg): boolean {
    if (!this.usable || !this.dc) return false;
    try {
      this.dc.send(JSON.stringify(m));
      return true;
    } catch {
      return false;
    }
  }

  /** 방 채널로 온 신호 */
  onSignal(m: RtcSignal) {
    if (this.state === 'closed' || m.from !== this.peer || m.to !== this.me) return;
    if (m.k === 'hi') {
      if (this.offerer) { this.tries = 0; void this.offer(); }
    } else if (m.k === 'offer' && !this.offerer && typeof m.sid === 'string' && m.sdp) {
      void this.answer(m.sid, m.sdp);
    } else if (m.k === 'answer' && this.offerer && m.sid === this.sid && m.sdp) {
      const pc = this.pc;
      if (pc && pc.signalingState === 'have-local-offer') {
        void pc.setRemoteDescription(m.sdp as RTCSessionDescriptionInit).then(() => this.flushIce(pc), () => this.fail());
      }
    } else if (m.k === 'ice' && typeof m.sid === 'string' && m.c) {
      if (m.sid === this.sid) {
        const pc = this.pc;
        if (pc?.remoteDescription) void pc.addIceCandidate(m.c).catch(() => undefined);
        else this.ice.push(m.c);
      } else if (!this.offerer) {
        if (this.early.sid !== m.sid) this.early = { sid: m.sid, c: [] };
        if (this.early.c.length < 50) this.early.c.push(m.c);
      }
    }
  }

  close() {
    this.setState('closed');
    this.teardown();
  }

  private async offer() {
    this.sid = Math.random().toString(36).slice(2, 10);
    const sid = this.sid;
    const pc = this.fresh();
    try {
      const o = await pc.createOffer();
      if (sid !== this.sid) return;
      await pc.setLocalDescription(o);
      if (sid !== this.sid) return;
      this.signal({ t: 'rtc', k: 'offer', to: this.peer, from: this.me, sid, sdp: { type: o.type, sdp: o.sdp ?? '' } });
    } catch {
      if (sid === this.sid) this.fail();
    }
  }

  private async answer(sid: string, sdp: { type: string; sdp: string }) {
    this.sid = sid;
    const pc = this.fresh();
    if (this.early.sid === sid) this.ice.push(...this.early.c);
    this.early = { sid: '', c: [] };
    try {
      await pc.setRemoteDescription(sdp as RTCSessionDescriptionInit);
      if (sid !== this.sid) return;
      this.flushIce(pc);
      const a = await pc.createAnswer();
      if (sid !== this.sid) return;
      await pc.setLocalDescription(a);
      if (sid !== this.sid) return;
      this.signal({ t: 'rtc', k: 'answer', to: this.peer, from: this.me, sid, sdp: { type: a.type, sdp: a.sdp ?? '' } });
    } catch {
      if (sid === this.sid) this.fail();
    }
  }

  /** 앞 연결을 치우고 새 연결 + 미리 정한 DataChannel */
  private fresh(): RTCPeerConnection {
    this.teardown();
    this.setState('connecting');
    this.ice = [];
    const sid = this.sid;
    const pc = this.makePc();
    this.pc = pc;
    pc.onicecandidate = (e) => {
      if (e.candidate && sid === this.sid) this.signal({ t: 'rtc', k: 'ice', to: this.peer, from: this.me, sid, c: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.fail();
    };
    const dc = pc.createDataChannel('edungeon', { negotiated: true, id: 0 });
    this.dc = dc;
    dc.onopen = () => { if (dc === this.dc) { this.clearTimer(); this.tries = 0; this.setState('open'); } };
    dc.onclose = () => { if (dc === this.dc) this.fail(); };
    dc.onmessage = (e) => {
      if (dc !== this.dc || typeof e.data !== 'string' || e.data.length > 200_000) return;
      let m: unknown;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m && typeof m === 'object' && typeof (m as NetMsg).t === 'string') this.deliver(m as NetMsg);
    };
    this.clearTimer();
    this.timer = setTimeout(() => { if (pc === this.pc && this.state === 'connecting') this.fail(); }, OPEN_TIMEOUT_MS);
    return pc;
  }

  private flushIce(pc: RTCPeerConnection) {
    const list = this.ice;
    this.ice = [];
    for (const c of list) void pc.addIceCandidate(c).catch(() => undefined);
  }

  /** 이번 연결 실패: 방 채널로 돌아가고, offerer 는 잠시 뒤 다시 */
  private fail() {
    if (this.state === 'closed' || this.state === 'failed') return;
    this.teardown();
    this.setState('failed');
    if (!this.offerer) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => { this.retryTimer = null; if (this.state === 'failed') void this.offer(); }, this.tries++ < RETRY_MAX ? RETRY_MS : RETRY_SLOW);
  }

  private teardown() {
    this.clearTimer();
    const pc = this.pc, dc = this.dc;
    this.pc = null;
    this.dc = null;
    if (dc) { dc.onopen = dc.onclose = dc.onmessage = null; try { dc.close(); } catch { /* 이미 닫힘 */ } }
    if (pc) { pc.onicecandidate = null; pc.onconnectionstatechange = null; try { pc.close(); } catch { /* 이미 닫힘 */ } }
    if (this.state === 'closed' && this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
  }

  private clearTimer() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } }

  private setState(s: P2PState) {
    if (this.state === s || this.state === 'closed') return;
    this.state = s;
    this.onState(s);
  }
}

/** 방 채널로 온 메시지가 신호인가 (모양 확인) */
export function readSignal(m: NetMsg): RtcSignal | null {
  if (m.t !== 'rtc' || typeof m.to !== 'string' || typeof m.from !== 'string') return null;
  if (!['hi', 'offer', 'answer', 'ice'].includes(m.k)) return null;
  return m as RtcSignal;
}
