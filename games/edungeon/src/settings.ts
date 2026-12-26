/** 기기에 두는 설정 (저장이 막혀 있으면 기본값) */
export interface Settings { shake: boolean; /** 저절로 줍는 가장 낮은 등급 */ pick: number; gfx: 'auto' | 'high' | 'low'; tut: number }
const KEY = 'sia:edungeon:set';
export const set: Settings = { shake: true, pick: 0, gfx: 'auto', tut: 0 };
try { Object.assign(set, JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { /* 기본값 */ }
export const saveSet = (): void => { try { localStorage.setItem(KEY, JSON.stringify(set)); } catch { /* 이번만 */ } };
export const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
