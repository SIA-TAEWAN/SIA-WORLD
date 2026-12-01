/**
 * 하던 판 이어하기 (PRD 9): 깨지 않고 나간 판의 걸음을 이 기기에만 잠깐 기억한다.
 * 서버 진행은 그대로라 다음에 같은 판이 나오고, [이어서 N판] 을 누르면 이 걸음을 다시 돌려 되살린다 (다른 기기에서는 처음부터).
 *   saveResume(store, who, stage, log)  걸음이 바뀔 때마다 (빈 log 면 지운다)
 *   loadResume(store, who, stage)       → 그 판의 걸음 문자열 | null (다른 판 · 판 목록에 없는 걸음이면 null)
 *   clearResume(store, who)             판을 깼을 때 · 처음부터
 * who = 로그인 사용자 id (테스트 모드는 'local'). 걸음은 logOf(state) 와 같은 'udlr' 문자열.
 */
import { LEVELS, parseLevel, step, type Dir } from '../rules.ts';
import type { Store } from './api.ts';

const keyOf = (who: string) => `siabox:resume:${who}`;
const MAX_LOG = 20000;

export function saveResume(store: Store, who: string, stage: number, log: string): void {
  try {
    if (!log) store.removeItem(keyOf(who));
    else store.setItem(keyOf(who), JSON.stringify({ stage, log: log.slice(0, MAX_LOG), at: Date.now() }));
  } catch { /* 기억 못 해도 게임은 계속 */ }
}

export function loadResume(store: Store, who: string, stage: number): string | null {
  try {
    const v = JSON.parse(store.getItem(keyOf(who)) ?? 'null') as { stage?: unknown; log?: unknown } | null;
    if (!v || v.stage !== stage || typeof v.log !== 'string' || !/^[udlr]+$/.test(v.log)) return null;
    const lv = LEVELS[stage - 1];
    if (!lv) return null;
    // 그대로 되살릴 수 있는 걸음인지 (벽으로 가는 걸음 · 깬 뒤 걸음이 섞였으면 버린다)
    let st = parseLevel(lv.rows);
    for (const ch of v.log) {
      if (st.solved) return null;
      const r = step(st, ch as Dir);
      if (!r.moved) return null;
      st = r.state;
    }
    return st.solved ? null : v.log;
  } catch { return null; }
}

export function clearResume(store: Store, who: string): void {
  try { store.removeItem(keyOf(who)); } catch { /* 그대로 */ }
}
