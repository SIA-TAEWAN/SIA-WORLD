/**
 * 둘이 하기 진단 기록기 (2026-12-07). 실기기(아이폰 방장 · 안드로이드 손님)에서만 끊기거나 버벅이는 까닭을 찾으려고,
 * 방에 들어가서 나올 때까지 통신에 일어난 일을 기기 메모리에 짧게 적어 두고 묶어서 Supabase(bubble_diag_logs)에 올린다.
 * 주인은 따로 켤 것 없이 2인 플레이만 하면 되고, Claude 가 나중에 games/bubble/scripts/diag/*.sql 로 읽는다.
 *
 * 이 파일은 게임을 모른다 (시아보글 import 없음) — 시아던전 같은 다른 둘이 하기 게임이 그대로 가져다 쓸 수 있게.
 *  - DiagRecorder: 세션 하나 = 방 하나에 들어가 있는 동안 (begin … end). 1인 플레이에서는 begin 을 부르지 않으므로 아무것도 안 올린다.
 *  - 사건: [시작 뒤 ms, 종류, 값?] — 간결하게. 메모리에는 최근 maxEvents 개까지 (넘치면 오래된 것부터 버리고 dropped 로 센다).
 *  - 잦은 일(메시지 송수신)은 사건 대신 count() 로 세고, summaryMs(2초)마다 probe() 값 · 최댓값(peak) · 센 것을 'st' 사건 하나로 묶는다.
 *  - 올리기: uploadMs(20초)마다 · flush() 를 부를 때(판 끝 · 끊김 · 방 나가기) · 화면 숨김 · pagehide (beacon = keepalive fetch, 기다리지 않음).
 *    한 묶음 JSON 은 maxBatchBytes 이하 (keepalive 요청 한도 64 KB 보다 작게). 남은 것은 다음 묶음으로.
 *  - 올리기 실패는 게임을 방해하지 않는다 (예외를 삼키고 다음 차례에 다시). 서버가 'off' 라고 하면 이 세션은 그만 적는다.
 */

export type DiagEvent = [t: number, kind: string, data?: unknown];

export interface DiagBatch {
  /** 세션 id (방 코드 - 무작위) */
  s: string;
  room: string;
  role: string;
  run: string | null;
  ver: string;
  dev: string;
  /** 이 세션의 몇 번째 묶음 (0부터) */
  part: number;
  /** 세션 시작 시각 (이 기기 시계, epoch ms) — 사건 t 는 여기서 지난 ms */
  t0: number;
  ev: DiagEvent[];
  /** 메모리 한도로 올리지 못하고 버린 사건 수 (지금까지) */
  dropped: number;
  /** 마지막 묶음 (방을 나감) */
  fin: boolean;
}

/** 올리기 결과: ok · off (서버가 꺼 둠 — 그만) · fail (나중에 다시) */
export type DiagResult = 'ok' | 'off' | 'fail';
export type DiagUpload = (b: DiagBatch, beacon: boolean) => Promise<DiagResult>;

