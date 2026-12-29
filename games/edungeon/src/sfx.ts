/**
 * 효과음 · 배경음. 녹음된 소리(games/idle · games/hsummon 것을 같이 쓴다)와 코드로 만드는 소리(MAKE)를 겹쳐 낸다.
 * 이름 하나에 둘 다 있으면 함께 난다. 자리(x)를 주면 그쪽에서 들리고, 멀수록 작다.
 */
import type { SoundModule } from './net/world';
const URLS = Object.fromEntries(Object.entries({
  ...import.meta.glob('../../idle/public/sfx/{boss_appear,coin,crit,enter,hit,hit_heavy,hurt,levelup,monster_die,skill_*,swing}.mp3', { eager: true, query: '?url', import: 'default' }),
  ...import.meta.glob('../../hsummon/public/sfx/{boss_charge,buy,claim,defeat,enhance,equip,gacha_hero,gacha_legend,gacha_rare,get_ticket,heal,promote,record,region_open,sell,shield,skill_dark,skill_lightning,tap,ui_close,ui_deny,ui_open,ui_tab,ult_cutin,victory}.mp3', { eager: true, query: '?url', import: 'default' }),
  ...import.meta.glob('./snd/ed_*.mp3', { eager: true, query: '?url', import: 'default' }), // 이 게임만의 소리 (ASSETS.md)
} as Record<string, string>).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, -4), v]));
const VOL: Record<string, number> = { hit: 0.2, hit_heavy: 0.34, crit: 0.28, swing: 0.13, monster_die: 0.2, hurt: 0.4, coin: 0.22, tap: 0.5, ui_tab: 0.45, heal: 0.4, skill_fire: 0.36, skill_water: 0.36, skill_wind: 0.36, skill_earth: 0.36, skill_lightning: 0.34, skill_dark: 0.36, ed_levelup: 0.5, ed_hero: 0.5, ed_legend: 0.6, ed_myth: 0.6, ed_boss: 0.55, ed_bossdown: 0.55, ed_hatch: 0.6 };
/** 이 게임만의 소리를 못 받았을 때 대신 내는 소리 */
const ALT: Record<string, string> = { ed_levelup: 'levelup', ed_hero: 'gacha_hero', ed_legend: 'gacha_legend', ed_myth: 'gacha_legend', ed_boss: 'boss_appear', ed_bossdown: 'ult_cutin', ed_hatch: 'gacha_legend' };
const dead = new Set<string>();
/** 갈아 끼운 소리 (own.ts): 이름이 같으면 녹음된 것 · 코드로 만드는 것 대신 이것이 난다. 아직 못 받았으면 예전 소리. 이 파일을 빌려 쓰는 게임은 부르지 않으므로 그대로다 */
export function ownSfx(urls: Record<string, string>, vol: Record<string, number>): void { for (const [n, u] of Object.entries(urls)) { URLS['own/' + n] = u; VOL['own/' + n] = vol[n] ?? 0.4; } }
/** 한꺼번에 많이 나는 소리는 사이를 더 띄운다 (ms) */
const GAP: Record<string, number> = { hit: 70, crit: 110, monster_die: 90, coin: 80, trap: 120, shoot: 110, pop: 120, zap: 110, low: 700, t_thud: 70, t_crit: 110, t_kill: 90, t_big: 220, t_hurt: 130, step_stone: 150, step_soft: 150, step_snow: 150, step_wet: 150 };

