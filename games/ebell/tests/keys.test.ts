/** 컴퓨터 키 설정(ui/keys.ts): 바꾸기 · 겹친 키 · 적어 둔 값 읽기 */
import { describe, expect, it } from 'vitest';
import { ACTS, baseKeys, bindKey, canBind, dropKey, fixKeys, keyName, moveNames, type Keys } from '../src/ui/keys.ts';

const sound = (k: Keys): void => { const all = ACTS.flatMap((a) => k[a]); expect(new Set(all).size).toBe(all.length); for (const a of ACTS) expect(k[a].length).toBeGreaterThan(0); expect(all.every(canBind)).toBe(true); };

describe('키 설정', () => {
  it('처음 값은 겹치지 않고, 부를 때마다 새 값이다', () => { sound(baseKeys()); baseKeys().atk.push('KeyP'); expect(baseKeys().atk).toEqual(['KeyJ', 'KeyZ']); });
  it('안 쓰는 키로 바꾼다', () => { const r = bindKey(baseKeys(), 'atk', 0, 'KeyP'); expect(r).toMatchObject({ ok: true, from: null }); expect(r.keys.atk).toEqual(['KeyP', 'KeyZ']); sound(r.keys); });
  it('다른 동작이 쓰던 키면 서로 바꾼다', () => { const r = bindKey(baseKeys(), 'atk', 0, 'KeyK'); expect(r.from).toBe('jump'); expect(r.keys.atk[0]).toBe('KeyK'); expect(r.keys.jump[0]).toBe('KeyJ'); sound(r.keys); });
  it('빈 칸에 넣으면 가져오되, 마지막 키는 뺏지 않는다', () => {
    const r = bindKey(baseKeys(), 'atk', 2, 'KeyR'); expect(r.keys.pot).toEqual(['KeyQ']); expect(r.keys.atk).toEqual(['KeyJ', 'KeyZ', 'KeyR']); sound(r.keys);
    const no = bindKey(bindKey(baseKeys(), 'atk', 2, 'KeyR').keys, 's1', 2, 'KeyQ'); expect(no).toMatchObject({ ok: false, from: 'pot' }); expect(no.keys.pot).toEqual(['KeyQ']);
  });
  it('같은 동작 안에서는 자리만 바꾼다', () => { expect(bindKey(baseKeys(), 'jump', 0, 'Space').keys.jump).toEqual(['Space', 'KeyX', 'KeyK']); expect(bindKey(baseKeys(), 'atk', 2, 'KeyJ').keys.atk).toEqual(['KeyJ', 'KeyZ']); });
  it('컴퓨터가 먼저 가져가는 키는 받지 않는다', () => { for (const c of ['Escape', 'ControlLeft', 'AltLeft', 'MetaLeft', 'F5', 'Lang1', 'CapsLock', '', 'toString']) { expect(canBind(c)).toBe(false); expect(bindKey(baseKeys(), 'atk', 0, c).ok).toBe(false); } });
  it('빼기: 마지막 하나는 남긴다', () => { const k = dropKey(baseKeys(), 'atk', 0); expect(k.atk).toEqual(['KeyZ']); expect(dropKey(k, 'atk', 0).atk).toEqual(['KeyZ']); });
  it('적어 둔 값: 그대로 되읽고, 망가진 것은 고친다', () => {
    const k = bindKey(baseKeys(), 'lock', 1, 'Tab').keys; expect(fixKeys(JSON.parse(JSON.stringify(k)))).toEqual(k);
    for (const v of [null, 3, 'x', [], {}, { atk: 'KeyJ' }, { atk: ['KeyK', 'KeyK', 7, 'F1'], jump: ['KeyK'] }, { use: ['KeyJ', 'KeyZ'] }]) sound(fixKeys(v));
    expect(fixKeys({ use: ['KeyJ', 'KeyZ', 'KeyX'], atk: [] })).toEqual(baseKeys());
  });
  it('이름', () => { expect(keyName('KeyA')).toBe('A'); expect(keyName('Digit1')).toBe('1'); expect(keyName('Numpad1')).toBe('숫자판 1'); expect(keyName('Space', true)).toBe('Sp'); expect(moveNames(baseKeys())).toBe('WASD · 방향키'); expect(moveNames(bindKey(baseKeys(), 'u', 0, 'KeyP').keys)).toBe('P A S D · 방향키'); });
});
