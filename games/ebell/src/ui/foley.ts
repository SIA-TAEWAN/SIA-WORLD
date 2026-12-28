/**
 * 발소리 · 무기 타격음 (src/art/sfx/*.mp3 — 원본은 ASSETS.md).
 * 여기에는 주소만 묶인다. 소리 파일은 그 소리가 처음 필요할 때(구역에 들어설 때 미리) 받아서 풀어 둔다 — 첫 화면을 무겁게 하지 않는다.
 * 못 받거나 소리를 낼 수 없는 기기에서는 조용히 넘어간다 (게임은 그대로 간다). 다른 효과음은 엘리멘탈 나이츠: 원소의 심연의 sfx 가 맡는다.
 */
import type { SoundModule } from '../net/world.ts';

const URLS: Record<string, string> = Object.fromEntries(Object.entries(import.meta.glob<string>('../art/sfx/*.mp3', { eager: true, query: '?url', import: 'default' })).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, -4), v]));
let sound: SoundModule | null = null, awake = false, ctx: AudioContext | null = null, out: GainNode | null = null;
const bufs = new Map<string, AudioBuffer | 'wait'>(), last = new Map<string, number>();

function open(): AudioContext | null {
  if (ctx) return ctx; const A = window.AudioContext as typeof AudioContext | undefined; if (!A) return null;
  try { ctx = new A(); } catch { return null; }
  out = ctx.createGain(); out.gain.value = 0.9; out.connect(ctx.destination); return ctx;
}
function wake(): void { awake = true; if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => undefined); }
/** 한 번만 부른다. 첫 손길 뒤부터 소리가 난다 (브라우저 규칙). 소리 끄기는 HAPPY WORLD 의 소리 설정을 따른다 */
export function initFoley(s: SoundModule | null): void {
  sound = s; for (const e of ['pointerdown', 'pointerup', 'keydown']) addEventListener(e, wake, { capture: true });
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) void ctx.suspend().catch(() => undefined); else if (awake) void ctx.resume().catch(() => undefined); });
}
function load(n: string): void {
  const c = open(); if (!c || !URLS[n] || bufs.has(n)) return; bufs.set(n, 'wait');
  void fetch(URLS[n]).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('sfx')))).then((b) => c.decodeAudioData(b)).then((b) => { bufs.set(n, b); }, () => { bufs.delete(n); });
}
/** 곧 쓸 소리를 미리 받아 둔다 */
export function warmFoley(names: string[]): void { for (const n of names) load(n); }
/** vol 크기(0 … 1) · rate 빠르기 · gap 같은 소리를 다시 내기까지의 틈(ms) */
export function foley(name: string, vol = 0.5, rate = 1, gap = 60): void {
  if (!URLS[name] || !awake || document.hidden || sound?.isMuted()) return; const c = open(); if (!c || !out) return;
  const b = bufs.get(name); if (!b) { load(name); return; } if (b === 'wait' || c.state !== 'running') return;
  const now = performance.now(); if (now - (last.get(name) ?? -1e9) < gap) return; last.set(name, now);
  const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.playbackRate.value = rate * (0.94 + Math.random() * 0.12); g.gain.value = vol; s.connect(g); g.connect(out); s.onended = () => g.disconnect(); s.start();
}

