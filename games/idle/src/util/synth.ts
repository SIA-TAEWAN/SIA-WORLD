/**
 * 코드로 만드는 낮은 울림 (파일 없이 Web Audio 로): 녹음된 타격음 밑에 깔아 무게를 더한다.
 * thud = 치명타의 짧은 '툭', slam = 기술 · 궁극기의 '쿵', boom = 대장 막타의 길게 깔리는 울림.
 * 오래 켜 두는 게임이라 모두 작고 짧다. 부르는 쪽(main.ts 의 makeSfx)이 음소거 · 가려진 탭 · 되풀이 간격을 본다.
 */
export type SynName = 'thud' | 'slam' | 'boom';

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let noise: AudioBuffer | null = null;

function desk(): { c: AudioContext; out: GainNode } | null {
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      out = ctx.createGain();
      out.gain.value = 0.5;
      out.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    return ctx.state === 'closed' ? null : { c: ctx, out: out! };
  } catch {
    return null;
  }
}
/** 부풀었다 사라지는 세기 */
function env(c: AudioContext, to: AudioNode, t: number, v: number, len: number, a = 0.004): GainNode {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a + 0.01, len));
  g.connect(to);
  return g;
}
/** 음: f 에서 f2 로 떨어진다 */
function tone(c: AudioContext, to: AudioNode, t: number, f: number, f2: number, len: number, v: number): void {
  const o = c.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + len);
  o.connect(env(c, to, t, v, len));
  o.start(t);
  o.stop(t + len + 0.03);
}
/** 부딪힘: 낮게 걸러 낸 잡음 */
function hiss(c: AudioContext, to: AudioNode, t: number, f: number, f2: number, len: number, v: number): void {
  if (!noise || noise.sampleRate !== c.sampleRate) {
    noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noise.getChannelData(0);
    let q = 12345;
    for (let i = 0; i < d.length; i++) { q = (Math.imul(q, 1103515245) + 12345) >>> 0; d[i] = q / 2147483648 - 1; }
  }
  const s = c.createBufferSource();
  const b = c.createBiquadFilter();
  s.buffer = noise;
  b.type = 'lowpass';
  b.frequency.setValueAtTime(f, t);
  b.frequency.exponentialRampToValueAtTime(Math.max(30, f2), t + len);
  s.connect(b);
  b.connect(env(c, to, t, v, len, 0.003));
  s.start(t, Math.random() * 0.4);
  s.stop(t + len + 0.03);
}

/** k = 높낮이 배율, vol = 음량 배율 */
export function synth(name: SynName, k = 1, vol = 1): void {
  const d = desk();
  if (!d) return;
  const { c } = d;
  const t = c.currentTime + 0.005;
  try {
    if (name === 'thud') {
      tone(c, d.out, t, 170 * k, 55 * k, 0.11, 0.42 * vol);
      hiss(c, d.out, t, 1400, 300, 0.05, 0.16 * vol);
    } else if (name === 'slam') {
      tone(c, d.out, t, 125 * k, 40 * k, 0.2, 0.55 * vol);
      hiss(c, d.out, t, 1100, 180, 0.13, 0.22 * vol);
    } else {
      tone(c, d.out, t, 95 * k, 30 * k, 0.55, 0.7 * vol);
      tone(c, d.out, t + 0.09, 70 * k, 28 * k, 0.45, 0.4 * vol);
      hiss(c, d.out, t, 1600, 110, 0.42, 0.3 * vol);
    }
  } catch {
    /* 소리만 빠진다 */
  }
}
