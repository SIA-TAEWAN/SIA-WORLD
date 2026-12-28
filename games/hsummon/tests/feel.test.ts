/** 타격감의 눈금 (src/battle/feel.ts): 기본 공격 < 스킬 · 치명타 < 필살기 의 단계가 뒤집히지 않는다, 멈칫은 정한 범위 안, 연타 · 막힘은 가볍게 */
import { describe, expect, it } from 'vitest';
import { dieVib, feelOf, type HitIn } from '../src/battle/feel';

const hit = (o: Partial<HitIn> = {}): HitIn => ({ a: 0, crit: false, edge: 0, share: 0.1, kill: false, more: false, guard: false, n: 0, ...o });
const ms = (v: number | number[]): number => (typeof v === 'number' ? v : v.reduce((a, b) => a + b, 0));

describe('feelOf', () => {
  it('단계: 둔탁 0 · 기본 1 · 스킬/치명타 2 · 필살기 3', () => {
    expect(feelOf(hit()).tier).toBe(1);
    expect(feelOf(hit({ a: 1 })).tier).toBe(2);
    expect(feelOf(hit({ crit: true })).tier).toBe(2);
    expect(feelOf(hit({ a: 2 })).tier).toBe(3);
    expect(feelOf(hit({ edge: -1 })).tier).toBe(0);
    expect(feelOf(hit({ a: 2, guard: true })).tier).toBe(0);
  });
  it('멈칫: 기본 45–60 · 스킬/치명타 80–120 · 필살기 110–150 (약점 · 마무리는 조금 더), 어떤 타격도 200ms 를 넘지 않는다', () => {
    for (const share of [0, 0.05, 0.2, 0.5, 1]) {
      const b = feelOf(hit({ share })).stop, s = feelOf(hit({ a: 1, share })).stop, u = feelOf(hit({ a: 2, share })).stop;
      expect(b).toBeGreaterThanOrEqual(45); expect(b).toBeLessThanOrEqual(60);
      expect(s).toBeGreaterThanOrEqual(80); expect(s).toBeLessThanOrEqual(120);
      expect(u).toBeGreaterThanOrEqual(110); expect(u).toBeLessThanOrEqual(150);
      expect(feelOf(hit({ a: 2, share, crit: true, edge: 1, kill: true })).stop).toBeLessThanOrEqual(200);
    }
  });
  it('같은 피해면 기본 < 스킬 < 필살기: 멈칫 · 흔들림 · 화면 밀림 · 진동', () => {
    for (const share of [0, 0.1, 0.3, 1]) {
      const [b, s, u] = [0, 1, 2].map((a) => feelOf(hit({ a, share })));
      for (const k of ['stop', 'shake', 'kick'] as const) { expect(b[k]).toBeLessThan(s[k]); expect(s[k]).toBeLessThan(u[k]); }
      expect(ms(b.vib)).toBeLessThan(ms(s.vib)); expect(ms(s.vib)).toBeLessThan(ms(u.vib));
    }
  });
  it('연타의 중간은 짧게 끊고 (30ms 아래), 막힘 · 저항은 흔들리지도 떨리지도 않는다', () => {
    expect(feelOf(hit({ a: 2, more: true, share: 1 })).stop).toBeLessThan(30);
    expect(feelOf(hit({ more: true })).vib).toBe(0);
    const d = feelOf(hit({ edge: -1, share: 0.5 }));
    expect(d.shake).toBe(0); expect(d.vib).toBe(0); expect(d.snd.map((x) => x[0])).toEqual(['hit_block']);
  });
  it('소리: 타격음에 날카로운 층을 얹고, 약점은 전용 소리가 더해지고, 연타는 음이 올라간다 (한 번에 셋까지)', () => {
    expect(feelOf(hit()).snd.map((x) => x[0])).toEqual(['hit', 'hit_snap']);
    expect(feelOf(hit({ a: 2 })).snd.map((x) => x[0])).toEqual(['hit_heavy', 'hit_snap']);
    expect(feelOf(hit({ crit: true })).snd.map((x) => x[0])).toEqual(['crit', 'hit_heavy']);
    expect(feelOf(hit({ edge: 1 })).snd.map((x) => x[0])).toContain('hit_weak');
    expect(feelOf(hit({ n: 3 })).snd[0][1]).toBeGreaterThan(feelOf(hit({ n: 0 })).snd[0][1]);
    for (const a of [0, 1, 2]) for (const crit of [false, true]) expect(feelOf(hit({ a, crit, edge: 1 })).snd.length).toBeLessThanOrEqual(3);
  });
  it('마무리 타격은 진동이 두 번, 보스 처치가 가장 길다', () => {
    expect(Array.isArray(feelOf(hit({ kill: true })).vib)).toBe(true);
    expect(ms(dieVib(true, false))).toBeGreaterThan(ms(dieVib(false, false)));
  });
});
