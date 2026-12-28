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
/** 지금 소리를 낼 수 있으면 그 AudioContext (첫 손길 전 · 숨은 탭 · 소리 끔 · 소리 못 내는 기기에서는 null). 코드로 만드는 다른 소리(대사 소리 blip.ts)가 같이 쓴다 */
export function liveAudio(): AudioContext | null { if (!awake || document.hidden || sound?.isMuted()) return null; const c = open(); return c && c.state === 'running' ? c : null; }
/** 곧 쓸 소리를 미리 받아 둔다 */
export function warmFoley(names: string[]): void { for (const n of names) load(n); }
/**
 * 타격 소리가 지나는 길 (무기 타격음과 코드로 만든 타격의 층이 함께 탄다). 녹음 파일은 그대로 두고 틀 때 다듬는다:
 * 4kHz 위의 쨍한 소리를 깎고(저역 통과 + 높은 쪽 선반), 몸통(200Hz 아래)을 조금 올리고, 옅은 잔향으로 공간을 주고,
 * 연타로 여러 소리가 겹치면 눌러서 합이 커지지 않게 한다. 돌려주는 것은 소리를 꽂을 자리.
 * (소리를 재 보는 시험이 같은 길을 쓰도록 내보낸다 — OfflineAudioContext 에도 놓을 수 있다)
 */
export function hitBus(c: BaseAudioContext, dest: AudioNode): AudioNode {
  const inp = c.createGain(), lp = c.createBiquadFilter(), hs = c.createBiquadFilter(), ls = c.createBiquadFilter(), duck = c.createDynamicsCompressor(), outG = c.createGain(), wet = c.createGain(), room = c.createConvolver();
  lp.type = 'lowpass'; lp.frequency.value = 3000; lp.Q.value = 0.5; hs.type = 'highshelf'; hs.frequency.value = 3600; hs.gain.value = -10; ls.type = 'lowshelf'; ls.frequency.value = 200; ls.gain.value = 3;
  duck.threshold.value = -22; duck.knee.value = 8; duck.ratio.value = 7; duck.attack.value = 0.003; duck.release.value = 0.13; outG.gain.value = 0.46; // 누르는 장치가 스스로 키우는 만큼을 되돌리고, 예전보다 조금 작게
  // 잔향: 0.3초 동안 잦아드는 부드러운 잡음 (고음은 뭉개 둔다 — 울림이 쨍하지 않게)
  const n = Math.floor(c.sampleRate * 0.3), ir = c.createBuffer(1, n, c.sampleRate), d = ir.getChannelData(0); let seed = 11, y = 0; for (let i = 0; i < n; i++) { seed = (seed * 16807) % 2147483647; y += ((seed / 2147483647) * 2 - 1 - y) * 0.18; d[i] = y * Math.pow(1 - i / n, 2.6); }
  room.buffer = ir; wet.gain.value = 0.2;
  inp.connect(lp); lp.connect(hs); hs.connect(ls); ls.connect(duck); ls.connect(room); room.connect(wet); wet.connect(duck); duck.connect(outG); outG.connect(dest); return inp;
}
let hitIn: AudioNode | null = null; const hitAt: number[] = [];
const hits = (c: AudioContext): AudioNode => (hitIn ??= hitBus(c, c.destination));
/** 방금(0.11초 안에) 난 타격 소리가 많을수록 작게: 연타 · 여러 적을 한 번에 칠 때 같은 소리가 쌓여 커지지 않는다 */
function crowd(now: number): number { while (hitAt.length && now - hitAt[0] > 110) hitAt.shift(); let n = 0; for (const t of hitAt) if (now - t > 12) n++; /* 같은 타격의 층끼리는 세지 않는다 */ if (hitAt.length < 8) hitAt.push(now); return 1 / (1 + 0.45 * n); }
/** vol 크기(0 … 1) · rate 빠르기 · gap 같은 소리를 다시 내기까지의 틈(ms). 타격음(hit_*)은 다듬는 길(hitBus)로 나간다 */
export function foley(name: string, vol = 0.5, rate = 1, gap = 60): void {
  if (!URLS[name] || !awake || document.hidden || sound?.isMuted()) return; const c = open(); if (!c || !out) return;
  const b = bufs.get(name); if (!b) { load(name); return; } if (b === 'wait' || c.state !== 'running') return;
  const now = performance.now(); if (now - (last.get(name) ?? -1e9) < gap) return; last.set(name, now);
  const hit = name.startsWith('hit_'), s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.playbackRate.value = rate * (hit ? 0.86 + Math.random() * 0.12 : 0.94 + Math.random() * 0.12); // 타격음은 조금 낮게 튼다 (묵직하게)
  g.gain.value = hit ? vol * crowd(now) * (0.85 + Math.random() * 0.25) : vol; s.connect(g); g.connect(hit ? hits(c) : out); s.onended = () => g.disconnect(); s.start();
}

