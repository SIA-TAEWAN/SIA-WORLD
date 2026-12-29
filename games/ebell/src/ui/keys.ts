/** 컴퓨터 키 설정: 이 게임의 동작과 처음 키. 바꾸는 규칙과 칸 그리기는 원소의 심연과 같이 쓴다 (edungeon/src/ui/keymap.ts). 창은 app.ts 의 keysWin, 읽는 곳은 input.ts */
import { keymap } from '../../../edungeon/src/ui/keymap';
export { canBind, keyName, moveNames } from '../../../edungeon/src/ui/keymap';
export const ACTS = ['u', 'd', 'l', 'r', 'atk', 'jump', 'swap', 's1', 's2', 'pot', 'lock', 'use'] as const;
export type Act = (typeof ACTS)[number];
export type Keys = Record<Act, string[]>;
export const ACT_NAME: Record<Act, string> = { u: '위로', d: '아래로', l: '왼쪽으로', r: '오른쪽으로', atk: '공격', jump: '점프', swap: '교대', s1: '스킬 1', s2: '스킬 2', pot: '물약', lock: '조준 고정', use: '말 걸기' };
export const KEYMAP = keymap<Act>(ACTS, ACT_NAME, {
  u: ['KeyW', 'ArrowUp'], d: ['KeyS', 'ArrowDown'], l: ['KeyA', 'ArrowLeft'], r: ['KeyD', 'ArrowRight'],
  atk: ['KeyJ', 'KeyZ'], jump: ['KeyK', 'KeyX', 'Space'], swap: ['KeyL', 'KeyC', 'ShiftLeft'], s1: ['KeyU', 'Digit1'], s2: ['KeyI', 'Digit2'],
  pot: ['KeyQ', 'KeyR'], lock: ['KeyT', 'KeyG'], use: ['KeyE', 'KeyF', 'Enter'],
});
export const { base: baseKeys, fix: fixKeys, bind: bindKey, drop: dropKey } = KEYMAP;
