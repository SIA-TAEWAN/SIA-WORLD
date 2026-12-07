/**
 * 다 깬 뒤 밀린 판 해피코인 받기 (151_traffic_pay_owed.sql traffic_claim_owed) 를 언제 부를지.
 *
 * _grant_sia_coin 은 어느 게임이든 마지막 코인 뒤 15초 안에는 주지 않는다 (036). 그래서 자주 부르면 다른 게임 코인을 막는다
 * (146 이 traffic_state 에서 주지 않는 까닭). 그래서:
 *   - 화면이 보일 때만 (document.visibilityState === 'visible'), 부르기 사이는 OWED_EVERY_MS (60초) 이상
 *   - 남은 게 없거나(owed = 0) 연달아 OWED_MAX_MISS 번 못 받으면(하루 한도 등) 멈춘다 — 다음 kick() 때 다시
 *   - kick(): 홈을 그릴 때 · 앱을 다시 열었을 때(visibilitychange → visible) 부른다. 마지막으로 부른 지 60초가 안 됐으면 그때까지 기다린다
 *   - stop(): 화면이 가려졌을 때 · 판을 시작할 때
 */
export interface OwedResult { paid: boolean; owed: number; siaCoins: number }

export const OWED_EVERY_MS = 60_000;
export const OWED_MAX_MISS = 2;

export interface OwedClaimerOpts {
  claim(): Promise<OwedResult>;
  /** 지금 불러도 되나 (홈 화면 · 다 깸 · 못 보낸 기록 없음) */
  ready(): boolean;
  visible(): boolean;
  onResult(r: OwedResult): void;
  now?: () => number;
}

export function createOwedClaimer(o: OwedClaimerOpts) {
  const now = o.now ?? Date.now;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let busy = false;
  let miss = 0;
  let last = -Infinity;
  const clear = () => { if (timer != null) { clearTimeout(timer); timer = null; } };
  const later = (ms: number) => { clear(); timer = setTimeout(() => { timer = null; void run(); }, ms); };
  async function run() {
    if (busy || !o.ready() || !o.visible()) return;
    const wait = last + OWED_EVERY_MS - now();
    if (wait > 0) { later(wait); return; }
    busy = true;
    last = now();
    try {
      const r = await o.claim();
      o.onResult(r);
      miss = r.paid ? 0 : miss + 1;
      if (r.owed > 0 && miss < OWED_MAX_MISS) later(OWED_EVERY_MS);
    } catch {
      miss++;
      if (miss < OWED_MAX_MISS) later(OWED_EVERY_MS);
    } finally {
      busy = false;
    }
  }
  return {
    /** 홈 · 다시 보일 때: 새로 시작 (못 받은 횟수도 0부터) */
    kick() { if (timer != null || busy) return; miss = 0; void run(); },
    stop() { clear(); },
  };
}
