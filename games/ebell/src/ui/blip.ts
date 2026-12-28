/**
 * 대사 소리: 글자가 찍힐 때 나는 짧은 '또또또' (고전 RPG 의 대사 소리). 파일 없이 코드로 만든다.
 * 인물마다 높낮이와 음색이 다르다 — 주요 인물은 아래 표, 나머지는 이름의 단서(아이 · 할머니 · 고양이 …)와 이름으로 정해지는 값.
 * 해설(narr)에는 소리가 없다. 듣기 좋게: 세 글자에 한 번, 띄어쓰기 · 문장부호에서는 쉬고, 물음표 앞은 올리고, 느낌표 앞은 조금 세게, 줄임표는 낮고 느리게.
 * 한 번에 한 소리만 난다 (새 소리가 나면 앞 소리는 바로 잦아든다). 소리 끄기 · 숨은 탭 · 첫 손길 전은 foley.ts 의 liveAudio 가 걸러 준다.
 */
import { liveAudio } from './foley.ts';

/** round 둥근 소리 (사인 + 옅은 배음) · sine 맑은 소리 · reed 속이 빈 낮은 소리 (홀수 배음, 삼각파보다 부드럽다) */
export type Wave = 'round' | 'sine' | 'reed';
/** f 기본 음높이(Hz) · len 길이(초) · gain 크기 · chirp 음이 끝에서 어디로 미끄러지는지 (1 보다 작으면 내려간다) */
export interface TalkVoice { f: number; wave: Wave; len: number; gain: number; chirp: number }

const v = (f: number, wave: Wave, len = 0.05, gain = 1, chirp = 0.93): TalkVoice => ({ f, wave, len, gain, chirp });
/** 기사 여섯 · 잿빛 기사 · 자주 나오는 사람들 */
const MAIN: Record<string, TalkVoice> = {
  kai: v(294, 'round', 0.048),            // 견습기사: 가운데 높이, 또렷하게
  rina: v(392, 'sine', 0.05),             // 침착한 정식 기사: 조금 높고 맑게
  silphy: v(523, 'round', 0.04, 0.85),    // 발랄한 배달부: 가장 높고 짧게
  gron: v(139, 'reed', 0.06, 1.15),       // 말이 짧은 대장장이: 낮고 굵게
  belion: v(196, 'reed', 0.052, 1.05),    // 비꼬는 법사: 낮고 건조하게
  serael: v(440, 'sine', 0.058, 0.9, 1),  // 늙지 않는 궁수: 높고 고르게 (미끄러지지 않는다)
  ashen: v(117, 'reed', 0.062, 1.2, 0.88), // 잿빛 기사: 가장 낮게
  '접수원 미라': v(415, 'round', 0.046), '에어린': v(466, 'sine', 0.05), '다나': v(349, 'sine', 0.052), '감방의 여자': v(349, 'sine', 0.052),
  '대장장이 하몬': v(156, 'reed', 0.058, 1.1), '종지기 토벤': v(165, 'round', 0.06, 1.1), '조종사 하르트': v(220, 'round', 0.05), '후배 토토': v(494, 'round', 0.042, 0.9),
};
/** 이름의 단서 → [가운데 음높이, 음색, 길이]. 위에서부터 처음 맞는 것. 같은 무리 안에서는 이름에 따라 ±2 반음 갈린다 */
const KIND: [RegExp, number, Wave, number, number?][] = [
  [/고양이/, 740, 'sine', 0.045, 1.12],                                   // 끝이 올라가는 짧은 소리
  [/아이|꼬마|소년|미로|핀$|니노/, 554, 'round', 0.04],
  [/할머니/, 311, 'sine', 0.058],
  [/할아버지|노인|늙은|헤론/, 156, 'round', 0.062],
  [/대장장이|교관|심판관|석공|짐꾼|일꾼|벽돌꾼|갑판원/, 165, 'reed', 0.056],
  [/병사|경비병|간수|파수꾼|문지기|길지기/, 208, 'reed', 0.05],
];
const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const WAVES: Wave[] = ['round', 'sine', 'reed'];
const made = new Map<string, TalkVoice | null>();
/** 말하는 사람의 목소리. 해설은 null (소리 없음). 같은 이름은 언제나 같은 소리 */
export function voiceOf(who: string): TalkVoice | null {
  if (who === 'narr' || !who) return null; const hit = made.get(who); if (hit !== undefined) return hit;
  let out = MAIN[who] ?? null;
  if (!out) {
    const h = hash(who), bend = Math.pow(2, ((h % 5) - 2) / 12), k = KIND.find(([re]) => re.test(who));
    // 그 밖의 사람: 이름으로 정해지는 196 ~ 370Hz (반음 12칸) · 음색 셋 가운데 하나
    out = k ? v(k[1] * bend, k[2], k[3], 1, k[4] ?? 0.93) : v(196 * Math.pow(2, ((h >>> 3) % 12) / 12), WAVES[(h >>> 8) % 3], 0.046 + ((h >>> 11) % 3) * 0.004);
  }
  made.set(who, out); return out;
}

