/** 컴퓨터 키 설정의 처음 값: 전부터 쓰던 키가 그대로 듣는지 (바꾸는 규칙은 games/ebell/tests/keys.test.ts 가 본다) */
import { describe, expect, it } from 'vitest';
import { ACTS, KEYMAP, actOf, keepKeys, keysNow } from '../src/keys';
import { canBind, moveNames } from '../src/ui/keymap';

describe('키 설정', () => {
  it('처음 값은 겹치지 않고, 전부터 쓰던 키가 그대로다', () => {
    const k = KEYMAP.base(), all = ACTS.flatMap((a) => k[a]); expect(new Set(all).size).toBe(all.length); expect(all.every(canBind)).toBe(true);
    expect(['KeyW', 'ArrowLeft', 'Space', 'Digit1', 'Numpad4', 'KeyQ', 'KeyE', 'Enter', 'KeyP'].map(actOf)).toEqual(['u', 'l', 'atk', 's1', 's4', 'pot', 'mana', 'use', undefined]); expect(moveNames(k)).toBe('WASD · 방향키');
  });
  it('바꾼 키가 바로 듣고, 뺏긴 동작은 여기 있던 키를 받는다', () => {
    (globalThis as { document?: unknown }).document = { getElementById: () => ({ dataset: {} }) };
    keepKeys(KEYMAP.bind(keysNow(), 'atk', 0, 'KeyQ').keys); expect(actOf('KeyQ')).toBe('atk'); expect(actOf('Space')).toBe('pot'); expect(KEYMAP.fix(JSON.parse(JSON.stringify(keysNow())))).toEqual(keysNow());
    delete (globalThis as { document?: unknown }).document;
  });
});
