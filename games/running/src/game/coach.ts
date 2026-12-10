import { ACCEL_TIME, BANANA_STUN, BAR_STUN, END_AFTER_FIRST, HURDLE_STUN, LOG_STUN } from './constants';
import type { HitKind } from '../race/game';

/**
 * 처음 온 사람 돕기 (화면만, 기록·규칙과는 무관).
 * - 완주한 판 수를 기기에 사용자별로 센다. 아직 한 번도 완주하지 않은 사람(초보)은 '준비' 때 먼저 눌러도 실격 대신 '아직이에요' 안내,
 *   낮은 막대가 다가오면 슬라이딩 버튼을 반짝인다 (raceView).
 * - 결과 화면의 '왜 느렸나' 한 줄 (adviceLines).
 */

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const key = (uid: string) => `siarace:finishes:${uid}`;
const defaultStore = (): Store | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** 이 기기에서 완주한 판 수 */
export function finishCount(uid: string, store: Store | null = defaultStore()): number {
  try {
    const n = Number(store?.getItem(key(uid)));
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

/** 완주 한 판 더 (결과 화면) */
export function addFinish(uid: string, store: Store | null = defaultStore()): void {
  try {
    store?.setItem(key(uid), String(finishCount(uid, store) + 1));
  } catch {
    /* 저장 못 해도 계속 */
  }
}

/** 초보: 이 기기에서 완주한 적이 없고, 서버 최고 기록(best)도 없다 */
export function isBeginner(uid: string, best: number | null, store: Store | null = defaultStore()): boolean {
  return best === null && finishCount(uid, store) === 0;
}

/** 넘어질 때마다 잃는 시간 (멈춘 시간 + 다시 최고 속도까지 가속하며 잃는 절반) */
export const HIT_LOSS: Record<HitKind, number> = {
  hurdle: HURDLE_STUN + ACCEL_TIME / 2,
  banana: BANANA_STUN + ACCEL_TIME / 2,
  log: LOG_STUN + ACCEL_TIME / 2,
  bar: BAR_STUN + ACCEL_TIME / 2,
};

const TIP: Record<HitKind, string> = {
  bar: '🚩 높은 막대는 점프 말고 슬라이딩!',
  hurdle: '🚧 허들 바로 앞에서 점프!',
  banana: '🍌 바나나도 점프로 넘어요',
  log: '🪵 통나무는 가까이 왔을 때 점프!',
};

/** 출발이 이보다 늦으면 알려 준다 (초) */
export const LATE_START = 1;

/**
 * 결과 화면의 '왜' 줄 (최대 3줄). 실격은 따로 적으므로 없다.
 * status: 내 결과 · hits: 종류별 넘어진 횟수 · reactMs: 출발 반응 (ms, 출발 못 했으면 null)
 */
export function adviceLines(status: 'finish' | 'dnf' | 'foul', hits: Record<HitKind, number>, reactMs: number | null): string[] {
  if (status === 'foul') return [];
  const out: string[] = [];
  if (status === 'dnf') out.push(`⏱ 1등이 들어오고 ${END_AFTER_FIRST}초가 지나면 경기가 끝나요`);
  if (reactMs !== null && reactMs > LATE_START * 1000) out.push(`🐢 출발이 ${(reactMs / 1000).toFixed(1)}초 늦었어요`);
  const kinds = (Object.keys(hits) as HitKind[]).filter((k) => hits[k] > 0);
  const n = kinds.reduce((s, k) => s + hits[k], 0);
  if (n > 0) {
    const loss = kinds.reduce((s, k) => s + hits[k] * HIT_LOSS[k], 0);
    out.push(`💥 넘어짐 ${n}번 · 약 ${loss.toFixed(1)}초 손해`);
    // 가장 많이 걸린 것 (같으면 막대 → 허들 → 바나나 → 통나무: 막대는 점프로 못 넘는다는 것을 모르는 경우가 많다)
    const order: HitKind[] = ['bar', 'hurdle', 'banana', 'log'];
    const worst = order.filter((k) => hits[k] > 0).sort((a, b) => hits[b] - hits[a])[0];
    out.push(TIP[worst]);
  }
  return out;
}