// ── 코드로 만드는 타격의 층: 녹음된 타격음 위에 저음 · 처치 · 회피 · 막힘 소리를 얹는다 (파일 없음) ──
/** thump 가벼운 타격의 저음 · heavy 큰 타격 · crit 약점 · kill 처치 · final 마지막 적 · boss 보스 처치 · dodge 회피 · clank 막힘 · ouch 내가 맞음 */
export type Tone = 'thump' | 'heavy' | 'crit' | 'kill' | 'final' | 'boss' | 'dodge' | 'clank' | 'ouch';
let syn: GainNode | null = null, hiss: AudioBuffer | null = null, voices = 0;
const toneAt = new Map<string, number>(), GAP: Record<Tone, number> = { thump: 45, heavy: 70, crit: 120, kill: 60, final: 400, boss: 1000, dodge: 300, clank: 90, ouch: 150 };
function bus(c: AudioContext): GainNode {
  if (syn) return syn; const k = c.createDynamicsCompressor(); k.threshold.value = -16; k.ratio.value = 6; k.attack.value = 0.002; k.release.value = 0.14; syn = c.createGain(); syn.gain.value = 0.8; syn.connect(k); k.connect(c.destination);
  hiss = c.createBuffer(1, Math.floor(c.sampleRate * 0.7), c.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return syn;
}
/** vol 크기 · rate 음높이 (연타가 이어질수록 조금씩 올린다) */
export function tone(name: Tone, vol = 1, rate = 1): void {
  if (!awake || document.hidden || sound?.isMuted()) return; const c = open(); if (!c || c.state !== 'running' || voices > 14) return;
  const now = performance.now(); if (now - (toneAt.get(name) ?? -1e9) < GAP[name]) return; toneAt.set(name, now);
  const out = bus(c), t0 = c.currentTime + 0.002;
  const env = (g: number, at: number, dur: number): GainNode => { const e = c.createGain(); e.gain.setValueAtTime(0.0001, t0 + at); e.gain.exponentialRampToValueAtTime(Math.max(0.0002, g * vol), t0 + at + 0.004); e.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur); e.connect(out); return e; };
  const done = (n: AudioScheduledSourceNode, e: AudioNode, at: number, dur: number): void => { voices++; n.onended = () => { voices--; e.disconnect(); }; n.start(t0 + at); n.stop(t0 + at + dur + 0.03); };
  /** 음높이가 f0 에서 f1 로 미끄러지는 소리 */
  const osc = (type: OscillatorType, f0: number, f1: number, dur: number, g: number, at = 0): void => { const o = c.createOscillator(), e = env(g, at, dur); o.type = type; o.frequency.setValueAtTime(f0 * rate, t0 + at); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * rate), t0 + at + dur); o.connect(e); done(o, e, at, dur); };
  /** 걸러 낸 잡음 (부딪는 순간의 결) */
  const noise = (kind: BiquadFilterType, f0: number, f1: number, dur: number, g: number, at = 0, q = 0.8): void => { if (!hiss) return; const s = c.createBufferSource(), f = c.createBiquadFilter(), e = env(g, at, dur); s.buffer = hiss; f.type = kind; f.Q.value = q; f.frequency.setValueAtTime(f0, t0 + at); f.frequency.exponentialRampToValueAtTime(f1, t0 + at + dur); s.connect(f); f.connect(e); done(s, e, at, dur); };
  if (name === 'thump') { osc('sine', 150, 52, 0.11, 0.5); noise('lowpass', 1800, 700, 0.035, 0.16); }
  else if (name === 'heavy') { osc('sine', 120, 36, 0.22, 0.8); osc('triangle', 240, 70, 0.09, 0.22); noise('lowpass', 1400, 400, 0.06, 0.3); }
  else if (name === 'crit') { osc('sine', 110, 34, 0.24, 0.7); osc('triangle', 1560, 2100, 0.09, 0.12); osc('sine', 2340, 2340, 0.16, 0.06, 0.03); noise('highpass', 3000, 6000, 0.05, 0.1); }
  else if (name === 'kill') { osc('sine', 300, 70, 0.16, 0.4); noise('bandpass', 2400, 900, 0.12, 0.2); osc('triangle', 880, 1320, 0.08, 0.07, 0.02); }
  else if (name === 'final') { osc('sine', 90, 30, 0.5, 0.8); noise('lowpass', 900, 200, 0.32, 0.3); osc('sine', 1046, 1046, 0.4, 0.08, 0.06); osc('sine', 1568, 1568, 0.45, 0.07, 0.14); }
  else if (name === 'boss') { osc('sine', 70, 24, 0.95, 0.9); osc('triangle', 140, 40, 0.4, 0.3); noise('lowpass', 700, 120, 0.65, 0.4); osc('sine', 58, 22, 0.8, 0.6, 0.28); }
  else if (name === 'dodge') { noise('bandpass', 700, 4200, 0.2, 0.22, 0, 1.6); osc('sine', 1320, 1760, 0.13, 0.1, 0.04); osc('sine', 2640, 2640, 0.24, 0.05, 0.1); }
  else if (name === 'clank') { osc('square', 1100, 700, 0.05, 0.09); noise('bandpass', 3600, 2800, 0.07, 0.2, 0, 4); osc('sine', 2200, 2100, 0.14, 0.05); }
  else { osc('sine', 95, 40, 0.2, 0.7); noise('lowpass', 800, 250, 0.08, 0.3); }
}
