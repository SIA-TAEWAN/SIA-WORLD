import { describe, expect, it } from 'vitest';
import { CAT_NEED, CONST, PERSONALITY, SHOP, kstDay, loveAt } from '../src/data/balance';
import {
  RuleError, adopt, atticOpen, brush, buy, care, catRoom, feed, newState, photo, release, topLevel, visit,
  type NyangState,
} from '../src/game/rules';
import { runAction } from '../../../supabase/functions/_shared/nyang/action.ts';
import { cleanState } from '../../../supabase/functions/_shared/nyang/state-json.ts';

const H = 3600;
const D = 86400;
/** 2026-11-27 09:00 (한국 시간) */
const T0 = 1767193200 + 330 * D + 9 * H;
const err = (fn: () => unknown, msg: string) => expect(fn).toThrowError(new RuleError(msg));
const setLove = (s: NyangState, slot: number, lv: number): NyangState => ({ ...s, cats: s.cats.map((c) => (c.slot === slot ? { ...c, love: loveAt(lv) } : c)) });

/** 첫 고양이 10단계 · 네 마리 (나비 · 치즈 · 까망 · 회색이) */
function four(t = T0): NyangState {
  let s = adopt(newState(), 'white', 'calm', '나비', t).state;
  s = setLove(s, 1, 10);
  s = adopt(s, 'cheese', 'glutton', '치즈', t).state;
  s = adopt(s, 'black', 'lazy', '까망', t).state;
  s = adopt(s, 'gray', 'playful', '회색이', t).state;
  return s;
}
const names = (s: NyangState) => s.cats.map((c) => `${c.slot}:${c.name}`);

