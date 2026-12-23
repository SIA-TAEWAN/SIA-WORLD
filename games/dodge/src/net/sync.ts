/**
 * 대전 통신 묶음: 방장 → 손님 상태(Snap, 20Hz), 손님 → 방장 조작(문자열 하나).
 * 손님은 같은 setup 으로 만든 Match 에 Snap 을 덮어써서 그린다 (시뮬레이션은 돌리지 않는다).
 */
import type { Match, PState, SimEvent } from '../game/sim.ts';

const ST: PState[] = ['stand', 'walk', 'dash', 'throw', 'duck', 'down', 'skid', 'out'];
const MODES = ['held', 'fly', 'pass', 'loose'] as const;
const r1 = (v: number) => Math.round(v * 10) / 10;

export interface Snap {
  q: number;
  k: number;
  tm: number;
  ot: number;
  oo: number;
  kk: number;
  fz: number;
  cut: Match['cut'];
  c: [number, number];
  o: Match['over'];
  oT: number;
  /** 팀마다 외야 → 내야 교체를 했나 */
  sb?: [number, number];
  p: number[][];
  b: number[];
  f: Match['ball']['fly'];
  ps: Match['ball']['pass'];
  e: SimEvent[];
}

/** 손님 화면에 필요한 사건만 (소리 · 효과) */
const SEND_EV = new Set(['throw', 'special', 'hit', 'catch', 'glow', 'out', 'whistle', 'jump', 'quake', 'overtime', 'revive', 'sub', 'end', 'bounce']);

export function makeSnap(m: Match, ev: SimEvent[], seq: number): Snap {
  const b = m.ball;
  return {
    q: seq, k: m.tick, tm: m.time, ot: m.overtime ? 1 : 0, oo: m.otTime, kk: m.kick, fz: m.freeze, cut: m.cut, c: [...m.ctrl] as [number, number], o: m.over, oT: m.overT, sb: [m.sub[0] ? 1 : 0, m.sub[1] ? 1 : 0],
    p: m.p.map((q) => [r1(q.x), r1(q.y), r1(q.z), r1(q.vz), q.face, ST.indexOf(q.st), q.t, q.revived ? 1 : 0, q.lock, q.catchT, q.counter ? 1 : 0, q.outT, q.dashT, q.jumpT, q.jumpDash ? 1 : 0, q.slow, q.stats.hits, q.stats.catches, q.stats.specials, q.stats.outs, q.stats.thrown, q.slot, q.enter, q.just]),
    b: [MODES.indexOf(b.mode), b.owner, r1(b.x), r1(b.y), r1(b.z), b.live ? 1 : 0, b.poss, b.holdT],
    f: b.fly ? { ...b.fly, special: b.fly.special ? { ...b.fly.special, desc: '' } : null } : null,
    ps: b.pass,
    e: ev.filter((e) => SEND_EV.has(e.k)),
  };
}

/** Snap 을 손님의 Match 에 덮어쓴다. 돌려주는 것 = 이 사이에 일어난 사건 */
export function applySnap(m: Match, s: Snap): SimEvent[] {
  m.tick = s.k;
  m.time = s.tm;
  m.overtime = !!s.ot;
  m.otTime = s.oo;
  m.kick = s.kk;
  m.freeze = s.fz;
  m.cut = s.cut;
  m.ctrl = s.c;
  m.over = s.o;
  m.overT = s.oT;
  if (Array.isArray(s.sb)) m.sub = [!!s.sb[0], !!s.sb[1]];
  s.p.forEach((a, i) => {
    const q = m.p[i];
    if (!q || !Array.isArray(a)) return;
    [q.x, q.y, q.z, q.vz] = [a[0], a[1], a[2], a[3]];
    q.face = a[4] < 0 ? -1 : 1;
    q.st = ST[a[5]] ?? 'stand';
    [q.t, q.lock, q.catchT] = [a[6], a[8], a[9]];
    q.revived = !!a[7];
    q.counter = !!a[10];
    [q.outT, q.dashT, q.jumpT] = [a[11], a[12], a[13]];
    q.jumpDash = !!a[14];
    q.slow = a[15] ?? 0;
    // 결과 화면 · 보고용 기록 (손님은 시뮬레이션을 돌리지 않는다)
    // 숫자만 받는다: 결과 표(innerHTML)에 그대로 들어가는 값이라 방장 기기가 글자를 보내면 손님 화면에서 스크립트가 돌 수 있었다
    const k = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    q.stats = { hits: k(a[16]), catches: k(a[17]), specials: k(a[18]), outs: k(a[19]), thrown: k(a[20]) };
    // 외야 ↔ 내야 교체 (손님 HUD · 그림이 방장과 같게)
    if (typeof a[21] === 'number' && a[21] >= 0 && a[21] <= 3) q.slot = a[21];
    q.enter = a[22] ?? 0;
    q.just = typeof a[23] === 'number' ? a[23] : 0;
  });
  const b = m.ball;
  b.mode = MODES[s.b[0]] ?? 'loose';
  b.owner = s.b[1];
  [b.x, b.y, b.z] = [s.b[2], s.b[3], s.b[4]];
  b.live = !!s.b[5];
  b.poss = s.b[6];
  b.holdT = s.b[7];
  b.fly = s.f;
  b.pass = s.ps;
  return Array.isArray(s.e) ? s.e : [];
}

/**
 * 손님 조작: 'dx,dy,던지기,패스,받기,점프,달리기,던지기/받기' (버튼은 누른 횟수 — 메시지를 놓쳐도 한 번은 들어간다).
 * 마지막 '던지기/받기'(act)는 손님 기기가 고르지 않고 방장의 시뮬레이션이 그 틱에 공을 들었는지로 고른다 (sim.ts Pad.act).
 * 예전 7칸(act 없음)도 받는다.
 */
export function packPad(dx: number, dy: number, counts: number[]): string {
  return [dx, dy, ...counts].join(',');
}
export function unpackPad(s: string): { dx: number; dy: number; counts: number[] } | null {
  const a = s.split(',').map(Number);
  if ((a.length !== 7 && a.length !== 8) || a.some((v) => !Number.isFinite(v))) return null;
  if (a.length === 7) a.push(0);
  const clamp = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);
  return { dx: clamp(a[0]), dy: clamp(a[1]), counts: a.slice(2).map((v) => Math.max(0, Math.floor(v))) };
}
