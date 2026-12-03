/**
 * 테스트 모드 주소 값 (localhost 개발 서버에서만, 로그인 · Supabase 없이 — M1은 서버 연결이 아예 없다).
 *   ?local=1        테스트 모드
 *   &class=mage     직업 고르기 화면의 처음 값 (knight · mage)
 *   &seed=123       시드 고정 (없으면 무작위)
 *   &god=1          안 죽음 (엔진 상태에 남아 기록과 같이 다시 돌려도 같다)
 *   &lv=4           시작 레벨 (마법사 화염구는 4레벨부터)
 *   &bot=1          자동 플레이 (src/bot.ts — 연출 확인용)
 */
const loc = typeof location !== 'undefined' ? location : null;
const params = new URLSearchParams(loc?.search ?? '');
const int = (v: string | null) => (v && /^\d+$/.test(v) ? Number(v) : null);

export const LOCAL_MODE = !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));
export const LOCAL_CLASS = LOCAL_MODE && (params.get('class') === 'knight' || params.get('class') === 'mage') ? (params.get('class') as 'knight' | 'mage') : null;
export const LOCAL_SEED = LOCAL_MODE ? int(params.get('seed')) : null;
export const LOCAL_GOD = LOCAL_MODE && params.get('god') === '1';
export const LOCAL_LV = LOCAL_MODE && int(params.get('lv')) ? Math.min(20, Math.max(1, int(params.get('lv'))!)) : null;
export const LOCAL_BOT = LOCAL_MODE && params.get('bot') === '1';
