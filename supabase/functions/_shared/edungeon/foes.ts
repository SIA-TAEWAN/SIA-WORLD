/**
 * 몬스터의 변종 · 층의 특별 규칙 · 난이도마다 더해지는 보스 공격. 색 · 크기 · 기술로 20종을 60종으로 늘린다. 뛰어 찍기(rush 2)와 포격(shoot 1)은 지역마다 제 모델이 따로 있다 (gfx/mob3d.ts ALT).
 * 어느 몬스터가 변종인지는 floor.ts 가 씨앗으로 정하고(같이 하는 사람과 서버가 똑같다), 움직임은 games/edungeon/src/sim/world.ts 에 있다.
 */
import type { BossMove, Role } from './data.ts';

/** 몬스터의 기술. charge 돌진 · leap 뛰어 찍기 · mortar 포격 · fan 부채꼴 화살 · quake 내려치기 · spin 휘돌기 · embers 터진 자리에 불씨 · burst 터지며 화살 */
export type Art = 'charge' | 'leap' | 'mortar' | 'fan' | 'quake' | 'spin' | 'embers' | 'burst';
export interface Vary { art: Art; hp: number; speed: number; scale: number }
/** 0번은 보통, 1 · 2번이 변종 */
export const VARY: Record<Exclude<Role, 'boss' | 'goblin'>, [null, Vary, Vary]> = {
  rush: [null, { art: 'charge', hp: 1.1, speed: 1, scale: 1.12 }, { art: 'leap', hp: 0.85, speed: 1.12, scale: 0.88 }],
  shoot: [null, { art: 'mortar', hp: 1.1, speed: 0.95, scale: 1.12 }, { art: 'fan', hp: 0.9, speed: 1.1, scale: 0.9 }],
  shield: [null, { art: 'quake', hp: 1.1, speed: 0.95, scale: 1.1 }, { art: 'spin', hp: 0.9, speed: 1.2, scale: 0.92 }],
  bomb: [null, { art: 'embers', hp: 1.1, speed: 0.95, scale: 1.15 }, { art: 'burst', hp: 0.9, speed: 1.1, scale: 0.88 }],
};
/** 변종의 몸 색 (지역마다 1번 · 2번) */
export const HUES: [string, string][] = [['#b06cff', '#ffd24a'], ['#5affb0', '#ff8fd0'], ['#7a9cff', '#ffb0f0'], ['#8fd84a', '#ff8a5a'], ['#ff5a8a', '#5ad0ff']];

/** 층의 특별 규칙. up = 경험치와 골드를 더 받는 정도(%) */
export type RuleId = '' | 'dark' | 'storm' | 'horde' | 'hoard' | 'den' | 'frenzy';
export const RULES: { id: RuleId; n: string; d: string; up: number; c: string }[] = [
  { id: '', n: '', d: '', up: 0, c: '' },
  { id: 'dark', n: '어둠의 층', d: '멀리 보이지 않는다', up: 15, c: '#a98cff' },
  { id: 'storm', n: '재앙의 층', d: '하늘에서 원소가 쏟아진다', up: 25, c: '#ff8a4a' },
  { id: 'horde', n: '떼의 층', d: '작은 몬스터가 몰려온다', up: 0, c: '#8fd84a' },
  { id: 'hoard', n: '보물의 층', d: '상자가 가득하다', up: 0, c: '#ffd24a' },
  { id: 'den', n: '정예의 층', d: '방마다 정예가 있다', up: 0, c: '#ff5a8a' },
  { id: 'frenzy', n: '질풍의 층', d: '나도 적도 빨라진다', up: 15, c: '#5ad0ff' },
];
/** 특별 규칙이 붙는 비율(%): 보통 · 악몽 · 지옥 */
export const RULE_PCT = [30, 45, 60] as const;
/** 다른 지역의 몬스터가 섞이는 비율(%, 방마다 종류마다) */
export const KIN_PCT = [0, 30, 50] as const;

/** 악몽은 한 가지, 지옥은 두 가지 공격을 더 쓴다 (지역마다 다르게) */
const EXTRA: BossMove[] = ['march', 'cross', 'spiral'];
export function bossMoves(base: BossMove[], region: number, wild: number, phase: number): BossMove[] {
  const l = base.slice(); if (wild > 0) l.splice(1, 0, EXTRA[(region + phase) % 3]); if (wild > 1) l.splice(3, 0, EXTRA[(region + phase + 1) % 3]); return l;
}
