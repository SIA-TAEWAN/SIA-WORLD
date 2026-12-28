/** 대사 소리(ui/blip.ts): 누가 어떤 높이로, 어느 글자에서 소리가 나는지. 소리 자체는 브라우저에서 잰다 (PRD '소리') */
import { describe, expect, it } from 'vitest';
import { CHAPTERS, SIDES } from '../src/data/index.ts';
import { KNIGHTS } from '../src/data/types.ts';
import { blipAt, shownAt, voiceOf } from '../src/ui/blip.ts';

const mid = (): number => 0.5; // 흔들림 없이
const at = (text: string): number[] => [...text].map((_, i) => (blipAt(text, i, mid) ? i : -1)).filter((i) => i >= 0);

describe('대사 소리: 목소리', () => {
  it('해설은 소리가 없고, 기사 일곱은 모두 높이가 다르다', () => {
    expect(voiceOf('narr')).toBeNull();
    const f = [...KNIGHTS, 'ashen'].map((k) => voiceOf(k)!.f); expect(new Set(f).size).toBe(7);
    expect(voiceOf('silphy')!.f).toBeGreaterThan(voiceOf('rina')!.f); expect(voiceOf('rina')!.f).toBeGreaterThan(voiceOf('kai')!.f);
    expect(voiceOf('kai')!.f).toBeGreaterThan(voiceOf('gron')!.f); expect(voiceOf('gron')!.f).toBeGreaterThan(voiceOf('ashen')!.f);
  });
  it('아이는 높게, 노인 · 대장장이는 낮게, 같은 이름은 언제나 같은 소리', () => {
    expect(voiceOf('벽 마을 아이')!.f).toBeGreaterThan(440); expect(voiceOf('우물 파는 노인')!.f).toBeLessThan(200); expect(voiceOf('떠돌이 대장장이')!.f).toBeLessThan(200);
    expect(voiceOf('찻집 할머니')!.f).toBeGreaterThan(voiceOf('망루 할아버지')!.f); expect(voiceOf('과일 장수')).toEqual(voiceOf('과일 장수'));
  });
  it('이야기에 나오는 모든 사람의 소리가 듣기 편한 범위(100 ~ 900Hz, 0.09초 안)에 있다', () => {
    const who = new Set<string>(), walk = (x: unknown): void => { if (Array.isArray(x)) { if (x.length === 3 && x.every((y) => typeof y === 'string')) who.add(x[0] as string); else x.forEach(walk); } else if (x && typeof x === 'object') Object.values(x).forEach(walk); };
    walk(CHAPTERS); walk(SIDES); expect(who.size).toBeGreaterThan(50);
    for (const w of who) { const v = voiceOf(w); if (w === 'narr') { expect(v).toBeNull(); continue; } expect(v!.f, w).toBeGreaterThan(100); expect(v!.f, w).toBeLessThan(900); expect(v!.len, w).toBeLessThanOrEqual(0.09); expect(v!.len, w).toBeGreaterThanOrEqual(0.03); }
  });
});
describe('대사 소리: 어느 글자에서', () => {
  it('낱말의 첫 글자부터 세 글자에 한 번, 띄어쓰기 · 문장부호에서는 쉰다', () => {
    expect(at('안녕하세요 카이, 반가워.')).toEqual([0, 3, 6, 10]);
    for (const ch of [' ', ',', '.', '!', '?', '\n', '~']) expect(blipAt(`가${ch}나`, 1, mid)).toBeNull();
  });
  it('물음표 앞은 올리고, 느낌표 앞은 세게, 줄임표는 낮고 옅게', () => {
    expect(blipAt('정말이야?', 3, mid)!.semi).toBeCloseTo(3); expect(blipAt('정말이야?', 0, mid)!.semi).toBeCloseTo(0);
    const bang = blipAt('카이!', 0, mid)!; expect(bang.gain).toBeGreaterThan(1); expect(blipAt('카이.', 0, mid)!.gain).toBe(1);
    const dots = blipAt('그건…', 2, mid)!; expect(dots.semi).toBeLessThan(0); expect(dots.gain).toBeLessThan(1);
    expect(at('음...')).toEqual([0, 1, 3]);
  });
  it('음높이는 ±1.5 반음 안에서만 흔들린다', () => { expect(blipAt('가나다', 0, () => 0)!.semi).toBeCloseTo(-1.5); expect(blipAt('가나다', 0, () => 1)!.semi).toBeCloseTo(1.5); });
});
describe('대사 소리: 글자가 찍히는 빠르기', () => {
  it('보통 글자는 1초에 38자, 줄임표 · 쉼표 · 문장 끝에서는 더 걸리고, 끝내 다 보인다', () => {
    expect(shownAt('가'.repeat(60), 1)).toBe(38); expect(shownAt('가나다', 0)).toBe(0); expect(shownAt('가나다', 9)).toBe(3);
    expect(shownAt('……가나다라마바', 0.3)).toBeLessThan(shownAt('가나다라마바사아', 0.3)); expect(shownAt('가, 나다라마바사', 0.15)).toBeLessThan(shownAt('가나 나다라마바사', 0.15));
    const long = '그건… 안 돼. 정말이야?\n왕실 인장이 찍힌 거야!'; let last = 0; for (let t = 0; t < 4; t += 0.016) { const n = shownAt(long, t); expect(n).toBeGreaterThanOrEqual(last); last = n; } expect(last).toBe(long.length);
  });
});