const SPEED = 38, DOTS = '…', ENDS = '.!?~';
/** 쉬는 글자: 띄어쓰기 · 줄바꿈 · 문장부호 · 따옴표 · 괄호 (소리가 없다) */
const quiet = (ch: string): boolean => /[\s.,!?~…·:;'"“”‘’()\-—–]/.test(ch);
const dot = (text: string, i: number): boolean => text[i] === DOTS || (text[i] === '.' && (text[i - 1] === '.' || text[i + 1] === '.'));
/** 글자 하나가 찍히는 데 걸리는 시간(초): 쉼표 · 문장 끝 뒤에는 잠깐 쉬고, 줄임표는 느리게 찍힌다 */
function cost(text: string, i: number): number {
  const ch = text[i], last = i >= text.length - 1;
  if (dot(text, i)) return ch === DOTS ? 0.2 : 0.075;
  if (last) return 1 / SPEED;
  if (ch === ',') return 1 / SPEED + 0.09;
  if (ENDS.includes(ch) && !ENDS.includes(text[i + 1]) && text[i + 1] !== DOTS) return 1 / SPEED + 0.15;
  return 1 / SPEED;
}
/** t 초가 지났을 때 보이는 글자 수 */
export function shownAt(text: string, t: number): number { let n = 0; for (; n < text.length; n++) { t -= cost(text, n); if (t < 0) break; } return n; }

/** semi 기본 음에서 몇 반음 · gain 크기 배수 · len 길이 배수 */
export interface Blip { semi: number; gain: number; len: number }
/** 세 글자에 한 번 */
const EVERY = 3;
/**
 * text 의 i 번째 글자가 찍힐 때 낼 소리 (없으면 null).
 * 낱말의 첫 글자부터 세 글자마다 한 번. 물음표 바로 앞의 소리는 3반음 올리고, 느낌표 바로 앞은 조금 세게, 줄임표는 낮고 옅게 (점마다 한 번).
 * rnd 는 음을 ±1.5 반음 흔드는 데만 쓴다.
 */
export function blipAt(text: string, i: number, rnd: () => number = Math.random): Blip | null {
  const ch = text[i]; if (ch === undefined) return null;
  if (dot(text, i)) return ch === DOTS || text[i - 1] !== '.' || text[i - 2] === '.' ? { semi: -4, gain: 0.5, len: 1.25 } : null; // '...' 는 첫 점과 셋째 점에서
  if (quiet(ch)) return null;
  let k = 0; while (i - k - 1 >= 0 && !quiet(text[i - k - 1])) k++; // 낱말 안에서 몇 번째 글자인지
  if (k % EVERY) return null;
  const b: Blip = { semi: rnd() * 3 - 1.5, gain: 1, len: 1 };
  // 이 낱말에서 마지막으로 나는 소리이고 낱말 바로 뒤가 ? · ! 인가
  let j = i + 1; while (j < text.length && !quiet(text[j])) j++;
  if (j - i <= EVERY) { let m = j; while (text[m] === '?' || text[m] === '!') { if (text[m] === '?') b.semi += 3; else { b.gain = 1.35; b.semi += 1; } m++; if (m - j >= 2) break; } }
  return b;
}

const waves = new WeakMap<BaseAudioContext, Map<Wave, PeriodicWave>>();
/** 배음을 손으로 고른 파형: 높은 배음이 거의 없다 (쨍하지 않게) */
function waveOf(c: BaseAudioContext, w: Wave): PeriodicWave | null {
  if (w === 'sine') return null; let m = waves.get(c); if (!m) waves.set(c, (m = new Map())); let p = m.get(w);
  if (!p) { const im = w === 'round' ? [0, 1, 0.32, 0.1, 0.03] : [0, 1, 0, 0.3, 0, 0.1, 0, 0.03]; p = c.createPeriodicWave(new Float32Array(im.length), new Float32Array(im)); m.set(w, p); }
  return p;
}
/** 대사 소리가 지나는 길: 고음을 깎는다 (2.2kHz 저역 통과). 돌려주는 것은 소리를 꽂을 자리 */
export function talkBus(c: BaseAudioContext, dest: AudioNode): AudioNode {
  const lp = c.createBiquadFilter(), g = c.createGain(); lp.type = 'lowpass'; lp.frequency.value = 2200; lp.Q.value = 0.4; g.gain.value = 0.2; lp.connect(g); g.connect(dest); return lp;
}
/** 소리 하나를 dest 에 그린다: 5ms 에 올라와 len 초 동안 잦아든다. 돌려주는 것은 크기 손잡이 (일찍 끌 때 쓴다) */
export function talkVoice(c: BaseAudioContext, dest: AudioNode, voice: TalkVoice, b: Blip, t0: number): GainNode {
  const o = c.createOscillator(), e = c.createGain(), f = Math.min(1200, voice.f * Math.pow(2, b.semi / 12)), len = Math.min(0.09, voice.len * b.len), w = waveOf(c, voice.wave);
  if (w) o.setPeriodicWave(w); else o.type = 'sine';
  o.frequency.setValueAtTime(f, t0); o.frequency.exponentialRampToValueAtTime(f * voice.chirp, t0 + len);
  e.gain.setValueAtTime(0.0001, t0); const top = voice.gain * b.gain; e.gain.exponentialRampToValueAtTime(top, t0 + 0.005); e.gain.exponentialRampToValueAtTime(top * 0.07, t0 + len); e.gain.linearRampToValueAtTime(0.0001, t0 + len + 0.012); // 끝을 뚝 끊지 않는다
  o.connect(e); e.connect(dest); o.onended = () => e.disconnect(); o.start(t0); o.stop(t0 + len + 0.03); return e;
}

let on = true, bus: AudioNode | null = null, cur: GainNode | null = null;
/** 시험이 들여다보는 기록 (가장 최근 400개): 누가 · 몇 번째 글자 · 몇 Hz · 실제로 소리가 났는지 */
export interface BlipNote { who: string; i: number; ch: string; f: number; gain: number; wave: Wave; played: boolean }
export const blipLog: BlipNote[] = [];
/** 설정의 '대사 소리' */
export function setTalkBlip(v: boolean): void { on = v; if (!v) hushBlip(); }
/** 나고 있는 소리를 바로 그친다 (한 번에 보이기 · 건너뛰기 · 대화 끝) */
export function hushBlip(): void {
  const g = cur; cur = null; if (!g) return;
  try { const t = g.context.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, 0.004); } catch { /* 이미 끝난 소리 */ }
}
/** who 가 말하는 text 의 i 번째 글자가 방금 찍혔다. 소리를 냈으면(낼 차례였으면) true */
export function talkBlip(who: string, text: string, i: number): boolean {
  if (!on) return false; const voice = voiceOf(who); if (!voice) return false; const b = blipAt(text, i); if (!b) return false;
  const note: BlipNote = { who, i, ch: text[i], f: Math.round(voice.f * Math.pow(2, b.semi / 12) * 10) / 10, gain: Math.round(voice.gain * b.gain * 100) / 100, wave: voice.wave, played: false };
  blipLog.push(note); if (blipLog.length > 400) blipLog.shift();
  const c = liveAudio(); if (!c) return true;
  try { hushBlip(); bus ??= talkBus(c, c.destination); cur = talkVoice(c, bus, voice, b, c.currentTime + 0.002); note.played = true; } catch { /* 소리 없이 */ }
  return true;
}