export interface DiagOptions {
  upload: DiagUpload;
  version: string;
  now?: () => number;
  maxEvents?: number;
  maxBatchBytes?: number;
  uploadMs?: number;
  summaryMs?: number;
  /** 화면 숨김 · pagehide · 오류 같은 창 사건을 듣는다 (테스트는 false) */
  listen?: boolean;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

export const DIAG_LIMITS = { maxEvents: 3000, maxBatchBytes: 48_000, uploadMs: 20_000, summaryMs: 2000, eventBytes: 1000, minGapMs: 3000 } as const;

const rand = () => Math.random().toString(36).slice(2, 8).padEnd(6, '0');

/** 기기 이름 (짧게): iPhone · iPad · Android · Windows · Mac · Linux + 브라우저 */
export function deviceLabel(ua: string): string {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile\//.test(ua)) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'other';
  const br = /SamsungBrowser/.test(ua) ? 'Samsung' : /KAKAOTALK/i.test(ua) ? 'Kakao' : /NAVER/.test(ua) ? 'Naver' : /CriOS|Chrome\//.test(ua) && !/Edg/.test(ua) ? 'Chrome'
    : /Edg/.test(ua) ? 'Edge' : /FxiOS|Firefox/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : 'web';
  const standalone = typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches ? ' app' : '';
  return `${os} ${br}${standalone}`;
}

function envInfo(): Record<string, unknown> {
  if (typeof navigator === 'undefined') return {};
  const nav = navigator as Navigator & { connection?: { effectiveType?: string; type?: string; downlink?: number; rtt?: number; saveData?: boolean }; deviceMemory?: number };
  const c = nav.connection;
  return {
    ua: nav.userAgent.slice(0, 300),
    plat: (nav as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? nav.platform,
    lang: nav.language,
    scr: typeof screen !== 'undefined' ? `${screen.width}x${screen.height}@${typeof devicePixelRatio === 'number' ? devicePixelRatio : 1}` : '',
    win: typeof innerWidth === 'number' ? `${innerWidth}x${innerHeight}` : '',
    cores: nav.hardwareConcurrency,
    mem: nav.deviceMemory,
    net: c ? { et: c.effectiveType, ty: c.type, dl: c.downlink, rtt: c.rtt, sd: c.saveData } : undefined,
    vis: typeof document !== 'undefined' ? document.visibilityState : '',
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

/** 사건 값을 한도 안으로 (너무 길면 글자로 잘라 둔다) */
function clip(data: unknown, max: number): unknown {
  if (data === undefined) return undefined;
  let json: string;
  try { json = JSON.stringify(data) ?? 'null'; } catch { return String(data).slice(0, max); }
  return json.length <= max ? data : { cut: json.slice(0, max) };
}

interface Session {
  id: string;
  room: string;
  role: string;
  run: string | null;
  t0: number;
  part: number;
  off: boolean;
}

export class DiagRecorder {
  private o: Required<Omit<DiagOptions, 'upload' | 'version'>> & { upload: DiagUpload; version: string } | null = null;
  private ses: Session | null = null;
  /** 사건 줄 (buf[0] 의 번호 = base) */
  private buf: DiagEvent[] = [];
  private base = 0;
  /** 여기 번호부터 아직 안 올림 */
  private sent = 0;
  dropped = 0;
  private counts = new Map<string, [number, number]>();
  private peaks = new Map<string, number>();
  private probes = new Map<string, () => Record<string, unknown>>();
  private upTimer: unknown = null;
  private stTimer: unknown = null;
  private inflight = false;
  private lastUpload = -Infinity;
  private listening = false;
  readonly dev: string = typeof navigator !== 'undefined' ? deviceLabel(navigator.userAgent) : 'node';
  /** 테스트 · 확인용: 올리기 결과 횟수 */
  stats = { ok: 0, fail: 0, off: 0 };

  /** 켠다 (올리는 곳 · 버전). 켜기 전에는 무엇을 불러도 아무 일도 없다 */
  configure(opts: DiagOptions) {
    this.o = {
      now: () => Date.now(), maxEvents: DIAG_LIMITS.maxEvents, maxBatchBytes: DIAG_LIMITS.maxBatchBytes, uploadMs: DIAG_LIMITS.uploadMs, summaryMs: DIAG_LIMITS.summaryMs,
      listen: true, setTimer: (fn, ms) => setInterval(fn, ms), clearTimer: (id) => clearInterval(id as ReturnType<typeof setInterval>),
      ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) as DiagOptions,
    };
    if (this.o.listen) this.listen();
  }

  get enabled() { return this.o !== null; }
  /** 지금 세션이 있어 적고 있다 */
  get active() { return this.o !== null && this.ses !== null && !this.ses.off; }
  get session() { return this.ses?.id ?? null; }
  /** 아직 메모리에 있는 사건 (테스트 · 확인용) */
  get events(): readonly DiagEvent[] { return this.buf; }
  get pending() { return this.base + this.buf.length - this.sent; }

  /** 방에 들어간다: 새 세션 (앞 세션이 남아 있으면 끝낸다) */
  begin(room: string, role = 'wait') {
    if (!this.o) return;
    if (this.ses) this.end('new');
    const o = this.o;
    this.ses = { id: `${room.slice(0, 24)}-${rand()}`, room: room.slice(0, 24), role, run: null, t0: o.now(), part: 0, off: false };
    this.buf = [];
    this.base = this.sent = 0;
    this.dropped = 0;
    this.counts.clear();
    this.peaks.clear();
    this.inflight = false;
    this.ev('begin', { room, role, dev: this.dev, env: envInfo() });
    this.upTimer = o.setTimer(() => void this.flush('tick'), o.uploadMs);
    this.stTimer = o.setTimer(() => this.summary(), o.summaryMs);
  }

  /** 역할 (wait-leader · wait-member · host · guest) · 판 id 를 바꾼다 */
  setRole(role: string, run?: string | null) {
    const s = this.ses;
    if (!s || !this.o) return;
    if (run !== undefined) s.run = run;
    if (s.role === role && run === undefined) return;
    s.role = role;
    this.ev('role', { role, run: s.run });
  }

  /** 사건 하나 */
  ev(kind: string, data?: unknown) {
    const o = this.o, s = this.ses;
    if (!o || !s || s.off) return;
    const e: DiagEvent = data === undefined ? [o.now() - s.t0, kind] : [o.now() - s.t0, kind, clip(data, DIAG_LIMITS.eventBytes)];
    this.buf.push(e);
    while (this.buf.length > o.maxEvents) {
      this.buf.shift();
      if (this.base >= this.sent) { this.dropped++; this.sent = this.base + 1; }
      this.base++;
    }
  }

  /** 잦은 일 세기 (다음 요약에 들어간다): 이름별 횟수 · 바이트 */
  count(name: string, bytes = 0) {
    if (!this.active) return;
    const c = this.counts.get(name);
    if (c) { c[0]++; c[1] += bytes; } else this.counts.set(name, [1, bytes]);
  }

  /** 다음 요약까지의 최댓값 */
  peak(name: string, v: number) {
    if (!this.active || !Number.isFinite(v)) return;
    const p = this.peaks.get(name);
    if (p === undefined || v > p) this.peaks.set(name, v);
  }

  /** 요약 때 읽을 값 (이름별 하나, null = 뺀다) */
  setProbe(name: string, fn: (() => Record<string, unknown>) | null) {
    if (fn) this.probes.set(name, fn); else this.probes.delete(name);
  }

  /** 요약 사건 'st' 하나 (2초마다) */
  summary() {
    if (!this.active) return;
    const d: Record<string, unknown> = {};
    for (const [name, fn] of this.probes) {
      try { Object.assign(d, fn()); } catch (e) { d[`${name}Err`] = String((e as Error)?.message ?? e).slice(0, 80); }
    }
    if (this.peaks.size) { d.pk = Object.fromEntries([...this.peaks].map(([k, v]) => [k, Math.round(v * 10) / 10])); this.peaks.clear(); }
    if (this.counts.size) { d.m = Object.fromEntries(this.counts); this.counts.clear(); }
    if (typeof document !== 'undefined' && document.hidden) d.hid = 1;
    this.ev('st', d);
  }

  /** 아직 안 올린 사건으로 묶음 하나 (maxBatchBytes 까지). 동기 — 부르는 쪽이 sent 를 옮긴다 */
  private take(s: Session, fin: boolean): { b: DiagBatch; upTo: number; more: boolean } {
    const o = this.o!;
    const from = this.sent;
    const evs: DiagEvent[] = [];
    let bytes = 400;
    for (let i = from - this.base; i < this.buf.length; i++) {
      const n = JSON.stringify(this.buf[i]).length + 1;
      if (evs.length && bytes + n > o.maxBatchBytes) break;
      evs.push(this.buf[i]);
      bytes += n;
    }
    const upTo = from + evs.length;
    const more = upTo < this.base + this.buf.length;
    const b: DiagBatch = {
      s: s.id, room: s.room, role: s.role, run: s.run, ver: o.version, dev: this.dev, part: s.part++, t0: s.t0,
      ev: evs, dropped: this.dropped, fin: fin && !more,
    };
    return { b, upTo, more };
  }

  /** 지금까지 적은 것을 올린다. beacon = 페이지가 닫히는 중 (기다리지 않고 keepalive 로) */
  async flush(why = '', beacon = false): Promise<DiagResult | 'skip'> {
    const o = this.o, s = this.ses;
    if (!o || !s || s.off || this.pending === 0) return 'skip';
    if (this.inflight && !beacon) return 'skip';
    if (why === 'tick' && o.now() - this.lastUpload < DIAG_LIMITS.minGapMs) return 'skip';
    const t = this.take(s, false);
    this.lastUpload = o.now();
    // beacon: 답을 못 받을 수 있으니 보낸 것으로 친다
    if (beacon) this.sent = t.upTo;
    this.inflight = true;
    const r = await this.send(t.b, beacon);
    this.inflight = false;
    if (r === 'ok' && this.ses === s && this.sent < t.upTo) this.sent = t.upTo;
    else if (r === 'off') { s.off = true; this.stopTimers(); }
    // 한 묶음에 다 못 담았으면 이어서 (판 끝 · 끊김처럼 부른 쪽이 있을 때만 — 20초 박자는 다음 차례에)
    if (r === 'ok' && t.more && this.ses === s && why !== 'tick') return this.flush(why, beacon);
    return r;
  }

  /** 올리기 하나 (실패 · 예외는 'fail' 로 삼킨다) */
  private async send(b: DiagBatch, beacon: boolean): Promise<DiagResult> {
    let r: DiagResult;
    try {
      r = await this.o!.upload(b, beacon);
    } catch {
      r = 'fail';
    }
    if (r !== 'ok' && r !== 'off') r = 'fail';
    this.stats[r]++;
    return r;
  }

  /** 방을 나왔다: 마지막 사건 · 남은 것 모두 (세션은 바로 비운다 — 올리는 동안 새 방에 들어가도 섞이지 않게) */
  end(why: string, beacon = false) {
    const s = this.ses;
    if (!s || !this.o) return;
    this.ev('end', { why });
    this.stopTimers();
    const batches: DiagBatch[] = [];
    if (!s.off) {
      for (let i = 0; i < 20; i++) {
        const t = this.take(s, true);
        batches.push(t.b);
        this.sent = t.upTo;
        if (!t.more) break;
      }
    }
    this.ses = null;
    this.buf = [];
    this.base = this.sent = 0;
    this.probes.clear();
    this.counts.clear();
    this.peaks.clear();
    void (async () => {
      for (const b of batches) if ((await this.send(b, beacon)) !== 'ok') break;
    })();
  }

  private stopTimers() {
    if (!this.o) return;
    if (this.upTimer !== null) this.o.clearTimer(this.upTimer);
    if (this.stTimer !== null) this.o.clearTimer(this.stTimer);
    this.upTimer = this.stTimer = null;
  }

  /** 창 사건: 화면 숨김(이때 올린다 — 휴대폰은 숨긴 뒤 탭을 멈추거나 닫는다) · pagehide · 오류 · 인터넷 */
  private listen() {
    if (this.listening || typeof window === 'undefined' || typeof document === 'undefined') return;
    this.listening = true;
    window.addEventListener('error', (e) => this.ev('err', { m: String(e.message).slice(0, 160), f: `${(e.filename || '').split('/').pop()}:${e.lineno}:${e.colno}` }));
    window.addEventListener('unhandledrejection', (e) => this.ev('rej', { m: String((e.reason as Error)?.message ?? e.reason).slice(0, 160) }));
    document.addEventListener('visibilitychange', () => {
      this.ev('vis', { v: document.visibilityState });
      if (document.hidden) void this.flush('hidden', true);
    });
    window.addEventListener('pagehide', (e) => { this.ev('pagehide', { p: e.persisted }); void this.flush('pagehide', true); });
    window.addEventListener('pageshow', (e) => { if (e.persisted) this.ev('pageshow', { p: true }); });
    document.addEventListener('freeze', () => this.ev('freeze'));
    document.addEventListener('resume', () => this.ev('resume'));
    window.addEventListener('offline', () => this.ev('net', { on: false }));
    window.addEventListener('online', () => this.ev('net', { on: true }));
    window.addEventListener('orientationchange', () => this.ev('orient', { w: innerWidth, h: innerHeight }));
  }
}

/** 기기 하나에 하나 (모든 모듈이 같이 쓴다) */
export const diag = new DiagRecorder();

/**
 * Supabase RPC 로 올리는 함수. supabase-js 의 rpc 는 keepalive 를 못 쓰므로 REST 주소로 직접 fetch (keepalive: true —
 * 페이지가 닫히는 중에도 끝까지 간다). 로그인 토큰은 평소 올릴 때 받아 두었다가 beacon 때 쓴다.
 */
export function supabaseDiagUpload(opts: { url: string; key: string; rpc: string; token: () => Promise<string | null> }): DiagUpload {
  let token: string | null = null;
  return async (b, beacon) => {
    if (!beacon || !token) {
      try { token = (await opts.token()) ?? token; } catch { /* 앞 토큰 */ }
    }
    if (!token) return 'fail';
    const body = JSON.stringify({
      p_session: b.s, p_room: b.room, p_role: b.role, p_run: b.run, p_version: b.ver, p_device: b.dev, p_part: b.part, p_body: b,
    });
    const res = await fetch(`${opts.url}/rest/v1/rpc/${opts.rpc}`, {
      method: 'POST', keepalive: body.length < 60_000,
      headers: { apikey: opts.key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body,
    });
    if (!res.ok) return 'fail';
    const r = await res.json().catch(() => null);
    return r === 'ok' ? 'ok' : r === 'off' ? 'off' : 'fail';
  };
}
