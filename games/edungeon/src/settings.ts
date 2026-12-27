/** 기기에 두는 설정 (저장이 막혀 있으면 기본값) */
export interface Settings { shake: boolean; /** 저절로 줍는 가장 낮은 등급 */ pick: number; gfx: 'auto' | 'high' | 'low'; vib: boolean; tut: number; /** 자동 물약: 체력 · 마나가 이 % 아래면 마신다 (0 = 끔) */ hpot: number; mpot: number; /** 같이 하기: 누구나 · 링크를 받은 친구만 · 혼자 */ room: 'all' | 'friend' | 'solo'; /** 관리자 계정: 자동 사냥 · 배속 */ auto: boolean; fast: number; /** 이미 본 안내 (ui/guide.ts) */ seen: string[] }
const KEY = 'sia:edungeon:set';
export const set: Settings = { shake: true, pick: 0, gfx: 'auto', vib: true, tut: 0, hpot: 50, mpot: 30, room: 'all', auto: false, fast: 1, seen: [] };
try { Object.assign(set, JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { /* 기본값 */ }
export const saveSet = (): void => { try { localStorage.setItem(KEY, JSON.stringify(set)); } catch { /* 이번만 */ } };
export const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
