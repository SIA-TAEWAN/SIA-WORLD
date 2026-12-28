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
