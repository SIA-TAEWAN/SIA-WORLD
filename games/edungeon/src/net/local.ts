const loc = typeof location === 'undefined' ? null : location;
export const params = new URLSearchParams(loc?.search ?? '');
/** 테스트 모드(?local=1, 개발 서버 · localhost 전용): 로그인 · 서버 없이 이 기기에만 저장한다 */
export const LOCAL_MODE = !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));
/** 시험용 옵션 값 (테스트 모드에서만) */
export const opt = (k: string): string | null => (LOCAL_MODE ? params.get(k) : null);
