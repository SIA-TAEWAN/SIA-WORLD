const loc = typeof location !== 'undefined' ? location : null;
const params = new URLSearchParams(loc?.search ?? '');
/** 테스트 모드(?local=1): 개발 서버·내 컴퓨터에서만 로그인 없이, 기록은 이 기기에만 (&seed=123 이면 같은 타일 순서) */
export const LOCAL_MODE = !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));
/** 시험용 고정 시드 (테스트 모드에서만) */
export const LOCAL_SEED = LOCAL_MODE && params.get('seed') ? Number(params.get('seed')) || 0 : null;
/** 시험용 해피코인 (테스트 모드에서만, &coins=500 → 테마 사기 시험) */
export const LOCAL_COINS = LOCAL_MODE && params.get('coins') ? Math.max(0, Number(params.get('coins')) || 0) : null;
/** 큰 숫자가 깔린 판으로 시작 (테스트 모드에서만, &big=1 → 보너스 · 큰 숫자 연출 시험) */
export const LOCAL_BIG = LOCAL_MODE && params.get('big') === '1';
/** &big=1 시작 판: 384 · 192 · 96 · 48 이 깔려 있어 곧 768 을 만들 수 있고 보너스도 나온다 */
export const BIG_START: readonly number[] = [384, 192, 96, 48, 384, 24, 12, 6, 3, 3, 1, 2, 0, 0, 0, 0];
