/**
 * 하던 판 이어하기 (PRD 9): 깨지 않고 나간 판의 내 수를 이 기기에만 잠깐 기억한다.
 * 서버 진행은 그대로라 다음에 같은 판이 나오고, [이어서 N판] 을 누르면 이 걸음을 다시 돌려 되살린다 (다른 기기에서는 처음부터).
 *   saveResume(store, who, stage, log, run)  걸음이 바뀔 때마다 (빈 log 면 지운다). run = 그 판 id (hive_start 가 준 것)
 *   loadResume(store, who, stage)            → { log, run } | null (다른 판 · 판 목록에 없는 걸음이면 null)
 *   resumeFits(saved, start)                 hive_start 가 같은 판 id 를 돌려줬을 때만 true (서버는 12시간 안의 안 끝난 판만 다시 준다.
 *                                            새 판 id 면 시작 시각이 새것이라 되살린 걸음으로 바로 깨면 '너무 빠름' → 처음부터)
 *   clearResume(store, who)                  판을 깼을 때 · 처음부터
 * who = 로그인 사용자 id (테스트 모드는 'local'). 수는 logOf(moves) 와 같은 '12a,5c' 문자열 (요괴 수는 정해져 있어 내 수만 있으면 된다).
 */
import { LEVELS, parseLevel, parseMoves, step } from '../rules.ts';
import type { Store } from './api.ts';

const keyOf = (who: string) => `siahive:resume:${who}`;
const MAX_LOG = 20000;

export interface SavedResume { log: string; run: string }

export function saveResume(store: Store, who: string, stage: number, log: string, run: string): void {
  try {
    if (!log) store.removeItem(keyOf(who));
    else store.setItem(keyOf(who), JSON.stringify({ stage, run, log: log.slice(0, MAX_LOG), at: Date.now() }));
  } catch { /* 기억 못 해도 게임은 계속 */ }
}

export function loadResume(store: Store, who: string, stage: number): SavedResume | null {
  try {
    const v = JSON.parse(store.getItem(keyOf(who)) ?? 'null') as { stage?: unknown; log?: unknown; run?: unknown } | null;
    if (!v || v.stage !== stage || typeof v.log !== 'string' || typeof v.run !== 'string' || !v.run) return null;
    const lv = LEVELS[stage - 1];
    const moves = lv ? parseMoves(v.log) : null;
    if (!lv || !moves || !moves.length) return null;
    // 그대로 되살릴 수 있는 수인지 (못 두는 수 · 끝난 뒤 수가 섞였으면 버린다). 진 판도 버린다 (처음부터)
    let st = parseLevel(lv.rows, lv.maxTurns);
    for (const m of moves) {
      if (st.status !== 'play') return null;
      const r = step(st, m);
      if (!r) return null;
      st = r.state;
    }
    return st.status === 'play' ? { log: v.log, run: v.run } : null;
  } catch { return null; }
}

/**
 * 되살려도 되는 판인가: 서버가 같은 판 id 를 다시 줬을 때만.
 * 기기에서 연 판(offline: 앞 판 기록을 못 보냄)은 열 때마다 id 가 새로 생기고 run 없이 보내므로 기기에서 연 판끼리는 이어서 한다.
 */
export function resumeFits(saved: SavedResume, start: { run: string; offline?: boolean }): boolean {
  return saved.run === start.run || (!!start.offline && saved.run.startsWith('offline-'));
}

export function clearResume(store: Store, who: string): void {
  try { store.removeItem(keyOf(who)); } catch { /* 그대로 */ }
}
