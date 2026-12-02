/**
 * 테스트 모드(?local=1, 개발 서버 · localhost 에서만): 로그인 · Supabase 없이 이 기기에서만.
 *   &region=3   시작 지역 고르기 화면의 처음 값 (모든 지역 · 캐릭터 열림)
 *   &round=37   판을 시작하자마자 그 라운드로 (jumpToRound — 서버 기록과 맞지 않아 테스트 모드에서만)
 *   &seed=123   시드 고정 (없으면 무작위)
 *   &bot=1      자동 플레이 (src/bot.ts — 연출 · 소리 확인용)
 *   &coins=500  시아코인 (고양이 사기 시험, 기본 500)
 *   &lock=1     처음 계정처럼 (1지역 · 쥐만 열림)
 *   &duo=bot    둘이 하기 = 이 기기에서 봇 친구와 (방 없이). 봇 없이 ?local=1 이면 같은 브라우저의 탭끼리 방을 만든다
 */
const loc = typeof location !== 'undefined' ? location : null;
const params = new URLSearchParams(loc?.search ?? '');
const posInt = (v: string | null, max: number) => (v && /^\d+$/.test(v) && Number(v) >= 1 ? Math.min(Number(v), max) : null);

export const LOCAL_MODE = !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));
export const LOCAL_REGION = LOCAL_MODE ? posInt(params.get('region'), 12) : null;
export const LOCAL_ROUND = LOCAL_MODE ? posInt(params.get('round'), 96) : null;
export const LOCAL_SEED = LOCAL_MODE && params.get('seed') && /^\d+$/.test(params.get('seed')!) ? Number(params.get('seed')) : null;
export const LOCAL_BOT = LOCAL_MODE && params.get('bot') === '1';
export const LOCAL_COINS = LOCAL_MODE && params.get('coins') ? Math.max(0, Number(params.get('coins')) || 0) : 500;
export const LOCAL_LOCKED = LOCAL_MODE && params.get('lock') === '1';
/** &duo=bot  둘이 하기를 봇 친구와 (방 없이 이 기기에서만 — 2P 화면 확인용) */
export const LOCAL_DUO_BOT = LOCAL_MODE && params.get('duo') === 'bot';
/** 둘이 하기 초대 링크 (?room=코드) — 테스트 모드에서는 같은 브라우저의 다른 탭끼리 (BroadcastChannel) */
export const ROOM_PARAM = params.get('room');
