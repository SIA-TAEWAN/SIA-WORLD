/**
 * 전투의 배속 · 자동이 열리는 때. 처음 몇 판은 손으로 스킬 · 필살기 · 상성을 익히고, 그 뒤에 편의 기능이 열린다.
 * 화면 쪽 규칙이다 — 서버는 입력이 손인지 자동인지 가리지 않는다 (전투는 입력 기록으로 다시 돌려 확인한다). 그래서 HS_RULES 와 상관없다.
 * 숫자는 보통 난이도 1지역의 스테이지 번호 (1-n): 그 스테이지를 깨면 열린다. 장비(1-5) · 던전(1-10) 처럼 한 번 열리면 닫히지 않는다.
 */
import { K } from '../../../supabase/functions/_shared/hsummon/data.ts';
import { AR } from '../../../supabase/functions/_shared/hsummon/arena.ts';

export const OPEN_AT ={ speed: 3, auto: 5 } as const;
export type Tool = keyof typeof OPEN_AT;
/** 화면에 쓰는 이름 */
export const TOOL_NAME: Record<Tool, string> = { speed: '배속', auto: '자동 전투' };
interface Stars { stars: readonly number[] }
/** 그 기능이 열렸나: 보통 난이도의 1-n 에 별이 있다 */
export const toolOpen = (s: Stars, k: Tool): boolean => (s.stars[OPEN_AT[k] - 1] ?? 0) > 0;
export const speedOpen = (s: Stars): boolean => toolOpen(s, 'speed');
export const autoOpen = (s: Stars): boolean => toolOpen(s, 'auto');
/** 전과 지금의 진행을 견줘, 그사이에 새로 열린 기능들 (결과 창에 알릴 때 쓴다) */
export const newlyOpen = (before: Stars, after: Stars): Tool[] => (Object.keys(OPEN_AT) as Tool[]).filter((k) => !toolOpen(before, k) && toolOpen(after, k));

/**
 * 스테이지를 깨면서 열리는 놀 거리 (장비 1-5 · 던전 1-10 · 어려움 1-10 · 탑 · 아레나 2-10 · 지옥 어려움 1-10).
 * 열리는 때는 규칙의 숫자 (K · AR) 그대로다 — 여기서는 '방금 열렸다' 를 알리기만 한다: 결과 창의 한 줄과, 가 볼 때까지 그 탭에 찍히는 빨간 점.
 */
export type Feat = 'gear' | 'dg' | 'hard' | 'tower' | 'arena' | 'hell';
interface Prog { stars: readonly number[]; hstars?: readonly number[] }
/** line = 결과 창의 한 줄 (조사까지) · where = 어디서 하는지 · icon = ic() 이름 */
export const FEAT: Record<Feat, { line: string; where: string; icon: string }> = {
  gear: { line: '<b>장비</b>가 열렸어요', where: '기사단 → 장비 · 뽑기 → 장비', icon: 'armor' },
  dg: { line: '<b>일일 던전</b>이 열렸어요', where: '모험 → 던전', icon: 'party' },
  hard: { line: '<b>어려움 난이도</b>가 열렸어요', where: '스테이지 위의 보통 · 어려움', icon: 'dungeon' },
  tower: { line: '<b>끝없는 탑</b>이 열렸어요', where: '모험 → 탑', icon: 'tower' },
  arena: { line: '<b>아레나</b>가 열렸어요', where: '모험 → 아레나', icon: 'trophy' },
  hell: { line: '<b>지옥 난이도</b>가 열렸어요', where: '스테이지 위의 보통 · 어려움 · 지옥', icon: 'dungeon' },
};
const at = (a: readonly number[] | undefined, i: number): boolean => (a?.[i] ?? 0) > 0;
export const featOpen = (s: Prog, k: Feat): boolean => (k === 'gear' ? at(s.stars, K.gearOpen - 1) : k === 'dg' ? at(s.stars, K.dgOpen - 1) : k === 'tower' ? at(s.stars, K.towerOpen - 1)
  : k === 'arena' ? at(s.stars, AR.open - 1) : k === 'hard' ? at(s.stars, 9) : at(s.hstars, 9));
/** 전과 지금의 진행을 견줘, 그사이에 새로 열린 놀 거리 */
export const newFeats = (before: Prog, after: Prog): Feat[] => (Object.keys(FEAT) as Feat[]).filter((k) => !featOpen(before, k) && featOpen(after, k));

/** 열렸지만 아직 가 보지 않은 곳 (이 기기에만 적어 둔다): 그 탭에 빨간 점. 가 보면 지운다 */
const FRESH_KEY = 'sia:hsummon:newfeat';
const DOTTED: readonly Feat[] = ['gear', 'dg', 'tower', 'arena'];
const readFresh = (): Set<Feat> => { try { return new Set((JSON.parse(localStorage.getItem(FRESH_KEY) ?? '[]') as Feat[]).filter((k) => DOTTED.includes(k))); } catch { return new Set(); } };
let freshFeats: Set<Feat> | null = null;
const freshSet = (): Set<Feat> => (freshFeats ??= readFresh());
const saveFresh = (): void => { try { localStorage.setItem(FRESH_KEY, JSON.stringify([...freshSet()])); } catch { /* 저장을 못 해도 점만 없다 */ } };
export const featFresh = (k: Feat): boolean => freshSet().has(k);
export function markFeats(list: readonly Feat[]): void { let n = 0; for (const k of list) if (DOTTED.includes(k) && !freshSet().has(k)) { freshSet().add(k); n++; } if (n) saveFresh(); }
/** 가 봤다. 점이 지워졌으면 true */
export function seenFeat(k: Feat): boolean { if (!freshSet().delete(k)) return false; saveFresh(); return true; }
