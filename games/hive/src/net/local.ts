const loc = typeof location !== 'undefined' ? location : null;
const params = new URLSearchParams(loc?.search ?? '');
const posInt = (v: string | null) => (v && /^\d+$/.test(v) && Number(v) >= 1 ? Number(v) : null);
/** 테스트 모드(?local=1): 개발 서버·내 컴퓨터에서만 로그인 없이, 진행 · 기록 · 테마는 이 기기에만 */
export const LOCAL_MODE = !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));
/** 테스트 모드에서 그 판부터 (&stage=37) */
export const LOCAL_STAGE = LOCAL_MODE ? posInt(params.get('stage')) : null;
/** 시험용 해피코인 (테스트 모드에서만, &coins=500 → 테마 사기 시험) */
export const LOCAL_COINS = LOCAL_MODE && params.get('coins') ? Math.max(0, Number(params.get('coins')) || 0) : null;
/** 테스트 모드 진행 지우기 (&reset=1) */
export const LOCAL_RESET = LOCAL_MODE && params.get('reset') === '1';
/** 풀이기 답을 자동으로 보여 주며 진행 (&solve=1, 연출 확인용 · 테스트 모드에서만) */
export const LOCAL_SOLVE = LOCAL_MODE && params.get('solve') === '1';
/** 일부러 지는 수로 자동 진행 (&solve=lose, 지는 연출 확인용 · 테스트 모드에서만) */
export const LOCAL_LOSE = LOCAL_MODE && params.get('solve') === 'lose';