describe('놓아주기 (release)', () => {
  it('남은 고양이는 자리를 1 부터 다시 매긴다 · 친밀도와 돌봄 기록은 그 고양이를 따라간다', () => {
    let s = four();
    s = setLove(s, 3, 5);
    const kkam = s.cats.find((c) => c.name === '까망')!;
    const r = release(s, 2, T0 + 60);
    expect(r.name).toBe('치즈');
    expect(names(r.state)).toEqual(['1:나비', '2:까망', '3:회색이']);
    const moved = r.state.cats.find((c) => c.name === '까망')!;
    expect(moved.love).toBeGreaterThanOrEqual(loveAt(5));
    expect(moved.adoptedAt).toBe(kkam.adoptedAt);
    expect(moved.personality).toBe('lazy');
  });

  it('첫 고양이를 놓아주면 둘째가 첫 고양이가 된다 — 입양 칸 · 다락방 · 씨앗은 다시 잠기지 않는다', () => {
    const s = four();
    expect(catRoom(s)).toBe(4);
    expect(atticOpen(s)).toBe(true);
    expect(topLevel(s)).toBe(10);
    const r = release(s, 1, T0 + 60).state;
    expect(names(r)).toEqual(['1:치즈', '2:까망', '3:회색이']);
    expect(r.cats[0].love).toBeLessThan(loveAt(2));
    expect(r.profile.keepRoom).toBe(10);
    expect(r.profile.keepTop).toBe(10);
    expect(catRoom(r)).toBe(4);
    expect(atticOpen(r)).toBe(true);
    expect(topLevel(r)).toBe(10);
    // 빈자리에 새로 입양할 수 있다 (다음 날 — 놓아주기는 하루 한 번이지만 입양은 상관없다)
    const a = adopt(r, 'cream', 'timid', '크림', T0 + 120);
    expect(a.slot).toBe(4);
    expect(names(a.state)).toEqual(['1:치즈', '2:까망', '3:회색이', '4:크림']);
    // 씨앗(10단계 상점)도 그대로 살 수 있다
    const seed = SHOP.find((x) => x.id.startsWith('seed:') && x.level > 1 && x.price > 0)!;
    expect(() => buy({ ...a.state, profile: { ...a.state.profile, coins: 99999 } }, seed.id, 1, T0 + 130)).not.toThrow();
  });

  it('한국 날짜로 하루 한 번', () => {
    const s = four();
    const day0 = kstDay(T0);
    const r = release(s, 4, T0).state;
    expect(r.profile.releaseDay).toBe(day0);
    err(() => release(r, 1, T0 + 10), 'released today');
    // 그날 자정 직전도 막힘 · 다음 날 0시부터 된다
    const midnight = 1767193200 + (day0 + 1) * D;
    err(() => release(r, 1, midnight - 1), 'released today');
    expect(names(release(r, 1, midnight).state)).toEqual(['1:치즈', '2:까망']);
  });

  it('없는 고양이 · 인자 모양', () => {
    const s = four();
    err(() => release(s, 5, T0), 'no cat');
    err(() => release(newState(), 1, T0), 'no cat');
    expect(() => runAction(s, 'release', ['1'], T0)).toThrowError(new RuleError('bad input'));
    expect(() => runAction(s, 'release', [1.5], T0)).toThrowError(new RuleError('bad input'));
  });

  it('사진: 놓아준 고양이 사진은 지우고, 남은 고양이 사진의 slot · 같이 찍힌 고양이를 따라 바꾼다', () => {
    let s = four();
    s = photo(s, 1, 'sit', 'sit', 1, 2, 'sit', T0).state; // 나비 + 치즈
    s = photo(s, 2, 'sit', 'sit', 1, 0, '', T0).state; // 치즈
    s = photo(s, 3, 'sit', 'sit', -1, 4, 'loaf', T0).state; // 까망 + 회색이
    s = photo(s, 4, 'sit', 'sit', 1, 1, 'sit', T0).state; // 회색이 + 나비
    const r = release(s, 2, T0 + 5).state;
    expect(r.album.map((a) => [a.id, a.slot, a.name, a.mate?.slot ?? null])).toEqual([
      [1, 1, '나비', null],
      [3, 2, '까망', 3],
      [4, 3, '회색이', 1],
    ]);
    // 사진 번호는 그대로 이어진다 (지운 번호를 다시 쓰지 않는다)
    expect(photo(r, 1, 'sit', 'sit', 1, 0, '', T0 + 6).id).toBe(5);
  });

  it('마지막 한 마리도 보낼 수 있다 → 다시 첫 입양 (입양 선물 츄르는 처음 한 번만)', () => {
    const s0 = adopt(newState(), 'white', 'calm', '나비', T0).state;
    const churuKey = `churu:${PERSONALITY.calm.churu}`;
    expect(s0.profile.items[churuKey]).toBe(CONST.start_churu);
    const r = release(s0, 1, T0 + 60).state;
    expect(r.cats).toEqual([]);
    expect(catRoom(r)).toBe(1);
    const a = adopt(r, 'black', 'calm', '까망', T0 + 70);
    expect(a.slot).toBe(1);
    expect(a.state.profile.items[churuKey]).toBe(CONST.start_churu); // 처음 받은 3개 그대로 · 더 받지 않는다
    // 고양이가 없는 동안 들어와도 괜찮다
    expect(visit(r, true, T0 + 65).state.cats).toEqual([]);
  });

  it('돈: 엽전 · 해피코인 · 보관함 · 가구는 하나도 바뀌지 않는다', () => {
    let s = four();
    s = { ...s, profile: { ...s.profile, coins: 321, sia: 17, items: { ...s.profile.items, fur: 5 }, furniture: ['vase'], siaDue: 2, siaToday: 3, siaDay: kstDay(T0) } };
    const r = release(s, 3, T0 + 1).state;
    for (const k of ['coins', 'sia', 'siaDue', 'siaPaid', 'siaToday', 'siaDay', 'bonusDay', 'careDays', 'buySeq', 'seq', 'pseq'] as const) expect(r.profile[k], k).toBe(s.profile[k]);
    expect(r.profile.items).toEqual(s.profile.items);
    expect(r.profile.furniture).toEqual(s.profile.furniture);
    expect(runAction(s, 'release', [3], T0 + 1).spend).toBe(0);
  });

  it('돈: 놓아주고 다시 입양해도 하루 해피코인(5) · 첫 돌보기 엽전은 늘지 않는다', () => {
    // 집사 한 사람의 하루 해피코인 · 첫 돌보기 보너스는 프로필에 있다 — 고양이가 바뀌어도 그대로
    let s = adopt(newState(), 'white', 'calm', '나비', T0).state;
    const p = s.profile;
    for (let i = 0; i < 7; i++) care(p, true, T0 + i);
    expect(p.siaToday).toBe(CONST.sia_day_max);
    expect(p.siaDue).toBe(CONST.sia_day_max);
    s = release(s, 1, T0 + 100).state;
    s = adopt(s, 'black', 'calm', '까망', T0 + 110).state;
    // 새 고양이의 배를 비운 뒤 밥: '필요한 돌보기'지만 오늘 몫은 이미 다 받았다
    s = { ...s, cats: s.cats.map((c) => ({ ...c, fedAmount: 0, fedAt: T0 + 110 })) };
    const f = feed(s, 1, 'basic', T0 + 200);
    expect(f.sia).toBe(false);
    expect(f.bonus).toBe(0);
    expect(f.state.profile.siaDue).toBe(CONST.sia_day_max);
  });

  it('돈: 놓아준 날 들인 고양이는 그날 빗질(털 뭉치 → 엽전)을 또 하지 못한다', () => {
    let s = adopt(newState(), 'white', 'calm', '나비', T0).state;
    s = brush(s, 1, T0 + 10).state;
    const fur = s.profile.items.fur;
    s = release(s, 1, T0 + 20).state;
    s = adopt(s, 'black', 'calm', '까망', T0 + 30).state;
    err(() => brush(s, 1, T0 + 40), 'brushed today');
    expect(s.profile.items.fur).toBe(fur);
    // 다음 날은 된다
    expect(brush(s, 1, T0 + D).fur).toBeGreaterThan(0);
  });

  it('놓아주기 → 다시 입양을 되풀이해도 고양이 수는 늘지 않는다 (입양 칸은 첫 고양이 단계 그대로)', () => {
    let s = adopt(newState(), 'white', 'calm', '나비', T0).state;
    s = setLove(s, 1, CAT_NEED[0]);
    s = adopt(s, 'black', 'calm', '까망', T0).state;
    err(() => adopt(s, 'gray', 'calm', '회색이', T0), 'no room');
    let t = T0;
    for (let i = 0; i < 5; i++) {
      t += D;
      s = release(s, 2, t).state;
      s = adopt(s, 'gray', 'calm', `회색${i}`, t).state;
      err(() => adopt(s, 'cream', 'calm', '크림', t), 'no room');
      expect(s.cats).toHaveLength(2);
    }
  });

  it('옛 저장본(놓아주기 칸이 없는 JSON)도 그대로 읽힌다 · 서버 JSON 을 거쳐도 같다', () => {
    const s = four();
    const raw = JSON.parse(JSON.stringify(s));
    for (const k of ['releaseDay', 'released', 'keepRoom', 'keepTop']) delete raw.profile[k];
    const old = cleanState(raw);
    expect(old.profile).toMatchObject({ releaseDay: -1, released: 0, keepRoom: 0, keepTop: 0 });
    expect(catRoom(old)).toBe(4);
    expect(atticOpen(old)).toBe(true);
    const r = release(old, 1, T0).state;
    expect(cleanState(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });
});