// ── 코드로 만드는 소리 ──
interface Desk { c: BaseAudioContext; out: AudioNode; t: number; /** 높낮이 배율 */ k: number }
let hissBuf: AudioBuffer | null = null;
/** 잡음 2초 (늘 같은 것) */
const hissOf = (c: BaseAudioContext): AudioBuffer => { if (hissBuf && hissBuf.sampleRate === c.sampleRate) return hissBuf; const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); let q = 12345; for (let i = 0; i < d.length; i++) { q = (Math.imul(q, 1103515245) + 12345) >>> 0; d[i] = (q / 2147483648) - 1; } return (hissBuf = b); };
/** 부풀었다 사라지는 세기 */
const env = (d: Desk, at: number, v: number, len: number, a: number): GainNode => { const g = d.c.createGain(), t = d.t + at; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a + 0.01, len)); g.connect(d.out); return g; };
/** 음: f 에서 f2 로 */
function tone(d: Desk, at: number, type: OscillatorType, f: number, f2: number, len: number, v: number, a = 0.004): void { const o = d.c.createOscillator(), t = d.t + at; o.type = type; o.frequency.setValueAtTime(f * d.k, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2 * d.k), t + len); o.connect(env(d, at, v, len, a)); o.start(t); o.stop(t + len + 0.02); }
/** 바람 · 부딪힘: 걸러 낸 잡음 */
function hiss(d: Desk, at: number, type: BiquadFilterType, f: number, f2: number, len: number, v: number, q = 0.8, a = 0.003): void { const s = d.c.createBufferSource(), b = d.c.createBiquadFilter(), t = d.t + at; s.buffer = hissOf(d.c); b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f * d.k, t); b.frequency.exponentialRampToValueAtTime(Math.max(30, f2 * d.k), t + len); s.connect(b); b.connect(env(d, at, v, len, a)); s.start(t, (f * 0.00137) % 1); s.stop(t + len + 0.02); }
/** 종: 어긋난 배음 셋 */
const bell = (d: Desk, at: number, f: number, len: number, v: number): void => { tone(d, at, 'sine', f, f, len, v); tone(d, at, 'sine', f * 2.76, f * 2.76, len * 0.5, v * 0.35); tone(d, at, 'sine', f * 5.4, f * 5.4, len * 0.25, v * 0.16); };
/** 차례로 울리는 음 */
const run = (d: Desk, notes: number[], gap: number, len: number, v: number): void => notes.forEach((f, i) => bell(d, i * gap, f, len, v));
const C5 = 523.3, E5 = 659.3, G5 = 784, C6 = 1046.5, E6 = 1318.5, G6 = 1568, C7 = 2093;
type Make = (d: Desk) => void;
/** 원소마다 맞는 소리: 불 타닥 · 물 퐁 · 바람 쉭 · 땅 쿵 · 번개 지직 · 어둠 웅 */
const ELEM: Record<string, (d: Desk, v: number, len: number) => void> = {
  fire: (d, v, l) => { hiss(d, 0, 'lowpass', 2200, 260, l, v); for (const t of [0.02, 0.05, 0.09]) hiss(d, t, 'highpass', 3600, 3000, 0.02, v * 0.5); },
  water: (d, v, l) => { tone(d, 0, 'sine', 900, 230, l * 0.7, v * 0.8); tone(d, 0.05, 'sine', 620, 1100, l * 0.4, v * 0.4); hiss(d, 0, 'bandpass', 1500, 700, l * 0.6, v * 0.4); },
  wind: (d, v, l) => { hiss(d, 0, 'bandpass', 4600, 1700, l * 0.8, v, 1.6); hiss(d, 0.03, 'highpass', 6000, 5000, l * 0.4, v * 0.3); },
  earth: (d, v, l) => { tone(d, 0, 'sine', 135, 42, l, v * 1.3); hiss(d, 0, 'lowpass', 620, 160, l * 0.7, v); },
  lightning: (d, v, l) => { tone(d, 0, 'sawtooth', 1900, 160, l * 0.5, v * 0.4); for (const t of [0, 0.03, 0.055]) hiss(d, t, 'highpass', 5200, 4200, 0.022, v * 0.8); },
  dark: (d, v, l) => { tone(d, 0, 'triangle', 300, 70, l * 1.2, v * 0.8); tone(d, 0, 'triangle', 311, 74, l * 1.2, v * 0.6); hiss(d, 0, 'bandpass', 500, 160, l, v * 0.4, 2); },
};
const each = (p: string, v: number, len: number, more: Make = () => undefined): Record<string, Make> => Object.fromEntries(Object.entries(ELEM).map(([e, f]) => [p + e, (d: Desk) => { f(d, v, len); more(d); }]));
export const MAKE: Record<string, Make> = {
  // 걸음
  step_stone: (d) => { hiss(d, 0, 'bandpass', 1100, 500, 0.05, 0.1); tone(d, 0, 'sine', 120, 70, 0.05, 0.1); }, step_soft: (d) => hiss(d, 0, 'bandpass', 2600, 1400, 0.09, 0.085, 0.6, 0.02),
  step_snow: (d) => { hiss(d, 0, 'bandpass', 1700, 1000, 0.07, 0.11); hiss(d, 0.05, 'bandpass', 2300, 1300, 0.06, 0.08); }, step_wet: (d) => { hiss(d, 0, 'bandpass', 1300, 2300, 0.08, 0.08); tone(d, 0.02, 'sine', 420, 700, 0.05, 0.04); },
  // 무기
  w_light: (d) => hiss(d, 0, 'bandpass', 2300, 5200, 0.11, 0.24, 1.4, 0.02), w_heavy: (d) => { hiss(d, 0, 'bandpass', 420, 1500, 0.21, 0.5, 1.1, 0.05); tone(d, 0.03, 'sine', 95, 60, 0.14, 0.16); },
  w_bow: (d) => { tone(d, 0, 'triangle', 210, 88, 0.1, 0.24); hiss(d, 0.01, 'highpass', 3200, 5600, 0.09, 0.12); }, w_magic: (d) => { tone(d, 0, 'sine', 480, 980, 0.16, 0.1, 0.02); tone(d, 0.02, 'sine', 724, 1460, 0.14, 0.05, 0.02); hiss(d, 0, 'bandpass', 2400, 3800, 0.13, 0.08, 2); },
  ...each('h_', 0.13, 0.13), ...each('b_', 0.42, 0.34, (d) => tone(d, 0, 'sine', 90, 38, 0.3, 0.32)),
  crit: (d) => { bell(d, 0, 1760, 0.16, 0.05); hiss(d, 0, 'highpass', 4000, 6500, 0.07, 0.1); }, hit_heavy: (d) => tone(d, 0, 'sine', 110, 40, 0.24, 0.3),
  // 타격의 무게 (녹음된 hit · crit · monster_die 위에 겹친다): 몸에 박히는 저음 '쿵' + 날이 닿는 '챙' · 치명타 · 처치 · 한꺼번에 쓸어 낸 큰 한 방 · 내가 맞음
  t_thud: (d) => { tone(d, 0, 'sine', 175, 52, 0.1, 0.3); hiss(d, 0, 'lowpass', 950, 180, 0.07, 0.2); hiss(d, 0, 'highpass', 3400, 5200, 0.02, 0.14); },
  t_crit: (d) => { tone(d, 0, 'triangle', 250, 62, 0.17, 0.38); hiss(d, 0, 'bandpass', 2800, 900, 0.1, 0.26, 1.2); bell(d, 0, 2640, 0.24, 0.07); bell(d, 0.018, 3520, 0.2, 0.045); },
  t_kill: (d) => { tone(d, 0, 'sine', 215, 44, 0.15, 0.36); hiss(d, 0, 'lowpass', 1900, 200, 0.13, 0.26); tone(d, 0.01, 'square', 92, 40, 0.08, 0.06); tone(d, 0.03, 'sine', 1500, 720, 0.06, 0.045); },
  t_big: (d) => { tone(d, 0, 'sine', 125, 32, 0.36, 0.55); hiss(d, 0, 'lowpass', 1300, 100, 0.3, 0.36); hiss(d, 0, 'highpass', 3000, 6000, 0.05, 0.18); tone(d, 0.02, 'triangle', 330, 110, 0.16, 0.1); },
  t_hurt: (d) => { tone(d, 0, 'sine', 150, 48, 0.13, 0.4); hiss(d, 0, 'bandpass', 720, 300, 0.11, 0.28, 1); },
  // 적
  shoot: (d) => { tone(d, 0, 'triangle', 640, 330, 0.12, 0.07); hiss(d, 0, 'bandpass', 1800, 900, 0.1, 0.05); }, pop: (d) => { tone(d, 0, 'sine', 700, 260, 0.06, 0.06); hiss(d, 0, 'highpass', 3000, 2000, 0.05, 0.05); }, zap: (d) => ELEM.lightning(d, 0.16, 0.12),
  claw: (d) => { hiss(d, 0, 'bandpass', 3200, 1200, 0.09, 0.11, 1.8); hiss(d, 0.04, 'bandpass', 2800, 1000, 0.08, 0.08, 1.8); }, fuse: (d) => { for (let i = 0; i < 5; i++) tone(d, i * 0.09, 'square', 700 + i * 90, 700 + i * 90, 0.035, 0.03); },
  warn: (d) => { tone(d, 0, 'triangle', 392, 392, 0.13, 0.13, 0.01); tone(d, 0.15, 'triangle', 587, 587, 0.18, 0.13, 0.01); }, trap: (d) => { hiss(d, 0, 'highpass', 3800, 6200, 0.1, 0.16); tone(d, 0, 'sawtooth', 1300, 2500, 0.08, 0.035); bell(d, 0.03, 2300, 0.2, 0.04); },
  goblin: (d) => { for (const [i, f] of [900, 1250, 1050, 1500, 1200].entries()) tone(d, i * 0.075, 'square', f, f * 1.18, 0.055, 0.035); }, boss_charge: (d) => { tone(d, 0, 'sawtooth', 55, 130, 0.7, 0.13, 0.25); hiss(d, 0, 'lowpass', 200, 900, 0.7, 0.2, 0.8, 0.3); },
  // 나
  low: (d) => { tone(d, 0, 'sine', 68, 44, 0.13, 0.4, 0.01); tone(d, 0.19, 'sine', 60, 40, 0.15, 0.3, 0.01); }, gulp: (d) => { for (const [i, f] of [300, 360, 430].entries()) tone(d, i * 0.085, 'sine', f, f * 1.7, 0.07, 0.2, 0.01); bell(d, 0.3, E6, 0.4, 0.06); bell(d, 0.36, G6, 0.4, 0.05); },
  gulp_mp: (d) => { for (const [i, f] of [340, 410, 480].entries()) tone(d, i * 0.08, 'sine', f, f * 1.9, 0.065, 0.18, 0.01); bell(d, 0.27, 1480, 0.45, 0.06); bell(d, 0.34, 2217, 0.45, 0.045); }, roll: (d) => hiss(d, 0, 'bandpass', 700, 2300, 0.2, 0.22, 1, 0.07),
  warp: (d) => { tone(d, 0, 'sine', 1500, 220, 0.22, 0.1); hiss(d, 0, 'bandpass', 4200, 800, 0.24, 0.16, 2.5); }, nomana: (d) => { tone(d, 0, 'triangle', 240, 200, 0.09, 0.12); tone(d, 0.1, 'triangle', 200, 160, 0.13, 0.12); },
  // 줍기 · 상자: 등급이 높을수록 음이 많다
  loot0: (d) => run(d, [C6], 0.05, 0.14, 0.09), loot1: (d) => run(d, [C6, E6], 0.05, 0.2, 0.09), loot2: (d) => run(d, [C6, E6, G6], 0.055, 0.28, 0.1), loot3: (d) => run(d, [G5, C6, E6, G6], 0.06, 0.4, 0.11), loot4: (d) => { run(d, [C5, G5, C6, E6, G6, C7], 0.065, 0.7, 0.12); hiss(d, 0.1, 'highpass', 5000, 8000, 0.7, 0.05, 0.8, 0.2); },
  orb: (d) => { tone(d, 0, 'sine', 620, 1240, 0.13, 0.13, 0.02); tone(d, 0.08, 'sine', 930, 1560, 0.14, 0.08, 0.02); }, chest: (d) => { tone(d, 0, 'sawtooth', 82, 150, 0.2, 0.05, 0.05); hiss(d, 0.03, 'bandpass', 700, 1500, 0.16, 0.12, 3, 0.04); tone(d, 0.22, 'sine', 140, 60, 0.12, 0.3); d.t += 0.26; run(d, [E5, G5, C6, E6, G6], 0.055, 0.4, 0.08); },
  shrine: (d) => { for (const f of [C5 / 2, G5 / 2, C5, E5]) tone(d, 0, 'sine', f, f, 1.1, 0.09, 0.12); run(d, [C6, G6, C7], 0.12, 0.7, 0.05); }, well: (d) => { for (let i = 0; i < 7; i++) tone(d, i * 0.07, 'sine', 380 + ((i * 197) % 420), 900 + ((i * 131) % 500), 0.07, 0.11, 0.01); for (const f of [349.2, 440, C5, E5]) tone(d, 0.2, 'sine', f, f, 1.2, 0.075, 0.2); hiss(d, 0, 'bandpass', 900, 2000, 0.7, 0.09, 1.2, 0.15); },
  // 대장간
  strike: (d) => { hiss(d, 0, 'highpass', 2600, 5000, 0.035, 0.42); tone(d, 0, 'sine', 170, 55, 0.13, 0.5); bell(d, 0.002, 860, 0.5, 0.2); bell(d, 0.004, 1213, 0.35, 0.09); },
  up_ok: (d) => { run(d, [C5, E5, G5, C6, E6], 0.07, 0.6, 0.13); for (const f of [C5, G5, C6]) tone(d, 0.34, 'triangle', f, f, 0.8, 0.06, 0.05); hiss(d, 0.05, 'highpass', 4500, 9000, 0.8, 0.06, 0.8, 0.25); },
  up_big: (d) => { tone(d, 0, 'sine', 100, 34, 0.7, 0.55); hiss(d, 0, 'lowpass', 1400, 120, 0.6, 0.35); for (const f of [C5 / 2, C5, E5, G5, C6]) tone(d, 0.1, 'sawtooth', f, f, 1.3, 0.028, 0.12); d.t += 0.45; run(d, [G6, C7, G6 * 1.5, C7 * 1.5], 0.08, 0.8, 0.06); },
  up_fail: (d) => { tone(d, 0, 'sine', 120, 48, 0.24, 0.5); hiss(d, 0, 'lowpass', 900, 140, 0.35, 0.35); tone(d, 0.1, 'triangle', 311, 294, 0.2, 0.12, 0.01); tone(d, 0.32, 'triangle', 220, 196, 0.4, 0.13, 0.01); hiss(d, 0.2, 'highpass', 5000, 2500, 0.7, 0.05, 0.6, 0.15); },
  sock: (d) => { hiss(d, 0, 'highpass', 3000, 4200, 0.02, 0.2); tone(d, 0, 'sine', 300, 160, 0.05, 0.22); bell(d, 0.05, E6, 0.5, 0.12); bell(d, 0.11, G6 * 1.25, 0.5, 0.08); }, unsock: (d) => { bell(d, 0, G6, 0.25, 0.09); tone(d, 0.05, 'sine', 420, 210, 0.08, 0.16); hiss(d, 0.04, 'highpass', 3000, 2200, 0.03, 0.14); },
  // 가방 · 창
  metal: (d) => { hiss(d, 0, 'highpass', 2800, 4200, 0.05, 0.2); bell(d, 0, 1150, 0.22, 0.09); bell(d, 0.07, 1530, 0.2, 0.07); tone(d, 0, 'sine', 210, 110, 0.08, 0.2); }, cloth: (d) => { hiss(d, 0, 'bandpass', 1600, 3000, 0.13, 0.42, 0.7, 0.04); hiss(d, 0.12, 'bandpass', 2200, 1100, 0.12, 0.3, 0.7, 0.03); }, charm: (d) => { bell(d, 0, G6, 0.4, 0.09); bell(d, 0.06, C7, 0.4, 0.07); },
  melt: (d) => { for (const [i, f] of [1900, 1300, 1600, 900].entries()) hiss(d, i * 0.05, 'bandpass', f, f * 0.6, 0.08, 0.6, 2.5); run(d, [E6, G6, C7], 0.07, 0.2, 0.05); }, lock: (d) => { hiss(d, 0, 'highpass', 2600, 3600, 0.02, 0.2); hiss(d, 0.07, 'highpass', 2000, 3000, 0.025, 0.24); tone(d, 0.07, 'square', 180, 130, 0.03, 0.09); }, point: (d) => { tone(d, 0, 'sine', 620, 930, 0.07, 0.15, 0.008); bell(d, 0.05, C6 * 1.5, 0.2, 0.06); },
  learn: (d) => { run(d, [G5, C6, E6], 0.07, 0.45, 0.09); hiss(d, 0, 'bandpass', 1500, 5000, 0.35, 0.07, 1.5, 0.12); }, roll_dice: (d) => { for (let i = 0; i < 7; i++) { hiss(d, i * 0.055, 'bandpass', 1700 + (i % 3) * 500, 1500, 0.025, 0.26, 3); } bell(d, 0.42, C6, 0.4, 0.1); }, enter: (d) => { tone(d, 0, 'sine', 70, 190, 0.8, 0.2, 0.3); hiss(d, 0, 'bandpass', 300, 2200, 0.9, 0.2, 1.4, 0.4); }, rise: (d) => { for (const f of [C5, E5, G5]) tone(d, 0, 'sine', f / 2, f, 0.5, 0.08, 0.1); run(d, [C6, E6, G6, C7], 0.08, 0.5, 0.07); },
};

