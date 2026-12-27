/** 수치 규칙: 성장 · 상성 · 난이도 · 강화. 모두 시작값이며 플레이해 보고 조정한다 (PRD) */
import { ACCS } from '../data/items.ts';
import { ROLE, type Boss, type Foe } from '../data/foes.ts';
import { STRONG, type Knight } from '../data/knights.ts';
import type { Elem } from '../data/types.ts';

export const MAX_LV = 40, MAX_PLUS = 5, MAX_POTION = 5, GAUGE = 100;
/** 난이도: 이야기 · 보통 · 어려움. take 받는 피해 · deal 주는 피해 · token 한꺼번에 덤비는 수 */
export const DIFF = [{ name: '이야기', take: 0.5, deal: 1.4, token: 1 }, { name: '보통', take: 1, deal: 1, token: 2 }, { name: '어려움', take: 1.45, deal: 0.85, token: 3 }] as const;
export type Diff = 0 | 1 | 2;
const grow = (lv: number): number => 1 + 0.085 * (lv - 1);
/** 기사의 체력 · 공격력. tier 두 번째 무기(1) · plus 강화 (0 … 5) */
export function knightStat(k: Knight, lv: number, tier: number, plus: number): { hp: number; atk: number } {
  return { hp: Math.round(k.hp * (1 + 0.09 * (lv - 1))), atk: k.atk * grow(lv) * (1 + 0.15 * tier) * (1 + 0.04 * plus) };
}
export function foeStat(f: Foe, lv: number): { hp: number; atk: number; speed: number; r: number } {
  const R = ROLE[f.role]; return { hp: Math.round(R.hp * (f.hp ?? 1) * (1 + 0.1 * (lv - 1))), atk: R.atk * (f.atk ?? 1) * (1 + 0.09 * (lv - 1)), speed: R.speed * (f.speed ?? 1), r: R.r };
}
export function bossStat(b: Boss, lv: number): { hp: number; atk: number } {
  return { hp: Math.round(1900 * b.hp * (1 + 0.1 * (lv - 1))), atk: 15 * b.atk * (1 + 0.09 * (lv - 1)) };
}
/** 유리하면 +20%, 불리하면 −20% */
export const affinity = (a: Elem, d: Elem): number => (STRONG[a].includes(d) ? 1.2 : STRONG[d].includes(a) ? 0.8 : 1);
/** 다음 레벨까지의 경험치 · 적 하나의 경험치. 구역을 처음 깨면 그 구역의 레벨까지는 바로 오른다 (반복 사냥 없이 다음 보스를 깰 수 있게) */
export const needExp = (lv: number): number => 40 + lv * lv * 9;
export const foeExp = (lv: number, boss = false): number => Math.round((6 + lv * 2.2) * (boss ? 14 : 1));
/** 강화: 실패는 없고 재료만 든다 */
export const upCost = (plus: number): { ore: number; gold: number } => ({ ore: [1, 2, 3, 4, 6][plus] ?? 9, gold: [60, 140, 280, 480, 800][plus] ?? 999 });
/** 장신구 효과: 낀 것 중에 있으면 값, 없으면 0 */
const ACC_V: Record<string, number> = { slide: 0.3, gauge: 0.25, rest: 0.5, cross: 0.5, air: 0.2, dive: 0.3, potion: 0.3, guard: 0.12, cool: 0.15, chain: 0.25, veil: 0.2, lucky: 1, full: 0.15, brink: 0.25 };
export const acc = (worn: readonly string[], id: string): number => (worn.includes(id) ? ACC_V[id] ?? 0 : 0);
export const ACC_OK = (id: string): boolean => ACCS.some((a) => a.id === id);
