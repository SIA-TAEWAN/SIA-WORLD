/**
 * 하던 판 이어하기 (PRD 9): 깨지 않고 나간 판의 누르기 기록을 이 기기에만 잠깐 기억한다.
 * 서버 진행은 그대로라 다음에 같은 판이 나오고, [이어서 N판] 을 누르면 이 기록을 다시 돌려 되살린다 (다른 기기에서는 처음부터).
 *   saveResume(store, who, stage, log, run)  누를 때마다 (빈 log 면 지운다). run = 그 판 id (traffic_start 가 준 것)
 *   loadResume(store, who, stage)            → { log, run } | null (다른 판 · 되살릴 수 없는 기록 · 이미 깼거나 하트가 0 인 기록이면 null)
 *   resumeFits(saved, start)                 traffic_start 가 같은 판 id 를 돌려줬을 때만 true (서버는 12시간 안의 안 끝난 판만 다시 준다.
 *                                            새 판 id 면 시작 시각이 새것이라 되살린 기록으로 바로 깨면 '너무 빠름' → 처음부터)
 *   clearResume(store, who)                  판을 깼을 때 · 처음부터 · 판 실패
 * who = 로그인 사용자 id (테스트 모드는 'local'). 기록은 logOf(state) 와 같은 '0r,3u' 문자열 (하트 · 부딪힌 수도 기록으로 되살아난다).
 */
import { LEVELS, parseLevel, splitLog, tap } from '../rules.ts';
import type { Store } from './api.ts';

const keyOf = (who: string) => `siatraffic:resume:${who}`;
const MAX_LOG = 400;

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
    if (!v || v.stage !== stage || typeof v.log !== 'string' || !v.log || typeof v.run !== 'string' || !v.run) return null;
    const lv = LEVELS[stage - 1];
    const taps = splitLog(v.log);
    if (!lv || !taps) return null;
    // 그대로 되살릴 수 있는 기록인지 (안 되는 누르기 · 깬 뒤 · 하트 0 이 섞였으면 버린다)
    let st = parseLevel(lv.map, lv.w, lv.h);
    for (const t of taps) {
      const r = tap(st, t.piece, t.dir);
      if (r.result === 'invalid') return null;
      st = r.state;
    }
    return st.solved || st.failed ? null : { log: v.log, run: v.run };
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
