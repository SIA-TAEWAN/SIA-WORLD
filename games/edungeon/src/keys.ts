/** 컴퓨터 키 설정 (기기에 둔다). 바꾸는 창은 ui/panels.ts 의 keysWin, 읽는 곳은 ui/app.ts 의 bindInput · readKeys. 마우스 왼쪽 공격과 Esc(메뉴)는 바꾸지 않는다 */
import { keymap, keyName } from './ui/keymap';
export const ACTS = ['u', 'd', 'l', 'r', 'atk', 's1', 's2', 's3', 's4', 'pot', 'mana', 'use'] as const;
export type Act = (typeof ACTS)[number];
export const KEYMAP = keymap<Act>(ACTS, { u: '위로', d: '아래로', l: '왼쪽으로', r: '오른쪽으로', atk: '공격', s1: '스킬 1', s2: '스킬 2', s3: '스킬 3', s4: '스킬 4', pot: '체력 물약', mana: '마나 물약', use: '말 걸기' }, {
  u: ['KeyW', 'ArrowUp'], d: ['KeyS', 'ArrowDown'], l: ['KeyA', 'ArrowLeft'], r: ['KeyD', 'ArrowRight'], atk: ['Space'],
  s1: ['Digit1', 'Numpad1'], s2: ['Digit2', 'Numpad2'], s3: ['Digit3', 'Numpad3'], s4: ['Digit4', 'Numpad4'], pot: ['KeyQ'], mana: ['KeyE'], use: ['Enter', 'KeyF'],
});
const KEY = 'sia:edungeon:keys';
let keys = KEYMAP.base(); try { keys = KEYMAP.fix(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { /* 처음 값 */ }
export const keysNow = (): Record<Act, string[]> => keys;
export const keyOf = (a: Act, short = false): string => keyName(keys[a][0], short);
export const actOf = (code: string): Act | undefined => ACTS.find((a) => keys[a].includes(code));
/** 전투 단추 귀퉁이에 키 이름을 적는다 (키보드를 한 번이라도 누른 뒤에만 보인다: #fight[data-keyed]) */
export function markKeys(): void { for (const [id, a] of [['bAtk', 'atk'], ['bS1', 's1'], ['bS2', 's2'], ['bS3', 's3'], ['bS4', 's4'], ['bPot', 'pot'], ['bMana', 'mana']] as [string, Act][]) document.getElementById(id)!.dataset.key = keyOf(a, true); }
export function keepKeys(k: Record<Act, string[]>): void { keys = k; try { localStorage.setItem(KEY, JSON.stringify(k)); } catch { /* 이번만 */ } markKeys(); }