// ── 내보내기 ──
let sound: SoundModule | null = null, on = false, scene = 'main', ctx: AudioContext | null = null, bus: GainNode | null = null;
const bufs = new Map<string, AudioBuffer | 'wait'>(), last = new Map<string, number>(); let voices = 0;
function wake(): void {
  on = true; const A = window.AudioContext as typeof AudioContext | undefined; if (!A) return;
  if (!ctx) { try { ctx = new A(); } catch { return; } const k = ctx.createDynamicsCompressor(); k.threshold.value = -14; k.ratio.value = 5; k.attack.value = 0.003; k.release.value = 0.16; bus = ctx.createGain(); bus.gain.value = 0.9; bus.connect(k); k.connect(ctx.destination); for (const n of Object.keys(URLS)) load(n); }
  if (ctx.state !== 'running') void ctx.resume().catch(() => undefined);
}
function load(n: string): void { if (bufs.has(n) || !ctx) return; bufs.set(n, 'wait'); const c = ctx; void fetch(URLS[n]).then((r) => r.arrayBuffer()).then((b) => c.decodeAudioData(b)).then((b) => { bufs.set(n, b); }, () => { bufs.delete(n); if (ALT[n]) dead.add(n); }); }
export function initSfx(s: SoundModule | null): void {
  sound = s; for (const e of ['pointerdown', 'pointerup', 'keydown']) addEventListener(e, wake, { capture: true }); // 전화 · 화면 끔 뒤에 멈춘 소리도 다음 손길에 깨어난다
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) void ctx.suspend().catch(() => undefined); else if (on) void ctx.resume().catch(() => undefined); }); window.setInterval(breathe, 400);
}
/** 지역 곡: shared/audio/bgm/edungeon/<지역>/main.mp3. 지역에 들어갈 때 받는다. 거점은 town. 파일이 없는 곳 · 첫 화면 · 결과 화면은 main 곡, 보스전은 boss 곡 */
const AREAS = ['fire', 'water', 'wind', 'earth', 'dark', 'town'];
/** 이 파일을 빌려 쓰는 게임(멈춘 종)의 빌드에는 __AREA_BGM__ 이 없다 → 빈 목록 */
declare const __AREA_BGM__: string[] | undefined;
const AREA_BGM: string[] = typeof __AREA_BGM__ !== 'undefined' ? __AREA_BGM__ : [];
/** region: 지역 번호 (5 = 거점, 없으면 main 곡) */
export function bgm(s: 'main' | 'boss', region = -1): void { scene = s; const a = s === 'main' ? AREAS[region] : undefined; sound?.playBgm(a && AREA_BGM.includes(a) ? 'edungeon/' + a : __OWN_BGM__ ? 'edungeon' : 'dungeon', scene); }
const quiet = (): boolean => !on || document.hidden || !!sound?.isMuted() || !ctx || ctx.state !== 'running';
/** dx: 기사에게서 오른쪽으로 얼마나 (칸) · far: 거리 · v: 크기 배율 */
export function sfx(name: string, rate = 1, o: { dx?: number; far?: number; v?: number } = {}): void {
  if (dead.has(name)) name = ALT[name];
  const now = performance.now(); if ((!URLS[name] && !MAKE[name]) || quiet() || voices > 26 || now - (last.get(name) ?? -1e9) < (GAP[name] ?? 45)) return; last.set(name, now);
  const c = ctx!, v = (o.v ?? 1) * Math.max(0.15, 1 - (o.far ?? 0) / 16), g = c.createGain(), p = c.createStereoPanner?.() ?? null; g.gain.value = v; if (p) { p.pan.value = Math.max(-0.7, Math.min(0.7, (o.dx ?? 0) / 9)); g.connect(p); p.connect(bus!); } else g.connect(bus!);
  const mine = bufs.get('own/' + name), own = !!mine && mine !== 'wait', make = own ? undefined : MAKE[name];
  const k = rate * (0.96 + Math.random() * 0.08), b = own ? mine : bufs.get(name); let len = make ? 2.4 : 0;
  if (b && b !== 'wait') { const s = c.createBufferSource(), q = c.createGain(); s.buffer = b; s.playbackRate.value = k; q.gain.value = VOL[own ? 'own/' + name : name] ?? 0.5; s.connect(q); q.connect(g); s.start(); len = Math.max(len, b.duration / k); } else if (URLS[name] && !b) load(name);
  make?.({ c, out: g, t: c.currentTime + 0.002, k }); voices++; window.setTimeout(() => { voices--; g.disconnect(); p?.disconnect(); }, len * 1000 + 100);
}