// ── 코드로 만드는 타격의 층: 녹음된 타격음 위에 저음 · 처치 · 회피 · 막힘 소리를 얹는다 (파일 없음) ──
/** thump 가벼운 타격의 저음 · heavy 큰 타격 · crit 약점 · kill 처치 · final 마지막 적 · boss 보스 처치 · dodge 회피 · clank 막힘 · ouch 내가 맞음 */
export type Tone = 'thump' | 'heavy' | 'crit' | 'kill' | 'final' | 'boss' | 'dodge' | 'clank' | 'ouch';
let hiss: AudioBuffer | null = null, voices = 0;
const toneAt = new Map<string, number>(), GAP: Record<Tone, number> = { thump: 45, heavy: 70, crit: 120, kill: 60, final: 400, boss: 1000, dodge: 300, clank: 90, ouch: 150 };
function noiseOf(c: BaseAudioContext): AudioBuffer { if (hiss) return hiss; hiss = c.createBuffer(1, Math.floor(c.sampleRate * 0.7), c.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return hiss; }
/** vol 크기 · rate 음높이 (연타가 이어질수록 조금씩 올린다) */
export function tone(name: Tone, vol = 1, rate = 1): void {
  if (!awake || document.hidden || sound?.isMuted()) return; const c = open(); if (!c || c.state !== 'running' || voices > 14) return;
  const now = performance.now(); if (now - (toneAt.get(name) ?? -1e9) < GAP[name]) return; toneAt.set(name, now);
  const k = name === 'thump' || name === 'heavy' ? crowd(now) * (0.88 + Math.random() * 0.2) : 1; vol *= k; rate *= 0.96 + Math.random() * 0.08;
  voice(c, hits(c), name, vol, rate, c.currentTime + 0.002, () => { voices++; }, () => { voices--; });
}
/** 소리 하나를 dest 에 그린다 (묵직한 저음 80 ~ 200Hz 가 뼈대, 짧은 중음 몸통, 고음은 아주 옅게) */
export function voice(c: BaseAudioContext, out: AudioNode, name: Tone, vol: number, rate: number, t0: number, begin: () => void = () => undefined, end: () => void = () => undefined): void {
  const env = (g: number, at: number, dur: number): GainNode => { const e = c.createGain(); e.gain.setValueAtTime(0.0001, t0 + at); e.gain.exponentialRampToValueAtTime(Math.max(0.0002, g * vol), t0 + at + 0.004); e.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur); e.connect(out); return e; };
  const done = (n: AudioScheduledSourceNode, e: AudioNode, at: number, dur: number): void => { begin(); n.onended = () => { end(); e.disconnect(); }; n.start(t0 + at); n.stop(t0 + at + dur + 0.03); };
  /** 음높이가 f0 에서 f1 로 미끄러지는 소리 */
  const osc = (type: OscillatorType, f0: number, f1: number, dur: number, g: number, at = 0): void => { const o = c.createOscillator(), e = env(g, at, dur); o.type = type; o.frequency.setValueAtTime(f0 * rate, t0 + at); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * rate), t0 + at + dur); o.connect(e); done(o, e, at, dur); };
  /** 걸러 낸 잡음 (부딪는 순간의 결) */
  const noise = (kind: BiquadFilterType, f0: number, f1: number, dur: number, g: number, at = 0, q = 0.8): void => { const s = c.createBufferSource(), f = c.createBiquadFilter(), e = env(g, at, dur); s.buffer = noiseOf(c); f.type = kind; f.Q.value = q; f.frequency.setValueAtTime(f0, t0 + at); f.frequency.exponentialRampToValueAtTime(f1, t0 + at + dur); s.connect(f); f.connect(e); done(s, e, at, dur); };
  if (name === 'thump') { osc('sine', 140, 52, 0.12, 0.5); osc('triangle', 320, 170, 0.05, 0.1); noise('lowpass', 900, 380, 0.035, 0.1); }
  else if (name === 'heavy') { osc('sine', 120, 36, 0.24, 0.8); osc('triangle', 260, 80, 0.09, 0.2); noise('lowpass', 800, 260, 0.06, 0.2); }
  else if (name === 'crit') { osc('sine', 110, 34, 0.26, 0.7); osc('triangle', 420, 250, 0.1, 0.16); osc('sine', 1250, 1180, 0.14, 0.03, 0.02); }
  else if (name === 'kill') { osc('sine', 260, 66, 0.18, 0.42); noise('bandpass', 1100, 480, 0.12, 0.12); osc('triangle', 620, 880, 0.08, 0.035, 0.02); }
  else if (name === 'final') { osc('sine', 90, 30, 0.5, 0.8); noise('lowpass', 700, 180, 0.32, 0.24); osc('sine', 784, 784, 0.4, 0.05, 0.06); osc('sine', 1175, 1175, 0.45, 0.04, 0.14); }
  else if (name === 'boss') { osc('sine', 70, 24, 0.95, 0.9); osc('triangle', 140, 40, 0.4, 0.3); noise('lowpass', 600, 120, 0.65, 0.34); osc('sine', 58, 22, 0.8, 0.6, 0.28); }
  else if (name === 'dodge') { noise('bandpass', 500, 2200, 0.2, 0.18, 0, 1.4); osc('sine', 990, 1320, 0.13, 0.07, 0.04); osc('sine', 1980, 1980, 0.2, 0.02, 0.1); }
  else if (name === 'clank') { osc('triangle', 520, 340, 0.07, 0.16); noise('bandpass', 1500, 1100, 0.06, 0.1, 0, 2); osc('sine', 1040, 1000, 0.12, 0.03); osc('sine', 170, 90, 0.08, 0.3); }
  else { osc('sine', 95, 40, 0.2, 0.7); noise('lowpass', 600, 220, 0.08, 0.24); }
}
