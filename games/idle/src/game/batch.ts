/**
 * 꾹 눌러 이어서 올린 것을 한 번의 서버 호출로 모은다 (훈련 · 강화 · 수련 · 유물).
 * 같은 단추를 이어 누른 것만 합친다. 규칙(rules.ts)이 '몇 번' 인자를 받아 한 번마다 골드와 한도를 다시 본다.
 * 옛 서버는 '몇 번' 을 모르고 한 번만 올린다 → 답으로 온 서버 값에 화면이 맞춰진다 (더 주는 일은 없다).
 */
import type { ActionId } from '../../../../supabase/functions/_shared/idle/rules.ts';

/** 한 호출에 모으는 횟수의 위 (규칙의 한도와 같거나 작다: 훈련 1000 · 강화 9 · 수련 30 · 유물 10) */
const CAP: Partial<Record<ActionId, number>> = { train: 1000, enhance: 9, master: 30, relic: 10 };
/** 모으는 동안 기다리는 시간: 마지막으로 누른 뒤 QUIET_MS, 처음 누른 뒤로는 길어도 MAX_MS */
export const QUIET_MS = 300;
export const MAX_MS = 600;

export const canBatch = (action: ActionId): boolean => action in CAP;
const count = (v: unknown): number => (typeof v === 'number' && v >= 1 ? Math.floor(v) : 1);

/**
 * 줄 선 동작 a 뒤에 같은 동작 b 가 왔을 때 하나로 합친 인자. 합칠 수 없으면 null (따로 보낸다).
 * 훈련 [종류, 번] — 0 은 '최대' 라 최대끼리만 합친다. 강화 [칸, 번] · 수련 [기사, 번] · 유물 [유물, 번] — 번이 없으면 1.
 */
export function mergeArgs(action: ActionId, a: unknown[], b: unknown[]): unknown[] | null {
  const cap = CAP[action];
  if (!cap || a[0] !== b[0]) return null;
  if (action === 'train') {
    if (a[1] === 0 || b[1] === 0) return a[1] === 0 && b[1] === 0 ? [a[0], 0] : null;
  }
  const n = count(a[1]) + count(b[1]);
  return n > cap ? null : [a[0], n];
}