// ── 그곳의 소리 ── 낮게 깔린다: 용암 · 물속 · 눈보라 · 땅굴 · 빈 하늘 · 거점의 화덕
interface Air { f: number; q: number; type: BiquadFilterType; v: number; /** 숨 쉬는 빠르기(Hz) · 깊이 */ lfo: number; deep: number; /** 가끔 나는 소리 */ bit: Make; every: number }
const AIR: Air[] = [
  { type: 'lowpass', f: 170, q: 0.6, v: 0.34, lfo: 0.13, deep: 60, every: 1.3, bit: (d) => { hiss(d, 0, 'highpass', 2600, 1800, 0.03, 0.06); hiss(d, 0.07, 'highpass', 3300, 2400, 0.02, 0.04); tone(d, 0.1, 'sine', 90, 140, 0.12, 0.05, 0.03); } },
  { type: 'lowpass', f: 380, q: 0.8, v: 0.16, lfo: 0.09, deep: 170, every: 2.4, bit: (d) => { tone(d, 0, 'sine', 1150, 1700, 0.06, 0.035); tone(d, 0.09, 'sine', 1500, 2200, 0.05, 0.02); } },
  { type: 'bandpass', f: 520, q: 2.2, v: 0.24, lfo: 0.11, deep: 260, every: 4.5, bit: (d) => hiss(d, 0, 'bandpass', 700, 1500, 1.3, 0.06, 4, 0.5) },
  { type: 'lowpass', f: 130, q: 0.7, v: 0.3, lfo: 0.06, deep: 30, every: 3.2, bit: (d) => { hiss(d, 0, 'bandpass', 1500, 900, 0.04, 0.05, 3); hiss(d, 0.12, 'bandpass', 1200, 800, 0.03, 0.035, 3); } },
  { type: 'bandpass', f: 210, q: 5, v: 0.32, lfo: 0.07, deep: 70, every: 5.5, bit: (d) => { tone(d, 0, 'sine', 830, 790, 1.6, 0.014, 0.5); tone(d, 0.2, 'sine', 1245, 1180, 1.5, 0.009, 0.5); } },
  { type: 'lowpass', f: 240, q: 0.5, v: 0.13, lfo: 0.2, deep: 60, every: 0.9, bit: (d) => { hiss(d, 0, 'highpass', 2900, 2200, 0.02, 0.05); hiss(d, 0.05, 'highpass', 3600, 2600, 0.015, 0.03); } },
];
let want = -1, now0 = -1, bed: { g: GainNode; stop: () => void } | null = null, bitAt = 0;
/** 지역 번호 (5 = 거점, −1 = 없음) */
export function air(region: number): void { want = region; }
function breathe(): void {
  if (!ctx || !bus) return; const c = ctx, off = quiet();
  if (bed && (off || now0 !== want)) { const b = bed; bed = null; now0 = -1; b.g.gain.setTargetAtTime(0, c.currentTime, 0.25); window.setTimeout(b.stop, 1200); }
  if (off || want < 0) return; const A = AIR[want]; if (!A) return;
  if (!bed) { const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain(); s.buffer = hissOf(c); s.loop = true; f.type = A.type; f.frequency.value = A.f; f.Q.value = A.q; g.gain.value = 0; g.gain.setTargetAtTime(A.v * 0.5, c.currentTime, 0.9); l.frequency.value = A.lfo; lg.gain.value = A.deep; l.connect(lg); lg.connect(f.frequency); s.connect(f); f.connect(g); g.connect(bus); s.start(); l.start(); bed = { g, stop: () => { s.stop(); l.stop(); g.disconnect(); } }; now0 = want; }
  if ((bitAt -= 0.4) <= 0) { bitAt = A.every * (0.6 + Math.random() * 0.9); const g = c.createGain(); g.gain.value = 0.8; g.connect(bus); A.bit({ c, out: g, t: c.currentTime + Math.random() * 0.3, k: 0.85 + Math.random() * 0.35 }); window.setTimeout(() => g.disconnect(), 3000); }
}
