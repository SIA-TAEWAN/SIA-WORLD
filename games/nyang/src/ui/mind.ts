/**
 * 고양이 여러 마리가 한 방에서 겹치지 않게 (화면만 — 서버와 상관없음, DOM 없이 테스트한다: tests/mind.test.ts)
 * - Claims: 가구 · 자리 예약. 한 자리에 한 마리 (쓰러 가는 중도 예약). 예약한 고양이가 그 자리를 떠났으면(stillThere) 저절로 풀린다.
 * - contest: 누가 자는 잠자리에 다른 고양이가 오면 도착할 때 둘 중 하나만 남는다 (50:50).
 * - pickWeight: 성격(BEHAVIOR_TASTE) · 고양이별 seed · 방금 다른 고양이가 시작한 행동이면 덜 고르게.
 */
import { BEHAVIOR_PACE, BEHAVIOR_TASTE, type PersonalityId } from '../data/balance';

export class Claims<C> {
  private byKey = new Map<string, C>();
  private byCat = new Map<C, string>();
  /** stillThere(c, key): 예약한 고양이가 아직 그 자리에 있거나 가는 중인지 (아니면 예약이 풀린다) */
  constructor(private stillThere: (c: C, key: string) => boolean) {}

  /** 지금 그 자리를 가진 고양이 (없으면 undefined) */
  holder(key: string): C | undefined {
    const c = this.byKey.get(key);
    if (c === undefined) return undefined;
    if (this.byCat.get(c) !== key || !this.stillThere(c, key)) {
      this.byKey.delete(key);
      if (this.byCat.get(c) === key) this.byCat.delete(c);
      return undefined;
    }
    return c;
  }
  /** c 가 쓸 수 있는지 (비었거나 이미 c 것) */
  free(key: string, c: C): boolean {
    const h = this.holder(key);
    return h === undefined || h === c;
  }
  /** 예약 (한 고양이는 한 자리만 — 앞의 예약은 풀린다). 다른 고양이 것이면 false */
  take(key: string, c: C): boolean {
    if (!this.free(key, c)) return false;
    this.drop(c);
    this.byKey.set(key, c);
    this.byCat.set(c, key);
    return true;
  }
  keyOf(c: C): string | undefined {
    const k = this.byCat.get(c);
    return k !== undefined && this.holder(k) === c ? k : undefined;
  }
  drop(c: C) {
    const k = this.byCat.get(c);
    if (k === undefined) return;
    this.byCat.delete(c);
    if (this.byKey.get(k) === c) this.byKey.delete(k);
  }
  clear() {
    this.byKey.clear();
    this.byCat.clear();
  }

  /**
   * 잠자리 자리싸움: newcomer 가 holder 가 자는 자리에 도착했을 때 둘 중 하나(r < 0.5 면 newcomer)가 자리를 갖는다.
   * 진 쪽은 예약이 풀린다. 그 자리에 다른 고양이가 없으면 newcomer 가 그냥 갖는다.
   */
  contest(key: string, newcomer: C, r: number): { winner: C; loser: C | null } {
    const h = this.holder(key);
    if (h === undefined || h === newcomer) {
      this.take(key, newcomer);
      return { winner: newcomer, loser: null };
    }
    const win = r < 0.5;
    const winner = win ? newcomer : h;
    const loser = win ? h : newcomer;
    this.drop(loser);
    if (win) this.take(key, newcomer);
    return { winner, loser };
  }
}

/** 고양이별 · 행동별 고정 흔들림 0.75 ~ 1.35 (같은 성격끼리도 조금씩 다르게) */
export function seedJitter(slot: number, id: string): number {
  let h = 2166136261 ^ slot;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return 0.75 + (((h >>> 0) % 1000) / 1000) * 0.6;
}

/** 방금(RECENT_MS 안) 다른 고양이가 시작한 행동은 이만큼만 고른다 — 같은 순간에 같은 행동을 시작하지 않게 */
export const RECENT_MS = 10000;
export const RECENT_DAMP = 0.15;

/** 행동 고르기 가중치 */
export function pickWeight(base: number, id: string, slot: number, personality: PersonalityId, recentByOther: boolean): number {
  return base * (BEHAVIOR_TASTE[personality]?.[id] ?? 1) * seedJitter(slot, id) * (recentByOther ? RECENT_DAMP : 1);
}

/** 쉬는 틈 배율: 성격 × 고양이별 흔들림 (0.85 ~ 1.15) */
export function paceOf(personality: PersonalityId, slot: number): number {
  return (BEHAVIOR_PACE[personality] ?? 1) * (0.85 + ((seedJitter(slot, 'pace') - 0.75) / 0.6) * 0.3);
}
