/**
 * 둘이 하기 직접 연결 (WebRTC DataChannel). 시아보글 games/bubble/src/net/p2p.ts 를 그대로 옮겼다 (DataChannel 이름 · DIRECT 에 'gc' 만 다름).
 * 화면을 모른다 — tests/duo-net.test.ts 가 가짜 RTCPeerConnection 으로 돌려 본다.
 *
 * 왜: 방 채널(Broadcast)로 보내면 메시지마다 Supabase 서버를 한 번 거친다 (2026-12-08 까지는 시드니 ap-southeast-2, 지금은 서울 ap-northeast-2).
 * 두 기기가 직접 이어지면 그 왕복이 빠진다. 이어지지 않으면(일부 휴대폰 망 · 회사 망) 지금처럼 방 채널로 보낸다.
 *
 *  - 신호(offer · answer · ice)는 방 채널로: { t: 'rtc', k, to, from, sid, sdp?, c? }. 받는 사람(to)만 쓴다.
 *  - id 가 작은 쪽이 offer 를 만든다(offerer). 다른 쪽은 처음에 'hi' 를 보내고, offerer 는 'hi' 를 받을 때마다 새로 시작한다
 *    (상대가 새로고침했거나 늦게 들어와 앞 offer 를 못 받았을 때). sid = offerer 가 시작할 때마다 새로 만드는 값 — 옛 신호는 버린다.
 *  - DataChannel 은 양쪽이 같은 번호로 미리 정해 둔다 (negotiated, id 0, 순서대로 · 다시 보내기 = 기본값).
 *  - 끊기면(failed · closed) 방 채널로 돌아가고, offerer 가 RETRY_MS 뒤 다시 시도한다 (RETRY_MAX 번까지).
 *  - 잠깐 끊김(connectionState 'disconnected' — Wi-Fi ↔ LTE 바뀜 등)은 'failed' 가 되기까지 오래 걸리고 그동안 DataChannel 은
 *    'open' 그대로다. 그 사이(또는 보낼 것이 MAX_BUFFERED 넘게 쌓이면) `usable` 이 false → 방 채널로 보낸다. 'connected' 로
 *    돌아오면 다시 직접. 죽은 길에 쌓였다 사라진 메시지는 GuestFeed 의 'need' → 'full' 이 메운다.
 *  - 바꿔 타는 순간 두 길의 메시지 순서가 섞일 수 있다: 받는 쪽 GuestFeed 가 틈을 보고 'need' → 'full' 로 다시 맞춘다.
 */
import type { NetMsg } from './channel.ts';

/** 직접 연결로 보내는 메시지 (판 진행 중 잦은 것만). 나머지(시작 · 결과 · 대화 · 들어오기)는 언제나 방 채널 */
export const DIRECT = new Set(['in', 'gi', 'gc', 'need', 'full', 'hold']);

/** 공개 STUN (서로의 바깥 주소 찾기). TURN(중계)은 쓰지 않는다 — 직접 안 되면 방 채널이 중계다 */
export const ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
];
/** 이만큼 안에 열리지 않으면 이번 시도는 실패 (방 채널로 계속) */
export const OPEN_TIMEOUT_MS = 10000;
export const RETRY_MS = 4000;
export const RETRY_MAX = 3;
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
    const dc = pc.createDataChannel('dungeon', { negotiated: true, id: 0 });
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

  /** 이번 연결 실패: 방 채널로 돌아가고, offerer 는 잠시 뒤 다시 (횟수 제한) */
  private fail() {
    if (this.state === 'closed' || this.state === 'failed') return;
    this.teardown();
    this.setState('failed');
    if (this.offerer && this.tries < RETRY_MAX) {
      this.tries++;
      this.retryTimer = setTimeout(() => { this.retryTimer = null; if (this.state === 'failed') void this.offer(); }, RETRY_MS);
    }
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
